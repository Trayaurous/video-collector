import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalFilename, githubRepository } from '../tools/publish-core.mjs';
import { fixture, upload } from '../tools/publish-fixture.mjs';
import { startPublisher } from '../tools/publisher.mjs';

test('download suffixes and GitHub URLs are normalized without guessing unknown filenames', () => {
  for (const name of ['watchlist (2).json', 'WATCHLIST_3.JSON', 'watchlist（12）.json']) assert.equal(canonicalFilename(name), 'watchlist.json');
  assert.equal(canonicalFilename('../watchlist.json'), '../watchlist.json');
  assert.equal(githubRepository('git@github.com:Trayaurous/video-collector.git').pagesUrl, 'https://trayaurous.github.io/video-collector/');
  assert.equal(githubRepository('https://github.com/name/name.github.io.git').pagesUrl, 'https://name.github.io/');
  assert.equal(githubRepository('https://github.com.bad/name/repo'), null);
});

test('prepare is non-mutating, validates target lists, publish builds and pushes only intended files', async () => {
  const f = await fixture(), old = await f.read('data/watchlist.json'), recommendations = await f.read('data/recommendations.json');
  await assert.rejects(f.engine.prepare({ uploads: [upload('../watchlist.json')] }), /文件名/);
  await assert.rejects(f.engine.prepare({ uploads: [upload('recommendations.json', { collection: '待看' })] }));
  await assert.rejects(f.engine.prepare({ uploads: [upload(), upload()] }), /重复/);
  const incoming = upload('watchlist (3).json'); await f.write('unrelated.txt', 'do not commit');
  const plan = await f.engine.prepare({ uploads: [incoming] });
  assert.equal(await f.read('data/watchlist.json'), old); assert.equal(plan.stats[0].added, 1);
  const result = await f.engine.publish(plan.id); assert.equal(result.phase, 'pushed');
  assert.equal(JSON.parse(await f.read('docs/data/watchlist.json')).items[0].title, '测试视频');
  assert.equal(await f.read('data/recommendations.json'), recommendations);
  assert.match(await f.git('status', '--short'), /unrelated.txt/);
  assert.equal(await f.git('rev-parse', 'HEAD'), await f.git('rev-parse', 'origin/main'));
  assert.equal((await f.engine.prepare()).noChanges, true);
  const again = await f.engine.prepare(); assert.equal((await f.engine.publish(again.id)).phase, 'unchanged');
  f.engine.fetchImpl = async () => new Response(JSON.stringify({ id: result.releaseId }));
  assert.equal((await f.engine.deployment()).phase, 'live');
});

test('source edits need inclusion; stale plans and staged user changes are rejected', async () => {
  const f = await fixture(); await f.write('site/site.css', `${await f.read('site/site.css')}\n/* changed */`);
  await assert.rejects(f.engine.prepare(), /同时发布项目改动/);
  const plan = await f.engine.prepare({ includeSite: true }); assert.ok(plan.files.includes('site/site.css')); assert.ok(plan.files.includes('docs/site.css'));
  await f.write('site/site.css', `${await f.read('site/site.css')}\n/* changed again */`);
  await assert.rejects(f.engine.publish(plan.id), /工作区已变化/);
  await f.git('add', 'site/site.css'); await assert.rejects(f.engine.prepare({ includeSite: true }), /暂存区/);
});

test('commit failures restore data and index; failed push retries the same commit', async () => {
  const f = await fixture(), original = await f.read('data/watchlist.json'), realGit = f.engine.git.bind(f.engine);
  let plan = await f.engine.prepare({ uploads: [upload()] });
  f.engine.git = (args, options) => args[0] === 'commit' ? Promise.reject(new Error('test commit failure')) : realGit(args, options);
  await assert.rejects(f.engine.publish(plan.id), /test commit failure/);
  assert.equal(await f.read('data/watchlist.json'), original); assert.equal(await f.git('status', '--porcelain'), '');
  f.engine.git = realGit; plan = await f.engine.prepare({ uploads: [upload()] });
  f.engine.git = (args, options) => args[0] === 'push' ? Promise.reject(new Error('test offline')) : realGit(args, options);
  await assert.rejects(f.engine.publish(plan.id), /重试推送/); const head = await f.git('rev-parse', 'HEAD');
  await assert.rejects(f.engine.prepare(), /上次发布/);
  f.engine.git = realGit; assert.equal((await f.engine.retry()).phase, 'pushed'); assert.equal(await f.git('rev-parse', 'HEAD'), head);
});

test('remote divergence stops before replacing data; lock prevents concurrent publication', async () => {
  const f = await fixture(), original = await f.read('data/watchlist.json'), plan = await f.engine.prepare({ uploads: [upload()] });
  const realGit = f.engine.git.bind(f.engine);
  f.engine.git = (args, options) => args[0] === 'merge-base' ? Promise.reject(new Error('test remote ahead')) : realGit(args, options);
  await assert.rejects(f.engine.publish(plan.id), /远端分支/); assert.equal(await f.read('data/watchlist.json'), original);
  await f.engine.lock(async () => { await assert.rejects(f.engine.publish(plan.id), /另一个发布任务/); });
});

test('merge supports agent arrays and preserves user ratings', async () => {
  const f = await fixture(), first = await f.engine.prepare({ uploads: [upload('recommendations.json', { rating: 2, ratedBy: 'user', reason: '用户评价' })] });
  await f.engine.publish(first.id);
  const plan = await f.engine.prepare({ mode: 'merge', uploads: [{ name: 'recommendations.json', text: JSON.stringify([{ url: 'https://youtu.be/M7lc1UVf-VE', title: '新标题', collectedBy: 'agent', collection: '推荐', reason: '新依据', rating: 5, ratedBy: 'agent', tags: ['AI'] }]) }] });
  await f.engine.publish(plan.id); const item = JSON.parse(await f.read('data/recommendations.json')).items[0];
  assert.equal(item.rating, 2); assert.equal(item.reason, '用户评价'); assert.deepEqual(item.tags, ['AI']);
});

test('HTTP service requires same-origin token and exposes only approved files', async () => {
  const f = await fixture(), { server, url } = await startPublisher({ root: f.root, port: 0, publisher: f.engine });
  try {
    assert.equal((await fetch(`${url}/api/context`)).status, 403);
    assert.equal((await fetch(`${url}/api/session`, { headers: { Origin: 'https://evil.example' } })).status, 403);
    assert.equal((await fetch(`${url}/.git/config`)).status, 404);
    const { token } = await (await fetch(`${url}/api/session`)).json(), headers = { 'X-Publish-Token': token, 'Content-Type': 'application/json' };
    const plan = await (await fetch(`${url}/api/prepare`, { method: 'POST', headers, body: JSON.stringify({ uploads: [upload()] }) })).json();
    assert.equal((await fetch(`${url}${plan.previewUrl}`)).status, 200);
    const { id } = await (await fetch(`${url}/api/publish`, { method: 'POST', headers, body: JSON.stringify({ id: plan.id }) })).json();
    let job;
    for (let i = 0; i < 100; i++) { job = await (await fetch(`${url}/api/jobs/${id}`, { headers })).json(); if (job.status !== 'running') break; await new Promise(resolve => setTimeout(resolve, 100)); }
    assert.equal(job.status, 'complete'); assert.equal(job.result.phase, 'pushed'); assert.equal(typeof job.events[0], 'string');
  } finally { await new Promise(resolve => server.close(resolve)); }
});

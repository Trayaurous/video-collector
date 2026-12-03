import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const script = fileURLToPath(new URL('../tools/videos.mjs', import.meta.url));
const url = 'https://youtu.be/M7lc1UVf-VE';

test('CLI lifecycle: add, protected import, explicit rating update, exports and invalid-write rollback', () => {
  const directory = mkdtempSync(join(tmpdir(), 'video-collector-cli-'));
  const file = join(directory, 'videos.json');
  const invoke = (...args) => spawnSync(process.execPath, [script, ...args, '--file', file], { encoding: 'utf8', windowsHide: true });
  const success = (...args) => { const r = invoke(...args); assert.equal(r.status, 0, r.stderr); return r.stdout; };
  success('init');
  assert.notEqual(invoke('init').status, 0);
  success('add', '--url', url, '--title', '我的收藏', '--reason', '自己的理由', '--rating', '4');
  let doc = JSON.parse(readFileSync(file));
  const id = doc.items[0].id;
  assert.equal('ratingBasis' in doc.items[0], false);
  assert.ok(existsSync(file + '.bak'));
  const incoming = join(directory, 'incoming.json');
  writeFileSync(incoming, JSON.stringify([{ url, title: '替换标题', reason: '不应覆盖', tags: ['摄影'] }]));
  const before = readFileSync(file, 'utf8');
  success('import', incoming, '--dry-run'); assert.equal(readFileSync(file, 'utf8'), before);
  success('import', incoming);
  doc = JSON.parse(readFileSync(file)); assert.equal(doc.items[0].reason, '自己的理由'); assert.deepEqual(doc.items[0].tags, ['摄影']);
  success('update', id, '--rating', '2', '--rating-note', '节奏不适合我');
  const valid = readFileSync(file, 'utf8');
  assert.notEqual(invoke('update', id, '--rating', '6').status, 0); assert.equal(readFileSync(file, 'utf8'), valid);
  assert.notEqual(invoke('add', '--url', url, '--title', 'x', '--typo', 'x').status, 0);
  assert.notEqual(invoke('archive', id).status, 0);
  assert.notEqual(invoke('update', id, '--status', 'watched').status, 0);
  success('validate');
  assert.equal('status' in JSON.parse(success('list', '--json')).items[0], false);
  success('export', '--format', 'markdown', '--out', join(directory, 'list.md'));
  assert.ok(readFileSync(join(directory, 'list.md'), 'utf8').includes('2/5（user'));
  success('export', '--out', join(directory, 'export.json'));
  assert.notEqual(invoke('export', '--out', join(directory, 'export.json')).status, 0);
  assert.notEqual(invoke('export', '--format', 'markdown', '--out', file, '--force').status, 0);
  assert.ok(!existsSync(file + '.lock'));
});

test('A held lock or corrupted destination is never overwritten', () => {
  const directory = mkdtempSync(join(tmpdir(), 'video-collector-lock-'));
  const file = join(directory, 'videos.json');
  const invoke = () => spawnSync(process.execPath, [script, 'add', '--url', url, '--title', 'test', '--file', file], { encoding: 'utf8', windowsHide: true });
  writeFileSync(file + '.lock', 'another writer');
  assert.notEqual(invoke().status, 0);
  assert.equal(readFileSync(file + '.lock', 'utf8'), 'another writer');
  const brokenFile = join(directory, 'broken.json'); writeFileSync(brokenFile, '{bad json');
  const r = spawnSync(process.execPath, [script, 'add', '--url', url, '--title', 'test', '--file', brokenFile], { encoding: 'utf8', windowsHide: true });
  assert.notEqual(r.status, 0); assert.equal(readFileSync(brokenFile, 'utf8'), '{bad json');
  assert.ok(!existsSync(brokenFile + '.lock'));
});

test('CLI maintains two collection files and rejects cross-list writes without modifying data', () => {
  const directory = mkdtempSync(join(tmpdir(), 'video-collector-split-'));
  const watch = join(directory, 'watchlist.json'), recommended = join(directory, 'recommendations.json');
  const call = (file,...args) => spawnSync(process.execPath,[script,...args,'--file',file],{encoding:'utf8',windowsHide:true});
  assert.equal(call(watch,'init').status,0); assert.equal(call(recommended,'init').status,0);
  assert.equal(call(watch,'add','--url',url,'--title','待看').status,0);
  assert.equal(call(recommended,'add','--by','agent','--url',url,'--title','推荐').status,0);
  assert.equal(JSON.parse(readFileSync(recommended)).items[0].collection,'推荐');
  const before = readFileSync(watch,'utf8');
  assert.notEqual(call(watch,'import',recommended).status,0);
  assert.notEqual(call(watch,'update','youtube:M7lc1UVf-VE','--collection','推荐').status,0);
  assert.equal(readFileSync(watch,'utf8'),before);
  assert.equal(call(recommended,'validate','--list','推荐').status,0);
  assert.notEqual(call(recommended,'validate','--list','待看').status,0);
});

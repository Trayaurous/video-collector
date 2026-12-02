// Isolated repositories for tests. No GitHub network or user Git identity is used.
import { mkdtemp, mkdir, copyFile, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { buildSite, SOURCE_FILES } from './build-site.mjs';
import { Publisher } from './publish-core.mjs';
import { emptyDocument, makeItem, serialize } from '../extension/shared/core.mjs';
const exec = promisify(execFile), project = fileURLToPath(new URL('../', import.meta.url));
export async function fixture() {
  const base = await mkdtemp(join(tmpdir(), 'video-publish-test-')), root = join(base, 'project'), remote = join(base, 'remote.git');
  await mkdir(root);
  for (const file of [...SOURCE_FILES, 'publisher/index.html', 'publisher/app.css', 'publisher/app.mjs']) { await mkdir(dirname(join(root, file)), { recursive: true }); await copyFile(join(project, file), join(root, file)); }
  await mkdir(join(root, 'data'));
  await writeFile(join(root, '.gitignore'), '.publisher/\n');
  await writeFile(join(root, 'data/watchlist.json'), serialize(emptyDocument()));
  await writeFile(join(root, 'data/recommendations.json'), serialize(emptyDocument()));
  await buildSite({ root });
  const git = async (...args) => (await exec('git', args, { cwd: root, windowsHide: true, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' } })).stdout.trim();
  await git('init', '-b', 'main'); await git('config', 'user.name', 'Publisher Test'); await git('config', 'user.email', 'publisher@example.invalid'); await git('config', 'core.autocrlf', 'false');
  await git('add', '.'); await git('commit', '-m', 'Fixture'); await git('init', '--bare', remote); await git('remote', 'add', 'origin', remote); await git('push', '-u', 'origin', 'main');
  const engine = new Publisher({ root, allowLocalRemote: true });
  const nativeGit = engine.git.bind(engine);
  engine.git = (args, options = {}) => nativeGit(args, { ...options, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', GIT_TERMINAL_PROMPT: '0' } });
  return { base, root, remote, engine, git, read: path => readFile(join(root, path), 'utf8'), write: async (path, text) => { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), text); } };
}
export function upload(name = 'watchlist.json', extra = {}) {
  const doc = emptyDocument(); doc.items.push(makeItem({ url: 'https://youtu.be/M7lc1UVf-VE', title: '测试视频', collection: name.startsWith('recommendations') ? '推荐' : '待看', ...extra }));
  return { name, text: serialize(doc) };
}

// Optional, dependency-free integration check in an isolated Chromium profile.
// node tools/browser-smoke.mjs "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root = fileURLToPath(new URL('../', import.meta.url));
const executable = process.argv[2];
if (!executable) throw new Error('请传入 Edge / Chromium 可执行文件路径');
if (typeof WebSocket === 'undefined') throw new Error('可选浏览器测试需要 Node.js 22+；日常 CLI 支持 Node.js 20+。');
const profile = await mkdtemp(join(tmpdir(), 'video-collector-browser-'));
const extension = resolve(root, 'extension');
const browser = spawn(executable, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--disable-extensions-except=${extension}`, `--load-extension=${extension}`, 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
let diagnostic = '';
browser.stderr.on('data', chunk => { diagnostic += chunk.toString(); });
browser.on('error', error => console.error(error.message));
const delay = ms => new Promise(r => setTimeout(r, ms));
const sockets = [];
async function connect(url) {
  const ws = new WebSocket(url); sockets.push(ws);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  let sequence = 0; const pending = new Map(); const handlers = [];
  ws.addEventListener('message', event => {
    const m = JSON.parse(event.data); if (m.method) handlers.forEach(h => h(m)); const p = pending.get(m.id);
    if (!p) return; pending.delete(m.id); clearTimeout(p.timer);
    if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result);
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP 超时：${method}`)); }, 12000);
    pending.set(id, { resolve, reject, timer }); ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
  send.onEvent = handler => handlers.push(handler); return send;
}
let browserSend;
try {
  let port;
  for (let i = 0; i < 60; i++) {
    try { port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; } catch { await delay(250); }
  }
  if (!port) throw new Error('浏览器未启动调试端口');
  const endpoint = `http://127.0.0.1:${port}`;
  console.log('已启动独立 Edge，正在连接调试端口。');
  let version;
  for (let i = 0; i < 30; i++) {
    try { version = await (await fetch(`${endpoint}/json/version`)).json(); break; } catch { await delay(200); }
  }
  if (!version) throw new Error(`无法连接 Edge 调试端口。${diagnostic.slice(-2000)}`);
  browserSend = await connect(version.webSocketDebuggerUrl);
  let worker;
  for (let i = 0; i < 40; i++) {
    const targets = await (await fetch(`${endpoint}/json/list`)).json();
    worker = targets.find(t => t.type === 'service_worker' && t.url.endsWith('/background.mjs'));
    if (worker) break; await delay(250);
  }
  if (!worker) throw new Error('浏览器未加载扩展（可能不支持命令行加载），请按 README 手动验证。');
  console.log('扩展后台已加载，正在验证收集箱。');
  const origin = new URL(worker.url).origin;
  // URL.origin is null for chrome-extension in Node, so derive from authority.
  const extensionOrigin = origin === 'null' ? worker.url.slice(0, worker.url.lastIndexOf('/')) : origin;
  const target = await (await fetch(`${endpoint}/json/new?${encodeURIComponent(`${extensionOrigin}/app.html`)}`, { method: 'PUT' })).json();
  const send = await connect(target.webSocketDebuggerUrl);
  await send('Runtime.enable'); await send('Page.enable');
  async function evaluate(expression) {
    const r = await send('Runtime.evaluate', { expression: `(async () => (${expression}))()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  for (let i = 0; i < 40; i++) { if (await evaluate(`document.body.dataset.ready === 'true'`)) break; await delay(100); }
  assert.equal(await evaluate(`document.body.dataset.ready`), 'true');
  // Tag picker selects canonical labels, supports keyboard entry and preserves custom tags.
  await evaluate(`document.getElementById('tags-toggle').click()`);
  assert.equal(await evaluate(`document.getElementById('tags-panel').hidden`),false);
  assert.equal(await evaluate(`document.getElementById('tag-search-field').hidden`),false);
  assert.equal(await evaluate(`(()=>{const a=document.getElementById('tags-toggle').getBoundingClientRect(),b=document.getElementById('tag-search').getBoundingClientRect();return Math.abs(a.top-b.top)<2&&b.left>a.right})()`),true);
  assert.equal(await evaluate(`getComputedStyle(document.getElementById('tag-options')).scrollbarWidth`),'none');
  const scrollArea = await evaluate(`(()=>{const r=document.getElementById('tag-options').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:scrollArea.x,y:scrollArea.y,deltaY:160,deltaX:0});await delay(150);
  assert.ok(await evaluate(`document.getElementById('tag-options').scrollTop`)>0,'隐藏滚动条后滚轮仍有效');

  await evaluate(`(()=>{const input=document.getElementById('tag-search');input.value='AI编程';input.dispatchEvent(new Event('input'));})()`);
  assert.equal(await evaluate(`document.querySelector('#tag-options button').textContent`),'编程');
  await evaluate(`document.querySelector('#tag-options button').click()`);
  await evaluate(`document.querySelector('#tag-options button').click()`);
  assert.equal(await evaluate(`document.getElementById('tags').value`),'');
  await evaluate(`document.querySelector('#tag-options button').click()`);
  await evaluate(`(()=>{const input=document.getElementById('tag-search');input.value='自定义主题';input.dispatchEvent(new Event('input'));input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));})()`);
  assert.equal(await evaluate(`document.getElementById('tags').value`),'编程, 自定义主题');
  assert.equal(await evaluate(`(()=>{const heading=document.querySelector('.tag-heading').getBoundingClientRect(),selected=document.getElementById('selected-tags').getBoundingClientRect(),panel=document.getElementById('tags-panel').getBoundingClientRect();return selected.top>=heading.bottom&&panel.top>selected.bottom})()`),true);
  assert.equal((await evaluate(`(await chrome.runtime.sendMessage({type:'get'})).doc`)).items.length,0,'标签搜索回车不能提交视频');
  await evaluate(`document.getElementById('tag-search').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
  assert.equal(await evaluate(`document.getElementById('tags-panel').hidden`),true);
  assert.equal(await evaluate(`document.getElementById('tag-search-field').hidden`),true);
  await evaluate(`(() => {
    document.getElementById('url').value='https://youtu.be/M7lc1UVf-VE?t=90';
    document.getElementById('title').value='集成测试 中文标题 <script>';
    document.getElementById('reason').value='验证实际扩展表单、存储与导出';
    document.getElementById('rating').value='4';
    document.getElementById('rating').dispatchEvent(new Event('input'));
    document.getElementById('video-form').requestSubmit();
  })()`);
  for (let i = 0; i < 40; i++) { if (await evaluate(`document.getElementById('notice').textContent.includes('已保存')`)) break; await delay(100); }
  assert.match(await evaluate(`document.getElementById('notice').textContent`), /已保存/);
  let doc = await evaluate(`(await chrome.runtime.sendMessage({type:'get'})).doc`);
  assert.equal(doc.items.length, 1); assert.equal(doc.items[0].rating, 4); assert.equal('ratingBasis' in doc.items[0], false);
  assert.equal(doc.items[0].url, 'https://www.youtube.com/watch?v=M7lc1UVf-VE&t=90s');
  assert.deepEqual(doc.items[0].tags,['编程','自定义主题']);
  assert.equal(await evaluate(`document.querySelectorAll('#list script').length`), 0);
  await evaluate(`(() => { document.getElementById('rating').value='2'; document.querySelector('[name=collection][value=推荐]').checked=true; document.getElementById('video-form').requestSubmit(); })()`);
  for (let i = 0; i < 40; i++) {
    doc = await evaluate(`(await chrome.runtime.sendMessage({type:'get'})).doc`);
    if (doc.items[0].rating === 2) break; await delay(100);
  }
  assert.equal('ratingBasis' in doc.items[0], false);
  assert.equal(doc.items[0].collection, '推荐');
  const imported = await evaluate(`await chrome.runtime.sendMessage({type:'import',value:[{url:'https://youtu.be/M7lc1UVf-VE',title:'不应覆盖',reason:'不应覆盖',rating:5}]})`);
  assert.equal(imported.doc.items[0].rating, 2); assert.equal(imported.doc.items[0].reason, '验证实际扩展表单、存储与导出');
  const out = resolve(root, 'test-results'); await mkdir(out, { recursive: true });
  const downloads = await mkdtemp(join(out, 'split-downloads-'));
  await browserSend('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  async function download(id, filename) {
    await evaluate(`document.getElementById('${id}').click()`);
    for(let i=0;i<50;i++){try{return JSON.parse(await readFile(join(downloads,filename),'utf8'));}catch{await delay(100);}}
    throw new Error(`导出未完成：${filename}`);
  }
  const recommended = await download('export', 'recommendations.json');
  assert.equal(recommended.items.length,1);assert.equal(recommended.items[0].rating,2);assert.deepEqual(recommended.items[0].tags,["编程","自定义主题"]);
  assert.ok(recommended.items.every(v=>v.collection==='推荐'));
  // Export selection is independent of unsaved editor values.
  await evaluate(`document.querySelector('[name=collection][value=待看]').checked=true`);
  const emptyWatch = await download('export','watchlist.json');assert.equal(emptyWatch.items.length,0);
  await send('Page.navigate', {url:`${extensionOrigin}/library.html`});await delay(400);
  assert.equal(await evaluate(`document.querySelector('form, #save, #metadata')`),null);
  await evaluate(`(()=>{const radio=document.querySelector('[name=collection][value=推荐]');radio.checked=true;radio.dispatchEvent(new Event('change'));})()`);
  await evaluate(`document.querySelector('[data-action=delete]').click()`); await delay(200);
  assert.equal((await evaluate(`(await chrome.runtime.sendMessage({type:'get'})).doc`)).items.length,0);
  await evaluate(`document.getElementById('undo').click()`);await delay(200);
  assert.equal((await evaluate(`(await chrome.runtime.sendMessage({type:'get'})).doc`)).items.length,1);
  // Exercise v2 storage migration in the isolated test profile.
  const realData = JSON.parse(await readFile(join(root,'json/videos-2026-12-02T01-46-36-894Z.json'),'utf8'));
  const legacyData = {...realData,schemaVersion:2,items:realData.items.map(v=>({...v,ratingBasis:v.rating===null?null:'expected'}))};
  await evaluate(`await chrome.storage.local.set({document:${JSON.stringify(legacyData)}})`);
  const upgraded = await evaluate(`await chrome.runtime.sendMessage({type:'get'})`);
  assert.equal(upgraded.doc.schemaVersion,4);
  assert.ok(upgraded.doc.items.every(v=>!('ratingBasis' in v)));
  assert.equal(await evaluate(`(await chrome.storage.local.get('preMigrationV4Document')).preMigrationV4Document.schemaVersion`),2);
  await evaluate(`await chrome.storage.local.set({document:${JSON.stringify({schemaVersion:4,updatedAt:'2026-12-02T00:00:00Z',items:[]})}})`);
  // Re-import current data after checking that local migration retains all records.
  const migrated = await evaluate(`await chrome.runtime.sendMessage({type:'import',value:${JSON.stringify(realData)}})`);
  assert.equal(migrated.doc.schemaVersion, 4); assert.equal(migrated.doc.items.length, 6);
  await evaluate(`(()=>{const radio=document.querySelector('[name=collection][value=待看]');radio.checked=true;radio.dispatchEvent(new Event('change'));})()`);
  // Library exports ignore the currently visible collection and search query.
  const libraryDownloads = await mkdtemp(join(out,'library-downloads-'));
  await browserSend('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:libraryDownloads});
  await evaluate(`document.getElementById('export-watchlist').click()`);await delay(500);
  await evaluate(`document.getElementById('export-recommendations').click()`);await delay(500);
  assert.equal(JSON.parse(await readFile(join(libraryDownloads,'watchlist.json'),'utf8')).items.length,6);
  assert.equal(JSON.parse(await readFile(join(libraryDownloads,'recommendations.json'),'utf8')).items.length,0);
  await evaluate(`document.querySelector('#list .card-actions button').click()`);await delay(200);
  const moved = (await evaluate(`(await chrome.runtime.sendMessage({type:'get'})).doc`)).items;
  assert.equal(moved.filter(v=>v.collection==='推荐').length,1);assert.equal(moved.length,6);

  await send('Emulation.setDeviceMetricsOverride', { width: 1150, height: 1250, deviceScaleFactor: 1, mobile: false });
  const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  await writeFile(join(out, 'extension-library.png'), Buffer.from(screenshot.data, 'base64'));
  await send('Page.navigate', { url: `${extensionOrigin}/app.html` }); await delay(300);
  await send('Emulation.setDeviceMetricsOverride', { width: 388, height: 600, deviceScaleFactor: 1, mobile: false });
  assert.equal(await evaluate(`document.body.classList.contains('full')`), false);
  const popup = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  await writeFile(join(out, 'extension-popup.png'), Buffer.from(popup.data, 'base64'));
  await evaluate(`document.getElementById('tags-toggle').click()`);
  await writeFile(join(out,'extension-tag-picker.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})).data,'base64'));
  assert.equal(await evaluate(`(()=>{const r=document.getElementById('tags-panel').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight})()`),true);
  await evaluate(`document.getElementById('tags-toggle').click()`);
  assert.equal(await evaluate(`document.getElementById('metadata').open`), false);
  assert.equal(await evaluate(`document.getElementById('library')`), null);
  assert.equal(await evaluate(`document.getElementById('import')`), null);
  assert.equal(await evaluate(`document.getElementById('rating').type`), 'range');
  assert.equal(await evaluate(`document.querySelector('[name=ratingBasis]')`), null);
  assert.equal(await evaluate(`document.querySelector('label[for=rating]').textContent`), '评价');
  assert.equal(await evaluate(`document.querySelector('.field-heading .collection-switch') !== null`), true);

  await (await import('./site-browser-checks.mjs')).runSiteChecks({send,evaluate,delay,out,root});
  console.log('浏览器集成检查通过：真实 Edge 扩展加载、中文表单保存、评分更新、合并保护、实际 JSON 下载、收集箱和弹窗布局。');
  console.log(`隔离配置目录（不包含个人浏览器数据）：${profile}`);
  console.log(`截图：${out}`);
} catch (error) {
  console.error(diagnostic.slice(-1500));
  throw error;
} finally {
  if (browserSend) await browserSend('Browser.close').catch(() => {});
  for (const ws of sockets) ws.close();
  browser.kill();
}

// Optional browser check: node tools/publisher-browser-smoke.mjs EDGE_EXECUTABLE
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { fixture, upload } from './publish-fixture.mjs';
import { startPublisher } from './publisher.mjs';
const executable = process.argv[2];
if (!executable) throw new Error('Provide Edge executable');
const f = await fixture();
f.engine.fetchImpl = async () => new Response(JSON.stringify({id:(await f.engine.readState()).releaseId}));
const {server,url} = await startPublisher({root:f.root,port:0,publisher:f.engine});
const profile = await mkdtemp(join(tmpdir(),'video-publisher-browser-'));
const browser = spawn(executable,['--headless=new','--no-first-run','--no-default-browser-check','--disable-gpu','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
const out = fileURLToPath(new URL('../test-results/',import.meta.url));
await mkdir(out,{recursive:true});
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
  for(let i=0;i<60;i++){try{port=(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];break;}catch{await delay(250);}}
  if(!port)throw new Error('Browser startup failed');
  const endpoint=`http://127.0.0.1:${port}`, version=await(await fetch(`${endpoint}/json/version`)).json();
  browserSend=await connect(version.webSocketDebuggerUrl);
  const target=await(await fetch(`${endpoint}/json/new?${encodeURIComponent(url)}`,{method:'PUT'})).json(),send=await connect(target.webSocketDebuggerUrl);
  await send('Runtime.enable');await send('Page.enable');
  const errors=[];send.onEvent(event=>{if(event.method==='Runtime.exceptionThrown')errors.push(event.params.exceptionDetails);});
  async function evaluate(expression){const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;}
  async function until(expression){for(let i=0;i<200;i++){if(await evaluate(expression))return;await delay(100);}throw new Error(`Timeout: ${expression}`);}
  await until(`document.body.dataset.ready==='true'`);
  await send('Emulation.setDeviceMetricsOverride',{width:1280,height:960,deviceScaleFactor:1,mobile:false});
  const incoming=upload();await f.write('incoming/watchlist (3).json',incoming.text);
  const dom=await send('DOM.getDocument'),input=await send('DOM.querySelector',{nodeId:dom.root.nodeId,selector:'#files'});
  await send('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[join(f.root,'incoming/watchlist (3).json')]});
  await until(`!document.getElementById('publish').disabled`);
  assert.equal(await evaluate(`document.querySelector('.filename').value`),'watchlist.json');
  assert.match(await evaluate(`document.getElementById('summary').textContent`),/新增 1/);
  assert.equal(JSON.parse(await f.read('data/watchlist.json')).items.length,0);
  await writeFile(join(out,'publisher-ready.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})).data,'base64'));
  await evaluate(`(()=>{const input=document.querySelector('.filename');input.value='unknown.json';input.dispatchEvent(new Event('input'));})()`);
  await until(`!document.getElementById('plan-error').hidden`);
  assert.equal(await evaluate(`document.getElementById('publish').disabled`),true);
  await evaluate(`(()=>{const input=document.querySelector('.filename');input.value='watchlist.json';input.dispatchEvent(new Event('input'));})()`);
  await until(`!document.getElementById('publish').disabled`);
  const preview=await evaluate(`document.getElementById('preview-link').href`);
  const previewTarget=await(await fetch(`${endpoint}/json/new?${encodeURIComponent(preview)}`,{method:'PUT'})).json();
  const previewSend=await connect(previewTarget.webSocketDebuggerUrl);await delay(700);
  const previewResult=await previewSend('Runtime.evaluate',{expression:`document.title`,returnByValue:true});assert.match(previewResult.result.value,/VIDEO LIBRARY/);
  await evaluate(`document.getElementById('publish').click()`);
  await until(`document.getElementById('result-message').textContent==='新版本已上线'`);
  assert.equal(JSON.parse(await f.read('data/watchlist.json')).items.length,1);
  assert.equal(await f.git('rev-parse','HEAD'),await f.git('rev-parse','origin/main'));
  await writeFile(join(out,'publisher-complete.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})).data,'base64'));
  assert.equal(errors.length,0);console.log('发布页浏览器检查通过：文件选择、自动改名、手动修正、统计、只读预览、确认后构建提交与本地远端推送、上线标记。');
} finally {
  if(browserSend)await browserSend('Browser.close').catch(()=>{});for(const ws of sockets)ws.close();browser.kill();await new Promise(resolve=>server.close(resolve));
}

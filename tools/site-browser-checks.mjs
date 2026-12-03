import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function runSiteChecks({ send, evaluate, delay, out, root }) {
  const original = JSON.parse(await readFile(join(root, 'data/watchlist.json'), 'utf8'));
  let fixture = null;
  const errors = [];
  send.onEvent(event => {
    if (event.method === 'Runtime.exceptionThrown') errors.push(event.params.exceptionDetails.text);
    if (event.method === 'Fetch.requestPaused') {
      const params = event.params;
      if (params.request.url.startsWith('https://cover.invalid/')) send('Fetch.failRequest', {requestId: params.requestId, errorReason: 'Failed'}).catch(() => {});
      else if (!fixture) send('Fetch.continueRequest', { requestId: params.requestId }).catch(() => {});
      else send('Fetch.fulfillRequest', {
        requestId: params.requestId, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
        body: Buffer.from(JSON.stringify({...fixture,items:fixture.items.filter(v=>v.collection===(params.request.url.includes('recommendations.json')?'推荐':'待看'))})).toString('base64')
      }).catch(() => {});
    }
  });
  async function ready() {
    for (let i = 0; i < 60; i++) {
      try { if (await evaluate(`document.body.dataset.ready === 'true'`)) return; } catch { /* navigation */ }
      await delay(100);
    }
    throw new Error('展示页没有完成加载');
  }
  async function navigate() { await send('Page.navigate', { url: 'http://127.0.0.1:4173/' }); await delay(150); await ready(); }
  async function screenshot(name) {
    const result = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(out, name), Buffer.from(result.data, 'base64'));
  }
  const phase = () => evaluate(`Number(document.getElementById('rail').dataset.phase)`);
  const move = (x,y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  async function hoverCenter() {
    const rect = await evaluate(`(()=>{
      const cards=[...document.querySelectorAll('.video-card')].map(el=>({el,r:el.getBoundingClientRect()}));
      const c=cards.sort((a,b)=>Math.abs(a.r.x+a.r.width/2-innerWidth/2)-Math.abs(b.r.x+b.r.width/2-innerWidth/2))[0];
      return {x:c.r.x+c.r.width/2,y:c.r.y+60,id:c.el.dataset.id};
    })()`);
    await move(rect.x,rect.y); await delay(100); return rect;
  }
  const visibleCount = () => evaluate(`[...document.querySelectorAll('.video-card')].filter(el=>{const r=el.getBoundingClientRect();return r.right>0&&r.left<innerWidth}).length`);

  assert.equal(await evaluate(`document.getElementById('page-toggle')`), null);
  assert.equal(await evaluate(`chrome.runtime.getManifest().content_scripts`), undefined);
  assert.equal(await evaluate(`chrome.runtime.getManifest().host_permissions`), undefined);

  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await navigate(); await send('Page.bringToFront'); await move(700,160);
  async function clickBrand() {
    const point = await evaluate(`(()=>{const r=document.getElementById('fullscreen-toggle').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
    await delay(300);
  }
  await clickBrand();
  assert.equal(await evaluate(`!!document.fullscreenElement`),true,'点击标题进入真实全屏');
  assert.equal(await evaluate(`document.getElementById('fullscreen-toggle').getAttribute('aria-pressed')`),'true');
  await clickBrand();
  assert.equal(await evaluate(`!!document.fullscreenElement`),false,'再次点击标题退出全屏');
  await clickBrand();
  await evaluate(`document.exitFullscreen()`);await delay(200);
  assert.equal(await evaluate(`document.getElementById('fullscreen-toggle').getAttribute('aria-pressed')`),'false','浏览器退出全屏后控件同步');
  assert.equal(await evaluate(`document.querySelector('input[type=search]')`), null);
  assert.equal(await evaluate(`document.body.innerText.includes('个人视频清单')`), false);
  assert.equal(await evaluate(`document.getElementById('filters-panel').hidden`), true);
  assert.equal(await evaluate(`document.getElementById('collection-panel').hidden`), true);
  assert.equal(await evaluate(`document.getElementById('collection-toggle').textContent.trim()`), '');
  assert.equal(await evaluate(`document.querySelector('.card-link').target`), '_blank');
  assert.equal(await evaluate(`document.querySelectorAll('.video-card').length`), 9);
  assert.ok(await visibleCount() <= 6);
  const start = await phase(); await delay(1800); assert.ok(await phase() > start + .02, '无人操作时列表缓慢滚动');

  assert.equal(await evaluate(`document.querySelector('#position, #motion-toggle, #meta-rating, .card-title')`), null);
  assert.equal(await evaluate(`document.getElementById('collection-toggle').getBoundingClientRect().right < document.getElementById('filters-toggle').getBoundingClientRect().left`), true);
  assert.equal(await evaluate(`document.getElementById('preview')`),null);
  const hovered = await hoverCenter();
  assert.equal(await evaluate(`document.body.dataset.hoveredId`), hovered.id);
  assert.equal(await evaluate(`document.body.dataset.backgroundId`), hovered.id);
  const frozen = await phase(); await delay(600); assert.ok(Math.abs(await phase() - frozen) < .002, '悬停必须暂停滚动');
  assert.equal(await evaluate(`document.getElementById('hover-meta').classList.contains('shown')`), true);
  assert.equal(await evaluate(`document.getElementById('hover-reason').hidden`), true, '待看不显示推荐理由');
  assert.ok(await evaluate(`document.getElementById('hover-tags').children.length > 0`));
  assert.ok(await evaluate(`document.getElementById('meta-platform').textContent.length > 0`));
  assert.equal(await evaluate(`document.getElementById('hover-title').textContent`), original.items.find(v=>v.id===hovered.id).title);
  assert.equal(await evaluate(`document.getElementById('hover-tags').parentElement.id`), 'hover-meta');
  assert.equal(await evaluate(`getComputedStyle(document.getElementById('meta-author')).fontSize === getComputedStyle(document.querySelector('#hover-tags span')).fontSize`), true);
  assert.equal(await evaluate(`parseFloat(getComputedStyle(document.querySelector('.card-link .visual')).borderRadius)>=16`), true);
  await delay(600);
  assert.equal(await evaluate(`(()=>{const title=document.getElementById('hover-title').getBoundingClientRect();const card=document.querySelector('.video-card.focused').getBoundingClientRect();return card.top-title.bottom>=0&&card.top-title.bottom<=18})()`),true);
  await screenshot('site-carousel-hover.png');
  assert.ok(await evaluate(`[...document.querySelectorAll('.video-card')].every(n=>n.style.transform.includes('rotateY('))`),'卡片沿远处弯曲');
  const next = await evaluate(`(()=>{const r=[...document.querySelectorAll('.video-card')].find(n=>n.dataset.id!==document.body.dataset.hoveredId && n.getBoundingClientRect().x>innerWidth*.2 && n.getBoundingClientRect().right<innerWidth*.85);const b=r.getBoundingClientRect();return {id:r.dataset.id,x:b.x+b.width/2,y:b.y+50};})()`);
  await move(next.x,next.y);await delay(700);


  await move(25,hovered.y); const beforeLeft = await phase(); await delay(850);
  assert.ok(await phase() < beforeLeft - .3, '左边缘悬停向左浏览');
  await move(1415,hovered.y); const beforeRight = await phase(); await delay(1000);
  assert.ok(await phase() > beforeRight + .3, '右边缘悬停向右浏览');
  await move(700,160); await delay(650);
  await evaluate(`(()=>{for(let i=0;i<30;i++)document.getElementById('viewport').dispatchEvent(new WheelEvent('wheel',{deltaX:600,cancelable:true}));})()`);
  assert.ok(await phase() > 10, '循环可跨过多个周期');
  assert.equal(await evaluate(`document.querySelectorAll('.video-card').length`),9,'循环不积累 DOM');
  assert.ok(await visibleCount() <= 6);
  await evaluate(`document.getElementById('filters-toggle').click()`);
  assert.equal(await evaluate(`document.getElementById('filters-panel').hidden`),false);
  const menuPhase=await phase();await delay(300);assert.ok(Math.abs(await phase()-menuPhase)<.002,'展开菜单暂停运动');
  await evaluate(`(()=>{document.getElementById('sort').value='rating';document.getElementById('sort').dispatchEvent(new Event('change'));})()`);
  await evaluate(`[...document.querySelectorAll('#tags button')].find(b=>b.textContent==='编程').click()`);
  const programmingCount=original.items.filter(v=>v.tags.includes('编程')).length;
  assert.equal(await evaluate(`document.body.dataset.count`),String(programmingCount));
  assert.equal(await evaluate(`new Set([...document.querySelectorAll('.video-card')].map(c=>c.dataset.id)).size`),Math.min(9,programmingCount));
  assert.equal(await evaluate(`document.querySelectorAll('.video-card').length`),programmingCount>1?9:programmingCount,'小清单也重复铺满循环');
  const logicalOrder=()=>evaluate(`[...document.querySelectorAll('.video-card')].filter(n=>Number(n.dataset.logical)>=0).sort((a,b)=>Number(a.dataset.logical)-Number(b.dataset.logical)).map(n=>n.dataset.id)`);
  const beforeShuffle=await logicalOrder();
  await evaluate(`document.getElementById('shuffle').click()`);
  assert.equal(await evaluate(`document.getElementById('filters-panel').hidden`),true);
  assert.equal(await evaluate(`document.body.dataset.shuffling`),'true');
  assert.equal(await evaluate(`document.getElementById('viewport').inert`),true);
  await delay(230);await screenshot('site-shuffle-collapse.png');
  await delay(850);
  assert.equal(await evaluate(`document.body.dataset.shuffling`),'false');
  assert.equal(await evaluate(`document.getElementById('viewport').inert`),false);
  assert.equal(await evaluate(`document.getElementById('sort').value`),'random');
  assert.notDeepEqual(await logicalOrder(),beforeShuffle);
  assert.equal(await evaluate(`document.body.dataset.count`),String(programmingCount));
  await screenshot('site-shuffle-expanded.png');
  await evaluate(`document.getElementById('filters-toggle').click()`);
  const stableOrder=await logicalOrder();await delay(300);assert.deepEqual(await logicalOrder(),stableOrder);
  await evaluate(`document.getElementById('filters-toggle').click()`);
  await evaluate(`document.getElementById('collection-toggle').click()`);
  assert.equal(await evaluate(`document.getElementById('collection-panel').hidden`),false);
  assert.equal(await evaluate(`document.getElementById('collection-panel').getBoundingClientRect().right < document.getElementById('collection-toggle').getBoundingClientRect().left`),true);
  await evaluate(`document.querySelector('[data-collection="推荐"]').click()`);
  assert.equal(await evaluate(`document.body.dataset.count`),'0');
  assert.equal(await evaluate(`document.getElementById('empty').hidden`),false);
  assert.equal(await evaluate(`document.querySelectorAll('#empty-art svg').length`),1);
  assert.equal(await evaluate(`document.querySelectorAll('#empty-art svg text').length`),0);
  await screenshot('site-empty.png');

  // Fixtures exist only in this isolated browser response; production JSON stays intact.
  await send('Fetch.enable', { patterns: [{ urlPattern: '*data/*.json*' }, { urlPattern: 'https://cover.invalid/*' }] });
  fixture={...original,items:original.items.map(v=>({...v,collection:'推荐',cover:null}))};
  await navigate();await evaluate(`document.getElementById('collection-toggle').click()`);await evaluate(`document.querySelector('[data-collection="推荐"]').click()`);
  const recommendation = await hoverCenter();
  assert.equal(await evaluate(`document.getElementById('hover-reason').hidden`),false);
  assert.equal(await evaluate(`document.getElementById('hover-reason').textContent`),fixture.items.find(v=>v.id===recommendation.id).reason);
  assert.equal(await evaluate(`document.querySelectorAll('.visual svg text').length`),0);
  assert.equal(await evaluate(`document.querySelectorAll('.visual img').length`),0);
  const identities=await evaluate(`[...new Map([...document.querySelectorAll('.video-card')].map(n=>[n.dataset.id,n.querySelector('.visual').dataset.visual])).values()]`);
  assert.equal(new Set(identities).size,Math.min(9,original.items.length));
  await screenshot('site-recommended-fallback.png');

  fixture={...original,items:original.items.map((v,i)=>({...v,cover:`https://cover.invalid/${i}.png`}))};
  await navigate();
  for(let i=0;i<30;i++){if(await evaluate(`document.querySelectorAll('.visual img').length===0`))break;await delay(100);}
  assert.equal(await evaluate(`document.querySelectorAll('.visual img').length`),0,'封面网络失败必须移除图片并显示图形');
  assert.equal(await evaluate(`document.querySelectorAll('.video-card .visual svg').length`),9);

  fixture={...original,items:[{...original.items[0],cover:null}]};await navigate();
  assert.equal(await evaluate(`document.getElementById('shuffle').disabled`),true);
  assert.equal(await evaluate(`document.querySelectorAll('.video-card').length`),1);
  assert.equal(await evaluate(`document.getElementById('edge-left').hidden`),true);
  fixture={...original,items:[]};await navigate();
  assert.equal(await evaluate(`document.getElementById('shuffle').disabled`),true);
  assert.equal(await evaluate(`document.querySelectorAll('.card-link').length`),0);
  assert.equal(await evaluate(`document.body.dataset.backgroundId`),'empty');

  fixture=null;await send('Fetch.disable');
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await navigate();
  assert.equal(await evaluate(`document.body.dataset.paused`),'true');

  const reduced=await phase();await delay(800);assert.equal(await phase(),reduced);
  await evaluate(`(()=>{document.getElementById('filters-toggle').click();document.getElementById('shuffle').click();})()`);
  assert.equal(await evaluate(`document.body.dataset.shuffling`),'false');
  assert.equal(await evaluate(`document.getElementById('sort').value`),'random');
  assert.equal(await evaluate(`document.getElementById('viewport').inert`),false);
  await evaluate(`document.getElementById('viewport').focus()`);
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
  assert.equal(await phase(),1,'减少动画模式下方向键直接切换');
  await send('Emulation.setEmulatedMedia',{features:[]});await navigate();
  assert.equal(await evaluate(`document.getElementById('sort').value`),'newest','刷新恢复默认排序');
  await evaluate(`(()=>{document.getElementById('filters-toggle').click();document.getElementById('shuffle').click();})()`);
  await delay(120);
  await send('Emulation.setDeviceMetricsOverride',{width:1360,height:900,deviceScaleFactor:1,mobile:false});
  await delay(150);
  assert.equal(await evaluate(`document.body.dataset.shuffling`),'false','调整窗口可安全结束动画');
  assert.equal(await evaluate(`document.getElementById('viewport').inert`),false);
  await navigate();
  for(const [width,height] of [[1280,720],[1920,1080],[2560,1440]]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await delay(100);
    assert.ok(await visibleCount()<=6);
    await hoverCenter();await delay(600);
    await move(width/2,140);
    assert.equal(await evaluate(`document.getElementById('hover-meta').getBoundingClientRect().bottom <= innerHeight - 16`),true);
    assert.equal(await evaluate(`document.querySelector('.masthead').getBoundingClientRect().bottom < document.getElementById('deck').getBoundingClientRect().top`),true);
  }
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await move(700,160);await delay(700);
  await screenshot('site-desktop.png');
  assert.deepEqual(errors,[],'浏览器不应出现未捕获错误');
  console.log('浏览器展示页检查通过：循环、少量视频重复、双向边缘滚动、悬停信息与背景、折叠菜单、图形回退、空清单、桌面尺寸和减少动画。');
}

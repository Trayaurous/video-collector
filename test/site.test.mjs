import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSite } from '../tools/build-site.mjs';
import { makeItem, migrateDocument } from '../extension/shared/core.mjs';
import { selectVideos, carouselSlots, carouselMetrics, wrapIndex, shuffledOrder, carouselPose } from '../site/model.mjs';
import { assignVisuals, MOTIFS, PALETTES } from '../site/art.mjs';
const source = JSON.parse(readFileSync(new URL('../json/watchlist.json',import.meta.url),'utf8'));
const data = migrateDocument(source);

test('Building preserves both current collections without depending on a fixed video count',async()=>{
  const outputDir=await mkdtemp(join(tmpdir(),'video-library-build-'));
  await buildSite({outputDir});
  for(const name of ['watchlist.json','recommendations.json']) {
    const current=migrateDocument(JSON.parse(readFileSync(new URL(`../data/${name}`,import.meta.url),'utf8')));
    const built=JSON.parse(await readFile(join(outputDir,'data',name),'utf8'));
    assert.deepEqual(built,current);
  }
});
test('Display filters and score sort operate on the historical sample without mutating it',()=>{
  const before=JSON.stringify(data);
  assert.equal(selectVideos(data.items).length,13);
  assert.equal(selectVideos(data.items,{collection:'推荐'}).length,0);
  assert.equal(selectVideos(data.items,{tag:'摄影'}).length,4);
  assert.equal(selectVideos(data.items,{platform:'youtube'}).length,0);
  assert.deepEqual(selectVideos(data.items,{sort:'rating'}).map(v=>v.rating),[5,5,5,5,4,4,4,4,4,4,4,4,4]);
  assert.equal(JSON.stringify(data),before);
});
test('All records display and missing scores sort after low scores',()=>{
  const a=makeItem({url:'https://youtu.be/M7lc1UVf-VE',title:'未评分'});
  const b={...data.items[0],rating:1};
  assert.equal(selectVideos([a,b],{sort:'rating'})[0].rating,1);
  assert.equal(selectVideos([a,b]).length,2);
});
test('Fallback combinations never collide for 19 videos, even when hashes collide',()=>{
  const fixtures=Array.from({length:48},(_,i)=>({id:`fixture-${i}`}));
  for(let length=1;length<=48;length++) {
    const map=assignVisuals(fixtures.slice(0,length));
    assert.equal(new Set([...map.values()].map(v=>v.key)).size,length);
  }
  const map=assignVisuals(fixtures.slice(0,19));
  assert.deepEqual([...map], [...assignVisuals(fixtures.slice(0,19).reverse())]);
  assert.ok(MOTIFS>=6); assert.ok(PALETTES.length>=4);
  assert.deepEqual([...assignVisuals([...data.items,...data.items])], [...assignVisuals(data.items)]);
});
test('Carousel slots wrap continuously in both directions and repeat small collections',()=>{
  for(const length of [2,3,4,6,19]) for(const phase of [-1234.9,-1.1,0,1.9,1434.5]) {
    const slots=carouselSlots(phase,length);assert.equal(slots.length,9);
    slots.forEach((s,i)=>{assert.ok(s.index>=0&&s.index<length);if(i)assert.equal(s.index,wrapIndex(slots[i-1].index+1,length));});
  }
  assert.equal(new Set(carouselSlots(0,2).map(s=>s.index)).size,2);
  assert.deepEqual(carouselSlots(0,0),[]);assert.equal(carouselSlots(100,1).length,1);
});
test('Desktop carousel never displays over six cards and keeps spacing across a full cycle',()=>{
  for(const width of [1024,1280,1440,1920,2560,3840]) {
    const {step,cardWidth}=carouselMetrics(width);assert.ok(step>cardWidth);
    for(let phase=0;phase<2;phase+=.01){
      const visible=carouselSlots(phase,6).filter(s=>{const x=width/2-cardWidth/2+(s.logical-phase)*step;return x<width&&x+cardWidth>0;});
      assert.ok(visible.length<=6,`${width}, ${phase}: ${visible.length}`);assert.ok(visible.length>=5);
    }
  }
});
test('Extension has no site injection or persistent host permissions',()=>{
  const manifest=JSON.parse(readFileSync(new URL('../extension/manifest.json',import.meta.url),'utf8'));
  assert.equal(manifest.content_scripts,undefined);assert.equal(manifest.host_permissions,undefined);assert.equal(manifest.web_accessible_resources,undefined);
  assert.ok(manifest.permissions.includes('activeTab'));
});

test('Shuffle preserves membership, changes visible order, and keeps filtering stable without mutating data',()=>{
  const ids=data.items.map(v=>v.id), original=JSON.stringify(data), visible=ids.slice(0,2);
  const order=shuffledOrder(ids,visible,()=>.99999);
  assert.deepEqual(new Set(order),new Set(ids));
  assert.notDeepEqual(order.filter(id=>visible.includes(id)),visible);
  const all=selectVideos(data.items,{sort:'random',randomOrder:order});
  const filtered=selectVideos(data.items,{sort:'random',randomOrder:order,tag:'摄影'});
  assert.deepEqual(filtered,all.filter(v=>v.tags.includes('摄影')));
  assert.equal(JSON.stringify(data),original);
  assert.deepEqual(shuffledOrder([]),[]);assert.deepEqual(shuffledOrder(['a']),['a']);
});

test('Curved rail stays front-facing at center with symmetric distant ends',()=>{
  const center=carouselPose(0,300),left=carouselPose(-2,300),right=carouselPose(2,300);
  assert.equal(Math.abs(center.angle),0);assert.equal(Math.abs(center.depth),0);
  assert.equal(left.depth,right.depth);assert.ok(right.depth<0);
  assert.equal(left.angle,-right.angle);assert.ok(right.angle>0);
  assert.ok(Math.abs(carouselPose(100,300).angle)<45);
});

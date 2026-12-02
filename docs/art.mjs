import { visualSeed } from './model.mjs';
export const MOTIFS = 8;
export const PALETTES = [
  ['#ccd5d8','#526777'], ['#d9dcc9','#747a4d'], ['#e5d9be','#a0854e'],
  ['#dfcec4','#9c6953'], ['#d2ced8','#74687e'], ['#cbd9d2','#58776d']
];
// Allocate across the complete document, not the current filtered order. Linear
// probing makes every motif/palette pair unique for up to 48 distinct videos.
export function assignVisuals(items) {
  const used = new Set(), result = new Map(), capacity = MOTIFS * PALETTES.length;
  for (const id of [...new Set(items.map(v => v.id))].sort()) {
    const seed = visualSeed(id); let slot = seed % capacity, tries = 0;
    while (used.has(slot) && tries < capacity) { slot = (slot + 1) % capacity; tries++; }
    used.add(slot); result.set(id, { motif: slot % MOTIFS, palette: Math.floor(slot / MOTIFS), key: slot });
  }
  return result;
}
const ns = 'http://www.w3.org/2000/svg';
function shape(name, attrs) { const node = document.createElementNS(ns,name); for(const [key,value] of Object.entries(attrs)) node.setAttribute(key,value); return node; }
export function createArtwork(style = {motif:0,palette:0,key:0}) {
  const node = document.createElement('div'); node.className='visual';node.dataset.visual=String(style.key);
  const colors=PALETTES[style.palette];node.style.setProperty('--visual-bg',colors[0]);node.style.setProperty('--visual-ink',colors[1]);
  node.setAttribute('aria-hidden','true');
  const svg=shape('svg',{viewBox:'0 0 400 225',fill:'none',stroke:'currentColor','stroke-width':1.4,preserveAspectRatio:'xMidYMid slice'});
  const add=(name,attrs)=>svg.append(shape(name,attrs));
  // Instrument-panel boundary and register marks, all graphical and text-free.
  add('path',{d:'M16 32V16h16m336 0h16v16M16 193v16h16m336 0h16v-16',opacity:.38});
  if(style.motif===0){
    for(const r of [24,48,72,96,120])add('circle',{cx:200,cy:112.5,r,opacity:r===72?1:.65});
    add('path',{d:'M45 112.5h310M200 8v209M200 112.5l76-54','stroke-width':1.7});add('circle',{cx:276,cy:58,r:5,fill:'currentColor'});
    for(let i=0;i<12;i++)add('path',{d:'M200 14v7',transform:`rotate(${i*30} 200 112.5)`});
  }else if(style.motif===1){
    for(let i=0;i<7;i++)add('ellipse',{cx:200,cy:112.5,rx:40+i*20,ry:18+i*8,transform:'rotate(-24 200 112.5)',opacity:.8});
    add('circle',{cx:200,cy:112.5,r:12,fill:'currentColor',stroke:'none'});add('circle',{cx:321,cy:57,r:7,fill:colors[0],'stroke-width':2});
  }else if(style.motif===2){
    add('path',{d:'M100 36Q40 113 100 190M100 36Q220 113 100 190M100 36v154M100 113h182M282 113l-89 90M282 113l-89-91','stroke-width':2});
    for(let i=0;i<7;i++)add('path',{d:`M${290+i*12} ${36-i*4}Q${240+i*20} 113 ${290+i*12} ${190+i*4}`,opacity:.7});
    add('circle',{cx:282,cy:113,r:6,fill:'currentColor'});
  }else if(style.motif===3){
    add('rect',{x:168,y:80,width:64,height:65,rx:8,'stroke-width':2});add('circle',{cx:200,cy:112.5,r:17});
    for(const x of [35,251]){add('rect',{x,y:60,width:114,height:105});for(let i=1;i<4;i++)add('path',{d:`M${x+i*28.5} 60v105M${x} ${60+i*26.25}h114`,opacity:.65});}
    add('path',{d:'M149 112.5h19m64 0h19M200 80V39m-15 0h30M200 145v43m-20 0h40'});
  }else if(style.motif===4){
    for(let i=0;i<10;i++)add('path',{d:`M${-30+i*24} 225C${20+i*14} ${50-i*7} ${250+i*9} ${270-i*18} ${400+i*15} -20`,opacity:.82});
    add('path',{d:'M52 55h32m-16-16v32M308 174h24m-12-12v24','stroke-width':2});
  }else if(style.motif===5){
    add('circle',{cx:200,cy:112.5,r:88});add('circle',{cx:200,cy:112.5,r:96,opacity:.4});
    for(let i=0;i<6;i++)add('path',{d:'M171 62h58l44 76-29 50-73-126',transform:`rotate(${60*i} 200 112.5)`,opacity:.75});
    add('path',{d:'M48 113h36m232 0h36M200 8v9m0 192v9'});
  }else if(style.motif===6){
    for(let i=0;i<6;i++){const y=49+i*25;add('path',{d:`M30 ${y}h64l14-10 12 20 18-36 20 52 20-40 14 14h178`,opacity:.3+i*.1});}
    add('path',{d:'M30 24v178M370 24v178',opacity:.5});
  }else{
    add('path',{d:'M30 180h340M60 150h280M90 120h220M120 90h160M150 60h100M200 25 30 200m170-175 170 175',opacity:.7});
    add('path',{d:'M200 198V35','stroke-dasharray':'4 5'});add('path',{d:'m200 44-15 28 15-5 15 5Z',fill:colors[0],'stroke-width':2});
    add('circle',{cx:200,cy:145,r:22});
  }
  node.append(svg);return node;
}

import { readCollectionDocument, COLLECTION_FILES } from './core.mjs';
import { selectVideos, carouselMetrics, carouselSlots, wrapIndex, carouselPose, shuffledOrder } from './model.mjs';
import { assignVisuals, createArtwork } from './art.mjs';

const $ = id => document.getElementById(id);
const state = { collection: '待看', tag: '', platform: 'all', sort: 'newest' };
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let doc, items = [], visuals = new Map(), phase = 0, velocity = 0, targetPhase = null;
let hovered = null, edge = 0, paused = reducedMotion.matches, lastTime = 0, resumeAt = 0;
let backgroundId = null, backgroundLayer = 0, focusedWindow = true;
let metrics = carouselMetrics(innerWidth);
const slots = new Map(), failedCovers = new Set();
const layers = [$('ambient-a'), $('ambient-b')];
const emptyVisual = { motif: 3, palette: 0, key: 'empty' };
const randomOrders = new Map(), shuffleAnimations = new Set();
let shuffling = false, shuffleEpoch = 0;

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function visual(item) {
  const node = createArtwork(item ? visuals.get(item.id) : emptyVisual);
  if (item?.cover && !failedCovers.has(item.cover)) {
    const img = el('img'); img.alt = ''; img.referrerPolicy = 'no-referrer'; img.decoding = 'async';
    img.addEventListener('load', () => img.classList.add('loaded'), { once: true });
    img.addEventListener('error', () => { failedCovers.add(item.cover); img.remove(); }, { once: true });
    img.src = item.cover; node.append(img);
  }
  return node;
}
function background(item) {
  const id = item?.id || 'empty'; if (id === backgroundId) return;
  backgroundId = id; document.body.dataset.backgroundId = id;
  backgroundLayer = 1 - backgroundLayer;
  layers[backgroundLayer].replaceChildren(visual(item));
  layers[backgroundLayer].classList.add('visible'); layers[1 - backgroundLayer].classList.remove('visible');
}
function showDetails(item) {
  $('hover-info').classList.toggle('shown', !!item);
  $('hover-meta').classList.toggle('shown', !!item);
  $('hover-info').setAttribute('aria-hidden', String(!item));
  $('hover-meta').setAttribute('aria-hidden', String(!item));
  if (!item) { document.body.removeAttribute('data-hovered-id'); return; }
  document.body.dataset.hoveredId = item.id;
  $('hover-title').textContent = item.title;
  const showReason = state.collection === '推荐' && !!item.reason;
  $('hover-reason').hidden = !showReason;
  $('hover-reason').textContent = showReason ? item.reason : '';
  $('hover-tags').replaceChildren(...item.tags.map(t => el('span', t)));
  $('meta-platform').textContent = item.platform === 'bilibili' ? 'BILIBILI' : 'YOUTUBE';
  $('meta-author').textContent = item.creator || '作者未填写';
}
function setHover(item, logical) {
  if (edge || shuffling) return;
  hovered = { item, logical }; velocity = 0; targetPhase = null;
  showDetails(item); background(item); updateCards();
}
function clearHover() {
  if (!hovered) return;
  hovered = null; showDetails(null); resumeAt = performance.now() + 700; updateCards();
}
function createCard(item, logical) {
  const article = el('article', undefined, 'video-card'); article.dataset.id = item.id; article.dataset.logical = logical;
  const link = el('a', undefined, 'card-link'); link.href = item.url; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.setAttribute('aria-label', `观看：${item.title}`);
  link.append(visual(item)); article.append(link);
  article.addEventListener('pointerenter', () => { if (!menusOpen()) setHover(item, logical); });
  article.addEventListener('pointerleave', () => { if (hovered?.logical === logical && document.activeElement !== link) clearHover(); });
  link.addEventListener('focus', () => setHover(item, logical));
  link.addEventListener('blur', () => { if (hovered?.logical === logical) clearHover(); });
  return article;
}
function updateCards() {
  const entries = carouselSlots(phase, items.length), keep = new Set(entries.map(e => e.logical));
  for (const [logical, node] of slots) if (!keep.has(logical)) { node.remove(); slots.delete(logical); }
  for (const { logical, index } of entries) {
    if (!slots.has(logical)) { const node = createCard(items[index], logical); slots.set(logical, node); $('rail').append(node); }
    const node = slots.get(logical);
    const x = innerWidth / 2 - metrics.cardWidth / 2 + (items.length === 1 ? 0 : logical - phase) * metrics.step;
    const active = hovered?.logical === logical;
    const distance = items.length === 1 ? 0 : logical - phase;
    const pose = carouselPose(distance, metrics.step);
    node.style.transform = `translate3d(${x.toFixed(2)}px,${active ? '-8' : '0'}px,0) perspective(${pose.perspective}px) translateZ(${pose.depth.toFixed(2)}px) rotateY(${pose.angle.toFixed(2)}deg)`;
    node.style.zIndex = String(100 - Math.round(Math.abs(distance) * 10));
    node.classList.toggle('focused', active);
    // Offscreen clones stay out of the keyboard and accessibility order.
    const visible = x + metrics.cardWidth > 0 && x < innerWidth;
    node.setAttribute('aria-hidden', String(!visible));
    node.querySelector('a').tabIndex = !shuffling && x > innerWidth * .14 && x + metrics.cardWidth < innerWidth * .86 ? 0 : -1;
  }
  $('rail').dataset.phase = phase.toFixed(4);
}
function resize() {
  metrics = carouselMetrics(innerWidth);
  document.documentElement.style.setProperty('--card-width', `${metrics.cardWidth}px`);
  document.documentElement.style.setProperty('--rail-height', `${metrics.railHeight}px`);
  updateCards();

}
function menusOpen() { return !$('filters-panel').hidden || !$('collection-panel').hidden; }
function closeMenus(returnFocus = false) {
  for (const type of ['filters', 'collection']) {
    const wasOpen = !$(`${type}-panel`).hidden;
    $(`${type}-panel`).hidden = true; $(`${type}-toggle`).setAttribute('aria-expanded', 'false');
    if (wasOpen && returnFocus) $(`${type}-toggle`).focus();
  }
  resumeAt = performance.now() + 700;
}
function toggleMenu(type) {
  const open = $(`${type}-panel`).hidden; closeMenus();
  $(`${type}-panel`).hidden = !open; $(`${type}-toggle`).setAttribute('aria-expanded', String(open));
  if (open) { edge = 0; velocity = 0; clearHover(); }
}
function updateMotion() { document.body.dataset.paused = String(paused); }
function moveBy(delta) {
  if (items.length < 2 || shuffling) return;
  clearHover(); edge = 0;
  if (reducedMotion.matches) { phase = Math.round(phase) + delta; targetPhase = null; }
  else targetPhase = Math.round(targetPhase ?? phase) + delta;
  resumeAt = performance.now() + 1300;
  updateCards(); background(items[wrapIndex(Math.round(phase), items.length)]);
}
function tick(now) {
  const dt = Math.min((now - (lastTime || now)) / 1000, .05); lastTime = now;
  const available = items.length > 1 && !shuffling && !document.hidden && focusedWindow && !menusOpen();
  let changed = false;
  if (available && targetPhase !== null) {
    phase += (targetPhase - phase) * (1 - Math.exp(-dt * 7));
    if (Math.abs(targetPhase - phase) < .002) { phase = targetPhase; targetPhase = null; }
    changed = true;
  } else if (available && !hovered) {
    const speed = edge ? edge * 1.05 : !paused && now >= resumeAt ? 1 / 11 : 0;
    velocity += (speed - velocity) * (1 - Math.exp(-dt * 8));
    if (Math.abs(velocity) > .0001) { phase += velocity * dt; changed = true; }
  } else velocity = 0;
  if (changed) updateCards();
  if (!hovered && !shuffling && now >= resumeAt && !menusOpen()) background(items[wrapIndex(Math.round(phase), items.length)]);
  requestAnimationFrame(tick);
}
function renderTags() {
  const tags = [...new Set(doc.items.filter(v => v.collection === state.collection).flatMap(v => v.tags))];
  $('tags').replaceChildren();
  for (const tag of ['', ...tags]) {
    const button = el('button', tag || '全部'); button.classList.toggle('active', state.tag === tag); button.setAttribute('aria-pressed', String(state.tag === tag));
    button.addEventListener('click', () => { state.tag = tag; render(); }); $('tags').append(button);
  }
}
function render(preserveShuffle = false) {
  if (!preserveShuffle) cancelShuffle();
  hovered = null; edge = 0; velocity = 0; targetPhase = null; phase = 0; showDetails(null);
  if (state.sort === 'random' && !randomOrders.has(state.collection)) randomOrders.set(state.collection, shuffledOrder(doc.items.filter(v => v.collection === state.collection).map(v => v.id)));
  items = selectVideos(doc.items, { ...state, randomOrder: randomOrders.get(state.collection) }); slots.clear(); $('rail').replaceChildren();
  $('shuffle').disabled = shuffling || items.length < 2;
  $('sort').value = state.sort;
  $('deck').hidden = !items.length; $('empty').hidden = !!items.length;
  const filtered = state.tag || state.platform !== 'all';
  $('empty-title').textContent = filtered ? '没有匹配的视频' : state.collection === '推荐' ? '暂无推荐' : '暂无待看视频';
  $('empty-reset').hidden = !filtered;
  if (!items.length) $('empty-art').replaceChildren(createArtwork(emptyVisual));
  for (const side of ['left', 'right']) $(`edge-${side}`).hidden = items.length < 2;
  for (const button of document.querySelectorAll('.collection-tab')) {
    const active = button.dataset.collection === state.collection; button.classList.toggle('selected', active); button.setAttribute('aria-pressed', String(active));
  }
  $('collection-toggle').setAttribute('aria-label', `切换清单，当前${state.collection}`);
  $('filter-mark').hidden = !filtered && state.sort === 'newest';
  renderTags(); resize(); background(items[0]); resumeAt = performance.now() + 1200;
  $('announcement').textContent = `${state.collection}，${items.length} 个视频`;
  document.body.dataset.collection = state.collection; document.body.dataset.count = items.length;
}

function cancelShuffle() {
  shuffleEpoch++;
  for (const animation of shuffleAnimations) animation.cancel();
  shuffleAnimations.clear(); shuffling = false;
  $('viewport').inert = false; document.body.dataset.shuffling = 'false';
  $('shuffle').disabled = items.length < 2;
}
async function animateShuffle(collapsing) {
  const center = innerWidth / 2 - metrics.cardWidth / 2;
  const collapsed = `translate3d(${center}px,0,0) perspective(${metrics.step * 4}px) translateZ(0px) rotateY(0deg)`;
  const animations = [...slots.values()].map(node => {
    const frames = [{ transform: node.style.transform }, { transform: collapsed }];
    const animation = node.animate(collapsing ? frames : frames.reverse(), { duration: collapsing ? 320 : 540, easing: collapsing ? 'cubic-bezier(.55,0,.8,.45)' : 'cubic-bezier(.16,1,.3,1)', fill: 'both' });
    shuffleAnimations.add(animation); return animation;
  });
  await Promise.all(animations.map(animation => animation.finished.catch(() => {})));
}
async function shuffleVideos() {
  if (shuffling || items.length < 2) return;
  const order = shuffledOrder(doc.items.filter(v => v.collection === state.collection).map(v => v.id), items.map(v => v.id));
  closeMenus(true); clearHover(); edge = 0; velocity = 0; targetPhase = null;
  const epoch = ++shuffleEpoch;
  shuffling = true; $('shuffle').disabled = true; $('viewport').inert = true; document.body.dataset.shuffling = 'true';
  updateCards();
  try {
    if (!reducedMotion.matches) await animateShuffle(true);
    if (epoch !== shuffleEpoch) return;
    for (const animation of shuffleAnimations) animation.cancel(); shuffleAnimations.clear();
    randomOrders.set(state.collection, order); state.sort = 'random'; render(true);
    if (!reducedMotion.matches) await animateShuffle(false);
    if (epoch !== shuffleEpoch) return;
    $('announcement').textContent = `${state.collection}已随机排序，${items.length} 个视频`;
  } finally {
    if (epoch === shuffleEpoch) { cancelShuffle(); updateCards(); resumeAt = performance.now() + 1400; }
  }
}
$('shuffle').addEventListener('click', shuffleVideos);

let fullscreenPending = false;
function syncFullscreen() {
  const active = !!document.fullscreenElement;
  const label = active ? '退出全屏' : '进入全屏';
  $('fullscreen-toggle').setAttribute('aria-pressed', String(active));
  $('fullscreen-toggle').setAttribute('aria-label', `VIDEO LIBRARY，${label}`);
  $('fullscreen-toggle').title = label;
  resize();
}
$('fullscreen-toggle').addEventListener('click', async () => {
  if (fullscreenPending) return;
  fullscreenPending = true;
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
    else $('announcement').textContent = '当前浏览器不支持全屏';
  } catch {
    $('announcement').textContent = '无法切换全屏，请在浏览器中重试';
  } finally { fullscreenPending = false; syncFullscreen(); }
});
document.addEventListener('fullscreenchange', syncFullscreen);

for (const type of ['filters', 'collection']) $(`${type}-toggle`).addEventListener('click', () => toggleMenu(type));
document.addEventListener('pointerdown', event => {
  if (!event.target.closest('.top-controls, .collection-control')) closeMenus();
});
document.addEventListener('keydown', event => { if (event.key === 'Escape') { closeMenus(true); clearHover(); } });
for (const button of document.querySelectorAll('.collection-tab')) button.addEventListener('click', () => {
  state.collection = button.dataset.collection; state.tag = ''; state.platform = 'all'; $('platform').value = 'all'; render(); closeMenus(); $('collection-toggle').focus();
});
for (const name of ['platform', 'sort']) $(name).addEventListener('change', () => { state[name] = $(name).value; if (doc) render(); });
function resetFilters() { state.tag = ''; state.platform = 'all'; state.sort = 'newest'; $('platform').value = 'all'; $('sort').value = 'newest'; if (doc) render(); }
$('reset').addEventListener('click', resetFilters); $('empty-reset').addEventListener('click', resetFilters);
for (const [side, direction] of [['left', -1], ['right', 1]]) {
  const zone = $(`edge-${side}`);
  zone.addEventListener('pointerenter', () => { if (menusOpen() || shuffling) return; clearHover(); edge = direction; targetPhase = null; });
  zone.addEventListener('pointerleave', () => { edge = 0; velocity = 0; resumeAt = performance.now() + 500; });
  zone.addEventListener('click', () => moveBy(direction));
}
$('viewport').addEventListener('keydown', event => {
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); $('viewport').focus(); moveBy(event.key === 'ArrowLeft' ? -1 : 1); }
});
$('viewport').addEventListener('wheel', event => {
  const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
  if (!delta || items.length < 2 || shuffling) return; event.preventDefault(); clearHover();
  phase += Math.max(-1, Math.min(1, delta / metrics.step)) * .65; velocity = 0; targetPhase = null; resumeAt = performance.now() + 900; updateCards(); background(items[wrapIndex(Math.round(phase), items.length)]);
}, { passive: false });
reducedMotion.addEventListener('change', event => { paused = event.matches; velocity = 0; if (event.matches && shuffling) { for (const animation of shuffleAnimations) animation.finish(); } updateMotion(); });
document.addEventListener('visibilitychange', () => { lastTime = 0; if (document.hidden) { edge = 0; velocity = 0; } });
window.addEventListener('blur', () => { focusedWindow = false; edge = 0; velocity = 0; });
window.addEventListener('focus', () => { focusedWindow = true; resumeAt = performance.now() + 500; });
window.addEventListener('resize', () => { if (shuffling) cancelShuffle(); resize(); });
async function load() {
  $('error').hidden = true;
  try {
    const documents = await Promise.all(Object.entries(COLLECTION_FILES).map(async ([collection, file]) => {
      const response = await fetch(`./data/${file}`, { cache: 'no-cache' });
      if (!response.ok) throw new Error(`${file} 加载失败`);
      return readCollectionDocument(await response.json(), collection);
    }));
    doc = { items: documents.flatMap(value => value.items) };
    visuals = assignVisuals(doc.items);
    const active = doc.items;
    $('watch-count').textContent = String(active.filter(v => v.collection === '待看').length).padStart(2, '0');
    $('recommended-count').textContent = String(active.filter(v => v.collection === '推荐').length).padStart(2, '0');
    render(); document.body.dataset.ready = 'true';
  } catch (error) { $('error').hidden = false; $('deck').hidden = true; $('empty').hidden = true; background(null); console.error(error); }
}
$('retry').addEventListener('click', load); updateMotion(); await load(); requestAnimationFrame(tick);

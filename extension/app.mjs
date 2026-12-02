import { makeItem, migrateDocument } from './shared/core.mjs';
import { downloadCollection } from './export.mjs';
import { createTagPicker } from './tag-picker.mjs';
const tagPicker = createTagPicker();
const $ = id => document.getElementById(id), params = new URLSearchParams(location.search);
if (params.has('library')) location.replace(chrome.runtime.getURL('library.html'));
let doc, editing = null, busy = false, savedForm = '';
const radio = (name, fallback) => document.querySelector(`input[name="${name}"]:checked`)?.value || fallback;
function setRadio(name, value) { document.querySelectorAll(`input[name="${name}"]`).forEach(el => { el.checked = el.value === value; }); }
function notice(text = '', error = false) { $('notice').hidden = !text; $('notice-text').textContent = text; $('notice').classList.toggle('error', error); }
async function request(message) { const result = await chrome.runtime.sendMessage(message); if (!result?.ok) throw new Error(result?.error || '请重新打开 VIDEO LIBRARY'); return result; }
async function run(action) { if (busy) return; busy = true; const buttons = [...document.querySelectorAll('button')]; buttons.forEach(b => b.disabled = true); try { await action(); } catch(e) { notice(e.message, true); } finally { busy = false; buttons.forEach(b => b.disabled = false); } }
function signature() { return JSON.stringify([...$('video-form').elements].filter(e => e.name).map(e => [e.name, e.type === 'radio' ? e.checked : e.value])); }
function dirty() { return signature() !== savedForm; }
function syncRating() {
  const value = Number($('rating').value); $('rating-output').textContent = value ? `${value} / 5` : '未评分';
  $('rating').setAttribute('aria-valuetext', value ? `${value} 分` : '未评分'); 
}
function fill(item = {}, edit = false) {
  $('video-form').reset(); editing = edit ? structuredClone(item) : null;
  for (const id of ['url', 'title', 'creator', 'reason', 'cover', 'status']) if (item[id] !== undefined && item[id] !== null) $(id).value = item[id];
  tagPicker.set(item.tags || []); $('rating').value = item.rating || 0;
  setRadio('collection', item.collection || '待看');
  $('url').readOnly = edit;
  $('capture-label').textContent = item.title ? '视频信息' : '读取视频'; $('capture-title').textContent = item.title || '链接、标题与作者';
  $('save').textContent = edit ? '保存修改' : '保存'; syncRating(); savedForm = signature();
}
function itemFromForm() {
  const data = {};
  for (const id of ['url', 'title', 'creator', 'reason', 'status']) data[id] = $(id).value.trim();
  data.collection = radio('collection', '待看'); data.collectedBy = editing?.collectedBy || 'user';
  data.tags = $('tags').value.split(/[,，]/).map(t => t.trim()).filter(Boolean); data.cover = $('cover').value.trim() || null;
  data.rating = Number($('rating').value) || null;
  const ratingChanged = data.rating !== (editing?.rating ?? null);
  data.ratedBy = data.rating === null ? null : ratingChanged ? 'user' : editing?.ratedBy || 'user';
  data.ratingNote = data.rating === null || ratingChanged ? '' : editing?.ratingNote || '';
  return makeItem(data);
}
function render() { tagPicker.suggest(doc.items); $('compact-count').textContent = String(doc.items.length).padStart(2, '0'); }
async function capture() {
  const { captured } = await request({ type: 'capture' });
  const existing = doc.items.find(v => v.id === captured.id); fill(existing || captured, !!existing);
  if (!captured.title && !existing) { $('metadata').open = true; notice('请填写视频标题', true); } else { $('metadata').open = false; notice(); }
}
$('capture').addEventListener('click', () => run(async () => { if (dirty() && !confirm('重新读取并放弃未保存的修改？')) return; await capture(); }));
$('metadata').addEventListener('toggle', () => { if ($('metadata').open && !$('url').value) run(capture); });
$('rating').addEventListener('input', syncRating);
$('open-library').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('library.html') }));
$('video-form').addEventListener('invalid', () => { $('metadata').open = true; }, true);
$('video-form').addEventListener('submit', event => {
  event.preventDefault(); run(async () => {
    const item = itemFromForm(); let result;
    if (editing) { const { id, platform, url, addedAt, updatedAt, ...patch } = item; result = await request({ type: 'update', id: editing.id, expectedUpdatedAt: editing.updatedAt, patch }); }
    else {
      const latest = await request({ type: 'get' }); if (latest.doc.items.some(v => v.id === item.id)) { doc = latest.doc; render(); notice('视频已存在，请重新读取后编辑', true); return; }
      result = await request({ type: 'add', item });
    }
    doc = result.doc; render(); fill(doc.items.find(v => v.id === item.id), true); notice('已保存');
  });
});
$('export').addEventListener('click', () => run(async () => {
  const collection = radio('collection', '待看');
  ({ doc } = await request({ type: 'get' })); render();
  downloadCollection(doc, collection); notice(`已导出${collection}清单`);
}));
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.document?.newValue) { doc = migrateDocument(changes.document.newValue); render(); } });
await run(async () => {
  ({ doc } = await request({ type: 'get' })); render(); fill();
  try { await capture(); } catch { fill(); $('metadata').open = false; }
  document.body.dataset.ready = 'true';
});

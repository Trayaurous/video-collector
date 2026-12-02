import { migrateDocument, readJson } from './shared/core.mjs';
import { downloadCollection } from './export.mjs';
const $ = id => document.getElementById(id);
let doc, busy = false, undoAvailable = false;
function el(tag, text, className) { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (className) node.className = className; return node; }
function notice(text = '', error = false) { $('notice').hidden = !text; $('notice-text').textContent = text; $('notice').classList.toggle('error', error); $('undo').hidden = !undoAvailable; }
async function request(message) { const result = await chrome.runtime.sendMessage(message); if (!result?.ok) throw new Error(result?.error || '请重新打开收集箱'); return result; }
async function run(action) { if (busy) return; busy = true; document.querySelectorAll('button').forEach(b => b.disabled = true); try { await action(); } catch (error) { notice(error.message, true); } finally { busy = false; document.querySelectorAll('button').forEach(b => b.disabled = false); } }
function render() {
  const collection = document.querySelector('[name=collection]:checked').value;
  const all = doc.items.filter(v => v.collection === collection);
  $('count').textContent = String(all.length).padStart(2, '0');
  const q = $('search').value.trim().toLowerCase();
  const items = [...all].reverse().filter(v => [v.title, v.reason, v.creator, v.id, ...v.tags].join(' ').toLowerCase().includes(q));
  $('list').replaceChildren();
  if (!items.length) { $('list').append(el('p', q ? '没有匹配的视频' : `暂无${collection}视频`, 'empty')); return; }
  for (const v of items) {
    const card = el('article', undefined, 'card'), top = el('div', undefined, 'card-top');
    top.append(el('span', `${v.platform.toUpperCase()}${v.status === 'archived' ? ' / 已归档' : ''}`, 'mono'), el('span', v.rating === null ? '未评分' : `${v.rating}/5${v.ratedBy === 'agent' ? ' AGENT' : ''}`, 'rating-label'));
    const h = el('h3'), a = el('a', v.title); a.href = v.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; h.append(a); card.append(top, h);
    if (v.reason) card.append(el('p', v.reason));
    const bottom = el('div', undefined, 'card-bottom'), actions = el('div', undefined, 'card-actions');
    const destination = collection === '待看' ? '推荐' : '待看';
    const move = el('button', `移至${destination}`, 'plain-button');
    move.addEventListener('click', () => run(async () => { ({ doc } = await request({ type: 'update', id: v.id, expectedUpdatedAt: v.updatedAt, patch: { collection: destination } })); render(); notice(`已移至${destination}`); }));
    const remove = el('button', '删除', 'plain-button'); remove.dataset.action = 'delete';
    remove.addEventListener('click', () => run(async () => { ({ doc } = await request({ type: 'remove', id: v.id, expectedUpdatedAt: v.updatedAt })); undoAvailable = true; render(); notice('已删除'); }));
    actions.append(move, remove); bottom.append(el('span', [v.creator, ...v.tags].filter(Boolean).join(' / ')), actions); card.append(bottom); $('list').append(card);
  }
}
$('search').addEventListener('input', () => doc && render());
for (const input of document.querySelectorAll('[name=collection]')) input.addEventListener('change', () => doc && render());
for (const [id, collection] of [['export-watchlist', '待看'], ['export-recommendations', '推荐']]) $(id).addEventListener('click', () => run(async () => { ({ doc } = await request({ type: 'get' })); render(); downloadCollection(doc, collection); notice(`已导出${collection}清单`); }));
$('import').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', () => run(async () => {
  const file = $('import-file').files[0]; $('import-file').value = ''; if (!file) return;
  if (file.size > 8 * 1024 * 1024) throw new Error('文件超过 8 MB，请使用命令行导入');
  const result = await request({ type: 'import', value: readJson(await file.text()) }); doc = result.doc; render(); notice(`已导入：新增 ${result.stats.added}，补充 ${result.stats.enriched}`);
}));
$('undo').addEventListener('click', () => run(async () => { ({ doc } = await request({ type: 'undo-remove' })); undoAvailable = false; render(); notice('已恢复'); }));
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.document?.newValue) { doc = migrateDocument(changes.document.newValue); render(); } });
await run(async () => { ({ doc } = await request({ type: 'get' })); undoAvailable = !!(await chrome.storage.local.get('deletedItem')).deletedItem; render(); if (undoAvailable) notice('上次删除可撤销'); document.body.dataset.ready = 'true'; });

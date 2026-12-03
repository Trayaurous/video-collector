import { emptyDocument, migrateDocument, makeItem, importItems, mergeItems, updateItem, parseVideoUrl } from './shared/core.mjs';
import { capturePage } from './capture.mjs';
let queue = Promise.resolve();
async function handle(message, sender) {
  if (!sender.url?.startsWith(chrome.runtime.getURL(''))) throw new Error('不允许的消息来源');
  if (message.type === 'capture') {
    const tab = (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
    if (!tab?.id || !tab.url) throw new Error('请打开视频页面，或手动填写链接。');
    const canonical = parseVideoUrl(tab.url);
    try {
      const results = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: capturePage });
      return { captured: { ...results[0].result, ...parseVideoUrl(results[0].result.url) } };
    } catch { return { captured: { ...canonical, title: '', creator: '', cover: null, warnings: ['请手动填写标题'] } }; }
  }
  const stored = await chrome.storage.local.get('document');
  const doc = stored.document ? migrateDocument(stored.document) : emptyDocument();
  if (stored.document && stored.document.schemaVersion !== doc.schemaVersion) await chrome.storage.local.set({ preMigrationV4Document: stored.document, document: doc });
  if (stored.document?.schemaVersion === doc.schemaVersion && JSON.stringify(stored.document) !== JSON.stringify(doc)) await chrome.storage.local.set({ preTagNormalizationDocument: stored.document, document: doc });
  if (message.type === 'get') return { doc };
  let next, stats;
  if (message.type === 'add') {
    ({ doc: next, stats } = mergeItems(doc, [makeItem(message.item)]));
  } else if (message.type === 'update') {
    const existing = doc.items.find(v => v.id === message.id);
    if (!existing || existing.updatedAt !== message.expectedUpdatedAt) throw new Error('记录已更新，请重新打开后编辑。');
    next = updateItem(doc, message.id, message.patch);
  } else if (message.type === 'import') {
    ({ doc: next, stats } = mergeItems(doc, importItems(message.value)));
  } else if (message.type === 'remove') {
    const existing = doc.items.find(v => v.id === message.id);
    if (!existing || existing.updatedAt !== message.expectedUpdatedAt) throw new Error('记录已更新，请重新打开后删除。');
    await chrome.storage.local.set({ deletedItem: { item: existing, index: doc.items.indexOf(existing) } });
    next = { ...doc, updatedAt: new Date().toISOString(), items: doc.items.filter(v => v.id !== message.id) };
  } else if (message.type === 'undo-remove') {
    const { deletedItem } = await chrome.storage.local.get('deletedItem');
    if (!deletedItem) throw new Error('没有可撤销的删除');
    const { ratingBasis, status, ...restored } = deletedItem.item;
    next = structuredClone(doc);
    if (!next.items.some(v => v.id === deletedItem.item.id)) next.items.splice(deletedItem.index, 0, makeItem(restored));
    next.updatedAt = new Date().toISOString();
  } else throw new Error('未知操作');
  await chrome.storage.local.set({ previousDocument: doc, document: next });
  if (message.type === 'undo-remove') await chrome.storage.local.remove('deletedItem');
  return { doc: next, stats };
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  const task = queue.then(() => handle(message, sender)); queue = task.catch(() => {});
  task.then(result => sendResponse({ ok: true, ...result }), error => sendResponse({ ok: false, error: error.message }));
  return true;
});

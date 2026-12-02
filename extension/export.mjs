import { collectionDocument, COLLECTION_FILES, serialize } from './shared/core.mjs';
export function downloadCollection(doc, collection) {
  const blob = URL.createObjectURL(new Blob([serialize(collectionDocument(doc, collection))], { type: 'application/json;charset=utf-8' }));
  const link = document.createElement('a'); link.href = blob; link.download = COLLECTION_FILES[collection];
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(blob), 60000);
}

import { readFile } from 'node:fs/promises';
import { COLLECTION_FILES, readCollectionDocument } from '../extension/shared/core.mjs';
for (const [collection, file] of Object.entries(COLLECTION_FILES)) {
  const doc = readCollectionDocument(JSON.parse(await readFile(new URL(`../data/${file}`, import.meta.url), 'utf8')), collection);
  console.log(`${file} 校验通过：${doc.items.length} 条`);
}

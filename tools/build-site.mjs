import { mkdir, copyFile, readFile, writeFile, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { readCollectionDocument, COLLECTION_FILES, serialize } from '../extension/shared/core.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
// Validate both inputs before updating the published files.
const documents = await Promise.all(Object.entries(COLLECTION_FILES).map(async ([collection, file]) => {
  const doc = readCollectionDocument(JSON.parse(await readFile(join(root, 'data', file), 'utf8')), collection);
  return { file, doc };
}));
await mkdir(join(root, 'docs/data'), { recursive: true });
for (const file of ['index.html','site.css','site.mjs','model.mjs','art.mjs']) await copyFile(join(root,'site',file),join(root,'docs',file));
await copyFile(join(root,'extension/shared/design.css'),join(root,'docs/design.css'));
await copyFile(join(root,'extension/shared/core.mjs'),join(root,'docs/core.mjs'));
await copyFile(join(root,'extension/shared/tags.mjs'),join(root,'docs/tags.mjs'));
for (const { file, doc } of documents) await writeFile(join(root, 'docs/data', file), serialize(doc), 'utf8');
await unlink(join(root, 'docs/data/videos.json')).catch(error => { if (error.code !== 'ENOENT') throw error; });
await writeFile(join(root,'docs/.nojekyll'),'','utf8');
console.log(`已生成 docs/：${documents.map(({file,doc}) => `${file} ${doc.items.length} 条`).join('，')}。`);

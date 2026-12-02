import { mkdir, copyFile, readFile, writeFile, unlink } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join, resolve } from 'node:path';
import { readCollectionDocument, COLLECTION_FILES, serialize } from '../extension/shared/core.mjs';
export const SOURCE_FILES = ['site/index.html','site/site.css','site/site.mjs','site/model.mjs','site/art.mjs','extension/shared/design.css','extension/shared/core.mjs','extension/shared/tags.mjs'];
export const OUTPUT_FILES = ['index.html','site.css','site.mjs','model.mjs','art.mjs','design.css','core.mjs','tags.mjs','data/watchlist.json','data/recommendations.json','.nojekyll','release.json'];
const defaultRoot = fileURLToPath(new URL('../', import.meta.url));
export async function buildSite({ root = defaultRoot, dataDir = join(root,'data'), outputDir = join(root,'docs'), release = null } = {}) {
  const documents = await Promise.all(Object.entries(COLLECTION_FILES).map(async ([collection, file]) => ({ file, doc: readCollectionDocument(JSON.parse(await readFile(join(dataDir,file),'utf8')),collection) })));
  await mkdir(join(outputDir,'data'),{recursive:true});
  for (let i=0;i<SOURCE_FILES.length;i++) await copyFile(join(root,SOURCE_FILES[i]),join(outputDir,OUTPUT_FILES[i]));
  for (const {file,doc} of documents) await writeFile(join(outputDir,'data',file),serialize(doc),'utf8');
  await unlink(join(outputDir,'data/videos.json')).catch(error => {if(error.code!=='ENOENT')throw error;});
  await writeFile(join(outputDir,'.nojekyll'),'','utf8');
  if (release) await writeFile(join(outputDir,'release.json'),JSON.stringify(release)+'\n','utf8');
  else await unlink(join(outputDir,'release.json')).catch(error => {if(error.code!=='ENOENT')throw error;});
  return documents;
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const documents = await buildSite();
  console.log(`已生成 docs/：${documents.map(({file,doc})=>`${file} ${doc.items.length} 条`).join('，')}。`);
}

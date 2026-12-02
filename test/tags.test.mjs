import test from 'node:test';
import assert from 'node:assert/strict';
import { TAG_GROUPS, PRESET_TAGS, normalizeTags, normalizeDocumentTags } from '../extension/shared/tags.mjs';
import { makeItem, emptyDocument, migrateDocument, importItems } from '../extension/shared/core.mjs';
test('Tag aliases deduplicate while keeping unknown interests and invalid input validation', () => {
  assert.deepEqual(normalizeTags(['视觉设计','设计',' ai编程 ','AI编程','泛数码','AI','盆景']),['设计','编程','数码','AI','盆景']);
  assert.equal(new Set(PRESET_TAGS).size,PRESET_TAGS.length);
  assert.equal(PRESET_TAGS.length,32);
  assert.equal(TAG_GROUPS.at(-1).name,'内容形式');
  assert.deepEqual(normalizeTags(['音乐','声音','软件','编程','人工智能','ai','AI','故事']),['声音','编程','AI','故事']);
  assert.ok(PRESET_TAGS.includes('故事'));
  assert.throws(()=>makeItem({url:'https://youtu.be/M7lc1UVf-VE',title:'测试',tags:[5]}));
});
test('Canonicalization is non-mutating and preserves evaluation and timestamps', () => {
  const item=makeItem({url:'https://youtu.be/M7lc1UVf-VE',title:'测试',rating:4,reason:'原理由'});
  const legacy={...emptyDocument(),items:[{...item,tags:['视觉设计','设计','AI编程','盆景']}]};
  const copy=structuredClone(legacy), normalized=migrateDocument(legacy);
  assert.deepEqual(legacy,copy);
  assert.deepEqual(normalized.items[0],{...item,tags:['设计','编程','盆景']});
  assert.deepEqual(normalizeDocumentTags(normalized),normalized);
  assert.deepEqual(importItems(legacy),normalized.items);
});

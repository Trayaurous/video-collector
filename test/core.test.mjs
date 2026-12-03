import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVideoUrl, makeItem, emptyDocument, validateDocument, migrateDocument, mergeItems, updateItem, importItems, readJson, serialize, toMarkdown, collectionDocument, readCollectionDocument } from '../extension/shared/core.mjs';

const now = '2026-12-02T10:00:00.000Z';
const later = '2026-12-02T11:00:00.000Z';
const url = 'https://youtu.be/M7lc1UVf-VE';
const video = extra => makeItem({ url, title: '测试标题', ...extra }, now);
const document = item => ({ ...emptyDocument(now), items: [item] });

test('Bilibili strips tracking but preserves part and start time', () => {
  const result = parseVideoUrl('https://www.bilibili.com/video/BV1B7411m7LV?p=2&t=90&spm_id_from=333.1');
  assert.equal(result.id, 'bilibili:BV1B7411m7LV:p2');
  assert.equal(result.url, 'https://www.bilibili.com/video/BV1B7411m7LV/?p=2&t=90');
  assert.notEqual(result.id, parseVideoUrl('https://www.bilibili.com/video/BV1B7411m7LV').id);
  assert.equal(parseVideoUrl('http://m.bilibili.com/video/av123?p=1').url, 'https://www.bilibili.com/video/av123/');
});

test('YouTube watch / share / shorts / live normalize to same video', () => {
  for (const link of [url, 'youtube.com/watch?v=M7lc1UVf-VE&list=abc&si=tracking', 'https://m.youtube.com/shorts/M7lc1UVf-VE', 'https://www.youtube.com/live/M7lc1UVf-VE']) {
    assert.equal(parseVideoUrl(link).id, 'youtube:M7lc1UVf-VE');
  }
  assert.equal(parseVideoUrl(`${url}?t=1h2m3s`).url, 'https://www.youtube.com/watch?v=M7lc1UVf-VE&t=3723s');
  assert.equal(parseVideoUrl(`${url}#t=75`).url, 'https://www.youtube.com/watch?v=M7lc1UVf-VE&t=75s');
});

test('Reject spoofed hosts, non-video pages, unexpanded short links and invalid times', () => {
  for (const link of ['https://youtube.com.attacker.example/watch?v=M7lc1UVf-VE', 'javascript:alert(1)', 'https://user:pass@youtube.com/watch?v=M7lc1UVf-VE', 'https://www.bilibili.com/bangumi/play/ep123', 'https://b23.tv/abc', `${url}?t=garbage`, 'https://www.bilibili.com/video/BV1B7411m7LV?p=0', 'https://www.youtube.com/playlist?list=abc']) assert.throws(() => parseVideoUrl(link));
});

test('Ratings are nullable and retain authorship without a viewing-basis field', () => {
  assert.equal(video().rating, null);
  const rated = video({ rating: 4 });
  assert.equal('ratingBasis' in rated, false); assert.equal(rated.ratedBy, 'user');
  for (const rating of [0, 6, 2.5, '4']) assert.throws(() => video({ rating }));
  assert.throws(() => video({ rating: 4, ratedBy: 'agent' }), /ratingNote/);
  assert.throws(() => video({ ratingNote: '评分为空不能有说明' }));
  assert.equal(video({ rating: 4, ratedBy: 'agent', ratingNote: '依据用户明确表达的偏好推测' }).ratedBy, 'agent');
});

test('Merge is idempotent and preserves user decisions including entire rating group', () => {
  const before = document(video({ title: '自己的标题', reason: '我的理由', rating: 2, ratingNote: '不喜欢节奏', tags: ['已有'] }));
  const incoming = video({ title: '抓取的新标题', reason: '替换的理由', rating: 5, ratedBy: 'agent', ratingNote: '猜测', creator: '作者', tags: ['新标签'] });
  const result = mergeItems(before, [incoming], later);
  const item = result.doc.items[0];
  assert.equal(item.title, '自己的标题'); assert.equal(item.reason, '我的理由');
  assert.equal(item.rating, 2); assert.equal(item.ratedBy, 'user'); assert.equal('ratingBasis' in item, false); assert.equal(item.ratingNote, '不喜欢节奏');
  assert.equal(item.creator, '作者');
  assert.deepEqual(item.tags, ['已有', '新标签']); assert.equal(before.items[0].creator, '');
  const again = mergeItems(result.doc, [incoming], later);
  assert.deepEqual(again.doc, result.doc); assert.equal(again.stats.unchanged, 1);
});

test('Merging into unrated video copies score and provenance together', () => {
  const result = mergeItems(document(video()), [video({ rating: 5, ratedBy: 'agent', ratingNote: '看过部分文字稿，预计契合' })], later);
  assert.equal('ratingBasis' in result.doc.items[0], false); assert.equal(result.doc.items[0].ratedBy, 'agent');
});

test('Update can clear scores without retaining misleading provenance', () => {
  const before = document(video({ rating: 4 }));
  const changed = updateItem(before, before.items[0].id, { rating: null }, later).items[0];
  assert.equal(changed.rating, null); assert.equal(changed.ratedBy, null); assert.equal('ratingBasis' in changed, false);
  assert.equal(changed.addedAt, now); assert.equal(changed.updatedAt, later);
  assert.throws(() => updateItem(before, before.items[0].id, { url: 'https://example.com' }, later));
});

test('Strict document validation rejects duplicates, unknown fields and ID / URL mismatches', () => {
  const item = video();
  assert.throws(() => validateDocument({ ...emptyDocument(now), items: [item, item] }), /重复/);
  assert.throws(() => validateDocument(document({ ...item, id: 'youtube:abcdefghijk' })), /不匹配/);
  assert.throws(() => validateDocument(document({ ...item, surprise: true })), /未知字段/);
  assert.throws(() => validateDocument({ ...document(item), schemaVersion: 99 }));
  assert.throws(() => validateDocument(document({ ...item, cover: 'javascript:alert(1)' })));
  assert.throws(() => video({ updatedAt: '2026-12-01T00:00:00Z' }));
});

test('Agent shorthand arrays get defaults; full exports round trip including BOM', () => {
  const items = importItems([{ url, title: 'Agent 推荐', rating: null }], now);
  const doc = { ...emptyDocument(now), items };
  assert.deepEqual(importItems(readJson('\uFEFF' + serialize(doc))), items);
  assert.throws(() => importItems([{ url, title: 'A' }, { url, title: 'B' }], now), /重复/);
  assert.throws(() => importItems({ items: [{ url, title: '缺少格式版本' }] }));
});

test('Markdown escapes user content and retains score attribution', () => {
  const output = toMarkdown(document(video({ title: '[伪链接](x)<script>', rating: 4 })));
  assert.ok(output.includes('\\[伪链接\\]'));
  assert.ok(output.includes('4/5（user）'));
});

test('Version 1 migration preserves evaluation and text while restricting collections', () => {
  const { collectedBy, ...legacy } = video({ reason: '保留理由', rating: 4, ratingNote: '原评价' });
  legacy.collection = '待看清单'; legacy.ratingBasis = 'watched';
  const source = { schemaVersion: 1, updatedAt: now, items: [legacy] };
  const result = migrateDocument(source);
  assert.equal(result.schemaVersion, 4); assert.equal(result.items[0].collection, '待看');
  assert.equal(result.items[0].reason, '保留理由'); assert.equal(result.items[0].ratingNote, '原评价');
  assert.equal(result.items[0].updatedAt, now); assert.equal(source.schemaVersion, 1);
  assert.deepEqual(migrateDocument(result), result);
});

test('Agent entries default to recommended even without a rating', () => {
  assert.equal(video().collection, '待看');
  const agent = video({ collectedBy: 'agent' });
  assert.equal(agent.collection, '推荐'); assert.equal(agent.rating, null);
  assert.equal(video({ collectedBy: 'agent', rating: 4, reason: '依据用户对摄影的兴趣' }).ratedBy, 'agent');
  assert.equal(video({ collection: '推荐' }).collectedBy, 'user');
  assert.throws(() => video({ collection: '第三清单' }));
});

test('Version 2 migration removes viewing basis without changing collection, attribution or timestamps', () => {
  const item = video({ collectedBy: 'agent', collection: '待看', rating: 4, reason: '保留依据' });
  const legacy = { ...document({ ...item, ratingBasis: 'expected' }), schemaVersion: 2 };
  const result = migrateDocument(legacy);
  assert.deepEqual(result, document(item));
  assert.equal(legacy.items[0].ratingBasis, 'expected');
  assert.throws(() => validateDocument({ ...result, items: [{ ...item, ratingBasis: 'expected' }] }), /未知字段/);
});

test('Collection exports isolate saved entries and preserve empty documents', () => {
  const watch = video({ rating: 4 });
  const recommended = makeItem({url:'https://youtu.be/abcdefghijk',title:'推荐',collection:'推荐'},now);
  const doc = { ...emptyDocument(now), items: [watch, recommended] };
  assert.deepEqual(collectionDocument(doc, '待看').items, [watch]);
  assert.deepEqual(collectionDocument(doc, '推荐').items, [recommended]);
  assert.deepEqual(collectionDocument(document(watch), '推荐').items, []);
  assert.throws(() => readCollectionDocument(doc, '待看'), /只能包含/);
  assert.deepEqual(readCollectionDocument(collectionDocument(doc, '推荐'), '推荐').items, [recommended]);
  assert.equal(doc.items.length, 2);
});

test('V3 statuses migrate away without dropping videos or changing user metadata', () => {
  for (const status of ['queued', 'watched', 'archived']) {
    const item = video({ rating: 4, reason: '保留评价' });
    const legacy = { ...document({ ...item, status }), schemaVersion: 3 };
    const snapshot = structuredClone(legacy);
    const migrated = migrateDocument(legacy);
    assert.deepEqual(migrated, document(item));
    assert.deepEqual(legacy, snapshot);
    assert.deepEqual(migrateDocument(migrated), migrated);
    assert.deepEqual(importItems(legacy), [item]);
    assert.deepEqual(importItems([{ ...item, status }], now), [item]);
  }
  assert.throws(() => validateDocument(document({ ...video(), status: 'queued' })), /未知字段/);
  assert.throws(() => updateItem(document(video()), video().id, { status: 'watched' }), /未知字段/);
});

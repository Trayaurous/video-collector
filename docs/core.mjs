import { normalizeTags, normalizeDocumentTags } from './tags.mjs';
export const VERSION = 3;
export const COLLECTIONS = ['待看', '推荐'];
export const STATUSES = ['queued', 'watched', 'archived'];
export const RATERS = ['user', 'agent'];
const fields = ['id', 'platform', 'url', 'title', 'creator', 'reason', 'tags', 'collection', 'collectedBy', 'addedAt', 'updatedAt', 'status', 'cover', 'rating', 'ratedBy', 'ratingNote'];
const textFields = ['title', 'creator', 'reason', 'collection', 'ratingNote'];
const ratingFields = ['rating', 'ratedBy', 'ratingNote'];
const isoNow = () => new Date().toISOString();
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const plain = o => !!o && typeof o === 'object' && !Array.isArray(o);
function fail(message) { throw new Error(message); }
function checkKeys(o, allowed, label) {
  if (!plain(o)) fail(`${label} 必须是对象`);
  for (const k of Object.keys(o)) if (!allowed.includes(k)) fail(`${label} 包含未知字段：${k}`);
}
function timestamp(t) {
  return typeof t === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(t) && Number.isFinite(Date.parse(t));
}
function seconds(value) {
  if (!value) return 0;
  let result;
  if (/^\d+(?:\.\d+)?s?$/.test(value)) result = Math.floor(Number(value.replace(/s$/, '')));
  else {
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
    if (!m || !m[0]) fail('无法识别视频时间点，请使用秒数或 1h2m3s');
    result = Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
  }
  if (!Number.isSafeInteger(result) || result < 0) fail('视频时间点无效');
  return result;
}

// No requests: canonicalize only supported, explicitly allowed platform URLs.
export function parseVideoUrl(input) {
  if (typeof input !== 'string') fail('视频链接必须是字符串');
  let value = input.trim();
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  let u;
  try { u = new URL(value); } catch { fail('无法识别视频链接'); }
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password || u.port) fail('请使用普通 HTTPS 视频链接');
  const host = u.hostname.toLowerCase();
  if (host === 'b23.tv') fail('请先在浏览器打开 b23.tv 短链接，跳转后收集完整视频地址');
  const t = seconds(u.searchParams.get('t') || u.searchParams.get('start') || u.searchParams.get('time_continue') || (u.hash.startsWith('#t=') ? u.hash.slice(3) : ''));
  if (['bilibili.com', 'www.bilibili.com', 'm.bilibili.com'].includes(host)) {
    const m = /^\/video\/((?:BV[a-zA-Z0-9]{10})|(?:av[1-9]\d*))\/?$/i.exec(u.pathname);
    if (!m) fail('目前支持 B 站普通视频 /video/BV… 或 /video/av…，不支持合集页、直播和番剧页');
    const vid = /^bv/i.test(m[1]) ? `BV${m[1].slice(2)}` : m[1].toLowerCase();
    const pRaw = u.searchParams.get('p') || '1';
    if (!/^[1-9]\d*$/.test(pRaw) || !Number.isSafeInteger(Number(pRaw))) fail('B 站分 P 必须是正整数');
    const p = Number(pRaw);
    const url = new URL(`https://www.bilibili.com/video/${vid}/`);
    if (p > 1) url.searchParams.set('p', String(p));
    if (t) url.searchParams.set('t', String(t));
    return { id: `bilibili:${vid}:p${p}`, platform: 'bilibili', url: url.href };
  }
  if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtu.be'].includes(host)) {
    let vid;
    if (host.endsWith('youtu.be')) vid = /^\/([\w-]{11})\/?$/.exec(u.pathname)?.[1];
    else if (u.pathname === '/watch') vid = u.searchParams.get('v');
    else vid = /^\/(?:shorts|live|embed)\/([\w-]{11})\/?$/.exec(u.pathname)?.[1];
    if (!vid || !/^[\w-]{11}$/.test(vid)) fail('请提供具体的 YouTube 视频地址，不支持频道或播放列表首页');
    const url = new URL('https://www.youtube.com/watch');
    url.searchParams.set('v', vid);
    if (t) url.searchParams.set('t', `${t}s`);
    return { id: `youtube:${vid}`, platform: 'youtube', url: url.href };
  }
  fail('仅支持 Bilibili 和 YouTube 视频链接');
}

export function emptyDocument(now = isoNow()) {
  return { schemaVersion: VERSION, updatedAt: now, items: [] };
}

export function validateItem(item) {
  checkKeys(item, fields, '视频记录');
  for (const field of fields) if (!own(item, field)) fail(`缺少字段：${field}`);
  const canonical = parseVideoUrl(item.url);
  for (const field of ['id', 'platform', 'url']) if (item[field] !== canonical[field]) fail(`${field} 与规范化链接不匹配：${item.id}`);
  for (const field of textFields) {
    if (typeof item[field] !== 'string' || item[field].length > 10000) fail(`${field} 必须是长度不超过 10000 的字符串`);
  }
  if (!item.title.trim()) fail('标题不能为空；无法自动获取时请手动填写');
  if (!COLLECTIONS.includes(item.collection)) fail('collection 只能是“待看”或“推荐”');
  if (!RATERS.includes(item.collectedBy)) fail('collectedBy 必须是 user 或 agent');
  if (!Array.isArray(item.tags) || item.tags.some(t => typeof t !== 'string' || !t.trim() || t.length > 80) || new Set(item.tags).size !== item.tags.length) fail('tags 必须是不重复的非空字符串数组，单个标签不超过 80 字');
  if (!STATUSES.includes(item.status)) fail('status 必须是 queued、watched 或 archived');
  if (!timestamp(item.addedAt) || !timestamp(item.updatedAt)) fail('时间必须是包含时区的 ISO 8601 字符串');
  if (Date.parse(item.updatedAt) < Date.parse(item.addedAt)) fail('updatedAt 不能早于 addedAt');
  if (item.cover !== null) {
    let cover;
    try { cover = new URL(item.cover); } catch { fail('cover 必须是 HTTPS 图片地址或 null'); }
    if (typeof item.cover !== 'string' || cover.protocol !== 'https:' || cover.username || cover.password) fail('cover 必须是 HTTPS 图片地址或 null');
  }
  if (item.rating === null) {
    if (item.ratedBy !== null || item.ratingNote !== '') fail('未评分时 ratedBy 必须为 null，ratingNote 必须为空');
  } else {
    if (!Number.isInteger(item.rating) || item.rating < 1 || item.rating > 5) fail('rating 必须是 1–5 的整数或 null，0 不代表未评分');
    if (!RATERS.includes(item.ratedBy)) fail('评分必须注明来源：user 或 agent');
    if (item.ratedBy === 'agent' && !item.ratingNote.trim() && !item.reason.trim()) fail('agent 评分必须填写 reason 或历史 ratingNote，说明推测依据');
  }
  return item;
}

export function makeItem(input, now = isoNow()) {
  checkKeys(input, fields, '视频输入');
  const canonical = parseVideoUrl(input.url);
  for (const k of ['id', 'platform']) if (own(input, k) && input[k] !== canonical[k]) fail(`${k} 与链接不匹配`);
  const item = {
    ...canonical, title: '', creator: '', reason: '', tags: [],
    collection: input.collectedBy === 'agent' ? '推荐' : '待看', collectedBy: 'user',
    addedAt: now, updatedAt: now, status: 'queued', cover: null,
    rating: null, ratedBy: null, ratingNote: '', ...input, ...canonical
  };
  for (const k of textFields) if (typeof item[k] === 'string') item[k] = item[k].trim();
  if (Array.isArray(item.tags)) item.tags = normalizeTags(item.tags);
  if (item.rating !== null) {
    item.ratedBy ??= item.collectedBy;
  }
  validateItem(item);
  return item;
}

export function validateDocument(doc) {
  checkKeys(doc, ['schemaVersion', 'updatedAt', 'items'], '清单');
  if (doc.schemaVersion !== VERSION) fail('不支持的 schemaVersion，当前版本为 3；旧版文档请先导入迁移');
  if (!timestamp(doc.updatedAt)) fail('清单 updatedAt 必须包含时区');
  if (!Array.isArray(doc.items)) fail('items 必须是数组');
  const seen = new Set();
  doc.items.forEach((item, i) => {
    try { validateItem(item); } catch (error) { fail(`第 ${i + 1} 条：${error.message}`); }
    if (seen.has(item.id)) fail(`重复 ID：${item.id}`);
    seen.add(item.id);
  });
  return doc;
}

export function readJson(text) {
  try { return JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { fail('JSON 格式错误，请检查逗号、引号和括号'); }
}

// Legacy documents lose only the retired viewing-basis field. Preserve evaluations and timestamps.
export function migrateDocument(value) {
  if (value?.schemaVersion === VERSION) return normalizeDocumentTags(validateDocument(value));
  checkKeys(value, ['schemaVersion', 'updatedAt', 'items'], '清单');
  if (![1, 2].includes(value.schemaVersion) || !Array.isArray(value.items)) fail('无法识别清单版本');
  const migrated = structuredClone(value);
  migrated.schemaVersion = VERSION;
  migrated.items = migrated.items.map(({ ratingBasis, ...item }) => value.schemaVersion === 1 ? {
    ...item, collection: item.collection === '推荐' ? '推荐' : '待看',
    collectedBy: item.ratedBy === 'agent' ? 'agent' : 'user'
  } : item);
  return normalizeDocumentTags(validateDocument(migrated));
}

// Accept a full exported document or a concise array for agents. Full documents are strict.
export function importItems(value, now = isoNow()) {
  if (!Array.isArray(value)) return migrateDocument(value).items;
  const items = value.map(item => makeItem(item, now));
  validateDocument({ ...emptyDocument(now), items });
  return items;
}

export function mergeItems(doc, items, now = isoNow()) {
  validateDocument(doc);
  validateDocument({ ...emptyDocument(now), items });
  const output = structuredClone(doc);
  const index = new Map(output.items.map((v, i) => [v.id, i]));
  const stats = { added: 0, enriched: 0, unchanged: 0 };
  for (const incoming of items) {
    if (!index.has(incoming.id)) {
      index.set(incoming.id, output.items.length);
      output.items.push(structuredClone(incoming)); stats.added++; continue;
    }
    const previous = output.items[index.get(incoming.id)];
    const next = { ...previous };
    for (const key of ['creator', 'reason', 'cover', 'collection']) {
      if ((previous[key] === '' || previous[key] === null) && incoming[key]) next[key] = incoming[key];
    }
    next.tags = [...new Set([...previous.tags, ...incoming.tags])];
    // A rating is an indivisible group; never replace an existing subjective evaluation.
    if (previous.rating === null && incoming.rating !== null) for (const key of ratingFields) next[key] = incoming[key];
    if (JSON.stringify(next) !== JSON.stringify(previous)) {
      next.updatedAt = now; output.items[index.get(incoming.id)] = next; stats.enriched++;
    } else stats.unchanged++;
  }
  if (stats.added || stats.enriched) output.updatedAt = now;
  validateDocument(output);
  return { doc: output, stats };
}

export function updateItem(doc, id, patch, now = isoNow()) {
  validateDocument(doc);
  checkKeys(patch, fields.filter(k => !['id', 'platform', 'url', 'addedAt', 'updatedAt'].includes(k)), '修改内容');
  const index = doc.items.findIndex(v => v.id === id);
  if (index < 0) fail(`未找到视频：${id}`);
  const output = structuredClone(doc);
  const next = { ...output.items[index], ...patch, updatedAt: now };
  if (patch.rating === null) Object.assign(next, { ratedBy: null, ratingNote: '' });
  output.items[index] = makeItem(next, now);
  output.updatedAt = now;
  validateDocument(output);
  return output;
}

export function serialize(doc) {
  validateDocument(doc);
  return `${JSON.stringify(doc, null, 2)}\n`;
}

export function toMarkdown(doc) {
  validateDocument(doc);
  const escape = s => s.replace(/[\\`*_{}\[\]()<>#!|]/g, '\\$&').replace(/\r?\n/g, ' ');
  return '# 视频清单\n\n' + doc.items.map(v => `- [${escape(v.title)}](${v.url})\n  - 推荐理由：${escape(v.reason) || '未填写'}\n  - 评分：${v.rating === null ? '未评分' : `${v.rating}/5（${v.ratedBy}）`}\n  - 清单：${escape(v.collection)}；状态：${v.status}\n`).join('\n');
}

export const COLLECTION_FILES = { '待看': 'watchlist.json', '推荐': 'recommendations.json' };
export function collectionDocument(doc, collection) {
  if (!COLLECTIONS.includes(collection)) fail('请选择待看或推荐清单');
  validateDocument(doc);
  return { ...doc, items: doc.items.filter(item => item.collection === collection) };
}
export function readCollectionDocument(value, collection) {
  if (!COLLECTIONS.includes(collection)) fail('请选择待看或推荐清单');
  const doc = migrateDocument(value);
  if (doc.items.some(item => item.collection !== collection)) fail(`${COLLECTION_FILES[collection]} 只能包含“${collection}”视频`);
  return doc;
}

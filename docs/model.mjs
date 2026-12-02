export function selectVideos(items, { collection = '待看', tag = '', platform = 'all', sort = 'newest' } = {}) {
  return items.filter(v => v.status !== 'archived' && v.collection === collection && (!tag || v.tags.includes(tag)) && (platform === 'all' || v.platform === platform))
    .sort((a, b) => sort === 'rating' ? (b.rating ?? -1) - (a.rating ?? -1) || Date.parse(b.addedAt) - Date.parse(a.addedAt) : sort === 'oldest' ? Date.parse(a.addedAt) - Date.parse(b.addedAt) : Date.parse(b.addedAt) - Date.parse(a.addedAt));
}
export function visualSeed(id) { let value = 2166136261; for (const c of id) value = Math.imul(value ^ c.charCodeAt(0), 16777619); return value >>> 0; }

export function wrapIndex(value, length) { return length > 0 ? ((value % length) + length) % length : 0; }
export function carouselSlots(phase, length) {
  if (!length) return [];
  if (length === 1) return [{ logical: 0, index: 0 }];
  const base = Math.floor(phase);
  return Array.from({ length: 9 }, (_, i) => ({ logical: base + i - 4, index: wrapIndex(base + i - 4, length) }));
}
export function carouselMetrics(width) {
  // At most six intersecting cards, including the two partially visible ends.
  const step = width / 4.9;
  const gap = Math.max(16, Math.min(26, width * .014));
  const cardWidth = step - gap;
  return { step, cardWidth, railHeight: cardWidth * 9 / 16 + 32 };
}

export function selectVideos(items, { collection = '待看', tag = '', platform = 'all', sort = 'newest', randomOrder = [] } = {}) {
  const ranks = new Map(randomOrder.map((id, index) => [id, index]));
  return items.filter(v => v.collection === collection && (!tag || v.tags.includes(tag)) && (platform === 'all' || v.platform === platform))
    .sort((a, b) => sort === 'random' ? (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity) || Date.parse(b.addedAt) - Date.parse(a.addedAt) : sort === 'rating' ? (b.rating ?? -1) - (a.rating ?? -1) || Date.parse(b.addedAt) - Date.parse(a.addedAt) : sort === 'oldest' ? Date.parse(a.addedAt) - Date.parse(b.addedAt) : Date.parse(b.addedAt) - Date.parse(a.addedAt));
}
export function shuffledOrder(allIds, visibleIds = allIds, random = Math.random) {
  const result = [...allIds];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  // A visible change also matters when filtering a larger collection down to two videos.
  const visible = new Set(visibleIds), filtered = result.filter(id => visible.has(id));
  if (visibleIds.length > 1 && filtered.every((id, i) => id === visibleIds[i])) {
    const a = result.indexOf(visibleIds[0]), b = result.indexOf(visibleIds[1]);
    [result[a], result[b]] = [result[b], result[a]];
  }
  return result;
}
export function carouselPose(distance, step) {
  const position = Math.max(-1.4, Math.min(1.4, distance / 2.65));
  return { angle: position * 30, depth: -position * position * step * .48, perspective: step * 4 };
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

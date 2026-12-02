import test from 'node:test';
import assert from 'node:assert/strict';
import { capturePage } from '../extension/capture.mjs';

// Fixtures deliberately include stale OG metadata and missing covers. No live
// platform API or logged-in browser is required for these extraction checks.
function captureFixture({ url, title = '', metadata = {}, nodes = {}, visible = {} }) {
  const oldDocument = globalThis.document, oldLocation = globalThis.location;
  globalThis.location = { href: url };
  globalThis.document = {
    title,
    querySelector(selector) {
      const match = /^meta\[(?:property|name)="(.+)"\]$/.exec(selector);
      if (match) return metadata[match[1]] ? { content: metadata[match[1]] } : null;
      return nodes[selector] ? { textContent: nodes[selector] } : null;
    },
    querySelectorAll(selector) {
      return (visible[selector] || []).map(t => ({ textContent: t, getClientRects: () => [1] }));
    }
  };
  try { return capturePage(); }
  finally {
    if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument;
    if (oldLocation === undefined) delete globalThis.location; else globalThis.location = oldLocation;
  }
}
const heading = 'ytd-watch-metadata h1 yt-formatted-string, #above-the-fold h1, ytd-reel-video-renderer[is-active] h2, ytd-reel-video-renderer[is-active] .yt-core-attributed-string';

test('YouTube SPA mismatch refuses old cover and prefers visible current title', () => {
  const result = captureFixture({
    url: 'https://www.youtube.com/watch?v=M7lc1UVf-VE', title: '新视频 - YouTube',
    metadata: { 'og:url': 'https://www.youtube.com/watch?v=abcdefghijk', 'og:title': '旧视频', 'og:image': 'https://example.com/old.jpg' },
    visible: { [heading]: [' 新视频  标题 '] }
  });
  assert.equal(result.title, '新视频 标题'); assert.equal(result.cover, null);
});

test('YouTube matched metadata supplies cover and fallback title', () => {
  const result = captureFixture({ url: 'https://www.youtube.com/watch?v=M7lc1UVf-VE', metadata: {
    'og:url': 'https://www.youtube.com/watch?v=M7lc1UVf-VE', 'og:title': '正确标题', 'og:image': 'https://example.com/current.jpg'
  } });
  assert.equal(result.title, '正确标题'); assert.equal(result.cover, 'https://example.com/current.jpg');
});

test('Bilibili capture preserves part/time and supports absent cover', () => {
  const url = 'https://www.bilibili.com/video/BV1B7411m7LV/?p=2&t=45';
  const result = captureFixture({ url, nodes: { 'h1.video-title': 'B 站标题', '.up-info-container .up-name': '作者' } });
  assert.equal(result.url, url); assert.equal(result.title, 'B 站标题'); assert.equal(result.creator, '作者'); assert.equal(result.cover, null);
});

test('Bilibili matching OG cover resolves protocol-relative URL', () => {
  const result = captureFixture({ url: 'https://www.bilibili.com/video/BV1B7411m7LV/', metadata: {
    'og:url': 'https://www.bilibili.com/video/BV1B7411m7LV', 'og:title': '标题', 'og:image': '//i0.hdslb.com/bfs/archive/example.jpg'
  } });
  assert.equal(result.cover, 'https://i0.hdslb.com/bfs/archive/example.jpg');
});

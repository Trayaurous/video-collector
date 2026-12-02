// Self-contained: Chrome serializes this function into the active tab's isolated world.
export function capturePage() {
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  const text = selector => clean(document.querySelector(selector)?.textContent);
  const meta = property => document.querySelector(`meta[property="${property}"]`)?.content || document.querySelector(`meta[name="${property}"]`)?.content || '';
  const current = new URL(location.href);
  const youtube = ['www.youtube.com', 'youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(current.hostname);
  let title = '', creator = '', cover = null;
  const warnings = [];
  if (youtube) {
    // YouTube uses SPA navigation. Prefer the current visible heading; only trust OG
    // metadata when its video ID agrees with the current address.
    const visibleText = selector => {
      for (const element of document.querySelectorAll(selector)) {
        if (element.getClientRects().length && clean(element.textContent)) return clean(element.textContent);
      }
      return '';
    };
    title = visibleText('ytd-watch-metadata h1 yt-formatted-string, #above-the-fold h1, ytd-reel-video-renderer[is-active] h2, ytd-reel-video-renderer[is-active] .yt-core-attributed-string');
    const videoId = current.searchParams.get('v') || current.pathname.split('/')[2];
    let metaId;
    try { const og = new URL(meta('og:url')); metaId = og.searchParams.get('v') || og.pathname.split('/')[2]; } catch { /* metadata missing */ }
    if (videoId && metaId === videoId) {
      title ||= clean(meta('og:title'));
      cover = meta('og:image') || null;
      creator = visibleText('ytd-watch-metadata #owner #channel-name a, ytd-video-owner-renderer #channel-name a') || clean(document.querySelector('[itemprop="author"] [itemprop="name"]')?.content);
    }
    if (!title) title = clean(document.title).replace(/\s*[-–|]\s*YouTube\s*$/i, '');
    if (!cover) warnings.push('当前视频的封面元数据不可用，已留空。');
  } else {
    title = text('h1.video-title') || text('h1[data-title]') || text('h1');
    const ogUrl = meta('og:url');
    let sameVideo = false;
    try { sameVideo = new URL(ogUrl).pathname.replace(/\/$/, '') === current.pathname.replace(/\/$/, ''); } catch { /* missing */ }
    if (sameVideo) {
      title ||= clean(meta('og:title'));
      cover = meta('og:image') || null;
    }
    creator = text('.up-info-container .up-name') || text('.up-info .up-name') || text('.up-detail .up-name');
    if (!title) title = clean(document.title).replace(/[_-]哔哩哔哩.*$/, '');
    if (!cover) warnings.push('未获得可确认的封面地址，已留空。');
  }
  if (cover) {
    try {
      const url = new URL(cover, location.href);
      if (url.protocol === 'http:') url.protocol = 'https:';
      cover = url.protocol === 'https:' ? url.href : null;
    } catch { cover = null; }
  }
  if (!title) warnings.push('标题尚未加载，请手动填写或等待页面加载后重新读取。');
  return { url: location.href, title, creator, cover, warnings };
}

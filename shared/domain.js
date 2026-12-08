(function defineHowlersDomain(root, factory) {
  const domain = factory();
  if (typeof module === 'object' && module.exports) module.exports = domain;
  root.HowlersDomain = domain;
})(typeof globalThis === 'undefined' ? this : globalThis, () => {
  const maxVideos = 6;
  const youtubeHosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);
  const youtubeEmbedHosts = new Set(['www.youtube-nocookie.com', 'youtube-nocookie.com']);
  const vimeoHosts = new Set(['vimeo.com', 'www.vimeo.com']);
  const youtubeId = /^[A-Za-z0-9_-]{11}$/;

  function parseVideoUrl(input) {
    let source;
    try { source = new URL(String(input || '').trim()); } catch { return null; }
    if (source.protocol !== 'https:' || source.username || source.password || source.port) return null;
    const host = source.hostname;
    let id;
    if (youtubeHosts.has(host)) {
      id = source.pathname === '/watch' ? source.searchParams.get('v')
        : source.pathname.match(/^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})\/?$/)?.[1];
    } else if (host === 'youtu.be') {
      id = source.pathname.match(/^\/([A-Za-z0-9_-]{11})\/?$/)?.[1];
    } else if (youtubeEmbedHosts.has(host)) {
      id = source.pathname.match(/^\/embed\/([A-Za-z0-9_-]{11})\/?$/)?.[1];
    }
    if (id && youtubeId.test(id)) {
      return {
        provider: 'YouTube',
        url: 'https://www.youtube.com/watch?v=' + id,
        embedUrl: 'https://www.youtube-nocookie.com/embed/' + id,
      };
    }
    const match = vimeoHosts.has(host)
      ? source.pathname.match(/^\/(\d{1,15})(?:\/([a-fA-F0-9]{6,32}))?\/?$/)
      : host === 'player.vimeo.com' ? source.pathname.match(/^\/video\/(\d{1,15})\/?$/) : null;
    if (!match) return null;
    const privacyHash = match[2] ?? source.searchParams.get('h');
    if (privacyHash !== null && !/^[a-fA-F0-9]{6,32}$/.test(privacyHash)) return null;
    return {
      provider: 'Vimeo',
      url: 'https://vimeo.com/' + match[1] + (privacyHash ? '/' + privacyHash : ''),
      embedUrl: 'https://player.vimeo.com/video/' + match[1] + (privacyHash ? '?h=' + privacyHash : ''),
    };
  }

  function splitVideos(value) {
    const videos = [];
    let found = false;
    const text = String(value || '').replace(/^\[video\]([^\r\n\[\]]+)\[\/video\]\r?$/gm, (line, url) => {
      const video = parseVideoUrl(url);
      if (!video || videos.length >= maxVideos) return line;
      found = true;
      if (!videos.some(existing => existing.url === video.url)) videos.push(video);
      return '';
    });
    return { text: found ? text.trim() : text, videos };
  }

  function joinVideos(text, videos) {
    const links = Array.from(new Set(videos.map(video => parseVideoUrl(video.url)?.url).filter(Boolean)));
    return [String(text || '').trim(), ...links.slice(0, maxVideos).map(url => '[video]' + url + '[/video]')]
      .filter(Boolean).join('\n\n');
  }

  return Object.freeze({
    brand: Object.freeze({
      name: 'Семейни бисери',
      rootTitle: 'Детски бисери и семейни истории | Семейни бисери',
      description: 'Детски бисери, смешни детски реплики и семейни истории на едно място. Семейни бисери е личен архив с публична лента за споделени моменти.',
      ogDescription: 'Детски бисери, смешни детски реплики и семейни истории на едно място.',
      shortDescription: 'Детски бисери, смешни детски реплики и семейни истории.',
      subtitle: 'Реплики, случки и малки легенди',
    }),
    assets: Object.freeze({ emoticons: '/emoticons.svg' }),
    storage: Object.freeze({ tokenKey: 'howlers_webapp_token' }),
    limits: Object.freeze({
      maxAvatarBytes: 300 * 1024,
      maxPostPhotoBytes: 512 * 1024,
      maxPostPhotoDimension: 1600,
      maxPostPhotos: 6,
      feedPageSize: 25,
      maxFeedPageSize: 50,
      maxUsernameLength: 60,
      maxDisplayNameLength: 60,
      maxChildNameLength: 60,
      minPasswordLength: 6,
      maxPasswordLength: 256,
      maxEntryTitleLength: 120,
      maxEntryContentLength: 5000,
      maxLegacyQuoteLength: 800,
      maxLegacyStoryLength: 4000,
    }),
    categories: Object.freeze(['said', 'did', 'mixed', 'milestone', 'oops', 'wisdom', 'art', 'bedtime']),
    moods: Object.freeze(['golden', 'chaotic', 'sweet', 'legendary', 'hilarious', 'heartwarming', 'facepalm', 'proud', 'bittersweet']),
    emoticons: Object.freeze(['happy', 'laugh', 'love', 'surprised', 'silly', 'proud', 'angry', 'sad', 'crying', 'worried', 'sleepy', 'cool']),
    videos: Object.freeze({ parseUrl: parseVideoUrl, split: splitVideos, join: joinVideos, max: maxVideos }),
  });
});

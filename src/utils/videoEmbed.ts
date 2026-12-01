/**
 * Multi-platform video embed parser for Sales Landing Pages.
 * Strictly supports trusted hosts from YouTube, Facebook, and TikTok only.
 */

export type VideoPlatform = 'youtube' | 'facebook' | 'tiktok';

export interface ParsedVideoEmbed {
  platform: VideoPlatform;
  platformLabel: 'YouTube' | 'Facebook' | 'TikTok';
  embedUrl: string | null;
  directUrl: string;
  isVertical: boolean;
  formatLabel: string;
  videoId?: string;
  needsFullUrlHint?: string;
}

const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const TIKTOK_ID_REGEX = /^\d{15,25}$/;

function normalizeUrlInput(rawUrl?: string | null): URL | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function extractYouTubeVideoId(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (YOUTUBE_ID_REGEX.test(trimmed)) {
    return trimmed;
  }

  const parsed = normalizeUrlInput(trimmed);
  if (!parsed) return null;

  const host = parsed.hostname.replace(/^www\./, '').replace(/^m\./, '').toLowerCase();
  const pathParts = parsed.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be' && pathParts[0] && YOUTUBE_ID_REGEX.test(pathParts[0])) {
    return pathParts[0];
  }

  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const vParam = parsed.searchParams.get('v');
    if (vParam && YOUTUBE_ID_REGEX.test(vParam)) {
      return vParam;
    }

    if (
      (pathParts[0] === 'embed' || pathParts[0] === 'shorts' || pathParts[0] === 'live') &&
      pathParts[1] &&
      YOUTUBE_ID_REGEX.test(pathParts[1])
    ) {
      return pathParts[1];
    }
  }

  return null;
}

function parseFacebookVideo(parsed: URL): ParsedVideoEmbed | null {
  const host = parsed.hostname.toLowerCase();
  const isFacebookHost =
    host === 'facebook.com' ||
    host === 'www.facebook.com' ||
    host === 'm.facebook.com' ||
    host === 'web.facebook.com' ||
    host === 'fb.watch' ||
    host === 'www.fb.watch';

  if (!isFacebookHost) return null;

  const path = parsed.pathname;
  const hasVideoSignal =
    host.includes('fb.watch') ||
    /\/videos?\//i.test(path) ||
    /\/reel\//i.test(path) ||
    /\/watch\/?/i.test(path) ||
    /\/share\/[vr]\//i.test(path) ||
    Boolean(parsed.searchParams.get('v'));

  if (!hasVideoSignal) return null;

  // Normalize to https canonical URL for Facebook video plugin
  const canonicalUrl = parsed.href.replace(/^http:\/\//i, 'https://');
  const isReel = /\/reel\/|\/share\/r\//i.test(path);

  const embedUrl = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(
    canonicalUrl
  )}&show_text=false&t=0`;

  return {
    platform: 'facebook',
    platformLabel: 'Facebook',
    embedUrl,
    directUrl: canonicalUrl,
    isVertical: isReel,
    formatLabel: isReel ? 'Facebook Reel (9:16)' : 'Facebook Video (16:9)',
  };
}

function parseTikTokVideo(parsed: URL): ParsedVideoEmbed | null {
  const host = parsed.hostname.toLowerCase();
  const isTikTokHost =
    host === 'tiktok.com' ||
    host === 'www.tiktok.com' ||
    host === 'm.tiktok.com' ||
    host === 'vm.tiktok.com' ||
    host === 'vt.tiktok.com';

  if (!isTikTokHost) return null;

  const canonicalUrl = parsed.href.replace(/^http:\/\//i, 'https://');
  const pathParts = parsed.pathname.split('/').filter(Boolean);

  // Match /@user/video/7345678901234567890 or /v/7345678901234567890.html or /embed/v2/7345678901234567890
  let videoId: string | undefined;

  const videoIdx = pathParts.findIndex((p) => p === 'video' || p === 'v');
  if (videoIdx >= 0 && pathParts[videoIdx + 1]) {
    const candidate = pathParts[videoIdx + 1].replace(/\.html$/i, '');
    if (TIKTOK_ID_REGEX.test(candidate)) {
      videoId = candidate;
    }
  }

  if (!videoId && pathParts[0] === 'embed') {
    const candidate = pathParts[pathParts.length - 1];
    if (candidate && TIKTOK_ID_REGEX.test(candidate)) {
      videoId = candidate;
    }
  }

  if (!videoId) {
    // Fallback: look for a 15-25 digit segment in path
    const digitSegment = pathParts.find((part) => TIKTOK_ID_REGEX.test(part.replace(/\.html$/i, '')));
    if (digitSegment) {
      videoId = digitSegment.replace(/\.html$/i, '');
    }
  }

  if (videoId) {
    return {
      platform: 'tiktok',
      platformLabel: 'TikTok',
      embedUrl: `https://www.tiktok.com/embed/v2/${videoId}`,
      directUrl: canonicalUrl,
      isVertical: true,
      formatLabel: 'TikTok Video (9:16)',
      videoId,
    };
  }

  // Shortened mobile TikTok link (vm.tiktok.com / vt.tiktok.com / tiktok.com/t/...)
  return {
    platform: 'tiktok',
    platformLabel: 'TikTok',
    embedUrl: null,
    directUrl: canonicalUrl,
    isVertical: true,
    formatLabel: 'TikTok Short Link',
    needsFullUrlHint:
      'Short TikTok link detected. It will show a Watch on TikTok card — for direct inline playback on the page, open the link in your browser and paste the full tiktok.com/@username/video/... URL.',
  };
}

/**
 * Parses a YouTube, Facebook, or TikTok video URL into a safe embed descriptor.
 * Returns null if the URL is empty or not from YouTube, Facebook, or TikTok.
 */
export function parseVideoUrl(rawUrl?: string | null): ParsedVideoEmbed | null {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) return null;

  // 1. Check YouTube first (also handles bare 11-char IDs)
  const ytId = extractYouTubeVideoId(rawUrl);
  if (ytId) {
    const isShort = /youtube\.com\/shorts\//i.test(rawUrl);
    return {
      platform: 'youtube',
      platformLabel: 'YouTube',
      embedUrl: `https://www.youtube.com/embed/${ytId}?rel=0&modestbranding=1&playsinline=1`,
      directUrl: `https://www.youtube.com/watch?v=${ytId}`,
      isVertical: isShort,
      formatLabel: isShort ? 'YouTube Shorts (9:16)' : 'YouTube Video (16:9)',
      videoId: ytId,
    };
  }

  const parsed = normalizeUrlInput(rawUrl);
  if (!parsed) return null;

  // 2. Check Facebook
  const fb = parseFacebookVideo(parsed);
  if (fb) return fb;

  // 3. Check TikTok
  const tt = parseTikTokVideo(parsed);
  if (tt) return tt;

  return null;
}

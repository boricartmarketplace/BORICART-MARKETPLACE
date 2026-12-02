/**
 * Multi-platform video parser & embed resolver for Sales Landing Pages.
 * Supports directly uploaded/hosted videos (MP4, WebM, MOV), YouTube, Facebook, TikTok, Instagram,
 * and safe external HTTPS video links while strictly blocking unsafe URL schemes.
 */

export type VideoPlatform =
  | 'direct'
  | 'youtube'
  | 'facebook'
  | 'tiktok'
  | 'instagram'
  | 'external';

export interface ParsedVideoEmbed {
  platform: VideoPlatform;
  platformLabel:
    | 'Uploaded Video'
    | 'YouTube'
    | 'Facebook'
    | 'TikTok'
    | 'Instagram'
    | 'Video Link';
  embedUrl: string | null;
  directUrl: string;
  isDirectVideo?: boolean;
  isVertical: boolean;
  formatLabel: string;
  videoId?: string;
  needsFullUrlHint?: string;
}

const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const TIKTOK_ID_REGEX = /^\d{15,25}$/;
const DIRECT_VIDEO_EXT_REGEX = /\.(mp4|webm|mov|m4v|ogv)(?:[?#]|$)/i;

function isSafeRelativeUploadPath(rawUrl: string): boolean {
  return (
    rawUrl.startsWith('/uploads/') &&
    !rawUrl.includes('..') &&
    !rawUrl.includes('\\') &&
    /^\/uploads\/[a-zA-Z0-9._-]+$/.test(rawUrl.split('?')[0])
  );
}

function normalizeUrlInput(rawUrl?: string | null): URL | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Explicitly block dangerous schemes
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) {
    return null;
  }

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
      (pathParts[0] === 'embed' ||
        pathParts[0] === 'shorts' ||
        pathParts[0] === 'live' ||
        pathParts[0] === 'v') &&
      pathParts[1] &&
      YOUTUBE_ID_REGEX.test(pathParts[1])
    ) {
      return pathParts[1];
    }
  }

  return null;
}

function parseDirectVideo(rawUrl: string): ParsedVideoEmbed | null {
  const trimmed = rawUrl.trim();
  if (isSafeRelativeUploadPath(trimmed)) {
    return {
      platform: 'direct',
      platformLabel: 'Uploaded Video',
      embedUrl: null,
      directUrl: trimmed,
      isDirectVideo: true,
      isVertical: false,
      formatLabel: 'Uploaded Video (MP4 / WebM)',
    };
  }

  const parsed = normalizeUrlInput(trimmed);
  if (!parsed) return null;

  const isFirebaseVideo =
    parsed.hostname.includes('firebasestorage.googleapis.com') &&
    (DIRECT_VIDEO_EXT_REGEX.test(decodeURIComponent(parsed.pathname)) ||
      decodeURIComponent(parsed.pathname).includes('/videos/'));

  const hasVideoExt = DIRECT_VIDEO_EXT_REGEX.test(parsed.pathname);

  if (isFirebaseVideo || hasVideoExt) {
    const canonicalUrl = parsed.href.replace(/^http:\/\//i, 'https://');
    return {
      platform: 'direct',
      platformLabel: 'Uploaded Video',
      embedUrl: null,
      directUrl: canonicalUrl,
      isDirectVideo: true,
      isVertical: false,
      formatLabel: 'Direct Video Player',
    };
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
    host === 'www.fb.watch' ||
    host === 'fb.com' ||
    host === 'www.fb.com';

  if (!isFacebookHost) return null;

  const path = parsed.pathname;
  const canonicalUrl = parsed.href.replace(/^http:\/\//i, 'https://');
  const isReel = /\/reel\/|\/share\/r\//i.test(path);
  const isShortShare = /\/share\/[vrp]?\//i.test(path) || host.includes('fb.watch');

  const embedUrl = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(
    canonicalUrl
  )}&show_text=false&t=0`;

  return {
    platform: 'facebook',
    platformLabel: 'Facebook',
    embedUrl,
    directUrl: canonicalUrl,
    isVertical: isReel,
    formatLabel: isReel
      ? 'Facebook Reel (9:16)'
      : isShortShare
      ? 'Facebook Shared Video'
      : 'Facebook Video (16:9)',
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

  let videoId: string | undefined;

  const videoIdx = pathParts.findIndex((p) => p === 'video' || p === 'v' || p === 'photo');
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
    const digitSegment = pathParts.find((part) =>
      TIKTOK_ID_REGEX.test(part.replace(/\.html$/i, ''))
    );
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

  return {
    platform: 'tiktok',
    platformLabel: 'TikTok',
    embedUrl: null,
    directUrl: canonicalUrl,
    isVertical: true,
    formatLabel: 'TikTok Short Link',
    needsFullUrlHint:
      'Short TikTok link saved. It will display a Watch on TikTok button — for direct inline playback on the page, paste the full tiktok.com/@username/video/... link.',
  };
}

function parseInstagramVideo(parsed: URL): ParsedVideoEmbed | null {
  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
  if (host !== 'instagram.com' && host !== 'instagr.am') return null;

  const canonicalUrl = parsed.href.replace(/^http:\/\//i, 'https://');
  const match = parsed.pathname.match(/^\/(reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i);
  if (match && match[2]) {
    const kind = match[1].toLowerCase() === 'reels' ? 'reel' : match[1].toLowerCase();
    const shortcode = match[2];
    return {
      platform: 'instagram',
      platformLabel: 'Instagram',
      embedUrl: `https://www.instagram.com/${kind}/${shortcode}/embed/`,
      directUrl: canonicalUrl,
      isVertical: kind === 'reel',
      formatLabel: kind === 'reel' ? 'Instagram Reel (9:16)' : 'Instagram Video',
      videoId: shortcode,
    };
  }

  return {
    platform: 'instagram',
    platformLabel: 'Instagram',
    embedUrl: null,
    directUrl: canonicalUrl,
    isVertical: true,
    formatLabel: 'Instagram Link',
  };
}

/**
 * Parses an uploaded video path, YouTube, Facebook, TikTok, Instagram, or external HTTPS video link.
 * Returns null only if empty or an invalid/unsafe URL.
 */
export function parseVideoUrl(rawUrl?: string | null): ParsedVideoEmbed | null {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();

  // 1. Direct uploaded or hosted video file (MP4, WebM, MOV, /uploads/..., Firebase Storage)
  const direct = parseDirectVideo(trimmed);
  if (direct) return direct;

  // 2. YouTube (including bare 11-char IDs and Shorts)
  const ytId = extractYouTubeVideoId(trimmed);
  if (ytId) {
    const isShort = /youtube\.com\/shorts\//i.test(trimmed);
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

  const parsed = normalizeUrlInput(trimmed);
  if (!parsed) return null;

  // 3. Facebook (videos, reels, fb.watch, share links)
  const fb = parseFacebookVideo(parsed);
  if (fb) return fb;

  // 4. TikTok (full and short links)
  const tt = parseTikTokVideo(parsed);
  if (tt) return tt;

  // 5. Instagram Reels / Posts
  const ig = parseInstagramVideo(parsed);
  if (ig) return ig;

  // 6. Any other valid HTTPS/HTTP video link (e.g. Vimeo, Google Drive, Streamable)
  if (parsed.hostname.includes('.')) {
    const canonicalUrl = parsed.href.replace(/^http:\/\//i, 'https://');
    return {
      platform: 'external',
      platformLabel: 'Video Link',
      embedUrl: null,
      directUrl: canonicalUrl,
      isVertical: false,
      formatLabel: 'External Video Link',
    };
  }

  return null;
}

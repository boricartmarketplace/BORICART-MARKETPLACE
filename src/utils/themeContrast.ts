/**
 * Accessible Theme Preset & WCAG Contrast Helpers for Homepage Banners & Categories.
 * Shared across Admin preview, Storefront rendering, and input validation.
 */

export type BannerThemePreset =
  | 'gold'
  | 'teal'
  | 'coral'
  | 'sage'
  | 'charcoal'
  | 'custom';

export type CategoryThemePreset = 'gold' | 'sage' | 'teal' | 'coral' | 'blue' | 'custom';

export interface ResolvedThemeColors {
  bg: string;
  fg: string;
  muted: string;
  eyebrow: string;
  btnBg: string;
  btnFg: string;
  mediaBg: string;
  border: string;
}

export const BANNER_THEME_PRESETS: Record<Exclude<BannerThemePreset, 'custom'>, ResolvedThemeColors & { label: string }> = {
  gold: {
    label: 'Warm Gold',
    bg: '#FFF3CC',
    fg: '#111111',
    muted: '#4A3B12',
    eyebrow: '#7C4D00',
    btnBg: '#111111',
    btnFg: '#FFFFFF',
    mediaBg: '#F8E7B2',
    border: '#EED78E',
  },
  teal: {
    label: 'Deep Teal',
    bg: '#124E57',
    fg: '#FFFFFF',
    muted: '#D8ECF0',
    eyebrow: '#F5A623',
    btnBg: '#F5A623',
    btnFg: '#111111',
    mediaBg: '#0D3D44',
    border: '#1E636E',
  },
  coral: {
    label: 'Soft Coral',
    bg: '#FCE3DA',
    fg: '#1D1513',
    muted: '#5A3A33',
    eyebrow: '#8F2D19',
    btnBg: '#1D1513',
    btnFg: '#FFFFFF',
    mediaBg: '#F5CFC1',
    border: '#EFC2B2',
  },
  sage: {
    label: 'Calm Sage',
    bg: '#E1EFE7',
    fg: '#11231B',
    muted: '#2F4D3F',
    eyebrow: '#194D37',
    btnBg: '#11231B',
    btnFg: '#FFFFFF',
    mediaBg: '#CEE3D7',
    border: '#BFD9CA',
  },
  charcoal: {
    label: 'Brand Charcoal',
    bg: '#171717',
    fg: '#FFFFFF',
    muted: '#D4D4D4',
    eyebrow: '#F5A623',
    btnBg: '#F5A623',
    btnFg: '#111111',
    mediaBg: '#262626',
    border: '#333333',
  },
};

export const CATEGORY_THEME_PRESETS: Record<
  Exclude<CategoryThemePreset, 'custom'>,
  { label: string; bg: string; border: string; fg: string; countColor: string; ring: string }
> = {
  gold: { label: 'Warm Gold', bg: '#FFF3CC', border: '#EED78E', fg: '#111111', countColor: '#6E4700', ring: '#D98200' },
  sage: { label: 'Calm Sage', bg: '#E1EFE7', border: '#BFD9CA', fg: '#11231B', countColor: '#1F5A41', ring: '#1F5A41' },
  teal: { label: 'Soft Teal', bg: '#E0F0F2', border: '#B8D8DC', fg: '#123238', countColor: '#124E57', ring: '#124E57' },
  coral: { label: 'Soft Coral', bg: '#FCE3DA', border: '#EFC2B2', fg: '#1D1513', countColor: '#7E2D1D', ring: '#A63A24' },
  blue: { label: 'Soft Blue', bg: '#E4EEF7', border: '#C2D6EA', fg: '#14293D', countColor: '#1F4A73', ring: '#1F4A73' },
};

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function isValidHexColor(val: unknown): val is string {
  return typeof val === 'string' && HEX_COLOR_RE.test(val.trim());
}

function channelToLinear(byte: number): number {
  const s = byte / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function getRelativeLuminance(hex: string): number {
  const clean = hex.trim().replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.2126 * channelToLinear(r) + 0.7152 * channelToLinear(g) + 0.0722 * channelToLinear(b);
}

export function computeContrastRatio(fgHex: string, bgHex: string): number {
  if (!isValidHexColor(fgHex) || !isValidHexColor(bgHex)) return 0;
  const l1 = getRelativeLuminance(fgHex);
  const l2 = getRelativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

export function isAccessibleContrast(fgHex: string, bgHex: string, minRatio = 4.5): boolean {
  return computeContrastRatio(fgHex, bgHex) >= minRatio;
}

export function resolveBannerThemeColors(banner: {
  themePreset?: BannerThemePreset | string;
  bgColor?: string | null;
  fgColor?: string | null;
  accentColor?: string | null;
  btnBgColor?: string | null;
  btnFgColor?: string | null;
}): ResolvedThemeColors {
  const presetKey =
    banner.themePreset && banner.themePreset !== 'custom' && banner.themePreset in BANNER_THEME_PRESETS
      ? (banner.themePreset as Exclude<BannerThemePreset, 'custom'>)
      : 'gold';
  const base = BANNER_THEME_PRESETS[presetKey];

  if (banner.themePreset !== 'custom') {
    return {
      bg: base.bg,
      fg: base.fg,
      muted: base.muted,
      eyebrow: base.eyebrow,
      btnBg: base.btnBg,
      btnFg: base.btnFg,
      mediaBg: base.mediaBg,
      border: base.border,
    };
  }

  const bg = isValidHexColor(banner.bgColor) ? banner.bgColor : base.bg;
  const fg =
    isValidHexColor(banner.fgColor) && isAccessibleContrast(banner.fgColor, bg, 4.5)
      ? banner.fgColor
      : isAccessibleContrast('#111111', bg, 4.5)
      ? '#111111'
      : '#FFFFFF';
  const btnBg = isValidHexColor(banner.btnBgColor) ? banner.btnBgColor : fg;
  const btnFg =
    isValidHexColor(banner.btnFgColor) && isAccessibleContrast(banner.btnFgColor, btnBg, 4.5)
      ? banner.btnFgColor
      : isAccessibleContrast('#FFFFFF', btnBg, 4.5)
      ? '#FFFFFF'
      : '#111111';
  const eyebrow =
    isValidHexColor(banner.accentColor) && isAccessibleContrast(banner.accentColor, bg, 3.0)
      ? banner.accentColor
      : fg;

  const isDarkBg = getRelativeLuminance(bg) < 0.35;
  return {
    bg,
    fg,
    muted: isDarkBg ? '#E5E7EB' : '#374151',
    eyebrow,
    btnBg,
    btnFg,
    mediaBg: isDarkBg ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)',
    border: isDarkBg ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.08)',
  };
}

export function resolveCategoryTheme(cat: {
  themePreset?: CategoryThemePreset | string;
  bgColor?: string | null;
  fgColor?: string | null;
}, fallbackIndex = 0): { bg: string; border: string; fg: string; countColor: string; ring: string } {
  const keys: Array<Exclude<CategoryThemePreset, 'custom'>> = ['gold', 'sage', 'teal', 'coral', 'blue'];
  const presetKey =
    cat.themePreset && cat.themePreset !== 'custom' && cat.themePreset in CATEGORY_THEME_PRESETS
      ? (cat.themePreset as Exclude<CategoryThemePreset, 'custom'>)
      : keys[fallbackIndex % keys.length];
  const base = CATEGORY_THEME_PRESETS[presetKey];

  if (cat.themePreset === 'custom' && isValidHexColor(cat.bgColor)) {
    const bg = cat.bgColor;
    const fg =
      isValidHexColor(cat.fgColor) && isAccessibleContrast(cat.fgColor, bg, 4.5)
        ? cat.fgColor
        : isAccessibleContrast('#111111', bg, 4.5)
        ? '#111111'
        : '#FFFFFF';
    const isDark = getRelativeLuminance(bg) < 0.35;
    return {
      bg,
      border: isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.12)',
      fg,
      countColor: isDark ? '#F3F4F6' : '#374151',
      ring: isDark ? '#F5A623' : fg,
    };
  }

  return {
    bg: base.bg,
    border: base.border,
    fg: base.fg,
    countColor: base.countColor,
    ring: base.ring,
  };
}

/**
 * Validates that a banner target reference resolves strictly to a safe internal Boricart route.
 */
export function buildSafeInternalRoute(
  targetType: 'product' | 'bundle' | 'category' | 'shop',
  targetRef: string
): { page: string; params: Record<string, string>; href: string } | null {
  const clean = String(targetRef || '').trim();
  if (/[<>"'`\\]/.test(clean) || /^https?:\/\//i.test(clean) || /^javascript:/i.test(clean) || clean.includes('..')) {
    return null;
  }
  if (targetType === 'shop') {
    const allowed = new Set(['', 'all', 'single', 'bundle']);
    if (!allowed.has(clean.toLowerCase())) return null;
    const filter = clean.toLowerCase();
    return {
      page: 'shop',
      params: filter === 'single' || filter === 'bundle' ? { filter } : {},
      href: filter === 'single' || filter === 'bundle' ? `/shop?filter=${filter}` : '/shop',
    };
  }
  if (!/^[a-zA-Z0-9_-]{2,96}$/.test(clean)) return null;
  if (targetType === 'product') {
    return { page: 'product', params: { slug: clean }, href: `/product/${clean}` };
  }
  if (targetType === 'bundle') {
    return { page: 'offer', params: { slug: clean }, href: `/offers/${clean}` };
  }
  if (targetType === 'category') {
    return { page: 'category', params: { slug: clean, categoryId: clean }, href: `/category/${clean}` };
  }
  return null;
}

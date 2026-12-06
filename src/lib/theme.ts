import { first, safe } from './db';

export const FONTS: Record<string, string> = {
  'Montserrat': 'Montserrat:wght@400;500;600;700;800',
  'Be Vietnam Pro': 'Be+Vietnam+Pro:wght@400;500;600;700;800',
  'Inter': 'Inter:wght@400;500;600;700',
  'Nunito Sans': 'Nunito+Sans:wght@400;600;700;800',
  'Roboto': 'Roboto:wght@400;500;700;900',
};
export interface Theme {
  navy: string; brand: string; cyan: string; accent: string;
  font: string;
  buttonStyle: 'pill' | 'rounded' | 'square';
  headerStyle: 'light' | 'dark';
  logoLight: string; logoDark: string; icon: string;
}
export const DEFAULT_THEME: Theme = {
  navy: '#102A43', brand: '#2563EB', cyan: '#22C7D6', accent: '#FF7A35',
  font: 'Montserrat', buttonStyle: 'rounded', headerStyle: 'light',
  logoLight: '/logos/go47-logo-full.png', logoDark: '/logos/go47-logo-full-white.png', icon: '/logos/go47-icon.png',
};
const HEX = /^#[0-9a-fA-F]{6}$/;
const URLISH = /^(\/[\w\-./]*|https:\/\/[^\s"'<>]+)$/;

/** Làm sạch dữ liệu theme (chặn chèn CSS/HTML) */
export function sanitizeTheme(raw: Partial<Theme> | null | undefined): Theme {
  const t = { ...DEFAULT_THEME, ...(raw ?? {}) };
  for (const k of ['navy', 'brand', 'cyan', 'accent'] as const) if (!HEX.test(t[k])) t[k] = DEFAULT_THEME[k];
  if (!FONTS[t.font]) t.font = DEFAULT_THEME.font;
  if (!['pill', 'rounded', 'square'].includes(t.buttonStyle)) t.buttonStyle = 'rounded';
  if (!['light', 'dark'].includes(t.headerStyle)) t.headerStyle = 'light';
  for (const k of ['logoLight', 'logoDark', 'icon'] as const) if (!URLISH.test(t[k])) t[k] = DEFAULT_THEME[k];
  return t;
}
export const themeCss = (t: Theme) =>
  `:root{--c-navy:${t.navy};--c-brand:${t.brand};--c-cyan:${t.cyan};--c-accent:${t.accent};` +
  `--font-body:'${t.font}';--r-btn:${{ pill: '999px', rounded: '12px', square: '4px' }[t.buttonStyle]}}`;
export const fontHref = (t: Theme) => `https://fonts.googleapis.com/css2?family=${FONTS[t.font]}&display=swap`;

export async function getTheme(db: D1Database): Promise<Theme> {
  const row = await safe(() => first<{ value: string }>(db, "SELECT value FROM settings WHERE key='theme'"), null);
  try { return sanitizeTheme(row ? JSON.parse(row.value) : {}); } catch { return DEFAULT_THEME; }
}

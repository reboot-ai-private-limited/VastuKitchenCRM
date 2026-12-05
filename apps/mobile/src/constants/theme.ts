// Tokens copied from apps/web/app/globals.css (see docs/mobile/02-design-system.md). No raw hex outside this file.
export const colors = {
  background: '#ffffff',
  pageSoft: '#f6f8f7',
  foreground: '#0f1c1a',
  inkDeep: '#172b26',
  inkMuted: '#52645e',
  card: '#ffffff',
  cardBorder: '#dce5e1',
  primary: '#0e8f78',
  tealStrong: '#087a67',
  primaryPressed: '#0b7563',
  primarySoft: '#e4f5f0',
  primaryForeground: '#ffffff',
  muted: '#f0f5f4',
  mutedForeground: '#566865',
  border: '#dce6e3',
  input: '#cbd8d4',
  destructive: '#c0392b',
  destructiveSoft: '#fbe9e7',
  placeholder: '#9a8b7e',
  backdrop: 'rgba(15, 28, 26, 0.42)',
} as const;

/** WhatsApp-style template preview bubble palette (matches apps/web TemplatePreview). */
export const whatsappPreview = {
  wallpaper: '#e5ddd5',
  bubble: '#ffffff',
  mediaPlaceholder: 'rgba(0, 0, 0, 0.05)',
  highlightBg: '#fde68a',
  highlightFg: '#451a03',
  link: '#0284c7',
  check: '#0ea5e9',
  overlayClose: 'rgba(0, 0, 0, 0.6)',
} as const;

export const tone = {
  info: { fg: '#1d5fa8', bg: '#e8f1fb' },
  success: { fg: '#1e7a46', bg: '#e7f5ec' },
  warning: { fg: '#9a6200', bg: '#fdf3dc' },
  danger: { fg: '#b3261e', bg: '#fbe9e7' },
  neutral: { fg: '#4a5b58', bg: '#edf2f1' },
  violet: { fg: '#5b3fa6', bg: '#efeafb' },
  orange: { fg: '#a24a10', bg: '#fcebdd' },
  accent: { fg: '#0b7563', bg: '#e4f5f0' },
} as const;
export type Tone = keyof typeof tone;

/** Leads screen palette. `muted` and the badge text colours are dark enough for small text. */
export const crm = {
  background: '#f7f8f7',
  surface: '#ffffff',
  primary: '#138a72',
  primaryDark: '#106b59',
  heading: '#172b25',
  body: '#46564f',
  muted: '#66716b',
  border: '#e5eae7',
  danger: '#b23a3a',
  dangerSoft: '#faeeee',
  neutral: '#eef2ef',
} as const;

export const stageTone = {
  neutral: { fg: '#46564f', bg: '#eef2ef' },
  contact: { fg: '#3f5666', bg: '#e8eef2' },
  site: { fg: '#574784', bg: '#efebf6' },
  proposal: { fg: '#805718', bg: '#f8f0e1' },
  won: { fg: '#1c5e40', bg: '#e2f1e9' },
  closed: { fg: '#5c6762', bg: '#eef0ef' },
} as const;
export type StageTone = keyof typeof stageTone;

export const radius = { sm: 6, md: 8, lg: 10, xl: 14, '2xl': 18, '3xl': 22, full: 9999 } as const;
export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48, 16: 64 } as const;
export const hit = 48;
export const control = { sm: 48, md: 48, lg: 52 } as const;

export const shadow = {
  card: {
    shadowColor: '#0f2823',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 2,
  },
  sheet: {
    shadowColor: '#0f2823',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.14,
    shadowRadius: 16,
    elevation: 8,
  },
} as const;

export const font = {
  regular: 'Roboto_400Regular',
  medium: 'Roboto_500Medium',
  semibold: 'Roboto_600SemiBold',
  bold: 'Roboto_700Bold',
} as const;

export const type = {
  title: { fontSize: 22, lineHeight: 30, fontFamily: font.semibold, letterSpacing: -0.3 },
  section: { fontSize: 16, lineHeight: 24, fontFamily: font.semibold },
  body: { fontSize: 15, lineHeight: 22, fontFamily: font.regular },
  label: { fontSize: 15, lineHeight: 22, fontFamily: font.medium },
  caption: { fontSize: 12, lineHeight: 18, fontFamily: font.medium },
  counter: { fontSize: 26, lineHeight: 36, fontFamily: font.semibold },
} as const;

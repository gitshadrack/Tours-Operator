import type {
  TenantAppearance,
  ThemeFontFamily,
  ThemeFontSize,
  ThemeFontStyle,
  ThemeIconStyle,
  ThemePaletteId,
} from '../types';

export const DEFAULT_TENANT_APPEARANCE: TenantAppearance = {
  palette: 'emerald',
  fontFamily: 'modern',
  fontSize: 'normal',
  fontStyle: 'regular',
  iconStyle: 'standard',
};

export interface PalettePreset {
  id: ThemePaletteId;
  label: string;
  description: string;
  swatch: string;
  swatchLight: string;
  shades: Record<string, string>;
}

export const THEME_PALETTES: PalettePreset[] = [
  {
    id: 'emerald',
    label: 'Safari Emerald',
    description: 'Deep forest green (default)',
    swatch: '#065f46',
    swatchLight: '#ecfdf5',
    shades: {
      50: '#ecfdf5',
      100: '#d1fae5',
      200: '#a7f3d0',
      300: '#6ee7b7',
      400: '#34d399',
      500: '#10b981',
      600: '#059669',
      700: '#047857',
      800: '#065f46',
      900: '#064e3b',
      950: '#022c22',
    },
  },
  {
    id: 'ocean',
    label: 'Indian Ocean',
    description: 'Coastal teal & marine blue',
    swatch: '#0e7490',
    swatchLight: '#ecfeff',
    shades: {
      50: '#ecfeff',
      100: '#cffafe',
      200: '#a5f3fc',
      300: '#67e8f9',
      400: '#22d3ee',
      500: '#06b6d4',
      600: '#0891b2',
      700: '#0e7490',
      800: '#155e75',
      900: '#164e63',
      950: '#083344',
    },
  },
  {
    id: 'slate',
    label: 'Executive Indigo',
    description: 'Refined corporate navy-blue',
    swatch: '#3730a3',
    swatchLight: '#eef2ff',
    shades: {
      50: '#eef2ff',
      100: '#e0e7ff',
      200: '#c7d2fe',
      300: '#a5b4fc',
      400: '#818cf8',
      500: '#6366f1',
      600: '#4f46e5',
      700: '#4338ca',
      800: '#3730a3',
      900: '#312e81',
      950: '#1e1b4b',
    },
  },
  {
    id: 'terracotta',
    label: 'Rift Terracotta',
    description: 'Warm earth & canyon rust',
    swatch: '#9a3412',
    swatchLight: '#fff7ed',
    shades: {
      50: '#fff7ed',
      100: '#ffedd5',
      200: '#fed7aa',
      300: '#fdba74',
      400: '#fb923c',
      500: '#f97316',
      600: '#ea580c',
      700: '#c2410c',
      800: '#9a3412',
      900: '#7c2d12',
      950: '#431407',
    },
  },
  {
    id: 'amber',
    label: 'Savannah Bronze',
    description: 'Golden amber & warm ochre',
    swatch: '#92400e',
    swatchLight: '#fffbeb',
    shades: {
      50: '#fffbeb',
      100: '#fef3c7',
      200: '#fde68a',
      300: '#fcd34d',
      400: '#fbbf24',
      500: '#f59e0b',
      600: '#d97706',
      700: '#b45309',
      800: '#92400e',
      900: '#78350f',
      950: '#451a03',
    },
  },
  {
    id: 'plum',
    label: 'Highland Plum',
    description: 'Deep botanical berry & slate',
    swatch: '#6b21a8',
    swatchLight: '#faf5ff',
    shades: {
      50: '#faf5ff',
      100: '#f3e8ff',
      200: '#e9d5ff',
      300: '#d8b4fe',
      400: '#c084fc',
      500: '#a855f7',
      600: '#9333ea',
      700: '#7e22ce',
      800: '#6b21a8',
      900: '#581c87',
      950: '#3b0764',
    },
  },
];

export interface FontPreset {
  id: ThemeFontFamily;
  label: string;
  description: string;
  display: string;
  sans: string;
}

export const THEME_FONTS: FontPreset[] = [
  {
    id: 'modern',
    label: 'Modern Travel',
    description: 'Plus Jakarta Sans + DM Sans',
    display: "'Plus Jakarta Sans', system-ui, sans-serif",
    sans: "'DM Sans', system-ui, sans-serif",
  },
  {
    id: 'clean',
    label: 'Minimal Clean',
    description: 'Inter throughout',
    display: "'Inter', system-ui, sans-serif",
    sans: "'Inter', system-ui, sans-serif",
  },
  {
    id: 'humanist',
    label: 'Friendly Rounded',
    description: 'Outfit + Nunito Sans',
    display: "'Outfit', system-ui, sans-serif",
    sans: "'Nunito Sans', system-ui, sans-serif",
  },
  {
    id: 'classic',
    label: 'Executive Serif',
    description: 'Georgia Serif + Inter',
    display: "Georgia, 'Times New Roman', serif",
    sans: "'Inter', system-ui, sans-serif",
  },
  {
    id: 'editorial',
    label: 'Luxury Editorial',
    description: 'Playfair Display + Source Sans 3',
    display: "'Playfair Display', Georgia, serif",
    sans: "'Source Sans 3', system-ui, sans-serif",
  },
];

export const THEME_FONT_SIZES: Array<{ id: ThemeFontSize; label: string; detail: string }> = [
  { id: 'compact', label: 'Compact', detail: '15px · Higher density' },
  { id: 'normal', label: 'Normal', detail: '16px · Balanced default' },
  { id: 'comfortable', label: 'Comfortable', detail: '17px · Easier reading' },
];

export const THEME_FONT_STYLES: Array<{ id: ThemeFontStyle; label: string; detail: string }> = [
  { id: 'regular', label: 'Regular', detail: 'Standard weight & spacing' },
  { id: 'crisp', label: 'Crisp', detail: 'Tighter display tracking' },
  { id: 'bold', label: 'Bold', detail: 'Stronger heading emphasis' },
];

export const THEME_ICON_STYLES: Array<{ id: ThemeIconStyle; label: string; detail: string }> = [
  { id: 'thin', label: 'Light Line', detail: 'Refined 1.4px strokes' },
  { id: 'standard', label: 'Standard', detail: 'Balanced 2px strokes' },
  { id: 'bold', label: 'Bold', detail: 'Chunky 2.5px strokes' },
  { id: 'tinted', label: 'Accent Tint', detail: 'Tinted workspace icons' },
];

export function normalizeAppearance(raw?: Partial<TenantAppearance> | null): TenantAppearance {
  const palette = THEME_PALETTES.some((p) => p.id === raw?.palette)
    ? (raw!.palette as ThemePaletteId)
    : DEFAULT_TENANT_APPEARANCE.palette;
  const fontFamily = THEME_FONTS.some((f) => f.id === raw?.fontFamily)
    ? (raw!.fontFamily as ThemeFontFamily)
    : DEFAULT_TENANT_APPEARANCE.fontFamily;
  const fontSize: ThemeFontSize =
    raw?.fontSize === 'compact' || raw?.fontSize === 'normal' || raw?.fontSize === 'comfortable'
      ? raw.fontSize
      : DEFAULT_TENANT_APPEARANCE.fontSize;
  const fontStyle: ThemeFontStyle =
    raw?.fontStyle === 'regular' || raw?.fontStyle === 'crisp' || raw?.fontStyle === 'bold'
      ? raw.fontStyle
      : DEFAULT_TENANT_APPEARANCE.fontStyle;
  const iconStyle: ThemeIconStyle =
    raw?.iconStyle === 'thin' ||
    raw?.iconStyle === 'standard' ||
    raw?.iconStyle === 'bold' ||
    raw?.iconStyle === 'tinted'
      ? raw.iconStyle
      : DEFAULT_TENANT_APPEARANCE.iconStyle;
  return { palette, fontFamily, fontSize, fontStyle, iconStyle };
}

export function applyTenantAppearance(appearance?: Partial<TenantAppearance> | null): void {
  if (typeof document === 'undefined') return;
  const norm = normalizeAppearance(appearance);
  const root = document.documentElement;
  const paletteObj = THEME_PALETTES.find((p) => p.id === norm.palette) || THEME_PALETTES[0];
  const fontObj = THEME_FONTS.find((f) => f.id === norm.fontFamily) || THEME_FONTS[0];

  for (const [shade, hex] of Object.entries(paletteObj.shades)) {
    root.style.setProperty(`--color-emerald-${shade}`, hex);
  }
  root.style.setProperty('--font-display', fontObj.display);
  root.style.setProperty('--font-sans', fontObj.sans);
  root.setAttribute('data-theme-palette', norm.palette);
  root.setAttribute('data-font-size', norm.fontSize);
  root.setAttribute('data-font-style', norm.fontStyle);
  root.setAttribute('data-icon-style', norm.iconStyle);
}

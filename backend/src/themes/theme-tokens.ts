/**
 * The whitelist of theme tokens. A theme is data: only these keys are accepted and every value is checked
 * against a strict pattern, so a theme can never inject arbitrary CSS.
 *
 * Colour keys map to Angular Material 3 system variables (`--mat-sys-<key>`) on the client.
 */
export const COLOR_TOKENS = [
  'primary',
  'on-primary',
  'primary-container',
  'on-primary-container',
  'secondary',
  'on-secondary',
  'secondary-container',
  'on-secondary-container',
  'tertiary',
  'on-tertiary',
  'tertiary-container',
  'on-tertiary-container',
  'error',
  'on-error',
  'error-container',
  'on-error-container',
  'background',
  'on-background',
  'surface',
  'on-surface',
  'surface-variant',
  'on-surface-variant',
  'surface-container-lowest',
  'surface-container-low',
  'surface-container',
  'surface-container-high',
  'surface-container-highest',
  'surface-dim',
  'surface-bright',
  'inverse-surface',
  'inverse-on-surface',
  'inverse-primary',
  'outline',
  'outline-variant',
  'shadow',
  'scrim',
] as const;

export type ColorToken = (typeof COLOR_TOKENS)[number];

/** Font choices are system font stacks only: no external font downloads. */
export const FONT_CHOICES = [
  { id: 'system', label: 'System UI', stack: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
  { id: 'humanist', label: 'Humanist', stack: '"Gill Sans", "Trebuchet MS", Calibri, sans-serif' },
  { id: 'serif', label: 'Serif', stack: 'Georgia, Cambria, "Times New Roman", serif' },
  { id: 'mono', label: 'Monospace', stack: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace' },
] as const;

export const RADIUS_RANGE = { min: 0, max: 28 } as const;

export interface ThemeTokens {
  colors: Record<ColorToken, string>;
  radius: number;
  font: string;
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Returns a list of problems, empty when the tokens are valid. */
export function validateThemeTokens(input: unknown): string[] {
  const errors: string[] = [];
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return ['tokens must be an object'];
  const tokens = input as Record<string, unknown>;

  const allowedTop = new Set(['colors', 'radius', 'font']);
  for (const key of Object.keys(tokens)) if (!allowedTop.has(key)) errors.push(`Unknown token group "${key}"`);

  const colors = tokens['colors'];
  if (typeof colors !== 'object' || colors === null || Array.isArray(colors)) {
    errors.push('colors must be an object');
  } else {
    const allowed = new Set<string>(COLOR_TOKENS);
    for (const key of Object.keys(colors)) if (!allowed.has(key)) errors.push(`Unknown colour token "${key}"`);
    for (const key of COLOR_TOKENS) {
      const value = (colors as Record<string, unknown>)[key];
      if (typeof value !== 'string' || !HEX.test(value)) errors.push(`colors.${key} must be a hex colour like #1a2b3c`);
    }
  }

  const radius = tokens['radius'];
  if (!Number.isInteger(radius) || (radius as number) < RADIUS_RANGE.min || (radius as number) > RADIUS_RANGE.max) {
    errors.push(`radius must be a whole number from ${RADIUS_RANGE.min} to ${RADIUS_RANGE.max}`);
  }

  const font = tokens['font'];
  if (!FONT_CHOICES.some((f) => f.id === font)) {
    errors.push(`font must be one of: ${FONT_CHOICES.map((f) => f.id).join(', ')}`);
  }
  return errors;
}

/** WCAG relative luminance contrast ratio between two hex colours. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, b2] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b2;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Pairs whose text must stay readable. Used for warnings in the editor (contrast below 4.5:1). */
export const CONTRAST_PAIRS: Array<[ColorToken, ColorToken]> = [
  ['on-primary', 'primary'],
  ['on-primary-container', 'primary-container'],
  ['on-secondary', 'secondary'],
  ['on-secondary-container', 'secondary-container'],
  ['on-tertiary', 'tertiary'],
  ['on-error', 'error'],
  ['on-error-container', 'error-container'],
  ['on-background', 'background'],
  ['on-surface', 'surface'],
  ['on-surface-variant', 'surface-variant'],
  ['inverse-on-surface', 'inverse-surface'],
];

export function contrastWarnings(colors: Record<ColorToken, string>): string[] {
  return CONTRAST_PAIRS.filter(([fg, bg]) => contrastRatio(colors[fg], colors[bg]) < 4.5).map(
    ([fg, bg]) => `${fg} on ${bg} has contrast ${contrastRatio(colors[fg], colors[bg]).toFixed(2)}:1 (aim for 4.5:1)`,
  );
}

export const LIGHT_THEME: ThemeTokens = {
  radius: 12,
  font: 'system',
  colors: {
    primary: '#6750a4',
    'on-primary': '#ffffff',
    'primary-container': '#eaddff',
    'on-primary-container': '#21005d',
    secondary: '#625b71',
    'on-secondary': '#ffffff',
    'secondary-container': '#e8def8',
    'on-secondary-container': '#1d192b',
    tertiary: '#7d5260',
    'on-tertiary': '#ffffff',
    'tertiary-container': '#ffd8e4',
    'on-tertiary-container': '#31111d',
    error: '#b3261e',
    'on-error': '#ffffff',
    'error-container': '#f9dedc',
    'on-error-container': '#410e0b',
    background: '#fef7ff',
    'on-background': '#1d1b20',
    surface: '#fef7ff',
    'on-surface': '#1d1b20',
    'surface-variant': '#e7e0ec',
    'on-surface-variant': '#49454f',
    'surface-container-lowest': '#ffffff',
    'surface-container-low': '#f7f2fa',
    'surface-container': '#f3edf7',
    'surface-container-high': '#ece6f0',
    'surface-container-highest': '#e6e0e9',
    'surface-dim': '#ded8e1',
    'surface-bright': '#fef7ff',
    'inverse-surface': '#322f35',
    'inverse-on-surface': '#f5eff7',
    'inverse-primary': '#d0bcff',
    outline: '#79747e',
    'outline-variant': '#cac4d0',
    shadow: '#000000',
    scrim: '#000000',
  },
};

export const DARK_THEME: ThemeTokens = {
  radius: 12,
  font: 'system',
  colors: {
    primary: '#d0bcff',
    'on-primary': '#381e72',
    'primary-container': '#4f378b',
    'on-primary-container': '#eaddff',
    secondary: '#ccc2dc',
    'on-secondary': '#332d41',
    'secondary-container': '#4a4458',
    'on-secondary-container': '#e8def8',
    tertiary: '#efb8c8',
    'on-tertiary': '#492532',
    'tertiary-container': '#633b48',
    'on-tertiary-container': '#ffd8e4',
    error: '#f2b8b5',
    'on-error': '#601410',
    'error-container': '#8c1d18',
    'on-error-container': '#f9dedc',
    background: '#141218',
    'on-background': '#e6e0e9',
    surface: '#141218',
    'on-surface': '#e6e0e9',
    'surface-variant': '#49454f',
    'on-surface-variant': '#cac4d0',
    'surface-container-lowest': '#0f0d13',
    'surface-container-low': '#1d1b20',
    'surface-container': '#211f26',
    'surface-container-high': '#2b2930',
    'surface-container-highest': '#36343b',
    'surface-dim': '#141218',
    'surface-bright': '#3b383e',
    'inverse-surface': '#e6e0e9',
    'inverse-on-surface': '#322f35',
    'inverse-primary': '#6750a4',
    outline: '#938f99',
    'outline-variant': '#49454f',
    shadow: '#000000',
    scrim: '#000000',
  },
};

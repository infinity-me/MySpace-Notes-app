import { FontFamilyKey, MorphismStyle } from '../types/models';
import { Platform } from 'react-native';

export interface AccentPreset {
  id: string;
  name: string;
  light: string;
  dark: string;
  softLight: string;
  softDark: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  {
    id: 'lavender',
    name: 'Muted Lavender',
    light: '#6D68B5',
    dark: '#9D97FF',
    softLight: '#ECEAF9',
    softDark: '#262445',
  },
  {
    id: 'indigo',
    name: 'Calm Indigo',
    light: '#4F5D95',
    dark: '#8EA2F2',
    softLight: '#E8ECF7',
    softDark: '#20263D',
  },
  {
    id: 'mint',
    name: 'Muted Mint',
    light: '#3E8473',
    dark: '#75C9B4',
    softLight: '#E6F4F0',
    softDark: '#1C332D',
  },
  {
    id: 'rose',
    name: 'Warm Rose',
    light: '#A85C6F',
    dark: '#E596AA',
    softLight: '#F9EAEF',
    softDark: '#3A2129',
  },
  {
    id: 'amber',
    name: 'Warm Notebook Gold',
    light: '#B57424',
    dark: '#E8B168',
    softLight: '#FDF1DF',
    softDark: '#382B1B',
  },
  {
    id: 'slate',
    name: 'Nordic Slate',
    light: '#4D6173',
    dark: '#93AEC7',
    softLight: '#EAEFF4',
    softDark: '#212B35',
  },
];

export const NOTE_PASTEL_COLORS = [
  { id: 'none', name: 'Default', hex: null, darkHex: null },
  { id: 'linen', name: 'Warm Linen', hex: '#FBF7F0', darkHex: '#25221D' },
  { id: 'lavender', name: 'Soft Lavender', hex: '#F2EFFB', darkHex: '#252236' },
  { id: 'sage', name: 'Sage Mist', hex: '#EEF5F0', darkHex: '#1D2923' },
  { id: 'blush', name: 'Blush Petal', hex: '#FAF0F2', darkHex: '#2F2125' },
  { id: 'sky', name: 'Morning Sky', hex: '#EDF4FA', darkHex: '#1D2733' },
  { id: 'butter', name: 'Warm Cream', hex: '#FBF6E6', darkHex: '#2C271B' },
  { id: 'sand', name: 'Terracotta Sand', hex: '#F9EFE8', darkHex: '#2E231D' },
];

export const STICKY_COLORS = [
  '#FFF3B0', // warm butter
  '#FFD6E0', // soft rose
  '#D8F3DC', // sage mint
  '#DCE8FF', // sky blue
  '#EADCF8', // muted lavender
  '#FFE5CC', // soft peach
];

export interface GradientPreset {
  id: string;
  name: string;
  colors: [string, string];
  textColor: string;
}

export const NOTE_GRADIENTS: GradientPreset[] = [
  { id: 'dawn', name: 'Morning Mist', colors: ['#F8F5FF', '#EAE6FA'], textColor: '#1E1D2A' },
  { id: 'linen_gold', name: 'Warm Parchment', colors: ['#FDF9F1', '#F4E9D7'], textColor: '#262018' },
  { id: 'sage_breeze', name: 'Botanical Calm', colors: ['#EFF7F3', '#DCECE5'], textColor: '#182620' },
  { id: 'dusk_rose', name: 'Evening Rose', colors: ['#FCF1F4', '#F3DDE5'], textColor: '#291B20' },
  { id: 'twilight', name: 'Midnight Velvet', colors: ['#1A1C2E', '#2A2545'], textColor: '#F3F4FA' },
  { id: 'forest_night', name: 'Deep Pine', colors: ['#162220', '#203632'], textColor: '#ECF5F2' },
];

export interface WallpaperPreset {
  id: string;
  name: string;
  colors: [string, string, string];
  pattern: 'dots' | 'grid' | 'lines' | 'organic';
  textColor: string;
}

export const NOTE_WALLPAPERS: WallpaperPreset[] = [
  {
    id: 'paper_ruled',
    name: 'Editorial Ruled',
    colors: ['#FCFBF8', '#F8F5EE', '#F4F0E6'],
    pattern: 'lines',
    textColor: '#23211E',
  },
  {
    id: 'atelier_dots',
    name: 'Dot Grid Journal',
    colors: ['#FBF9F6', '#F5F2EC', '#EFEBE3'],
    pattern: 'dots',
    textColor: '#222120',
  },
  {
    id: 'blueprint_soft',
    name: 'Soft Architect Grid',
    colors: ['#F2F6FA', '#EAF1F8', '#E2ECF6'],
    pattern: 'grid',
    textColor: '#1B2531',
  },
  {
    id: 'aurora_veil',
    name: 'Aurora Veil',
    colors: ['#181B2C', '#242342', '#1C2E36'],
    pattern: 'organic',
    textColor: '#F4F6FB',
  },
  {
    id: 'obsidian_dots',
    name: 'Midnight Dot Grid',
    colors: ['#15161B', '#1A1C24', '#1E202B'],
    pattern: 'dots',
    textColor: '#F1F2F7',
  },
];

export const TAG_PALETTE = [
  '#6D68B5',
  '#3E8473',
  '#A85C6F',
  '#A6723B',
  '#4F5D95',
  '#5A7D5B',
  '#8C6D9B',
  '#6E7781',
];

export const MORPHISM_METADATA: Record<
  MorphismStyle,
  { name: string; tagline: string; description: string }
> = {
  minimal_flat: {
    name: 'Minimal Flat',
    tagline: 'Pure editorial clarity',
    description: 'Razor-clean surfaces, subtle 1px borders, effortless whitespace.',
  },
  glassmorphism: {
    name: 'Glassmorphism',
    tagline: 'Luminous translucent layers',
    description: 'Frosted translucent panes with crisp edge highlights.',
  },
  neumorphism: {
    name: 'Neumorphism',
    tagline: 'Soft sculpted relief',
    description: 'Tactile extruded surfaces with gentle dual-tone light & shadow.',
  },
  claymorphism: {
    name: 'Claymorphism',
    tagline: 'Plush soft-3D depth',
    description: 'Inflated rounded cards with playful warmth and cushioned borders.',
  },
  soft_material: {
    name: 'Soft Material',
    tagline: 'Tonal adaptive elevation',
    description: 'Harmonious tonal containers with crisp hierarchy and balance.',
  },
  skeuomorphic: {
    name: 'Skeuomorphic',
    tagline: 'Warm stationery craft',
    description: 'Paper-inspired surfaces, subtle bevels, and physical notebook charm.',
  },
  frosted_glass: {
    name: 'Modern Frosted Glass',
    tagline: 'Atmospheric mist',
    description: 'Deep atmospheric blur over ambient gradients with high readability.',
  },
  premium_dark: {
    name: 'Premium Dark UI',
    tagline: 'Obsidian midnight precision',
    description: 'OLED-deep charcoal surfaces with refined violet & mint highlights.',
  },
};

export function resolveFontFamily(key: FontFamilyKey): string | undefined {
  switch (key) {
    case 'serif':
      return Platform.select({ ios: 'Georgia', android: 'serif', default: 'serif' });
    case 'mono':
      return Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });
    case 'rounded':
      return Platform.select({
        ios: 'Avenir Next',
        android: 'sans-serif-medium',
        default: 'System',
      });
    case 'system':
    default:
      return undefined;
  }
}

export function getContrastTextColor(bgHex: string | null | undefined, fallback: string): string {
  if (!bgHex || !bgHex.startsWith('#') || (bgHex.length !== 7 && bgHex.length !== 4)) {
    return fallback;
  }
  let hex = bgHex.slice(1);
  if (hex.length === 3) {
    hex = hex
      .split('')
      .map((c) => c + c)
      .join('');
  }
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  // Relative luminance (WCAG)
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#1D1E24' : '#F4F5FA';
}

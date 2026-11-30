import {
  ACCENT_PRESETS,
  AccentPreset,
  resolveFontFamily,
} from './tokens';
import { AppSettings, MorphismStyle } from '../types/models';

export interface SurfaceStyleToken {
  backgroundColor: string;
  secondaryBackground: string;
  borderColor: string;
  borderWidth: number;
  shadowColor: string;
  shadowOpacity: number;
  shadowRadius: number;
  shadowOffset: { width: number; height: number };
  elevation: number;
  useBlur: boolean;
  blurIntensity: number;
  blurTint: 'light' | 'dark' | 'default';
  highlightEdgeColor?: string;
  neuLightShadowColor?: string;
  innerBorderColor?: string;
  isSkeuomorphic?: boolean;
}

export interface ThemeTokens {
  isDark: boolean;
  morphism: MorphismStyle;
  accent: string;
  accentSoft: string;
  accentOnAccent: string;
  background: string;
  backgroundSecondary: string;
  ambientGradient: [string, string, string];
  surface: string;
  surfaceElevated: string;
  surfaceInset: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  border: string;
  divider: string;
  danger: string;
  dangerSoft: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  cardToken: SurfaceStyleToken;
  elevatedToken: SurfaceStyleToken;
  pillToken: SurfaceStyleToken;
  navToken: SurfaceStyleToken;
  fontFamily: string | undefined;
  fontScale: number;
  radius: number;
  radiusSm: number;
  radiusLg: number;
  spacingUnit: number;
  shadowIntensity: number;
  transparencyLevel: number;
}

function getAccent(accentId: string, customHex: string | null, isDark: boolean): {
  accent: string;
  soft: string;
} {
  if (customHex && /^#[0-9A-Fa-f]{6}$/.test(customHex)) {
    return {
      accent: customHex,
      soft: isDark ? `${customHex}2B` : `${customHex}1E`,
    };
  }
  const preset: AccentPreset =
    ACCENT_PRESETS.find((p) => p.id === accentId) ?? ACCENT_PRESETS[0];
  return {
    accent: isDark ? preset.dark : preset.light,
    soft: isDark ? preset.softDark : preset.softLight,
  };
}

export function buildThemeTokens(
  settings: Pick<
    AppSettings,
    | 'morphismStyle'
    | 'accentId'
    | 'customAccentHex'
    | 'fontFamily'
    | 'textScale'
    | 'cornerRadius'
    | 'cardDensity'
    | 'transparencyLevel'
    | 'shadowIntensity'
  >,
  systemIsDark: boolean,
  themeMode: AppSettings['themeMode'],
  overrideMorphism?: MorphismStyle,
): ThemeTokens {
  const morphism = overrideMorphism ?? settings.morphismStyle;
  const resolvedDark =
    morphism === 'premium_dark'
      ? true
      : themeMode === 'system'
      ? systemIsDark
      : themeMode === 'dark';

  const { accent, soft: accentSoft } = getAccent(
    settings.accentId,
    settings.customAccentHex,
    resolvedDark,
  );

  const shadowMult = settings.shadowIntensity;
  const alphaMult = settings.transparencyLevel;
  const radius = settings.cornerRadius;
  const spacingUnit =
    settings.cardDensity === 'compact'
      ? 10
      : settings.cardDensity === 'airy'
      ? 18
      : 14;

  // Base palettes carefully crafted for warmth, contrast & calm readability
  let background = resolvedDark ? '#12131A' : '#FAF8F4';
  let backgroundSecondary = resolvedDark ? '#191B24' : '#F2EFE8';
  let ambientGradient: [string, string, string] = resolvedDark
    ? ['#111219', '#171926', '#131620']
    : ['#FAF8F4', '#F4F1EA', '#EFEBF4'];
  let surface = resolvedDark ? '#1B1D27' : '#FFFFFF';
  let surfaceElevated = resolvedDark ? '#232634' : '#FFFFFF';
  let surfaceInset = resolvedDark ? '#151720' : '#EFECE4';
  let text = resolvedDark ? '#F3F4F9' : '#1E1F26';
  let textSecondary = resolvedDark ? '#B7BACB' : '#555866';
  let textMuted = resolvedDark ? '#7F8499' : '#858896';
  let border = resolvedDark ? 'rgba(255,255,255,0.09)' : 'rgba(30,31,38,0.08)';
  let divider = resolvedDark ? 'rgba(255,255,255,0.06)' : 'rgba(30,31,38,0.06)';

  let cardToken: SurfaceStyleToken;
  let elevatedToken: SurfaceStyleToken;
  let pillToken: SurfaceStyleToken;
  let navToken: SurfaceStyleToken;

  switch (morphism) {
    case 'minimal_flat': {
      cardToken = {
        backgroundColor: surface,
        secondaryBackground: surfaceInset,
        borderColor: border,
        borderWidth: 1,
        shadowColor: '#000',
        shadowOpacity: 0,
        shadowRadius: 0,
        shadowOffset: { width: 0, height: 0 },
        elevation: 0,
        useBlur: false,
        blurIntensity: 0,
        blurTint: resolvedDark ? 'dark' : 'light',
      };
      elevatedToken = { ...cardToken, backgroundColor: surfaceElevated };
      pillToken = {
        ...cardToken,
        backgroundColor: surfaceInset,
        borderWidth: 0,
      };
      navToken = {
        ...cardToken,
        backgroundColor: resolvedDark ? '#151720' : '#FAF8F4',
        borderWidth: 1,
      };
      break;
    }

    case 'glassmorphism': {
      ambientGradient = resolvedDark
        ? ['#121321', '#1D1A33', '#13222B']
        : ['#F6F3FB', '#ECE9FA', '#EAF3F6'];
      const glassBg = resolvedDark
        ? `rgba(30, 33, 48, ${0.58 * alphaMult})`
        : `rgba(255, 255, 255, ${0.68 * alphaMult})`;
      const glassEdge = resolvedDark
        ? 'rgba(255, 255, 255, 0.16)'
        : 'rgba(255, 255, 255, 0.85)';
      surface = glassBg;
      surfaceElevated = resolvedDark
        ? `rgba(40, 44, 64, ${0.74 * alphaMult})`
        : `rgba(255, 255, 255, ${0.84 * alphaMult})`;
      cardToken = {
        backgroundColor: glassBg,
        secondaryBackground: resolvedDark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.55)',
        borderColor: glassEdge,
        borderWidth: 1,
        highlightEdgeColor: glassEdge,
        shadowColor: resolvedDark ? '#000000' : '#6A6E94',
        shadowOpacity: 0.1 * shadowMult,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 6 },
        elevation: 3,
        useBlur: true,
        blurIntensity: 38,
        blurTint: resolvedDark ? 'dark' : 'light',
      };
      elevatedToken = { ...cardToken, backgroundColor: surfaceElevated, blurIntensity: 48 };
      pillToken = {
        ...cardToken,
        blurIntensity: 24,
        shadowOpacity: 0.04 * shadowMult,
      };
      navToken = {
        ...cardToken,
        backgroundColor: resolvedDark ? 'rgba(20, 22, 34, 0.78)' : 'rgba(255, 255, 255, 0.78)',
        blurIntensity: 55,
      };
      break;
    }

    case 'frosted_glass': {
      ambientGradient = resolvedDark
        ? ['#0F131C', '#182130', '#1B182C']
        : ['#F2F5FA', '#EAEFF8', '#F4EEF7'];
      background = resolvedDark ? '#10141E' : '#F3F5FA';
      const frostBg = resolvedDark
        ? `rgba(26, 31, 45, ${0.72 * alphaMult})`
        : `rgba(252, 253, 255, ${0.78 * alphaMult})`;
      surface = frostBg;
      surfaceElevated = resolvedDark
        ? `rgba(34, 41, 58, ${0.84 * alphaMult})`
        : `rgba(255, 255, 255, ${0.9 * alphaMult})`;
      cardToken = {
        backgroundColor: frostBg,
        secondaryBackground: resolvedDark ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.65)',
        borderColor: resolvedDark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.92)',
        borderWidth: 1.2,
        shadowColor: resolvedDark ? '#000' : '#4E5A78',
        shadowOpacity: 0.08 * shadowMult,
        shadowRadius: 20,
        shadowOffset: { width: 0, height: 8 },
        elevation: 4,
        useBlur: true,
        blurIntensity: 62,
        blurTint: resolvedDark ? 'dark' : 'light',
      };
      elevatedToken = { ...cardToken, backgroundColor: surfaceElevated, blurIntensity: 72 };
      pillToken = { ...cardToken, blurIntensity: 36, shadowOpacity: 0.04 * shadowMult };
      navToken = {
        ...cardToken,
        backgroundColor: resolvedDark ? 'rgba(16, 20, 30, 0.85)' : 'rgba(248, 250, 255, 0.85)',
        blurIntensity: 70,
      };
      break;
    }

    case 'neumorphism': {
      background = resolvedDark ? '#1D202A' : '#ECEEF3';
      backgroundSecondary = resolvedDark ? '#1A1C25' : '#E5E8EF';
      ambientGradient = resolvedDark
        ? ['#1D202A', '#1D202A', '#1A1C25']
        : ['#ECEEF3', '#ECEEF3', '#E8EBF1'];
      surface = resolvedDark ? '#212430' : '#ECEEF3';
      surfaceElevated = resolvedDark ? '#252936' : '#F1F3F7';
      surfaceInset = resolvedDark ? '#191B24' : '#E2E5EC';
      cardToken = {
        backgroundColor: surface,
        secondaryBackground: surfaceInset,
        borderColor: resolvedDark ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.75)',
        borderWidth: 1,
        neuLightShadowColor: resolvedDark ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.9)',
        shadowColor: resolvedDark ? '#090A0E' : '#B8C0D0',
        shadowOpacity: 0.48 * shadowMult,
        shadowRadius: 12,
        shadowOffset: { width: 5, height: 6 },
        elevation: 6,
        useBlur: false,
        blurIntensity: 0,
        blurTint: resolvedDark ? 'dark' : 'light',
      };
      elevatedToken = { ...cardToken, backgroundColor: surfaceElevated, elevation: 8 };
      pillToken = {
        ...cardToken,
        backgroundColor: surfaceInset,
        shadowOpacity: 0.2 * shadowMult,
        elevation: 2,
      };
      navToken = { ...cardToken, elevation: 10 };
      break;
    }

    case 'claymorphism': {
      background = resolvedDark ? '#191B26' : '#F5F3FB';
      backgroundSecondary = resolvedDark ? '#202332' : '#ECE8F7';
      ambientGradient = resolvedDark
        ? ['#181A25', '#1E2030', '#181B27']
        : ['#F7F5FC', '#F0ECFA', '#F4F7FA'];
      surface = resolvedDark ? '#242738' : '#FFFFFF';
      surfaceElevated = resolvedDark ? '#2B2F44' : '#FFFFFF';
      surfaceInset = resolvedDark ? '#1D202D' : '#F0EDF8';
      cardToken = {
        backgroundColor: surface,
        secondaryBackground: surfaceInset,
        borderColor: resolvedDark ? 'rgba(255,255,255,0.1)' : 'rgba(120,115,170,0.14)',
        borderWidth: 1.5,
        innerBorderColor: resolvedDark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.9)',
        shadowColor: resolvedDark ? '#07080D' : '#8D86B8',
        shadowOpacity: 0.24 * shadowMult,
        shadowRadius: 18,
        shadowOffset: { width: 0, height: 10 },
        elevation: 8,
        useBlur: false,
        blurIntensity: 0,
        blurTint: resolvedDark ? 'dark' : 'light',
      };
      elevatedToken = { ...cardToken, backgroundColor: surfaceElevated, elevation: 10 };
      pillToken = { ...cardToken, elevation: 4, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } };
      navToken = { ...cardToken, elevation: 10 };
      break;
    }

    case 'soft_material': {
      background = resolvedDark ? '#14151B' : '#F7F6F2';
      backgroundSecondary = resolvedDark ? '#1C1E26' : '#EEEDE7';
      surface = resolvedDark ? '#1F212B' : '#FFFFFF';
      surfaceElevated = resolvedDark ? '#282B38' : '#FFFFFF';
      surfaceInset = resolvedDark ? '#262936' : '#EFECE5';
      cardToken = {
        backgroundColor: surface,
        secondaryBackground: surfaceInset,
        borderColor: 'transparent',
        borderWidth: 0,
        shadowColor: '#000',
        shadowOpacity: (resolvedDark ? 0.28 : 0.08) * shadowMult,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 3 },
        elevation: 3,
        useBlur: false,
        blurIntensity: 0,
        blurTint: resolvedDark ? 'dark' : 'light',
      };
      elevatedToken = {
        ...cardToken,
        backgroundColor: surfaceElevated,
        shadowOpacity: (resolvedDark ? 0.35 : 0.12) * shadowMult,
        elevation: 6,
      };
      pillToken = {
        ...cardToken,
        backgroundColor: surfaceInset,
        shadowOpacity: 0,
        elevation: 0,
      };
      navToken = { ...elevatedToken, backgroundColor: resolvedDark ? '#1B1D26' : '#FDFCF9' };
      break;
    }

    case 'skeuomorphic': {
      background = resolvedDark ? '#1B1815' : '#F4EFE4';
      backgroundSecondary = resolvedDark ? '#231F1B' : '#EAE1D0';
      ambientGradient = resolvedDark
        ? ['#1A1714', '#211D19', '#181512']
        : ['#F6F1E6', '#EFE7D6', '#EAE0CC'];
      surface = resolvedDark ? '#26221E' : '#FCF9F1';
      surfaceElevated = resolvedDark ? '#2F2A25' : '#FFFDF8';
      surfaceInset = resolvedDark ? '#1E1A17' : '#E7DEC9';
      text = resolvedDark ? '#F5EFE6' : '#262019';
      textSecondary = resolvedDark ? '#C5BAAC' : '#63584B';
      textMuted = resolvedDark ? '#8C8072' : '#8D8173';
      border = resolvedDark ? '#3D352E' : '#D9CEB8';
      divider = resolvedDark ? 'rgba(245,239,230,0.08)' : 'rgba(38,32,25,0.09)';
      cardToken = {
        backgroundColor: surface,
        secondaryBackground: surfaceInset,
        borderColor: border,
        borderWidth: 1.25,
        innerBorderColor: resolvedDark ? 'rgba(255,245,230,0.06)' : 'rgba(255,255,255,0.9)',
        shadowColor: '#2A2014',
        shadowOpacity: (resolvedDark ? 0.4 : 0.14) * shadowMult,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 4 },
        elevation: 4,
        useBlur: false,
        blurIntensity: 0,
        blurTint: resolvedDark ? 'dark' : 'light',
        isSkeuomorphic: true,
      };
      elevatedToken = { ...cardToken, backgroundColor: surfaceElevated, elevation: 6 };
      pillToken = { ...cardToken, backgroundColor: surfaceInset, elevation: 1 };
      navToken = { ...cardToken, backgroundColor: resolvedDark ? '#221E1A' : '#F4ECDC', elevation: 8 };
      break;
    }

    case 'premium_dark': {
      background = '#0B0C11';
      backgroundSecondary = '#12141D';
      ambientGradient = ['#0B0C11', '#111320', '#0D0F16'];
      surface = '#141620';
      surfaceElevated = '#1B1E2C';
      surfaceInset = '#0F1118';
      text = '#F5F6FC';
      textSecondary = '#B0B4C8';
      textMuted = '#6F758D';
      border = 'rgba(255,255,255,0.08)';
      divider = 'rgba(255,255,255,0.06)';
      cardToken = {
        backgroundColor: surface,
        secondaryBackground: surfaceInset,
        borderColor: 'rgba(157,151,255,0.14)',
        borderWidth: 1,
        highlightEdgeColor: 'rgba(255,255,255,0.07)',
        shadowColor: '#000000',
        shadowOpacity: 0.45 * shadowMult,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 6 },
        elevation: 5,
        useBlur: false,
        blurIntensity: 0,
        blurTint: 'dark',
      };
      elevatedToken = { ...cardToken, backgroundColor: surfaceElevated };
      pillToken = { ...cardToken, backgroundColor: surfaceInset, borderColor: border };
      navToken = { ...cardToken, backgroundColor: '#0F1119', borderColor: 'rgba(255,255,255,0.09)' };
      break;
    }
  }

  return {
    isDark: resolvedDark,
    morphism,
    accent,
    accentSoft,
    accentOnAccent: resolvedDark ? '#0E1017' : '#FFFFFF',
    background,
    backgroundSecondary,
    ambientGradient,
    surface,
    surfaceElevated,
    surfaceInset,
    text,
    textSecondary,
    textMuted,
    border,
    divider,
    danger: resolvedDark ? '#F07587' : '#C94256',
    dangerSoft: resolvedDark ? 'rgba(240,117,135,0.16)' : '#FBEAED',
    success: resolvedDark ? '#6AD0A6' : '#2E8B67',
    successSoft: resolvedDark ? 'rgba(106,208,166,0.16)' : '#E8F6F0',
    warning: resolvedDark ? '#E8B86B' : '#B87B24',
    warningSoft: resolvedDark ? 'rgba(232,184,107,0.16)' : '#FCF3E4',
    cardToken,
    elevatedToken,
    pillToken,
    navToken,
    fontFamily: resolveFontFamily(settings.fontFamily),
    fontScale: settings.textScale,
    radius,
    radiusSm: Math.max(6, Math.round(radius * 0.62)),
    radiusLg: Math.min(32, Math.round(radius * 1.35)),
    spacingUnit,
    shadowIntensity: shadowMult,
    transparencyLevel: alphaMult,
  };
}

import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { useTheme } from '../../theme/ThemeContext';
import { SurfaceStyleToken, ThemeTokens } from '../../theme/morphisms';

interface MorphSurfaceProps {
  children: React.ReactNode;
  variant?: 'card' | 'elevated' | 'pill' | 'nav';
  radius?: number;
  backgroundColorOverride?: string | null;
  tokensOverride?: ThemeTokens;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  noPadding?: boolean;
}

export function MorphSurface({
  children,
  variant = 'card',
  radius,
  backgroundColorOverride,
  tokensOverride,
  style,
  contentStyle,
  noPadding = false,
}: MorphSurfaceProps) {
  const { tokens: ctxTokens } = useTheme();
  const tokens = tokensOverride ?? ctxTokens;

  const surfaceToken: SurfaceStyleToken =
    variant === 'elevated'
      ? tokens.elevatedToken
      : variant === 'pill'
      ? tokens.pillToken
      : variant === 'nav'
      ? tokens.navToken
      : tokens.cardToken;

  const r =
    radius ??
    (variant === 'pill' ? tokens.radiusSm : variant === 'nav' ? tokens.radiusLg : tokens.radius);

  const bg = backgroundColorOverride || surfaceToken.backgroundColor;

  const outerShadow: ViewStyle = {
    borderRadius: r,
    backgroundColor: surfaceToken.useBlur && !backgroundColorOverride ? 'transparent' : bg,
    borderColor: surfaceToken.borderColor,
    borderWidth: surfaceToken.borderWidth,
    shadowColor: surfaceToken.shadowColor,
    shadowOpacity: surfaceToken.shadowOpacity,
    shadowRadius: surfaceToken.shadowRadius,
    shadowOffset: surfaceToken.shadowOffset,
    elevation: surfaceToken.elevation,
    overflow: surfaceToken.useBlur ? 'hidden' : 'visible',
  };

  if (surfaceToken.useBlur && !backgroundColorOverride) {
    return (
      <View style={[outerShadow, style]}>
        <BlurView
          intensity={surfaceToken.blurIntensity}
          tint={surfaceToken.blurTint}
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: bg },
          ]}
        />
        <View
          style={[
            {
              padding: noPadding ? 0 : tokens.spacingUnit,
              borderRadius: r,
            },
            contentStyle,
          ]}
        >
          {children}
        </View>
      </View>
    );
  }

  return (
    <View
      style={[
        outerShadow,
        surfaceToken.innerBorderColor
          ? {
              borderTopColor: surfaceToken.innerBorderColor,
              borderLeftColor: surfaceToken.innerBorderColor,
            }
          : null,
        {
          padding: noPadding ? 0 : tokens.spacingUnit,
        },
        style,
        contentStyle,
      ]}
    >
      {children}
    </View>
  );
}

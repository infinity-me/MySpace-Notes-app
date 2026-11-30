import React from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

interface MorphButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'soft' | 'ghost' | 'danger';
  icon?: React.ReactNode;
  disabled?: boolean;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}

export function MorphButton({
  label,
  onPress,
  variant = 'soft',
  icon,
  disabled = false,
  compact = false,
  style,
  textStyle,
}: MorphButtonProps) {
  const { tokens } = useTheme();

  const bg =
    variant === 'primary'
      ? tokens.accent
      : variant === 'danger'
      ? tokens.dangerSoft
      : variant === 'ghost'
      ? 'transparent'
      : tokens.accentSoft;

  const fg =
    variant === 'primary'
      ? tokens.accentOnAccent
      : variant === 'danger'
      ? tokens.danger
      : variant === 'ghost'
      ? tokens.textSecondary
      : tokens.accent;

  return (
    <Pressable
      disabled={disabled}
      onPress={() => {
        onPress();
      }}
      style={({ pressed }) => [
        styles.btn,
        {
          backgroundColor: bg,
          borderRadius: tokens.radiusSm,
          paddingVertical: compact ? 7 : 11,
          paddingHorizontal: compact ? 12 : 16,
          opacity: disabled ? 0.45 : pressed ? 0.78 : 1,
          transform: [{ scale: pressed ? 0.975 : 1 }],
          borderWidth: variant === 'ghost' ? 1 : 0,
          borderColor: tokens.border,
        },
        style,
      ]}
    >
      {icon}
      <Text
        style={[
          styles.label,
          {
            color: fg,
            fontFamily: tokens.fontFamily,
            fontSize: (compact ? 13 : 14) * tokens.fontScale,
            marginLeft: icon ? 6 : 0,
          },
          textStyle,
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontWeight: '600',
  },
});

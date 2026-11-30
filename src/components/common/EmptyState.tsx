import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { MorphButton } from './MorphButton';

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  icon,
  title,
  subtitle,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  const { tokens } = useTheme();
  return (
    <View style={styles.container}>
      <View style={[styles.badge, { backgroundColor: tokens.accentSoft }]}>
        {icon}
      </View>
      <Text
        style={[
          styles.title,
          { color: tokens.text, fontFamily: tokens.fontFamily },
        ]}
      >
        {title}
      </Text>
      <Text
        style={[
          styles.sub,
          { color: tokens.textSecondary, fontFamily: tokens.fontFamily },
        ]}
      >
        {subtitle}
      </Text>
      {actionLabel && onAction && (
        <MorphButton
          label={actionLabel}
          onPress={onAction}
          variant="primary"
          style={{ marginTop: 14 }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 42,
    paddingHorizontal: 28,
  },
  badge: {
    width: 56,
    height: 56,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 6,
  },
  sub: {
    fontSize: 13.5,
    lineHeight: 19,
    textAlign: 'center',
    maxWidth: 280,
  },
});

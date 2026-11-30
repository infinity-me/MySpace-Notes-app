import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AlertCircle, X } from 'lucide-react-native';
import { useTheme } from '../../theme/ThemeContext';
import { FriendlyError } from '../../utils/errors';

interface ErrorSnackbarProps {
  error: FriendlyError | null;
  onDismiss: () => void;
  onRetry?: () => void;
}

export const ErrorSnackbar: React.FC<ErrorSnackbarProps> = ({
  error,
  onDismiss,
  onRetry,
}) => {
  const { tokens } = useTheme();

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(onDismiss, 6000);
    return () => clearTimeout(timer);
  }, [error, onDismiss]);

  if (!error) return null;

  return (
    <View style={styles.wrapper} pointerEvents="box-none">
      <View
        style={[
          styles.banner,
          {
            backgroundColor: tokens.surfaceElevated,
            borderColor: tokens.danger,
            borderRadius: tokens.radiusSm,
          },
        ]}
      >
        <View style={[styles.iconWrap, { backgroundColor: tokens.dangerSoft }]}>
          <AlertCircle size={18} color={tokens.danger} />
        </View>
        <View style={styles.textWrap}>
          <Text style={[styles.title, { color: tokens.text }]} numberOfLines={1}>
            {error.title}
          </Text>
          <Text style={[styles.message, { color: tokens.textSecondary }]} numberOfLines={3}>
            {error.message}
          </Text>
        </View>
        {onRetry && error.retryable && (
          <Pressable
            onPress={onRetry}
            style={[styles.actionBtn, { backgroundColor: tokens.accentSoft }]}
          >
            <Text style={[styles.actionText, { color: tokens.accent }]}>Retry</Text>
          </Pressable>
        )}
        <Pressable onPress={onDismiss} hitSlop={8} style={styles.closeBtn}>
          <X size={16} color={tokens.textMuted} />
        </Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 84,
    zIndex: 999,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1.2,
    gap: 10,
    elevation: 6,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
  },
  message: {
    fontSize: 12,
    lineHeight: 16,
  },
  actionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  actionText: {
    fontSize: 12,
    fontWeight: '700',
  },
  closeBtn: {
    padding: 4,
  },
});

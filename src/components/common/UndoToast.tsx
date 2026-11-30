import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { RotateCcw, X } from 'lucide-react-native';
import { useAppData } from '../../state/AppDataContext';
import { useTheme } from '../../theme/ThemeContext';

export function UndoToast() {
  const { activeUndo, executeUndo, dismissUndo } = useAppData();
  const { tokens } = useTheme();

  if (!activeUndo) return null;

  return (
    <View style={styles.wrapper} pointerEvents="box-none">
      <View
        style={[
          styles.toast,
          {
            backgroundColor: tokens.isDark ? '#282B3B' : '#1E202B',
            borderRadius: tokens.radius,
          },
        ]}
      >
        <Text style={styles.label} numberOfLines={1}>
          {activeUndo.label}
        </Text>
        <View style={styles.actions}>
          <Pressable
            onPress={executeUndo}
            style={[styles.undoBtn, { backgroundColor: `${tokens.accent}33` }]}
          >
            <RotateCcw size={14} color={tokens.accent} />
            <Text style={[styles.undoText, { color: '#FFFFFF' }]}>Undo</Text>
          </Pressable>
          <Pressable onPress={dismissUndo} hitSlop={8}>
            <X size={16} color="#9FA4B8" />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    bottom: 92,
    left: 16,
    right: 16,
    zIndex: 99,
    alignItems: 'center',
  },
  toast: {
    width: '100%',
    maxWidth: 460,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    paddingHorizontal: 14,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  label: {
    color: '#F4F5FA',
    fontSize: 13.5,
    fontWeight: '500',
    flex: 1,
    marginRight: 10,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  undoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  undoText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
});

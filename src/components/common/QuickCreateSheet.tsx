import React from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  BookOpen,
  Camera,
  CheckSquare,
  Feather,
  FileText,
  KeyRound,
  Mic,
  Paperclip,
  StickyNote,
  X,
} from 'lucide-react-native';
import { useTheme } from '../../theme/ThemeContext';
import { MorphSurface } from './MorphSurface';

export type QuickCreateActionId =
  | 'text_note'
  | 'checklist'
  | 'journal'
  | 'memory'
  | 'story'
  | 'audio'
  | 'sticky'
  | 'document'
  | 'credential';

interface QuickCreateSheetProps {
  visible: boolean;
  onClose: () => void;
  onSelect: (action: QuickCreateActionId) => void;
}

const ITEMS: Array<{
  id: QuickCreateActionId;
  label: string;
  subtitle: string;
  color: string;
  Icon: React.ComponentType<{ size?: number; color?: string }>;
}> = [
  { id: 'text_note', label: 'Text Note', subtitle: 'Rich blank page', color: '#6D68B5', Icon: FileText },
  { id: 'checklist', label: 'Checklist', subtitle: 'Tasks & shopping', color: '#3E8473', Icon: CheckSquare },
  { id: 'journal', label: 'Journal Entry', subtitle: 'Daily reflection', color: '#5A7D5B', Icon: Feather },
  { id: 'memory', label: 'Memory', subtitle: 'Moments & photos', color: '#A85C6F', Icon: Camera },
  { id: 'story', label: 'Story', subtitle: 'Long-form chapters', color: '#8C6D9B', Icon: BookOpen },
  { id: 'audio', label: 'Audio Note', subtitle: 'Voice memo', color: '#4A7B9D', Icon: Mic },
  { id: 'sticky', label: 'Sticky Note', subtitle: 'Quick board pin', color: '#B68536', Icon: StickyNote },
  { id: 'document', label: 'Document', subtitle: 'PDF or attachment', color: '#4F5D95', Icon: Paperclip },
  { id: 'credential', label: 'Password', subtitle: 'Secure vault item', color: '#7D5C8A', Icon: KeyRound },
];

export function QuickCreateSheet({
  visible,
  onClose,
  onSelect,
}: QuickCreateSheetProps) {
  const { tokens } = useTheme();

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable onPress={(e) => e.stopPropagation()}>
          <MorphSurface variant="elevated" radius={tokens.radiusLg} style={styles.sheet}>
            <View style={styles.header}>
              <View>
                <Text style={[styles.title, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
                  Create Something New
                </Text>
                <Text style={[styles.sub, { color: tokens.textSecondary }]}>
                  Choose what belongs in your space right now
                </Text>
              </View>
              <Pressable onPress={onClose} hitSlop={12}>
                <X size={20} color={tokens.textMuted} />
              </Pressable>
            </View>

            <View style={styles.grid}>
              {ITEMS.map((item) => (
                <Pressable
                  key={item.id}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                    onClose();
                    onSelect(item.id);
                  }}
                  style={({ pressed }) => [
                    styles.tile,
                    {
                      backgroundColor: tokens.surfaceInset,
                      borderRadius: tokens.radius,
                      opacity: pressed ? 0.78 : 1,
                      transform: [{ scale: pressed ? 0.96 : 1 }],
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.iconCircle,
                      { backgroundColor: `${item.color}20` },
                    ]}
                  >
                    <item.Icon size={20} color={item.color} />
                  </View>
                  <Text
                    style={[
                      styles.tileLabel,
                      { color: tokens.text, fontFamily: tokens.fontFamily },
                    ]}
                    numberOfLines={1}
                  >
                    {item.label}
                  </Text>
                  <Text
                    style={[styles.tileSub, { color: tokens.textMuted }]}
                    numberOfLines={1}
                  >
                    {item.subtitle}
                  </Text>
                </Pressable>
              ))}
            </View>
          </MorphSurface>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 12, 18, 0.45)',
    justifyContent: 'flex-end',
    padding: 12,
  },
  sheet: {
    marginBottom: 8,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  sub: {
    fontSize: 12.5,
    marginTop: 2,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
  },
  tile: {
    width: '31.5%',
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 7,
  },
  tileLabel: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  tileSub: {
    fontSize: 10.5,
    marginTop: 1,
  },
});

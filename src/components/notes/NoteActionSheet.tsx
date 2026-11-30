import React, { useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  Archive,
  Copy,
  Eye,
  EyeOff,
  FolderInput,
  Heart,
  Lock,
  Palette,
  Pin,
  RotateCcw,
  Share2,
  Tag as TagIcon,
  Trash2,
  Unlock,
  X,
} from 'lucide-react-native';
import { Category, Folder, NoteListItem, Tag } from '../../types/models';
import { useTheme } from '../../theme/ThemeContext';
import { NOTE_PASTEL_COLORS, TAG_PALETTE } from '../../theme/tokens';
import { MorphSurface } from '../common/MorphSurface';
import { upsertTag } from '../../db/foldersRepo';

interface NoteActionSheetProps {
  visible: boolean;
  targetNotes: NoteListItem[];
  isTrashView: boolean;
  folders: Folder[];
  categories: Category[];
  tags: Tag[];
  onClose: () => void;
  onPinToggle: (pin: boolean) => void;
  onFavToggle: (fav: boolean) => void;
  onArchiveToggle: (archive: boolean) => void;
  onLockToggle: (lock: boolean) => void;
  onHideToggle: (hide: boolean) => void;
  onDuplicate: () => void;
  onMoveFolder: (folderId: string | null) => void;
  onChangeCategory: (categoryId: string | null) => void;
  onChangeColor: (colorHex: string | null) => void;
  onAddTag: (tagId: string) => void;
  onShare: () => void;
  onDelete: () => void;
  onRestore: () => void;
  onPermanentDelete: () => void;
}

export function NoteActionSheet({
  visible,
  targetNotes,
  isTrashView,
  folders,
  categories,
  tags,
  onClose,
  onPinToggle,
  onFavToggle,
  onArchiveToggle,
  onLockToggle,
  onHideToggle,
  onDuplicate,
  onMoveFolder,
  onChangeCategory,
  onChangeColor,
  onAddTag,
  onShare,
  onDelete,
  onRestore,
  onPermanentDelete,
}: NoteActionSheetProps) {
  const { tokens } = useTheme();
  const [subPanel, setSubPanel] = useState<'main' | 'folder' | 'category' | 'tag'>('main');
  const [newTagInput, setNewTagInput] = useState('');

  if (!visible || targetNotes.length === 0) return null;

  const first = targetNotes[0];
  const isSingle = targetNotes.length === 1;
  const allPinned = targetNotes.every((n) => n.isPinned);
  const allFav = targetNotes.every((n) => n.isFavourite);
  const allArchived = targetNotes.every((n) => n.isArchived);
  const allLocked = targetNotes.every((n) => n.isLocked);
  const allHidden = targetNotes.every((n) => n.isHidden);

  const handleClose = () => {
    setSubPanel('main');
    onClose();
  };

  const handleCreateTag = async () => {
    const clean = newTagInput.trim();
    if (!clean) return;
    const color = TAG_PALETTE[tags.length % TAG_PALETTE.length];
    const created = await upsertTag(clean, color);
    setNewTagInput('');
    onAddTag(created.id);
    handleClose();
  };

  const ActionRow = ({
    icon,
    label,
    danger = false,
    onPress,
  }: {
    icon: React.ReactNode;
    label: string;
    danger?: boolean;
    onPress: () => void;
  }) => (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: pressed ? tokens.surfaceInset : 'transparent' },
      ]}
    >
      {icon}
      <Text
        style={[
          styles.rowLabel,
          { color: danger ? tokens.danger : tokens.text, fontFamily: tokens.fontFamily },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );

  return (
    <Modal visible transparent animationType="slide" onRequestClose={handleClose}>
      <Pressable style={styles.backdrop} onPress={handleClose}>
        <Pressable onPress={(e) => e.stopPropagation()}>
          <MorphSurface variant="elevated" radius={tokens.radiusLg} style={styles.sheet}>
            <View style={styles.header}>
              <Text style={[styles.title, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
                {subPanel === 'main'
                  ? isSingle
                    ? first.title || 'Note Actions'
                    : `${targetNotes.length} Selected Notes`
                  : subPanel === 'folder'
                  ? 'Move to Folder'
                  : subPanel === 'category'
                  ? 'Assign Category'
                  : 'Add Tag'}
              </Text>
              <Pressable onPress={handleClose} hitSlop={10}>
                <X size={20} color={tokens.textMuted} />
              </Pressable>
            </View>

            {subPanel === 'main' && (
              <ScrollView style={{ maxHeight: 440 }} showsVerticalScrollIndicator={false}>
                {/* Quick Color Swatches */}
                {!isTrashView && (
                  <View style={styles.swatchSection}>
                    <View style={styles.swatchTitleRow}>
                      <Palette size={14} color={tokens.textSecondary} />
                      <Text style={[styles.swatchLabel, { color: tokens.textSecondary }]}>
                        Card Colour
                      </Text>
                    </View>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      <View style={styles.swatches}>
                        {NOTE_PASTEL_COLORS.map((c) => {
                          const active = isSingle && first.colorHex === c.hex;
                          return (
                            <Pressable
                              key={c.id}
                              onPress={() => {
                                onChangeColor(c.hex);
                                handleClose();
                              }}
                              style={[
                                styles.swatchDot,
                                {
                                  backgroundColor:
                                    (tokens.isDark ? c.darkHex : c.hex) ?? tokens.surfaceInset,
                                  borderColor: active ? tokens.accent : tokens.border,
                                  borderWidth: active ? 2.5 : 1,
                                },
                              ]}
                            />
                          );
                        })}
                      </View>
                    </ScrollView>
                  </View>
                )}

                {isTrashView ? (
                  <>
                    <ActionRow
                      icon={<RotateCcw size={18} color={tokens.accent} />}
                      label="Restore from Trash"
                      onPress={() => {
                        onRestore();
                        handleClose();
                      }}
                    />
                    <ActionRow
                      icon={<Trash2 size={18} color={tokens.danger} />}
                      label="Delete Permanently"
                      danger
                      onPress={() => {
                        Alert.alert(
                          'Delete Forever?',
                          'This action cannot be undone.',
                          [
                            { text: 'Cancel', style: 'cancel' },
                            {
                              text: 'Delete Forever',
                              style: 'destructive',
                              onPress: () => {
                                onPermanentDelete();
                                handleClose();
                              },
                            },
                          ],
                        );
                      }}
                    />
                  </>
                ) : (
                  <>
                    <ActionRow
                      icon={<Pin size={18} color={tokens.accent} />}
                      label={allPinned ? 'Unpin' : 'Pin to Top'}
                      onPress={() => {
                        onPinToggle(!allPinned);
                        handleClose();
                      }}
                    />
                    <ActionRow
                      icon={<Heart size={18} color="#C94256" />}
                      label={allFav ? 'Remove Favourite' : 'Add to Favourites'}
                      onPress={() => {
                        onFavToggle(!allFav);
                        handleClose();
                      }}
                    />
                    <ActionRow
                      icon={<FolderInput size={18} color={tokens.textSecondary} />}
                      label="Move to Folder…"
                      onPress={() => setSubPanel('folder')}
                    />
                    <ActionRow
                      icon={<Palette size={18} color={tokens.textSecondary} />}
                      label="Change Category…"
                      onPress={() => setSubPanel('category')}
                    />
                    <ActionRow
                      icon={<TagIcon size={18} color={tokens.textSecondary} />}
                      label="Add Tag…"
                      onPress={() => setSubPanel('tag')}
                    />
                    <ActionRow
                      icon={
                        allLocked ? (
                          <Unlock size={18} color={tokens.warning} />
                        ) : (
                          <Lock size={18} color={tokens.warning} />
                        )
                      }
                      label={allLocked ? 'Unlock Note(s)' : 'Lock with Encryption'}
                      onPress={() => {
                        onLockToggle(!allLocked);
                        handleClose();
                      }}
                    />
                    <ActionRow
                      icon={
                        allHidden ? (
                          <Eye size={18} color={tokens.textSecondary} />
                        ) : (
                          <EyeOff size={18} color={tokens.textSecondary} />
                        )
                      }
                      label={allHidden ? 'Unhide' : 'Hide from Listings'}
                      onPress={() => {
                        onHideToggle(!allHidden);
                        handleClose();
                      }}
                    />
                    <ActionRow
                      icon={<Archive size={18} color={tokens.textSecondary} />}
                      label={allArchived ? 'Unarchive' : 'Archive'}
                      onPress={() => {
                        onArchiveToggle(!allArchived);
                        handleClose();
                      }}
                    />
                    <ActionRow
                      icon={<Copy size={18} color={tokens.textSecondary} />}
                      label="Duplicate"
                      onPress={() => {
                        onDuplicate();
                        handleClose();
                      }}
                    />
                    <ActionRow
                      icon={<Share2 size={18} color={tokens.accent} />}
                      label="Share / Export…"
                      onPress={() => {
                        handleClose();
                        onShare();
                      }}
                    />
                    <ActionRow
                      icon={<Trash2 size={18} color={tokens.danger} />}
                      label="Move to Trash"
                      danger
                      onPress={() => {
                        onDelete();
                        handleClose();
                      }}
                    />
                  </>
                )}
              </ScrollView>
            )}

            {subPanel === 'folder' && (
              <ScrollView style={{ maxHeight: 340 }}>
                <ActionRow
                  icon={<FolderInput size={18} color={tokens.textMuted} />}
                  label="No Folder (Root)"
                  onPress={() => {
                    onMoveFolder(null);
                    handleClose();
                  }}
                />
                {folders.map((f) => (
                  <ActionRow
                    key={f.id}
                    icon={<FolderInput size={18} color={f.colorHex} />}
                    label={`${f.name}${f.isPrivate ? ' (Private)' : ''}`}
                    onPress={() => {
                      onMoveFolder(f.id);
                      handleClose();
                    }}
                  />
                ))}
              </ScrollView>
            )}

            {subPanel === 'category' && (
              <ScrollView style={{ maxHeight: 340 }}>
                <ActionRow
                  icon={<X size={18} color={tokens.textMuted} />}
                  label="Clear Category"
                  onPress={() => {
                    onChangeCategory(null);
                    handleClose();
                  }}
                />
                {categories.map((c) => (
                  <ActionRow
                    key={c.id}
                    icon={<View style={[styles.catDot, { backgroundColor: c.colorHex }]} />}
                    label={c.name}
                    onPress={() => {
                      onChangeCategory(c.id);
                      handleClose();
                    }}
                  />
                ))}
              </ScrollView>
            )}

            {subPanel === 'tag' && (
              <View>
                <View style={styles.tagInputRow}>
                  <TextInput
                    value={newTagInput}
                    onChangeText={setNewTagInput}
                    placeholder="New tag name…"
                    placeholderTextColor={tokens.textMuted}
                    style={[
                      styles.tagInput,
                      {
                        color: tokens.text,
                        backgroundColor: tokens.surfaceInset,
                        borderRadius: tokens.radiusSm,
                      },
                    ]}
                    onSubmitEditing={handleCreateTag}
                  />
                  <Pressable
                    onPress={handleCreateTag}
                    style={[styles.addTagBtn, { backgroundColor: tokens.accent }]}
                  >
                    <Text style={{ color: tokens.accentOnAccent, fontWeight: '700' }}>Add</Text>
                  </Pressable>
                </View>
                <ScrollView style={{ maxHeight: 260 }}>
                  {tags.map((t) => (
                    <ActionRow
                      key={t.id}
                      icon={<TagIcon size={16} color={t.colorHex} />}
                      label={`#${t.name}`}
                      onPress={() => {
                        onAddTag(t.id);
                        handleClose();
                      }}
                    />
                  ))}
                </ScrollView>
              </View>
            )}
          </MorphSurface>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,18,0.45)',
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
    marginBottom: 12,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    flex: 1,
    marginRight: 10,
  },
  swatchSection: {
    marginBottom: 10,
    paddingBottom: 10,
  },
  swatchTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  swatchLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  swatches: {
    flexDirection: 'row',
    gap: 10,
    paddingVertical: 2,
  },
  swatchDot: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  rowLabel: {
    fontSize: 15,
    fontWeight: '500',
  },
  catDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  tagInputRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  tagInput: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  addTagBtn: {
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

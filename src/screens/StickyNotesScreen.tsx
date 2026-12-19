import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import {
  ArrowLeft,
  Check,
  CheckSquare,
  LayoutGrid,
  Maximize2,
  Mic,
  Minimize2,
  Move,
  Pin,
  Plus,
  Trash2,
  X,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAppData } from '../state/AppDataContext';
import { StickyChecklistRow, StickyNote, StickySize } from '../types/models';
import { deleteStickyNote, listStickyNotes, upsertStickyNote } from '../db/stickiesRepo';
import { recordRecentSection } from '../db/settingsRepo';
import { STICKY_COLORS } from '../theme/tokens';
import { createId } from '../utils/id';
import { MorphSurface } from '../components/common/MorphSurface';
import { EmptyState } from '../components/common/EmptyState';
import { VoiceTypingModal } from '../components/common/VoiceTypingModal';

function DraggableStickyTile({
  sticky,
  boardMode,
  maxWidth,
  onMoveCommit,
  onEdit,
  onToggleCheckRow,
  onToggleCollapse,
}: {
  sticky: StickyNote;
  boardMode: boolean;
  maxWidth: number;
  onMoveCommit: (id: string, x: number, y: number) => void;
  onEdit: (s: StickyNote) => void;
  onToggleCheckRow: (s: StickyNote, rowId: string) => void;
  onToggleCollapse: (s: StickyNote) => void;
}) {
  const [dragPos, setDragPos] = useState({ x: sticky.posX, y: sticky.posY });
  const startRef = useRef({ x: sticky.posX, y: sticky.posY });

  useEffect(() => {
    setDragPos({ x: sticky.posX, y: sticky.posY });
    startRef.current = { x: sticky.posX, y: sticky.posY };
  }, [sticky.posX, sticky.posY]);

  const cardW =
    sticky.size === 'small' ? 152 : sticky.size === 'large' ? Math.min(260, maxWidth - 28) : 186;

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => boardMode,
      onMoveShouldSetPanResponder: (_, g) =>
        boardMode && (Math.abs(g.dx) > 4 || Math.abs(g.dy) > 4),
      onPanResponderGrant: () => {
        startRef.current = { x: dragPos.x, y: dragPos.y };
      },
      onPanResponderMove: (_, g) => {
        setDragPos({
          x: Math.max(0, Math.min(maxWidth - cardW, startRef.current.x + g.dx)),
          y: Math.max(0, startRef.current.y + g.dy),
        });
      },
      onPanResponderRelease: (_, g) => {
        const fx = Math.max(0, Math.min(maxWidth - cardW, startRef.current.x + g.dx));
        const fy = Math.max(0, startRef.current.y + g.dy);
        onMoveCommit(sticky.id, fx, fy);
      },
    }),
  ).current;

  return (
    <View
      {...(boardMode ? panResponder.panHandlers : {})}
      style={[
        styles.stickyCard,
        {
          backgroundColor: sticky.colorHex,
          width: boardMode ? cardW : '48%',
          position: boardMode ? 'absolute' : 'relative',
          left: boardMode ? dragPos.x : undefined,
          top: boardMode ? dragPos.y : undefined,
          zIndex: sticky.zIndex,
          minHeight: sticky.isCollapsed ? 64 : sticky.size === 'large' ? 185 : 138,
        },
      ]}
    >
      <View style={styles.stickyTop}>
        <Pressable onPress={() => onEdit(sticky)} style={{ flex: 1 }}>
          <Text style={styles.stickyTitle} numberOfLines={1}>
            {sticky.title || 'Sticky Note'}
          </Text>
        </Pressable>
        <View style={styles.stickyIcons}>
          {sticky.isPinned && <Pin size={12} color="#3B3526" />}
          <Pressable onPress={() => onToggleCollapse(sticky)} hitSlop={6}>
            {sticky.isCollapsed ? (
              <Maximize2 size={12} color="#534D3C" />
            ) : (
              <Minimize2 size={12} color="#534D3C" />
            )}
          </Pressable>
        </View>
      </View>

      {!sticky.isCollapsed && (
        <Pressable onPress={() => onEdit(sticky)} style={{ flex: 1 }}>
          {sticky.isChecklist ? (
            <View style={{ gap: 5, marginTop: 4 }}>
              {sticky.checklistRows.map((row) => (
                <Pressable
                  key={row.id}
                  onPress={() => onToggleCheckRow(sticky, row.id)}
                  style={styles.chkRow}
                >
                  <View
                    style={[
                      styles.miniBox,
                      {
                        backgroundColor: row.done ? '#3B3526' : 'transparent',
                        borderColor: '#3B3526',
                      },
                    ]}
                  >
                    {row.done && <Check size={10} color="#FFF" />}
                  </View>
                  <Text
                    style={[
                      styles.stickyBody,
                      row.done ? { textDecorationLine: 'line-through', opacity: 0.55 } : null,
                    ]}
                    numberOfLines={2}
                  >
                    {row.text}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <Text style={styles.stickyBody} numberOfLines={sticky.size === 'large' ? 8 : 5}>
              {sticky.content || 'Tap to write…'}
            </Text>
          )}
        </Pressable>
      )}
    </View>
  );
}

export function StickyNotesScreen() {
  const { tokens } = useTheme();
  const { stickiesRev, bumpStickies } = useAppData();
  const nav = useNavigation();
  const { width } = useWindowDimensions();

  const [stickies, setStickies] = useState<StickyNote[]>([]);
  const [boardMode, setBoardMode] = useState(true);
  const [editing, setEditing] = useState<StickyNote | null>(null);
  const [newRowText, setNewRowText] = useState('');
  const [voiceTarget, setVoiceTarget] = useState<'body' | 'checklist' | null>(null);

  const load = useCallback(async () => {
    setStickies(await listStickyNotes());
  }, []);

  useEffect(() => {
    load();
    recordRecentSection({
      id: 'stickies',
      label: 'Sticky Notes',
      route: 'StickyNotes',
    }).catch(() => {});
  }, [load, stickiesRev]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const openNewSticky = (isChecklist = false) => {
    const idx = stickies.length;
    setEditing({
      id: createId('stk'),
      title: '',
      content: '',
      colorHex: STICKY_COLORS[idx % STICKY_COLORS.length],
      bgStyle: 'matte',
      size: 'medium',
      isPinned: false,
      isChecklist,
      checklistRows: isChecklist ? [{ id: createId('sr'), text: '', done: false }] : [],
      isCollapsed: false,
      posX: 16 + ((idx * 32) % 140),
      posY: 16 + ((idx * 55) % 240),
      zIndex: idx + 1,
      isSample: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  };

  const handleSave = async () => {
    if (!editing) return;
    await upsertStickyNote(editing);
    setEditing(null);
    bumpStickies();
  };

  return (
    <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        <View style={styles.header}>
          <Pressable onPress={() => nav.goBack()} hitSlop={10}>
            <ArrowLeft size={22} color={tokens.text} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
            Sticky Board
          </Text>
          <View style={styles.headerActions}>
            <Pressable
              onPress={() => setBoardMode((b) => !b)}
              style={[styles.iconBtn, { backgroundColor: tokens.surface }]}
            >
              {boardMode ? (
                <LayoutGrid size={18} color={tokens.text} />
              ) : (
                <Move size={18} color={tokens.accent} />
              )}
            </Pressable>
            <Pressable
              onPress={() => openNewSticky(false)}
              style={[styles.iconBtn, { backgroundColor: tokens.accent }]}
            >
              <Plus size={18} color={tokens.accentOnAccent} />
            </Pressable>
          </View>
        </View>

        {stickies.length === 0 ? (
          <EmptyState
            icon={<Pin size={24} color={tokens.accent} />}
            title="Your Sticky Board is empty"
            subtitle="Jot quick reminders, colourful cards, or mini checklists and arrange them freely."
            actionLabel="Add Sticky Note"
            onAction={() => openNewSticky(false)}
          />
        ) : boardMode ? (
          <ScrollView contentContainerStyle={styles.boardCanvas}>
            <View style={{ height: 680, width: '100%' }}>
              {stickies.map((st) => (
                <DraggableStickyTile
                  key={st.id}
                  sticky={st}
                  boardMode
                  maxWidth={width - 24}
                  onMoveCommit={async (id, x, y) => {
                    await upsertStickyNote({
                      id,
                      posX: x,
                      posY: y,
                      zIndex: (Date.now() % 100000) + 1,
                    });
                    bumpStickies();
                  }}
                  onEdit={setEditing}
                  onToggleCheckRow={async (s, rowId) => {
                    Haptics.selectionAsync().catch(() => {});
                    const nextRows: StickyChecklistRow[] = s.checklistRows.map((r) =>
                      r.id === rowId ? { ...r, done: !r.done } : r,
                    );
                    await upsertStickyNote({ id: s.id, checklistRows: nextRows });
                    bumpStickies();
                  }}
                  onToggleCollapse={async (s) => {
                    await upsertStickyNote({ id: s.id, isCollapsed: !s.isCollapsed });
                    bumpStickies();
                  }}
                />
              ))}
            </View>
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={styles.gridCanvas}>
            {stickies.map((st) => (
              <DraggableStickyTile
                key={st.id}
                sticky={st}
                boardMode={false}
                maxWidth={width - 32}
                onMoveCommit={() => {}}
                onEdit={setEditing}
                onToggleCheckRow={async (s, rowId) => {
                  Haptics.selectionAsync().catch(() => {});
                  const nextRows = s.checklistRows.map((r) =>
                    r.id === rowId ? { ...r, done: !r.done } : r,
                  );
                  await upsertStickyNote({ id: s.id, checklistRows: nextRows });
                  bumpStickies();
                }}
                onToggleCollapse={async (s) => {
                  await upsertStickyNote({ id: s.id, isCollapsed: !s.isCollapsed });
                  bumpStickies();
                }}
              />
            ))}
          </ScrollView>
        )}

        {/* Edit / Create Sticky Modal */}
        <Modal
          visible={Boolean(editing)}
          transparent
          animationType="slide"
          onRequestClose={() => setEditing(null)}
        >
          {editing && (
            <KeyboardAvoidingView
              behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
              style={styles.flex}
            >
            <Pressable style={styles.modalBackdrop} onPress={() => setEditing(null)}>
              <Pressable onPress={(e) => e.stopPropagation()} style={{ maxHeight: '86%' }}>
                <MorphSurface
                  variant="elevated"
                  radius={tokens.radiusLg}
                  backgroundColorOverride={editing.colorHex}
                  style={styles.modalSheet}
                >
                  <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                  <View style={styles.stickyTop}>
                    <Text
                      style={{ color: '#26231C', fontWeight: '700', fontSize: 16, flex: 1, marginRight: 8 }}
                      numberOfLines={1}
                    >
                      {editing.title.trim() ? editing.title.trim() : 'Untitled Sticky Note'}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 12 }}>
                      <Pressable
                        onPress={() =>
                          setEditing({ ...editing, isPinned: !editing.isPinned })
                        }
                      >
                        <Pin
                          size={18}
                          color="#26231C"
                          fill={editing.isPinned ? '#26231C' : 'none'}
                        />
                      </Pressable>
                      <Pressable
                        onPress={() =>
                          setEditing({ ...editing, isChecklist: !editing.isChecklist })
                        }
                      >
                        <CheckSquare size={18} color="#26231C" />
                      </Pressable>
                      <Pressable
                        onPress={async () => {
                          await deleteStickyNote(editing.id);
                          setEditing(null);
                          bumpStickies();
                        }}
                      >
                        <Trash2 size={18} color="#A62D3E" />
                      </Pressable>
                      <Pressable onPress={() => setEditing(null)}>
                        <X size={20} color="#26231C" />
                      </Pressable>
                    </View>
                  </View>

                  <TextInput
                    value={editing.title}
                    onChangeText={(t) => setEditing({ ...editing, title: t })}
                    placeholder="Title"
                    placeholderTextColor="#5C5646"
                    style={styles.editTitle}
                  />

                  {editing.isChecklist ? (
                    <View style={{ marginBottom: 12 }}>
                      {editing.checklistRows.map((row) => (
                        <View key={row.id} style={styles.editChkRow}>
                          <TextInput
                            value={row.text}
                            onChangeText={(txt) =>
                              setEditing({
                                ...editing,
                                checklistRows: editing.checklistRows.map((r) =>
                                  r.id === row.id ? { ...r, text: txt } : r,
                                ),
                              })
                            }
                            placeholder="Checklist item…"
                            placeholderTextColor="#5C5646"
                            style={styles.editChkInput}
                          />
                        </View>
                      ))}
                      <View style={styles.editChkRow}>
                        <TextInput
                          value={newRowText}
                          onChangeText={setNewRowText}
                          onSubmitEditing={() => {
                            if (!newRowText.trim()) return;
                            setEditing({
                              ...editing,
                              checklistRows: [
                                ...editing.checklistRows,
                                { id: createId('sr'), text: newRowText.trim(), done: false },
                              ],
                            });
                            setNewRowText('');
                          }}
                          placeholder="Add row + Enter"
                          placeholderTextColor="#5C5646"
                          style={styles.editChkInput}
                        />
                        <Pressable
                          onPress={() => setVoiceTarget('checklist')}
                          style={{ padding: 6, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.08)' }}
                        >
                          <Mic size={15} color="#26231C" />
                        </Pressable>
                      </View>
                    </View>
                  ) : (
                    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
                      <TextInput
                        value={editing.content}
                        onChangeText={(c) => setEditing({ ...editing, content: c })}
                        placeholder="Write a quick note…"
                        placeholderTextColor="#5C5646"
                        multiline
                        style={[styles.editBody, { flex: 1 }]}
                      />
                      <Pressable
                        onPress={() => setVoiceTarget('body')}
                        style={{ padding: 8, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.08)' }}
                      >
                        <Mic size={16} color="#26231C" />
                      </Pressable>
                    </View>
                  )}

                  {/* Colors & Sizes */}
                  <View style={styles.pickerRow}>
                    {STICKY_COLORS.map((c) => (
                      <Pressable
                        key={c}
                        onPress={() => setEditing({ ...editing, colorHex: c })}
                        style={[
                          styles.colorCircle,
                          {
                            backgroundColor: c,
                            borderColor: editing.colorHex === c ? '#26231C' : 'rgba(0,0,0,0.15)',
                            borderWidth: editing.colorHex === c ? 2 : 1,
                          },
                        ]}
                      />
                    ))}
                  </View>

                  <View style={styles.sizeRow}>
                    {(['small', 'medium', 'large'] as StickySize[]).map((sz) => (
                      <Pressable
                        key={sz}
                        onPress={() => setEditing({ ...editing, size: sz })}
                        style={[
                          styles.sizePill,
                          {
                            backgroundColor:
                              editing.size === sz ? '#26231C' : 'rgba(0,0,0,0.08)',
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: editing.size === sz ? '#FFF' : '#26231C',
                            fontSize: 12,
                            fontWeight: '700',
                          }}
                        >
                          {sz}
                        </Text>
                      </Pressable>
                    ))}
                    <View style={{ flex: 1 }} />
                    <Pressable onPress={handleSave} style={styles.doneBtn}>
                      <Text style={{ color: '#FFF', fontWeight: '700' }}>Save</Text>
                    </Pressable>
                  </View>
                  </ScrollView>
                </MorphSurface>
              </Pressable>
            </Pressable>
            </KeyboardAvoidingView>
          )}
        </Modal>

        <VoiceTypingModal
          visible={Boolean(voiceTarget)}
          title={
            voiceTarget === 'checklist'
              ? 'Sticky Checklist Voice Input'
              : 'Sticky Note Voice Typing'
          }
          onClose={() => setVoiceTarget(null)}
          onInsertText={(text) => {
            if (!editing) return;
            if (voiceTarget === 'checklist') {
              setNewRowText((prev) => (prev.trim() ? `${prev.trimEnd()} ${text}` : text));
              return;
            }
            setEditing({
              ...editing,
              content: editing.content.trim()
                ? `${editing.content.trimEnd()} ${text}`
                : text,
            });
          }}
        />
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  headerTitle: {
    fontSize: 21,
    fontWeight: '700',
  },
  headerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boardCanvas: {
    padding: 12,
    paddingBottom: 120,
  },
  gridCanvas: {
    padding: 16,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 12,
    paddingBottom: 100,
  },
  stickyCard: {
    borderRadius: 14,
    padding: 12,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  stickyTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  stickyTitle: {
    color: '#26231C',
    fontWeight: '700',
    fontSize: 14,
  },
  stickyIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stickyBody: {
    color: '#3B3526',
    fontSize: 13,
    lineHeight: 18,
    flex: 1,
  },
  chkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  miniBox: {
    width: 15,
    height: 15,
    borderRadius: 4,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,18,0.5)',
    justifyContent: 'flex-end',
    padding: 12,
  },
  modalSheet: {
    marginBottom: 8,
  },
  editTitle: {
    color: '#26231C',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 8,
  },
  editBody: {
    color: '#26231C',
    fontSize: 15,
    minHeight: 100,
    textAlignVertical: 'top',
    marginBottom: 12,
  },
  editChkRow: {
    marginBottom: 6,
  },
  editChkInput: {
    backgroundColor: 'rgba(0,0,0,0.06)',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    color: '#26231C',
  },
  pickerRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 12,
  },
  colorCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  sizeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sizePill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  doneBtn: {
    backgroundColor: '#26231C',
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 10,
  },
});

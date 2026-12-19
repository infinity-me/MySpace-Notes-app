import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  Check,
  Eye,
  EyeOff,
  Heart,
  Lock,
  MapPin,
  Mic,
  Palette,
  Pencil,
  Pin,
  Plus,
  Share2,
  Sparkles,
  Tag as TagIcon,
  Trash2,
  Unlock,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAppData } from '../state/AppDataContext';
import { useSecurity } from '../security/SecurityContext';
import { RootStackParamList } from '../types/navigation';
import {
  AttachmentItem,
  Category,
  Folder,
  JournalPeriod,
  LinkPreviewItem,
  MoodType,
  NoteAppearance,
  NoteKind,
  NoteRecord,
  PreviewMode,
  RichBlock,
  RichDocument,
  StoryChapter,
  Tag,
} from '../types/models';
import {
  bulkUpdateNotes,
  getNoteById,
  recordNoteAccess,
  saveNote,
  saveNoteRevision,
} from '../db/notesRepo';
import { upsertNoteLinkPreview } from '../db/linksRepo';
import { extractUrlsFromText, fetchRichLinkPreview } from '../services/linkPreviews';
import { listCategories, listFolders, listTags, upsertTag } from '../db/foldersRepo';
import {
  computeWordCount,
  createBlock,
  createEmptyDocument,
  createStoryDocument,
  DocumentHistory,
  getActiveBlocks,
  insertDictatedTextAtCursor,
  resolveNoteInitialEditMode,
  setActiveBlocks,
} from '../utils/richText';
import { createId } from '../utils/id';
import { toDateISO } from '../utils/date';
import {
  getContrastTextColor,
  NOTE_GRADIENTS,
  NOTE_WALLPAPERS,
  resolveFontFamily,
  TAG_PALETTE,
} from '../theme/tokens';
import { RichEditor } from '../components/editor/RichEditor';
import { NoteThemeSheet } from '../components/editor/NoteThemeSheet';
import { AttachmentStrip } from '../components/editor/AttachmentStrip';
import { ExportModal } from '../components/editor/ExportModal';
import { MorphSurface } from '../components/common/MorphSurface';
import { VoiceTypingModal } from '../components/common/VoiceTypingModal';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const MOODS: Array<{ key: MoodType; label: string }> = [
  { key: 'calm', label: 'Calm' },
  { key: 'joyful', label: 'Joyful' },
  { key: 'grateful', label: 'Grateful' },
  { key: 'focused', label: 'Focused' },
  { key: 'reflective', label: 'Reflective' },
  { key: 'inspired', label: 'Inspired' },
  { key: 'tired', label: 'Tired' },
  { key: 'anxious', label: 'Anxious' },
];

const JOURNAL_PROMPTS = [
  'What felt quietly meaningful today?',
  'One small win or moment of gratitude from today.',
  'What is on your mind that you can set down on paper?',
  'What would make tomorrow feel unhurried?',
];

export function NoteEditorScreen() {
  const { tokens, settings, updateSettings } = useTheme();
  const { bumpNotes, bumpMeta, bumpGratitude, pushUndo, showError } = useAppData();
  const { requestAuthentication, masterKey } = useSecurity();
  const nav = useNavigation<Nav>();
  const route = useRoute<RouteProp<RootStackParamList, 'NoteEditor'>>();

  const params = route.params ?? {};
  const [noteId, setNoteId] = useState<string>(params.noteId ?? createId('note'));
  const [loaded, setLoaded] = useState(!params.noteId);

  const [kind, setKind] = useState<NoteKind>(params.initialKind ?? 'note');
  const [title, setTitle] = useState('');
  const [document, setDocument] = useState<RichDocument>(() =>
    params.initialKind === 'story' ? createStoryDocument() : createEmptyDocument(),
  );
  const [folderId, setFolderId] = useState<string | null>(params.folderId ?? null);
  const [categoryId, setCategoryId] = useState<string | null>(params.categoryId ?? null);
  const [isPinned, setIsPinned] = useState(false);
  const [isFavourite, setIsFavourite] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [isHidden, setIsHidden] = useState(false);
  const [appearance, setAppearance] = useState<NoteAppearance>({ backgroundType: 'default' });
  const [previewOverride, setPreviewOverride] = useState<PreviewMode | null>(null);
  const [tagIds, setTagIds] = useState<string[]>([]);

  // Journal / Memory fields
  const [mood, setMood] = useState<MoodType | null>(null);
  const [eventDate, setEventDate] = useState<string | null>(
    params.initialDateISO ??
      (params.initialKind === 'journal' || params.initialKind === 'memory'
        ? toDateISO()
        : null),
  );
  const [locationName, setLocationName] = useState('');
  const [memoryType, setMemoryType] = useState('Moment');
  const [journalPeriod, setJournalPeriod] = useState<JournalPeriod>('daily');
  const [gratitudeItems, setGratitudeItems] = useState<string[]>([]);
  const [gratitudeInput, setGratitudeInput] = useState('');
  const [goalText, setGoalText] = useState('');
  const [habitNotes, setHabitNotes] = useState('');
  const [promptUsed, setPromptUsed] = useState('');
  const [promptDismissed, setPromptDismissed] = useState(false);

  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [links, setLinks] = useState<LinkPreviewItem[]>([]);
  const [allCategories, setAllCategories] = useState<Category[]>([]);
  const [allFolders, setAllFolders] = useState<Folder[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [tagDraft, setTagDraft] = useState('');
  const [metaDrawerOpen, setMetaDrawerOpen] = useState(false);

  const [themeSheetOpen, setThemeSheetOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [voiceTarget, setVoiceTarget] = useState<'body' | 'gratitude' | null>(
    params.openVoiceTyping ? 'body' : null,
  );
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [isEditing, setIsEditing] = useState<boolean>(() =>
    resolveNoteInitialEditMode({
      noteId: params.noteId,
      noteOpenMode: settings.noteOpenMode,
      lastNoteWasEditing: settings.lastNoteWasEditing,
    }),
  );
  const [newChapterName, setNewChapterName] = useState('');
  const [addingChapter, setAddingChapter] = useState(false);

  const historyRef = useRef(new DocumentHistory());
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const scrollYRef = useRef(0);
  const titleInputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);
  const autoFetchedUrlsRef = useRef<Set<string>>(new Set());
  const isDirtyRef = useRef(false);
  const hasPersistedRef = useRef(Boolean(params.noteId));
  const gratitudeDraftRef = useRef('');
  const cursorRef = useRef<{ blockId: string; start: number; end: number } | null>(null);
  const latestStateRef = useRef<{
    noteId: string;
    title: string;
    document: RichDocument;
    kind: NoteKind;
    folderId: string | null;
    categoryId: string | null;
    isPinned: boolean;
    isFavourite: boolean;
    isLocked: boolean;
    isHidden: boolean;
    appearance: NoteAppearance;
    previewOverride: PreviewMode | null;
    tagIds: string[];
    mood: MoodType | null;
    eventDate: string | null;
    locationName: string;
    memoryType: string;
    journalPeriod: JournalPeriod;
    gratitudeItems: string[];
    goalText: string;
    habitNotes: string;
    promptUsed: string;
    masterKey: Uint8Array | null;
  } | null>(null);

  // Load existing note + metadata
  useEffect(() => {
    setIsEditing(
      resolveNoteInitialEditMode({
        noteId: params.noteId,
        noteOpenMode: settings.noteOpenMode,
        lastNoteWasEditing: settings.lastNoteWasEditing,
      }),
    );
    let active = true;
    (async () => {
      const [cats, flds, tgs] = await Promise.all([
        listCategories(),
        listFolders(),
        listTags(),
      ]);
      if (!active) return;
      setAllCategories(cats);
      setAllFolders(flds);
      setAllTags(tgs);

      if (params.noteId) {
        const rec = await getNoteById(params.noteId, masterKey);
        if (rec && active) {
          recordNoteAccess(rec.id).catch(() => {});
          setNoteId(rec.id);
          setKind(rec.kind);
          setTitle(rec.title);
          setDocument(rec.document);
          setFolderId(rec.folderId);
          setCategoryId(rec.categoryId);
          setIsPinned(rec.isPinned);
          setIsFavourite(rec.isFavourite);
          setIsLocked(rec.isLocked);
          setIsHidden(rec.isHidden);
          setAppearance(rec.appearance ?? { backgroundType: 'default' });
          setPreviewOverride(rec.previewOverride);
          setTagIds(rec.tags.map((t) => t.id));
          setMood(rec.mood);
          setEventDate(rec.eventDate);
          setLocationName(rec.locationName ?? '');
          setMemoryType(rec.memoryType ?? 'Moment');
          setJournalPeriod(rec.journalPeriod ?? 'daily');
          setGratitudeItems(rec.gratitudeItems ?? []);
          setGoalText(rec.goalText ?? '');
          setHabitNotes(rec.habitNotes ?? '');
          setPromptUsed(rec.promptUsed ?? '');
          setAttachments(rec.attachments);
          setLinks(rec.links);
          historyRef.current.reset();
        }
      }
      if (active) setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, [params.noteId, masterKey]);

  const refreshAttachments = useCallback(async () => {
    const rec = await getNoteById(noteId, masterKey);
    if (rec) {
      setAttachments(rec.attachments);
      setLinks(rec.links);
      bumpNotes();
    }
  }, [noteId, masterKey, bumpNotes]);

  const flushSave = useCallback(async (forceCreate = false) => {
    const st = latestStateRef.current;
    if (!st) return;
    const pendingGratitude = gratitudeDraftRef.current.trim();
    const effectiveGratitude = pendingGratitude
      ? [...st.gratitudeItems, pendingGratitude]
      : st.gratitudeItems;

    if (pendingGratitude) {
      gratitudeDraftRef.current = '';
      setGratitudeInput('');
      setGratitudeItems(effectiveGratitude);
    }

    const hasContent =
      st.title.trim().length > 0 ||
      computeWordCount(st.document) > 0 ||
      effectiveGratitude.length > 0 ||
      st.goalText.trim().length > 0 ||
      attachments.length > 0 ||
      links.length > 0;

    if (!forceCreate && hasPersistedRef.current && !isDirtyRef.current) {
      return;
    }

    if (!forceCreate && !hasPersistedRef.current && !hasContent && !params.noteId) {
      return;
    }

    setSaveState('saving');
    try {
      await saveNote({
        id: st.noteId,
        title: st.title,
        document: st.document,
        kind: st.kind,
        folderId: st.folderId,
        categoryId: st.categoryId,
        isPinned: st.isPinned,
        isFavourite: st.isFavourite,
        isLocked: st.isLocked,
        isHidden: st.isHidden,
        previewOverride: st.previewOverride,
        appearance: st.appearance,
        mood: st.mood,
        eventDate: st.eventDate,
        locationName: st.locationName || null,
        memoryType: st.kind === 'memory' ? st.memoryType : null,
        journalPeriod: st.kind === 'journal' ? st.journalPeriod : null,
        gratitudeItems: effectiveGratitude,
        goalText: st.goalText,
        habitNotes: st.habitNotes,
        promptUsed: st.promptUsed,
        tagIds: st.tagIds,
        masterKey: st.masterKey,
      });
      hasPersistedRef.current = true;
      isDirtyRef.current = false;
      saveNoteRevision({
        noteId: st.noteId,
        title: st.title,
        document: st.document,
        revision: Date.now(),
        reason: forceCreate ? 'manual' : 'autosave',
      }).catch(() => {});
      setSaveState('saved');
      bumpNotes();
      if (effectiveGratitude.length > 0) bumpGratitude();
    } catch (err) {
      setSaveState('idle');
      showError(err, 'saveNote', () => flushSave(forceCreate));
    }
  }, [attachments.length, links.length, params.noteId, bumpNotes, bumpGratitude, showError]);

  const ensureNotePersisted = useCallback(async () => {
    if (!hasPersistedRef.current) {
      await flushSave(true);
    }
  }, [flushSave]);

  const enterEditMode = useCallback(() => {
    const preservedY = scrollYRef.current;
    setIsEditing(true);
    if (settings.noteOpenMode === 'remember') {
      updateSettings({ lastNoteWasEditing: true }).catch(() => {});
    }
    requestAnimationFrame(() => {
      if (preservedY > 0) {
        scrollViewRef.current?.scrollTo({ y: preservedY, animated: false });
      }
    });
  }, [settings.noteOpenMode, updateSettings]);

  const exitEditMode = useCallback(async () => {
    const preservedY = scrollYRef.current;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    Keyboard.dismiss();
    await flushSave();
    setIsEditing(false);
    if (settings.noteOpenMode === 'remember') {
      updateSettings({ lastNoteWasEditing: false }).catch(() => {});
    }
    requestAnimationFrame(() => {
      if (preservedY > 0) {
        scrollViewRef.current?.scrollTo({ y: preservedY, animated: false });
      }
    });
  }, [flushSave, settings.noteOpenMode, updateSettings]);

  // Keep latest snapshot ref updated and trigger debounced autosave
  useEffect(() => {
    if (!loaded) return;
    latestStateRef.current = {
      noteId,
      title,
      document,
      kind,
      folderId,
      categoryId,
      isPinned,
      isFavourite,
      isLocked,
      isHidden,
      appearance,
      previewOverride,
      tagIds,
      mood,
      eventDate,
      locationName,
      memoryType,
      journalPeriod,
      gratitudeItems,
      goalText,
      habitNotes,
      promptUsed,
      masterKey,
    };
  }, [
    loaded,
    noteId,
    title,
    document,
    kind,
    folderId,
    categoryId,
    isPinned,
    isFavourite,
    isLocked,
    isHidden,
    appearance,
    previewOverride,
    tagIds,
    mood,
    eventDate,
    locationName,
    memoryType,
    journalPeriod,
    gratitudeItems,
    goalText,
    habitNotes,
    promptUsed,
    masterKey,
  ]);

  const scheduleAutosave = useCallback(() => {
    isDirtyRef.current = true;
    setSaveState('saving');
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(() => {
      flushSave();
    }, 450);
  }, [flushSave]);

  // Flush unsaved draft on app background or unmount
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active' && isDirtyRef.current) {
        if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
        flushSave();
      }
    });
    return () => {
      sub.remove();
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
      if (isDirtyRef.current) {
        flushSave();
      }
    };
  }, [flushSave]);

  const handleBlocksChange = (nextBlocks: RichBlock[], recordHistory = false) => {
    if (recordHistory) {
      historyRef.current.push(document);
    }
    setDocument((prev) => setActiveBlocks(prev, nextBlocks));
    scheduleAutosave();

    // Non-blocking URL detection for WhatsApp-style inline rich link previews
    const combinedText = nextBlocks
      .map((b) => b.spans.map((s) => s.text).join(''))
      .join(' ');
    const foundUrls = extractUrlsFromText(combinedText);
    const existingSet = new Set(links.map((l) => l.url));
    for (const u of foundUrls) {
      if (!existingSet.has(u) && !autoFetchedUrlsRef.current.has(u)) {
        autoFetchedUrlsRef.current.add(u);
        (async () => {
          await ensureNotePersisted();
          const meta = await fetchRichLinkPreview(u, {
            allowNetwork: settings.linkPreviewsNetworkEnabled !== false,
          });
          await upsertNoteLinkPreview(noteId, {
            url: meta.url,
            title: meta.title,
            description: meta.description,
            imageUrl: meta.imageUrl ?? undefined,
            faviconUrl: meta.faviconUrl,
            cachedThumbUri: meta.cachedThumbUri,
            domain: meta.domain,
            fetchedAt: meta.fetchedAt,
          });
          await refreshAttachments();
        })().catch(() => {});
      }
    }
  };

  const handleUndo = () => {
    const prev = historyRef.current.undo(document);
    if (prev) {
      setDocument(prev);
      scheduleAutosave();
    }
  };

  const handleRedo = () => {
    const next = historyRef.current.redo(document);
    if (next) {
      setDocument(next);
      scheduleAutosave();
    }
  };

  const handleLockToggle = async () => {
    const ok = await requestAuthentication(
      isLocked ? 'Authenticate to decrypt and unlock note' : 'Authenticate to encrypt and lock note',
    );
    if (!ok) return;
    setIsLocked((v) => !v);
    scheduleAutosave();
  };

  const handleHideToggle = async () => {
    if (!isHidden) {
      const ok = await requestAuthentication('Verify identity to hide this note');
      if (!ok) return;
    }
    setIsHidden((v) => !v);
    scheduleAutosave();
  };

  const handleAddTag = async () => {
    const clean = tagDraft.trim();
    if (!clean) return;
    const t = await upsertTag(clean, TAG_PALETTE[allTags.length % TAG_PALETTE.length]);
    setAllTags(await listTags());
    if (!tagIds.includes(t.id)) {
      setTagIds((prev) => [...prev, t.id]);
      scheduleAutosave();
    }
    setTagDraft('');
    bumpMeta();
  };

  const handleAddChapter = () => {
    const ch: StoryChapter = {
      id: createId('ch'),
      title: newChapterName.trim() || `Chapter ${(document.chapters?.length ?? 1) + 1}`,
      blocks: [createBlock('paragraph', '')],
    };
    setDocument((prev) => ({
      ...prev,
      chapters: [...(prev.chapters ?? []), ch],
      activeChapterId: ch.id,
    }));
    setNewChapterName('');
    setAddingChapter(false);
    scheduleAutosave();
  };

  // Resolve note-level background & adaptive contrast
  let bgGrad: [string, string] = [tokens.background, tokens.backgroundSecondary];
  let noteTextColor = tokens.text;
  let customBgImage: string | null = null;

  if (appearance.backgroundType === 'solid' && appearance.backgroundColor) {
    bgGrad = [appearance.backgroundColor, appearance.backgroundColor];
    noteTextColor =
      appearance.textColor ??
      getContrastTextColor(appearance.backgroundColor, tokens.text);
  } else if (appearance.backgroundType === 'texture' && appearance.backgroundColor) {
    bgGrad = [appearance.backgroundColor, appearance.backgroundColor];
    noteTextColor =
      appearance.textColor ??
      getContrastTextColor(appearance.backgroundColor, tokens.text);
  } else if (appearance.backgroundType === 'gradient' && appearance.gradientId) {
    const g = NOTE_GRADIENTS.find((x) => x.id === appearance.gradientId);
    if (g) {
      bgGrad = g.colors;
      noteTextColor = g.textColor;
    }
  } else if (appearance.backgroundType === 'wallpaper' && appearance.wallpaperId) {
    const w = NOTE_WALLPAPERS.find((x) => x.id === appearance.wallpaperId);
    if (w) {
      bgGrad = [w.colors[0], w.colors[2]];
      noteTextColor = w.textColor;
    }
  } else if (appearance.backgroundType === 'image' && appearance.imageUri) {
    customBgImage = appearance.imageUri;
    noteTextColor = '#FFFFFF';
  }

  const noteFont = resolveFontFamily(appearance.fontFamily ?? 'system');
  const activeBlocks = getActiveBlocks(document);
  const wordCount = computeWordCount(document);

  const exportNoteSnapshot: NoteRecord = {
    id: noteId,
    title,
    excerpt: '',
    kind,
    folderId,
    categoryId,
    colorHex: appearance.backgroundColor ?? null,
    isPinned,
    isFavourite,
    isArchived: false,
    isLocked,
    isHidden,
    isDeleted: false,
    deletedAt: null,
    previewOverride,
    layoutOverride: null,
    appearance,
    mood,
    eventDate,
    locationName: locationName || null,
    memoryType,
    journalPeriod,
    checklistDone: 0,
    checklistTotal: 0,
    attachmentCount: attachments.length,
    coverThumbnailUri: null,
    hasAudio: attachments.some((a) => a.type === 'audio'),
    hasPdf: attachments.some((a) => a.type === 'pdf'),
    hasLinks: links.length > 0,
    isShared: false,
    wordCount,
    isSample: false,
    sortOrder: 0,
    tags: allTags.filter((t) => tagIds.includes(t.id)),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    document,
    attachments,
    links,
    gratitudeItems,
    goalText,
    habitNotes,
    promptUsed,
  };

  return (
    <View style={styles.flex}>
      <LinearGradient colors={bgGrad} style={StyleSheet.absoluteFill} />
      {customBgImage && (
        <>
          <Image
            source={{ uri: customBgImage }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
          />
          <View
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: 'rgba(12,14,22,0.52)' },
            ]}
          />
        </>
      )}

      <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'android' ? 16 : 0}
        >
          {/* Top Action Bar with Live Title Preview */}
          <View style={styles.topBar}>
            <Pressable
              onPress={async () => {
                if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
                await flushSave();
                nav.goBack();
              }}
              hitSlop={10}
              style={styles.backBtn}
            >
              <ArrowLeft size={22} color={noteTextColor} />
            </Pressable>

            <View style={{ flex: 1, minWidth: 0, paddingHorizontal: 8 }}>
              {title.trim().length > 0 && (
                <Text
                  style={{
                    color: noteTextColor,
                    fontSize: 13.5,
                    fontWeight: '700',
                  }}
                  numberOfLines={1}
                >
                  {title}
                </Text>
              )}
              <View style={styles.savePill}>
                {saveState === 'saved' && isEditing && <Check size={12} color={tokens.success} />}
                <Text style={{ color: `${noteTextColor}99`, fontSize: 11, fontWeight: '600' }}>
                  {!isEditing
                    ? `Reading · ${wordCount}w`
                    : saveState === 'saving'
                    ? 'Saving…'
                    : saveState === 'saved'
                    ? `Saved · ${wordCount}w`
                    : `${wordCount} words`}
                </Text>
              </View>
            </View>

            <View style={styles.topActions}>
              {!isEditing ? (
                <Pressable
                  onPress={enterEditMode}
                  style={[styles.doneEditPill, { backgroundColor: tokens.accent }]}
                >
                  <Pencil size={13} color={tokens.accentOnAccent} />
                  <Text style={{ color: tokens.accentOnAccent, fontSize: 12, fontWeight: '700' }}>
                    Edit
                  </Text>
                </Pressable>
              ) : (hasPersistedRef.current || title.trim().length > 0 || wordCount > 0) ? (
                <Pressable
                  onPress={exitEditMode}
                  style={[styles.doneEditPill, { backgroundColor: tokens.accentSoft }]}
                >
                  <Check size={13} color={tokens.accent} />
                  <Text style={{ color: tokens.accent, fontSize: 12, fontWeight: '700' }}>
                    Done
                  </Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => {
                  setIsPinned((v) => !v);
                  scheduleAutosave();
                }}
                style={styles.iconBtn}
              >
                <Pin
                  size={19}
                  color={isPinned ? tokens.accent : noteTextColor}
                  fill={isPinned ? tokens.accent : 'none'}
                />
              </Pressable>
              <Pressable
                onPress={() => {
                  setIsFavourite((v) => !v);
                  scheduleAutosave();
                }}
                style={styles.iconBtn}
              >
                <Heart
                  size={19}
                  color={isFavourite ? '#C94256' : noteTextColor}
                  fill={isFavourite ? '#C94256' : 'none'}
                />
              </Pressable>
              <Pressable onPress={() => setThemeSheetOpen(true)} style={styles.iconBtn}>
                <Palette size={19} color={noteTextColor} />
              </Pressable>
              <Pressable onPress={() => setExportModalOpen(true)} style={styles.iconBtn}>
                <Share2 size={19} color={noteTextColor} />
              </Pressable>
              <Pressable onPress={() => setMetaDrawerOpen((v) => !v)} style={styles.iconBtn}>
                <TagIcon size={19} color={metaDrawerOpen ? tokens.accent : noteTextColor} />
              </Pressable>
            </View>
          </View>

          <ScrollView
            ref={scrollViewRef}
            onScroll={(e) => {
              scrollYRef.current = e.nativeEvent.contentOffset.y;
            }}
            scrollEventThrottle={32}
            contentContainerStyle={styles.editorPad}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Expandable Meta Drawer: Folder, Category, Tags, Lock, Hide, Delete */}
            {metaDrawerOpen && (
              <MorphSurface variant="card" style={styles.metaDrawer}>
                <View style={styles.metaActionsRow}>
                  <Pressable
                    onPress={handleLockToggle}
                    style={[styles.metaPill, { backgroundColor: tokens.surfaceInset }]}
                  >
                    {isLocked ? (
                      <Unlock size={14} color={tokens.warning} />
                    ) : (
                      <Lock size={14} color={tokens.warning} />
                    )}
                    <Text style={{ color: tokens.text, fontSize: 12.5, fontWeight: '600' }}>
                      {isLocked ? 'Unlock' : 'Lock'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={handleHideToggle}
                    style={[styles.metaPill, { backgroundColor: tokens.surfaceInset }]}
                  >
                    {isHidden ? (
                      <Eye size={14} color={tokens.accent} />
                    ) : (
                      <EyeOff size={14} color={tokens.textSecondary} />
                    )}
                    <Text style={{ color: tokens.text, fontSize: 12.5, fontWeight: '600' }}>
                      {isHidden ? 'Unhide' : 'Hide'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={async () => {
                      await bulkUpdateNotes([noteId], { isDeleted: true });
                      pushUndo({
                        id: `ed_del_${noteId}`,
                        label: 'Moved note to Trash',
                        undo: async () => {
                          await bulkUpdateNotes([noteId], { isDeleted: false });
                        },
                      });
                      bumpNotes();
                      nav.goBack();
                    }}
                    style={[styles.metaPill, { backgroundColor: tokens.dangerSoft }]}
                  >
                    <Trash2 size={14} color={tokens.danger} />
                    <Text style={{ color: tokens.danger, fontSize: 12.5, fontWeight: '600' }}>
                      Trash
                    </Text>
                  </Pressable>
                </View>

                <Text style={[styles.metaLabel, { color: tokens.textSecondary }]}>TYPE</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {(['note', 'journal', 'memory', 'story'] as NoteKind[]).map((k) => (
                      <Pressable
                        key={k}
                        onPress={() => {
                          setKind(k);
                          if (k === 'story' && (!document.chapters || document.chapters.length === 0)) {
                            setDocument(createStoryDocument());
                          }
                          scheduleAutosave();
                        }}
                        style={[
                          styles.metaChip,
                          { backgroundColor: kind === k ? tokens.accent : tokens.surfaceInset },
                        ]}
                      >
                        <Text
                          style={{
                            color: kind === k ? tokens.accentOnAccent : tokens.text,
                            fontSize: 12,
                            fontWeight: '600',
                          }}
                        >
                          {k.charAt(0).toUpperCase() + k.slice(1)}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>

                <Text style={[styles.metaLabel, { color: tokens.textSecondary }]}>CATEGORY</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {allCategories.map((c) => (
                      <Pressable
                        key={c.id}
                        onPress={() => {
                          setCategoryId(categoryId === c.id ? null : c.id);
                          scheduleAutosave();
                        }}
                        style={[
                          styles.metaChip,
                          {
                            backgroundColor:
                              categoryId === c.id ? c.colorHex : tokens.surfaceInset,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: categoryId === c.id ? '#fff' : tokens.text,
                            fontSize: 12,
                            fontWeight: '600',
                          }}
                        >
                          {c.name}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>

                {allFolders.length > 0 && (
                  <>
                    <Text style={[styles.metaLabel, { color: tokens.textSecondary }]}>FOLDER</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {allFolders.map((f) => (
                          <Pressable
                            key={f.id}
                            onPress={() => {
                              setFolderId(folderId === f.id ? null : f.id);
                              scheduleAutosave();
                            }}
                            style={[
                              styles.metaChip,
                              {
                                backgroundColor:
                                  folderId === f.id ? tokens.accent : tokens.surfaceInset,
                              },
                            ]}
                          >
                            <Text
                              style={{
                                color:
                                  folderId === f.id ? tokens.accentOnAccent : tokens.text,
                                fontSize: 12,
                                fontWeight: '600',
                              }}
                            >
                              {f.name}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    </ScrollView>
                  </>
                )}

                <Text style={[styles.metaLabel, { color: tokens.textSecondary }]}>TAGS</Text>
                <View style={styles.tagInputRow}>
                  <TextInput
                    value={tagDraft}
                    onChangeText={setTagDraft}
                    onSubmitEditing={handleAddTag}
                    placeholder="Add tag…"
                    placeholderTextColor={tokens.textMuted}
                    style={[
                      styles.tagInput,
                      { backgroundColor: tokens.surfaceInset, color: tokens.text },
                    ]}
                  />
                  <Pressable
                    onPress={handleAddTag}
                    style={[styles.tagAddBtn, { backgroundColor: tokens.accent }]}
                  >
                    <Plus size={15} color={tokens.accentOnAccent} />
                  </Pressable>
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {allTags.map((t) => {
                    const active = tagIds.includes(t.id);
                    return (
                      <Pressable
                        key={t.id}
                        onPress={() => {
                          setTagIds((prev) =>
                            active ? prev.filter((x) => x !== t.id) : [...prev, t.id],
                          );
                          scheduleAutosave();
                        }}
                        style={[
                          styles.metaChip,
                          { backgroundColor: active ? t.colorHex : `${t.colorHex}20` },
                        ]}
                      >
                        <Text style={{ color: active ? '#fff' : t.colorHex, fontSize: 12 }}>
                          #{t.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </MorphSurface>
            )}

            {/* Journal Dedicated Experience */}
            {kind === 'journal' && (
              <MorphSurface variant="card" style={styles.experienceCard}>
                <View style={styles.expRow}>
                  {(['daily', 'weekly', 'monthly'] as JournalPeriod[]).map((p) => (
                    <Pressable
                      key={p}
                      onPress={() => {
                        setJournalPeriod(p);
                        scheduleAutosave();
                      }}
                      style={[
                        styles.metaChip,
                        {
                          backgroundColor:
                            journalPeriod === p ? tokens.accent : tokens.surfaceInset,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color:
                            journalPeriod === p ? tokens.accentOnAccent : tokens.textSecondary,
                          fontSize: 11.5,
                          fontWeight: '700',
                        }}
                      >
                        {p.toUpperCase()}
                      </Text>
                    </Pressable>
                  ))}
                  {isEditing ? (
                    <TextInput
                      value={eventDate ?? ''}
                      onChangeText={(v) => {
                        setEventDate(v);
                        scheduleAutosave();
                      }}
                      placeholder="YYYY-MM-DD"
                      placeholderTextColor={tokens.textMuted}
                      style={[
                        styles.dateChipInput,
                        { backgroundColor: tokens.surfaceInset, color: tokens.text },
                      ]}
                    />
                  ) : (
                    <Text
                      selectable
                      style={[
                        styles.dateChipInput,
                        { backgroundColor: tokens.surfaceInset, color: tokens.text },
                      ]}
                    >
                      {eventDate || 'Today'}
                    </Text>
                  )}
                </View>

                {!promptDismissed && (
                  <Pressable
                    onPress={() => {
                      const next =
                        JOURNAL_PROMPTS[
                          (JOURNAL_PROMPTS.indexOf(promptUsed) + 1) % JOURNAL_PROMPTS.length
                        ];
                      setPromptUsed(next);
                      scheduleAutosave();
                    }}
                    style={[styles.promptBox, { backgroundColor: tokens.accentSoft }]}
                  >
                    <Sparkles size={14} color={tokens.accent} />
                    <Text style={{ color: tokens.text, fontSize: 12.5, flex: 1 }}>
                      {promptUsed || JOURNAL_PROMPTS[0]}
                    </Text>
                    <Pressable onPress={() => setPromptDismissed(true)} hitSlop={8}>
                      <Text style={{ color: tokens.textMuted, fontSize: 11 }}>Hide</Text>
                    </Pressable>
                  </Pressable>
                )}

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ marginTop: 8 }}
                >
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {MOODS.map((m) => (
                      <Pressable
                        key={m.key}
                        onPress={() => {
                          setMood(mood === m.key ? null : m.key);
                          scheduleAutosave();
                        }}
                        style={[
                          styles.metaChip,
                          {
                            backgroundColor:
                              mood === m.key ? tokens.accent : tokens.surfaceInset,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: mood === m.key ? tokens.accentOnAccent : tokens.text,
                            fontSize: 11.5,
                            fontWeight: '600',
                          }}
                        >
                          {m.label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>

                {/* Gratitude & Goals */}
                <View style={styles.gratitudeBox}>
                  {isEditing && (
                    <View style={styles.tagInputRow}>
                      <TextInput
                        value={gratitudeInput}
                        onChangeText={(txt) => {
                          setGratitudeInput(txt);
                          gratitudeDraftRef.current = txt;
                        }}
                        onSubmitEditing={() => {
                          if (!gratitudeInput.trim()) return;
                          setGratitudeItems((prev) => [...prev, gratitudeInput.trim()]);
                          gratitudeDraftRef.current = '';
                          setGratitudeInput('');
                          scheduleAutosave();
                        }}
                        placeholder="Add gratitude note…"
                        placeholderTextColor={tokens.textMuted}
                        style={[
                          styles.smallField,
                          { flex: 1, backgroundColor: tokens.surfaceInset, color: tokens.text },
                        ]}
                      />
                      <Pressable
                        onPress={() => setVoiceTarget('gratitude')}
                        accessibilityLabel="Voice typing for gratitude"
                        style={[styles.tagAddBtn, { backgroundColor: tokens.accentSoft }]}
                      >
                        <Mic size={15} color={tokens.accent} />
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          const txt = gratitudeInput.trim();
                          if (!txt) return;
                          setGratitudeItems((prev) => [...prev, txt]);
                          gratitudeDraftRef.current = '';
                          setGratitudeInput('');
                          scheduleAutosave();
                        }}
                        style={[styles.tagAddBtn, { backgroundColor: tokens.accent }]}
                      >
                        <Plus size={15} color={tokens.accentOnAccent} />
                      </Pressable>
                    </View>
                  )}
                  {gratitudeItems.map((g, i) => (
                    <Text key={i} style={{ color: tokens.textSecondary, fontSize: 12.5, marginTop: 3 }}>
                      ✦ {g}
                    </Text>
                  ))}
                  {isEditing ? (
                    <TextInput
                      value={goalText}
                      onChangeText={(v) => {
                        setGoalText(v);
                        scheduleAutosave();
                      }}
                      placeholder="Personal goal or habit focus…"
                      placeholderTextColor={tokens.textMuted}
                      style={[
                        styles.smallField,
                        { backgroundColor: tokens.surfaceInset, color: tokens.text, marginTop: 6 },
                      ]}
                    />
                  ) : goalText ? (
                    <Text
                      selectable
                      style={[
                        styles.smallField,
                        { backgroundColor: tokens.surfaceInset, color: tokens.text, marginTop: 6 },
                      ]}
                    >
                      {goalText}
                    </Text>
                  ) : null}
                </View>
              </MorphSurface>
            )}

            {/* Memory Metadata */}
            {kind === 'memory' && (
              <MorphSurface variant="card" style={styles.experienceCard}>
                <View style={styles.expRow}>
                  <Calendar size={14} color={tokens.accent} />
                  {isEditing ? (
                    <TextInput
                      value={eventDate ?? ''}
                      onChangeText={(v) => {
                        setEventDate(v);
                        scheduleAutosave();
                      }}
                      placeholder="YYYY-MM-DD"
                      placeholderTextColor={tokens.textMuted}
                      style={[
                        styles.smallField,
                        { flex: 1, backgroundColor: tokens.surfaceInset, color: tokens.text },
                      ]}
                    />
                  ) : (
                    <Text
                      selectable
                      style={[
                        styles.smallField,
                        { flex: 1, backgroundColor: tokens.surfaceInset, color: tokens.text },
                      ]}
                    >
                      {eventDate || 'Today'}
                    </Text>
                  )}
                  <MapPin size={14} color={tokens.accent} />
                  {isEditing ? (
                    <TextInput
                      value={locationName}
                      onChangeText={(v) => {
                        setLocationName(v);
                        scheduleAutosave();
                      }}
                      placeholder="Place or city"
                      placeholderTextColor={tokens.textMuted}
                      style={[
                        styles.smallField,
                        { flex: 1, backgroundColor: tokens.surfaceInset, color: tokens.text },
                      ]}
                    />
                  ) : (
                    <Text
                      selectable
                      style={[
                        styles.smallField,
                        { flex: 1, backgroundColor: tokens.surfaceInset, color: tokens.text },
                      ]}
                    >
                      {locationName || 'No location'}
                    </Text>
                  )}
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ marginTop: 8 }}
                >
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {['Moment', 'Travel Moment', 'Milestone', 'Conversation', 'Achievement'].map(
                      (mt) => (
                        <Pressable
                          key={mt}
                          onPress={() => {
                            setMemoryType(mt);
                            scheduleAutosave();
                          }}
                          style={[
                            styles.metaChip,
                            {
                              backgroundColor:
                                memoryType === mt ? tokens.accent : tokens.surfaceInset,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              color:
                                memoryType === mt ? tokens.accentOnAccent : tokens.text,
                              fontSize: 11.5,
                              fontWeight: '600',
                            }}
                          >
                            {mt}
                          </Text>
                        </Pressable>
                      ),
                    )}
                  </View>
                </ScrollView>
              </MorphSurface>
            )}

            {/* Story Multi-Chapter Switcher */}
            {kind === 'story' && document.chapters && (
              <View style={styles.chaptersWrap}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8, alignItems: 'center' }}
                >
                  {document.chapters.map((ch) => {
                    const active =
                      (document.activeChapterId ?? document.chapters?.[0]?.id) === ch.id;
                    return (
                      <Pressable
                        key={ch.id}
                        onPress={() =>
                          setDocument((prev) => ({ ...prev, activeChapterId: ch.id }))
                        }
                        style={[
                          styles.chapterTab,
                          {
                            backgroundColor: active ? tokens.accent : tokens.surface,
                            borderColor: tokens.border,
                          },
                        ]}
                      >
                        <BookOpen
                          size={13}
                          color={active ? tokens.accentOnAccent : tokens.textMuted}
                        />
                        <Text
                          style={{
                            color: active ? tokens.accentOnAccent : tokens.text,
                            fontSize: 12.5,
                            fontWeight: '600',
                          }}
                        >
                          {ch.title}
                        </Text>
                      </Pressable>
                    );
                  })}
                  <Pressable
                    onPress={() => setAddingChapter((v) => !v)}
                    style={[styles.chapterTab, { backgroundColor: tokens.accentSoft }]}
                  >
                    <Plus size={14} color={tokens.accent} />
                    <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 12 }}>
                      Chapter
                    </Text>
                  </Pressable>
                </ScrollView>
                {addingChapter && (
                  <View style={[styles.tagInputRow, { marginTop: 8 }]}>
                    <TextInput
                      value={newChapterName}
                      onChangeText={setNewChapterName}
                      placeholder="Chapter title…"
                      placeholderTextColor={tokens.textMuted}
                      style={[
                        styles.tagInput,
                        { backgroundColor: tokens.surface, color: tokens.text },
                      ]}
                    />
                    <Pressable
                      onPress={handleAddChapter}
                      style={[styles.tagAddBtn, { backgroundColor: tokens.accent }]}
                    >
                      <Check size={15} color={tokens.accentOnAccent} />
                    </Pressable>
                  </View>
                )}
              </View>
            )}

            {/* Title Input (Read-only selectable text until explicit Edit button tapped) */}
            {isEditing ? (
              <TextInput
                ref={titleInputRef}
                value={title}
                onChangeText={(txt) => {
                  setTitle(txt);
                  scheduleAutosave();
                }}
                placeholder={
                  kind === 'story'
                    ? 'Story title…'
                    : kind === 'journal'
                    ? 'Journal headline…'
                    : kind === 'memory'
                    ? 'Memory title…'
                    : 'Note title'
                }
                placeholderTextColor={`${noteTextColor}66`}
                multiline
                style={[
                  styles.titleInput,
                  {
                    color: noteTextColor,
                    fontFamily: noteFont,
                    fontSize: 25 * tokens.fontScale,
                  },
                ]}
              />
            ) : (
              <Text
                selectable
                style={[
                  styles.titleInput,
                  {
                    color: title ? noteTextColor : `${noteTextColor}66`,
                    fontFamily: noteFont,
                    fontSize: 25 * tokens.fontScale,
                  },
                ]}
              >
                {title ||
                  (kind === 'story'
                    ? 'Story title…'
                    : kind === 'journal'
                    ? 'Journal headline…'
                    : kind === 'memory'
                    ? 'Memory title…'
                    : 'Untitled note')}
              </Text>
            )}

            {/* Multimedia Attachments Strip */}
            <AttachmentStrip
              noteId={noteId}
              attachments={attachments}
              links={links}
              onRefreshAttachments={async () => {
                hasPersistedRef.current = true;
                await refreshAttachments();
              }}
              onEnsureNoteSaved={ensureNotePersisted}
              parentContext={{
                title,
                kind,
                folderId,
                categoryId,
                eventDate,
                appearance,
              }}
              autoOpenRecorder={params.openAudioRecorder}
              autoOpenPicker={params.openAttachmentPicker}
            />

            {/* Distraction-Free Rich Text & Block Canvas */}
            <RichEditor
              blocks={activeBlocks}
              onChangeBlocks={handleBlocksChange}
              baseTextColor={noteTextColor}
              baseFontFamily={appearance.fontFamily ?? 'system'}
              baseFontSize={appearance.fontSize ?? Math.round(16 * tokens.fontScale)}
              canUndo={historyRef.current.canUndo()}
              canRedo={historyRef.current.canRedo()}
              onUndo={handleUndo}
              onRedo={handleRedo}
              accentColor={tokens.accent}
              readOnly={!isEditing}
              onOpenVoiceTyping={() => setVoiceTarget('body')}
              onCursorChange={(c) => {
                cursorRef.current = c;
              }}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>

      <NoteThemeSheet
        visible={themeSheetOpen}
        appearance={appearance}
        previewOverride={previewOverride}
        onChangeAppearance={(next) => {
          setAppearance(next);
          scheduleAutosave();
        }}
        onChangePreviewOverride={(next) => {
          setPreviewOverride(next);
          scheduleAutosave();
        }}
        onClose={() => setThemeSheetOpen(false)}
      />

      <ExportModal
        visible={exportModalOpen}
        note={exportNoteSnapshot}
        onClose={() => setExportModalOpen(false)}
      />

      <VoiceTypingModal
        visible={Boolean(voiceTarget)}
        title={
          voiceTarget === 'gratitude'
            ? 'Voice Typing · Gratitude'
            : `Voice Typing · ${kind.charAt(0).toUpperCase() + kind.slice(1)}`
        }
        onClose={() => setVoiceTarget(null)}
        canUndoInsertion={historyRef.current.canUndo()}
        onUndoLastInsertion={handleUndo}
        onInsertText={(text, mode) => {
          if (voiceTarget === 'gratitude') {
            const next = gratitudeInput.trim() ? `${gratitudeInput.trimEnd()} ${text}` : text;
            setGratitudeInput(next);
            gratitudeDraftRef.current = next;
            return;
          }
          if (!isEditing) enterEditMode();
          const next = insertDictatedTextAtCursor(activeBlocks, text, mode, cursorRef.current);
          handleBlocksChange(next, true);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  backBtn: {
    padding: 4,
  },
  savePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBtn: {
    padding: 5,
  },
  doneEditPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 9,
  },
  editorPad: {
    paddingHorizontal: 18,
    paddingBottom: 140,
  },
  metaDrawer: {
    marginBottom: 14,
  },
  metaActionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  metaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  metaLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.9,
    marginBottom: 6,
  },
  metaChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
  },
  tagInputRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  tagInput: {
    flex: 1,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 9,
    fontSize: 13.5,
  },
  tagAddBtn: {
    width: 36,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  experienceCard: {
    marginBottom: 14,
  },
  expRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  dateChipInput: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    fontSize: 12,
    minWidth: 106,
  },
  promptBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    marginTop: 10,
  },
  gratitudeBox: {
    marginTop: 10,
  },
  smallField: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
    fontSize: 13,
  },
  chaptersWrap: {
    marginBottom: 12,
  },
  chapterTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 11,
    borderWidth: 1,
  },
  titleInput: {
    fontWeight: '700',
    lineHeight: 32,
    marginBottom: 8,
    paddingVertical: 4,
  },
});

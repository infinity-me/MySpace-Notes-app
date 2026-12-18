import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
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
import { FlashList } from '@shopify/flash-list';
import { useFocusEffect, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  Archive,
  ArrowDown,
  ArrowDownUp,
  ArrowUp,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  FileText,
  Filter,
  Folder as FolderIcon,
  FolderPlus,
  LayoutGrid,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAppData } from '../state/AppDataContext';
import { useSecurity } from '../security/SecurityContext';
import {
  Category,
  Collection,
  Folder,
  LayoutMode,
  NoteListItem,
  NoteRecord,
  PreviewMode,
  SmartCollection,
  SmartViewKey,
  SortOrder,
  Tag,
} from '../types/models';
import { RootStackParamList } from '../types/navigation';
import {
  bulkAddTagToNotes,
  bulkUpdateNotes,
  duplicateNote,
  emptyTrash,
  getFolderNoteCounts,
  getNoteById,
  getNotesCountsSummary,
  lockOrUnlockNote,
  permanentlyDeleteNotes,
  queryNoteListItems,
  updateNotesManualOrder,
} from '../db/notesRepo';
import {
  createCollection,
  createFolder,
  createSmartCollection,
  deleteFolder,
  listCategories,
  listCollections,
  listFolders,
  listSmartCollections,
  listTags,
  reorderFolders,
  updateFolder,
} from '../db/foldersRepo';
import { shareMultipleNotesAsText, shareNoteAsPlainText } from '../services/exportShare';
import { MorphSurface } from '../components/common/MorphSurface';
import { EmptyState } from '../components/common/EmptyState';
import { NoteCard } from '../components/notes/NoteCard';
import { NoteActionSheet } from '../components/notes/NoteActionSheet';
import { formatFullDateISO, toDateISO } from '../utils/date';
import { NOTE_PASTEL_COLORS } from '../theme/tokens';
import { useResponsiveLayout } from '../theme/responsive';

type Nav = NativeStackNavigationProp<RootStackParamList>;

type TimelineRow =
  | { kind: 'header'; id: string; label: string }
  | { kind: 'note'; id: string; note: NoteListItem };

const PRIMARY_QUICK_VIEWS: Array<{ key: SmartViewKey; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'pinned', label: 'Pinned' },
  { key: 'favourites', label: 'Favourites' },
];

const EXTRA_SMART_VIEWS: Array<{ key: SmartViewKey; label: string; requiresAuth?: boolean }> = [
  { key: 'recent_modified', label: 'Modified' },
  { key: 'recent_created', label: 'Created' },
  { key: 'memories', label: 'Memories' },
  { key: 'stories', label: 'Stories' },
  { key: 'journal', label: 'Journal' },
  { key: 'attachments', label: 'Attachments' },
  { key: 'audio', label: 'Audio' },
  { key: 'pdf', label: 'PDFs' },
  { key: 'shared', label: 'Shared' },
  { key: 'no_folder', label: 'Unfiled' },
  { key: 'archived', label: 'Archived' },
  { key: 'locked', label: 'Locked' },
  { key: 'hidden', label: 'Hidden', requiresAuth: true },
  { key: 'trash', label: 'Trash' },
];

const SMART_VIEWS: Array<{ key: SmartViewKey; label: string; requiresAuth?: boolean }> = [
  ...PRIMARY_QUICK_VIEWS,
  ...EXTRA_SMART_VIEWS,
];

const FOLDER_COLOR_CHOICES = [
  '#6D68B5',
  '#B57424',
  '#3E8473',
  '#A85C6F',
  '#4F5D95',
  '#4A7B9D',
  '#C25464',
  '#8C6D9B',
];

const LAYOUT_OPTIONS: Array<{ key: LayoutMode; label: string }> = [
  { key: 'comfortable', label: 'Comfortable' },
  { key: 'compact', label: 'Compact' },
  { key: 'large', label: 'Large Cards' },
  { key: 'grid', label: 'Grid' },
  { key: 'masonry', label: 'Masonry' },
  { key: 'timeline', label: 'Timeline' },
  { key: 'custom', label: 'Custom' },
];

const PREVIEW_OPTIONS: Array<{ key: PreviewMode; label: string }> = [
  { key: 'title_preview', label: 'Title & Preview' },
  { key: 'title_only', label: 'Title Only' },
  { key: 'title_date', label: 'Title & Date' },
  { key: 'title_image', label: 'Title & Image' },
  { key: 'full_preview', label: 'Full Preview' },
  { key: 'no_preview', label: 'No Preview' },
  { key: 'custom', label: 'Custom' },
];

const SORT_OPTIONS: Array<{ key: SortOrder; label: string }> = [
  { key: 'pinned_first', label: 'Pinned First' },
  { key: 'updated_desc', label: 'Modified (Newest)' },
  { key: 'updated_asc', label: 'Modified (Oldest)' },
  { key: 'created_desc', label: 'Created (Newest)' },
  { key: 'created_asc', label: 'Created (Oldest)' },
  { key: 'alpha_asc', label: 'Title A–Z' },
  { key: 'alpha_desc', label: 'Title Z–A' },
  { key: 'custom_order', label: 'Manual Order' },
  { key: 'color', label: 'Colour' },
  { key: 'category', label: 'Category' },
  { key: 'priority', label: 'Priority' },
  { key: 'kind', label: 'Note Type' },
  { key: 'recent_accessed', label: 'Recently Accessed' },
];

export function NotesScreen({ isFilterScreen = false }: { isFilterScreen?: boolean }) {
  const { settings, tokens, updateSettings } = useTheme();
  const { dbReady, notesRev, metaRev, bumpNotes, bumpMeta, pushUndo } = useAppData();
  const { requestAuthentication, masterKey, isPrivateUnlocked } = useSecurity();
  const nav = useNavigation<Nav>();
  const route = useRoute<RouteProp<RootStackParamList, 'NotesFilterView'>>();
  const { width } = useWindowDimensions();
  const responsive = useResponsiveLayout();

  const initialSmart = isFilterScreen ? route.params?.smartView ?? 'all' : 'all';
  const [smartView, setSmartView] = useState<SmartViewKey>(initialSmart);
  const [folderId, setFolderId] = useState<string | null>(
    isFilterScreen ? route.params?.folderId ?? null : null,
  );
  const [categoryId, setCategoryId] = useState<string | null>(
    isFilterScreen ? route.params?.categoryId ?? null : null,
  );
  const [tagId, setTagId] = useState<string | null>(
    isFilterScreen ? route.params?.tagId ?? null : null,
  );
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const [activeSmartCol, setActiveSmartCol] = useState<SmartCollection | null>(null);
  const [colorFilter, setColorFilter] = useState<string | null>(null);

  const [notes, setNotes] = useState<NoteListItem[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [folderNoteCounts, setFolderNoteCounts] = useState<Record<string, number>>({});
  const [categories, setCategories] = useState<Category[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [smartCollections, setSmartCollections] = useState<SmartCollection[]>([]);
  const [counts, setCounts] = useState({
    total: 0,
    root: 0,
    pinned: 0,
    favourites: 0,
    archived: 0,
    hidden: 0,
    locked: 0,
    trash: 0,
  });

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const selectionMode = selectedIds.size > 0;

  const [actionSheetVisible, setActionSheetVisible] = useState(false);
  const [actionTargets, setActionTargets] = useState<NoteListItem[]>([]);
  const [displayModalVisible, setDisplayModalVisible] = useState(false);
  const [orgModalVisible, setOrgModalVisible] = useState(false);
  const [foldersCollapsed, setFoldersCollapsed] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderPrivate, setNewFolderPrivate] = useState(false);
  const [newFolderColor, setNewFolderColor] = useState(FOLDER_COLOR_CHOICES[0]);
  const [newFolderParentId, setNewFolderParentId] = useState<string | null>(null);
  const [createFolderModalVisible, setCreateFolderModalVisible] = useState(false);
  const [managingFolder, setManagingFolder] = useState<Folder | null>(null);
  const [renameFolderDraft, setRenameFolderDraft] = useState('');
  const [newCollectionName, setNewCollectionName] = useState('');

  const effectiveSortOrder: SortOrder =
    folderId && settings.folderSortOverrides?.[folderId]
      ? settings.folderSortOverrides[folderId]
      : settings.notesSortBy;

  const isRootNotesView =
    smartView === 'all' &&
    !folderId &&
    !categoryId &&
    !tagId &&
    !collectionId &&
    !colorFilter &&
    !activeSmartCol;

  const loadData = useCallback(async () => {
    if (!dbReady) return;
    if (smartView === 'hidden' && !isPrivateUnlocked) {
      setNotes([]);
      return;
    }
    const [items, flds, fCounts, cats, tgs, cols, scols, sum] = await Promise.all([
      queryNoteListItems({
        smartView,
        folderId,
        rootOnly: isRootNotesView,
        categoryId,
        tagId,
        collectionId,
        colorHex: colorFilter,
        sortBy: effectiveSortOrder,
        pinnedFirst: settings.notesPinnedFirst ?? true,
        includeHidden: smartView === 'hidden',
        smartFilter: activeSmartCol?.filter,
      }),
      listFolders(),
      getFolderNoteCounts(),
      listCategories(),
      listTags(),
      listCollections(),
      listSmartCollections(),
      getNotesCountsSummary(),
    ]);
    setNotes(items);
    setFolders(flds);
    setFolderNoteCounts(fCounts);
    setCategories(cats);
    setTags(tgs);
    setCollections(cols);
    setSmartCollections(scols);
    setCounts(sum);
  }, [
    dbReady,
    smartView,
    folderId,
    isRootNotesView,
    categoryId,
    tagId,
    collectionId,
    colorFilter,
    effectiveSortOrder,
    settings.notesPinnedFirst,
    isPrivateUnlocked,
    activeSmartCol,
  ]);

  useEffect(() => {
    loadData();
  }, [loadData, notesRev, metaRev]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData]),
  );

  const handleSelectSmartView = async (key: SmartViewKey, requiresAuth?: boolean) => {
    if (requiresAuth && !isPrivateUnlocked) {
      const ok = await requestAuthentication('Authenticate to view Hidden Notes');
      if (!ok) return;
    }
    setFolderId(null);
    setCollectionId(null);
    setActiveSmartCol(null);
    setSmartView(key);
    setSelectedIds(new Set());
  };

  const handleSelectFolder = async (folder: Folder) => {
    if (folder.isPrivate && !isPrivateUnlocked) {
      const ok = await requestAuthentication(`Unlock private folder "${folder.name}"`);
      if (!ok) return;
    }
    setSmartView('all');
    setCollectionId(null);
    setActiveSmartCol(null);
    setFolderId((prev) => (prev === folder.id ? null : folder.id));
    setOrgModalVisible(false);
  };

  const toggleSelectId = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleNotePress = useCallback(
    async (note: NoteListItem) => {
      if (selectionMode) {
        toggleSelectId(note.id);
        return;
      }
      if (note.isLocked) {
        const ok = await requestAuthentication('Unlock this protected note');
        if (!ok) return;
      }
      nav.navigate('NoteEditor', { noteId: note.id });
    },
    [selectionMode, toggleSelectId, requestAuthentication, nav],
  );

  const handleNoteLongPress = useCallback(
    (note: NoteListItem) => {
      if (selectionMode) {
        toggleSelectId(note.id);
      } else {
        setSelectedIds(new Set([note.id]));
      }
    },
    [selectionMode, toggleSelectId],
  );

  const selectedNotes = useMemo(
    () => notes.filter((n) => selectedIds.has(n.id)),
    [notes, selectedIds],
  );

  const openBulkActions = () => {
    if (selectedNotes.length === 0) return;
    setActionTargets(selectedNotes);
    setActionSheetVisible(true);
  };

  const clearSelection = () => setSelectedIds(new Set());

  const layout = settings.notesLayout;
  const isGridOrMasonry =
    layout === 'grid' ||
    layout === 'masonry' ||
    (layout === 'custom' && settings.notesColumns > 1);
  const numColumns =
    layout === 'grid'
      ? responsive.listColumns(2)
      : layout === 'masonry'
      ? responsive.listColumns(2)
      : layout === 'custom'
      ? responsive.listColumns(settings.notesColumns)
      : 1;

  const handleMoveNoteOrder = async (noteId: string, dir: -1 | 1) => {
    const idx = notes.findIndex((n) => n.id === noteId);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= notes.length) return;
    const reordered = [...notes];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(target, 0, moved);
    setNotes(reordered);
    await updateNotesManualOrder(reordered.map((n) => n.id));
    bumpNotes();
  };

  const timelineRows: TimelineRow[] = useMemo(() => {
    if (layout !== 'timeline') return [];
    const out: TimelineRow[] = [];
    let lastDate = '';
    for (const n of notes) {
      const dISO = toDateISO(new Date(n.updatedAt));
      if (dISO !== lastDate) {
        lastDate = dISO;
        out.push({
          kind: 'header',
          id: `hdr_${dISO}`,
          label: formatFullDateISO(dISO),
        });
      }
      out.push({ kind: 'note', id: n.id, note: n });
    }
    return out;
  }, [notes, layout]);

  const cardWidth = useMemo(() => {
    const horizontalPad = 32;
    const gap = settings.notesCardSpacing || 10;
    if (numColumns <= 1) return undefined;
    return (width - horizontalPad - gap * (numColumns - 1)) / numColumns;
  }, [width, numColumns, settings.notesCardSpacing]);

  const handleBulkExport = async (targets: NoteListItem[]) => {
    const records: NoteRecord[] = [];
    for (const t of targets) {
      if (t.isLocked && !isPrivateUnlocked) {
        const ok = await requestAuthentication('Authenticate to export locked note');
        if (!ok) return;
      }
      const full = await getNoteById(t.id, masterKey);
      if (full) records.push(full);
    }
    if (records.length === 1) {
      await shareNoteAsPlainText(records[0]);
    } else if (records.length > 1) {
      await shareMultipleNotesAsText(records);
    }
  };

  const openCreateFolderModal = (parentId: string | null = folderId) => {
    setNewFolderName('');
    setNewFolderPrivate(false);
    setNewFolderColor(FOLDER_COLOR_CHOICES[0]);
    setNewFolderParentId(parentId);
    setCreateFolderModalVisible(true);
  };

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return;
    if (newFolderPrivate) {
      const ok = await requestAuthentication('Set up or verify PIN for Private Folder');
      if (!ok) return;
    }
    await createFolder({
      name: newFolderName,
      isPrivate: newFolderPrivate,
      colorHex: newFolderColor,
      parentId: newFolderParentId,
    });
    setNewFolderName('');
    setNewFolderPrivate(false);
    setNewFolderColor(FOLDER_COLOR_CHOICES[0]);
    setNewFolderParentId(null);
    setCreateFolderModalVisible(false);
    bumpMeta();
  };

  const openManageFolder = (f: Folder) => {
    setRenameFolderDraft(f.name);
    setManagingFolder(f);
  };

  const handleMoveFolderOrder = async (folder: Folder, direction: -1 | 1) => {
    const visibleList = folders.filter((f) => !f.isArchived && !f.isHidden);
    const idx = visibleList.findIndex((f) => f.id === folder.id);
    if (idx < 0) return;
    const swapIdx = idx + direction;
    if (swapIdx < 0 || swapIdx >= visibleList.length) return;
    const nextOrder = [...visibleList];
    const [removed] = nextOrder.splice(idx, 1);
    nextOrder.splice(swapIdx, 0, removed);
    const hiddenOrArch = folders.filter((f) => f.isArchived || f.isHidden).map((f) => f.id);
    await reorderFolders([...nextOrder.map((f) => f.id), ...hiddenOrArch]);
    bumpMeta();
  };

  const visibleFolders = useMemo(() => {
    const active = folders.filter((f) => !f.isArchived && !f.isHidden);
    if (folderId) {
      const children = active.filter((f) => f.parentId === folderId);
      return children.length > 0 ? children : active.filter((f) => f.parentId === null || f.id === folderId);
    }
    return active.filter((f) => !f.parentId);
  }, [folders, folderId]);

  const archivedFolders = useMemo(() => folders.filter((f) => Boolean(f.isArchived)), [folders]);
  const hiddenFolders = useMemo(() => folders.filter((f) => Boolean(f.isHidden)), [folders]);

  const hasSecondaryFilter = Boolean(
    folderId ||
      categoryId ||
      tagId ||
      collectionId ||
      colorFilter ||
      activeSmartCol ||
      !PRIMARY_QUICK_VIEWS.some((p) => p.key === smartView),
  );

  const clearAllFilters = () => {
    setSmartView('all');
    setFolderId(null);
    setCategoryId(null);
    setTagId(null);
    setCollectionId(null);
    setColorFilter(null);
    setActiveSmartCol(null);
  };

  const handleCreateCollection = async () => {
    if (!newCollectionName.trim()) return;
    await createCollection({ name: newCollectionName });
    setNewCollectionName('');
    bumpMeta();
  };

  const screenTitle = isFilterScreen
    ? route.params?.title || 'Notes'
    : folderId
    ? folders.find((f) => f.id === folderId)?.name ?? 'Folder'
    : activeSmartCol
    ? activeSmartCol.name
    : SMART_VIEWS.find((s) => s.key === smartView)?.label ?? 'Notes';

  return (
    <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        {/* Top Bar */}
        {selectionMode ? (
          <View style={[styles.topBar, { paddingHorizontal: 16 }]}>
            <View style={styles.rowCenter}>
              <Pressable onPress={clearSelection} hitSlop={10}>
                <X size={22} color={tokens.text} />
              </Pressable>
              <Text style={[styles.headerTitle, { color: tokens.text, marginLeft: 12 }]}>
                {selectedIds.size} selected
              </Text>
            </View>
            <View style={styles.rowCenter}>
              <Pressable
                onPress={() => {
                  if (selectedIds.size === notes.length) {
                    clearSelection();
                  } else {
                    setSelectedIds(new Set(notes.map((n) => n.id)));
                  }
                }}
                style={[styles.iconPill, { backgroundColor: tokens.accentSoft }]}
              >
                <CheckCheck size={16} color={tokens.accent} />
                <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 12 }}>
                  {selectedIds.size === notes.length ? 'None' : 'All'}
                </Text>
              </Pressable>
              <Pressable
                onPress={openBulkActions}
                style={[styles.iconPill, { backgroundColor: tokens.accent }]}
              >
                <MoreHorizontal size={16} color={tokens.accentOnAccent} />
                <Text style={{ color: tokens.accentOnAccent, fontWeight: '700', fontSize: 12 }}>
                  Actions
                </Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={[styles.topBar, { paddingHorizontal: 16 }]}>
            <View style={styles.rowCenter}>
              {isFilterScreen && (
                <Pressable onPress={() => nav.goBack()} style={{ marginRight: 10 }}>
                  <X size={22} color={tokens.text} />
                </Pressable>
              )}
              <View>
                <Text
                  style={[
                    styles.headerTitle,
                    { color: tokens.text, fontFamily: tokens.fontFamily },
                  ]}
                >
                  {screenTitle}
                </Text>
                <Text style={{ fontSize: 12, color: tokens.textMuted }}>
                  {notes.length} {notes.length === 1 ? 'entry' : 'entries'} · {layout}
                </Text>
              </View>
            </View>

            <View style={styles.rowCenter}>
              <Pressable
                onPress={() => nav.navigate('Search', {})}
                style={[styles.roundBtn, { backgroundColor: tokens.surface }]}
              >
                <Search size={18} color={tokens.text} />
              </Pressable>
              <Pressable
                onPress={() => openCreateFolderModal(folderId)}
                style={[styles.roundBtn, { backgroundColor: tokens.surface }]}
              >
                <FolderPlus size={18} color={tokens.text} />
              </Pressable>
              <Pressable
                onPress={() => setDisplayModalVisible(true)}
                style={[styles.roundBtn, { backgroundColor: tokens.surface }]}
              >
                <SlidersHorizontal size={18} color={tokens.accent} />
              </Pressable>
              <Pressable
                onPress={() => nav.navigate('NoteEditor', { folderId, categoryId })}
                style={[styles.roundBtn, { backgroundColor: tokens.accent }]}
              >
                <Plus size={18} color={tokens.accentOnAccent} />
              </Pressable>
            </View>
          </View>
        )}

        {/* Concise Quick Filters + Unified Filter Trigger */}
        {!isFilterScreen && (
          <View style={{ marginBottom: 8 }}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipsScroll}
            >
              {PRIMARY_QUICK_VIEWS.map((sv) => {
                const active = smartView === sv.key && !hasSecondaryFilter;
                const badgeCount =
                  sv.key === 'all'
                    ? counts.root
                    : sv.key === 'pinned'
                    ? counts.pinned
                    : sv.key === 'favourites'
                    ? counts.favourites
                    : undefined;
                return (
                  <Pressable
                    key={sv.key}
                    onPress={() => {
                      clearAllFilters();
                      handleSelectSmartView(sv.key);
                    }}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor: active ? tokens.accent : tokens.surface,
                        borderColor: active ? tokens.accent : tokens.border,
                        borderRadius: tokens.radiusSm,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        { color: active ? tokens.accentOnAccent : tokens.textSecondary },
                      ]}
                    >
                      {sv.label}
                      {badgeCount !== undefined && badgeCount > 0 ? ` (${badgeCount})` : ''}
                    </Text>
                  </Pressable>
                );
              })}

              {hasSecondaryFilter && (
                <Pressable
                  onPress={clearAllFilters}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: tokens.accentSoft,
                      borderColor: tokens.accent,
                      borderRadius: tokens.radiusSm,
                    },
                  ]}
                >
                  <Text style={[styles.filterChipText, { color: tokens.accent }]} numberOfLines={1}>
                    {screenTitle}
                  </Text>
                  <X size={13} color={tokens.accent} />
                </Pressable>
              )}

              <Pressable
                onPress={() => setOrgModalVisible(true)}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: orgModalVisible || hasSecondaryFilter ? tokens.accentSoft : tokens.surface,
                    borderColor: hasSecondaryFilter ? tokens.accent : tokens.border,
                    borderRadius: tokens.radiusSm,
                  },
                ]}
              >
                <Filter
                  size={13}
                  color={hasSecondaryFilter ? tokens.accent : tokens.textSecondary}
                />
                <Text
                  style={[
                    styles.filterChipText,
                    { color: hasSecondaryFilter ? tokens.accent : tokens.textSecondary },
                  ]}
                >
                  Filter
                </Text>
              </Pressable>
            </ScrollView>
          </View>
        )}

        {/* Folders Directly on Notes Page */}
        {!isFilterScreen && smartView !== 'trash' && (
          <View style={{ marginBottom: 8 }}>
            <View style={styles.foldersHeader}>
              <Pressable
                onPress={() => setFoldersCollapsed((c) => !c)}
                style={styles.foldersTitleBtn}
              >
                {foldersCollapsed ? (
                  <ChevronRight size={15} color={tokens.textSecondary} />
                ) : (
                  <ChevronDown size={15} color={tokens.textSecondary} />
                )}
                <Text style={[styles.foldersHeading, { color: tokens.textSecondary }]}>
                  Folders
                  {visibleFolders.length > 0 ? ` (${visibleFolders.length})` : ''}
                </Text>
              </Pressable>
              <View style={styles.rowCenter}>
                {folderId && (
                  <Pressable
                    onPress={() => setFolderId(null)}
                    style={[styles.miniPill, { backgroundColor: tokens.accentSoft }]}
                  >
                    <Text style={{ color: tokens.accent, fontSize: 11.5, fontWeight: '700' }}>
                      All Folders
                    </Text>
                  </Pressable>
                )}
                <Pressable
                  onPress={() => openCreateFolderModal(folderId)}
                  style={[styles.miniPill, { backgroundColor: tokens.surface }]}
                >
                  <FolderPlus size={13} color={tokens.accent} />
                  <Text style={{ color: tokens.accent, fontSize: 11.5, fontWeight: '700' }}>
                    {folderId ? 'New Subfolder' : 'New Folder'}
                  </Text>
                </Pressable>
              </View>
            </View>

            {!foldersCollapsed && (
              visibleFolders.length === 0 ? (
                <View style={{ paddingHorizontal: 16 }}>
                  <Pressable
                    onPress={() => openCreateFolderModal(folderId)}
                    style={[styles.emptyFolderBar, { backgroundColor: tokens.surface, borderColor: tokens.border }]}
                  >
                    <FolderPlus size={15} color={tokens.accent} />
                    <Text style={{ color: tokens.textSecondary, fontSize: 12.5, fontWeight: '600' }}>
                      Organise notes cleanly with folders — tap to create one
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chipsScroll}
                >
                  {visibleFolders.map((f) => {
                    const active = folderId === f.id;
                    const subCount = folders.filter((c) => c.parentId === f.id && !c.isArchived && !c.isHidden).length;
                    const noteCount = folderNoteCounts[f.id] ?? 0;
                    const countParts: string[] = [];
                    if (noteCount > 0) countParts.push(`${noteCount} note${noteCount === 1 ? '' : 's'}`);
                    if (subCount > 0) countParts.push(`${subCount} subfolder${subCount === 1 ? '' : 's'}`);
                    const metaLabel =
                      countParts.length > 0
                        ? countParts.join(' · ')
                        : f.isPrivate
                        ? 'Private · Empty'
                        : 'Empty';
                    return (
                      <Pressable
                        key={f.id}
                        onPress={() => handleSelectFolder(f)}
                        onLongPress={() => openManageFolder(f)}
                        style={[
                          styles.folderCard,
                          {
                            backgroundColor: active ? tokens.accentSoft : tokens.surface,
                            borderColor: active ? tokens.accent : tokens.border,
                            borderRadius: tokens.radius,
                          },
                        ]}
                      >
                        <View style={styles.folderCardTop}>
                          <View style={[styles.folderDot, { backgroundColor: `${f.colorHex}24` }]}>
                            <FolderIcon size={15} color={f.colorHex} />
                          </View>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                            {f.isFavourite && <Star size={12} color="#B57424" fill="#B57424" />}
                            {f.isPrivate && <Lock size={12} color={tokens.warning} />}
                            <Pressable
                              onPress={(e) => {
                                e.stopPropagation();
                                openManageFolder(f);
                              }}
                              hitSlop={10}
                            >
                              <MoreHorizontal size={15} color={tokens.textMuted} />
                            </Pressable>
                          </View>
                        </View>
                        <Text
                          style={[
                            styles.folderCardName,
                            { color: active ? tokens.accent : tokens.text, fontFamily: tokens.fontFamily },
                          ]}
                          numberOfLines={1}
                        >
                          {f.name}
                        </Text>
                        <Text style={{ color: tokens.textMuted, fontSize: 11 }} numberOfLines={1}>
                          {metaLabel}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )
            )}
          </View>
        )}

        {/* Trash Empty Banner */}
        {smartView === 'trash' && notes.length > 0 && (
          <View style={styles.trashBanner}>
            <Text style={{ color: tokens.textSecondary, fontSize: 12.5 }}>
              Long-press notes to restore or delete forever.
            </Text>
            <Pressable
              onPress={() => {
                Alert.alert('Empty Trash?', 'All trashed notes will be permanently removed.', [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Empty Trash',
                    style: 'destructive',
                    onPress: async () => {
                      await emptyTrash();
                      bumpNotes();
                    },
                  },
                ]);
              }}
            >
              <Text style={{ color: tokens.danger, fontWeight: '700', fontSize: 13 }}>
                Empty Trash
              </Text>
            </Pressable>
          </View>
        )}

        {/* High-Performance FlashList (supports List, Grid, Masonry, Timeline!) */}
        {layout === 'timeline' ? (
          <FlashList
            data={timelineRows}
            keyExtractor={(item) => item.id}
            extraData={{ selectedIds, settings }}
            contentContainerStyle={styles.listPad}
            getItemType={(item) => item.kind}
            ListEmptyComponent={
              <EmptyState
                icon={<FileText size={24} color={tokens.accent} />}
                title={
                  isRootNotesView && visibleFolders.length > 0
                    ? 'No unfiled root notes'
                    : 'Nothing here yet'
                }
                subtitle={
                  isRootNotesView && visibleFolders.length > 0
                    ? 'Notes placed in folders appear when you open that folder. Tap + to create a root note.'
                    : 'Tap + to capture a note, memory, story or checklist.'
                }
                actionLabel="New Note"
                onAction={() => nav.navigate('NoteEditor', { folderId, categoryId })}
              />
            }
            renderItem={({ item }) => {
              if (item.kind === 'header') {
                return (
                  <View style={styles.timelineHeader}>
                    <View style={[styles.timelineDot, { backgroundColor: tokens.accent }]} />
                    <Text style={[styles.timelineDate, { color: tokens.textSecondary }]}>
                      {item.label}
                    </Text>
                  </View>
                );
              }
              return (
                <View style={{ marginBottom: settings.notesCardSpacing, paddingLeft: 18 }}>
                  <NoteCard
                    note={item.note}
                    layout="comfortable"
                    globalPreviewMode={settings.notesPreviewMode}
                    selected={selectedIds.has(item.note.id)}
                    selectionMode={selectionMode}
                    onPress={handleNotePress}
                    onLongPress={handleNoteLongPress}
                  />
                </View>
              );
            }}
          />
        ) : (
          <FlashList
            key={`${layout}_${numColumns}`}
            data={notes}
            numColumns={numColumns}
            masonry={layout === 'masonry'}
            optimizeItemArrangement={layout === 'masonry'}
            keyExtractor={(item) => item.id}
            extraData={{ selectedIds, settings, cardWidth }}
            contentContainerStyle={styles.listPad}
            ListEmptyComponent={
              <EmptyState
                icon={<FileText size={24} color={tokens.accent} />}
                title={
                  smartView === 'trash'
                    ? 'Trash is clean'
                    : isRootNotesView && visibleFolders.length > 0
                    ? 'No unfiled root notes'
                    : 'No notes match this view'
                }
                subtitle={
                  smartView === 'trash'
                    ? 'Deleted notes stay here safely until you restore or empty them.'
                    : isRootNotesView && visibleFolders.length > 0
                    ? 'Notes placed in folders appear when you open that folder. Tap + to create a root note.'
                    : 'Create a note or adjust your active filters.'
                }
                actionLabel={smartView === 'trash' ? undefined : 'Create Note'}
                onAction={
                  smartView === 'trash'
                    ? undefined
                    : () => nav.navigate('NoteEditor', { folderId, categoryId })
                }
              />
            }
            renderItem={({ item }) => (
              <View
                style={{
                  marginBottom: settings.notesCardSpacing,
                  paddingHorizontal: isGridOrMasonry ? 4 : 0,
                }}
              >
                <NoteCard
                  note={item}
                  layout={layout}
                  globalPreviewMode={settings.notesPreviewMode}
                  selected={selectedIds.has(item.id)}
                  selectionMode={selectionMode}
                  onPress={handleNotePress}
                  onLongPress={handleNoteLongPress}
                  cardWidth={isGridOrMasonry ? undefined : cardWidth}
                />
                {effectiveSortOrder === 'custom_order' && !selectionMode && (
                  <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, paddingTop: 4, paddingRight: 6 }}>
                    <Pressable
                      onPress={() => handleMoveNoteOrder(item.id, -1)}
                      style={[styles.miniPill, { backgroundColor: tokens.surface }]}
                    >
                      <ArrowUp size={13} color={tokens.textSecondary} />
                      <Text style={{ color: tokens.textSecondary, fontSize: 11, fontWeight: '600' }}>Up</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => handleMoveNoteOrder(item.id, 1)}
                      style={[styles.miniPill, { backgroundColor: tokens.surface }]}
                    >
                      <ArrowDown size={13} color={tokens.textSecondary} />
                      <Text style={{ color: tokens.textSecondary, fontSize: 11, fontWeight: '600' }}>Down</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            )}
          />
        )}

        {/* Contextual Selection Bottom Bar */}
        {selectionMode && (
          <MorphSurface variant="elevated" radius={tokens.radius} style={styles.bulkBar}>
            <Pressable
              onPress={async () => {
                const ids = Array.from(selectedIds);
                await bulkUpdateNotes(ids, {
                  isPinned: !selectedNotes.every((n) => n.isPinned),
                });
                clearSelection();
                bumpNotes();
              }}
              style={styles.bulkBtn}
            >
              <Text style={[styles.bulkText, { color: tokens.text }]}>Pin</Text>
            </Pressable>
            <Pressable
              onPress={async () => {
                const ids = Array.from(selectedIds);
                await bulkUpdateNotes(ids, { isArchived: smartView !== 'archived' });
                pushUndo({
                  id: `arch_${Date.now()}`,
                  label: `${ids.length} note(s) ${smartView === 'archived' ? 'restored' : 'archived'}`,
                  undo: async () => {
                    await bulkUpdateNotes(ids, { isArchived: smartView === 'archived' });
                  },
                });
                clearSelection();
                bumpNotes();
              }}
              style={styles.bulkBtn}
            >
              <Text style={[styles.bulkText, { color: tokens.text }]}>
                {smartView === 'archived' ? 'Unarchive' : 'Archive'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => handleBulkExport(selectedNotes)}
              style={styles.bulkBtn}
            >
              <Text style={[styles.bulkText, { color: tokens.accent }]}>Share</Text>
            </Pressable>
            <Pressable
              onPress={async () => {
                const ids = Array.from(selectedIds);
                if (smartView === 'trash') {
                  Alert.alert('Delete Permanently?', `Permanently delete ${ids.length} note(s)?`, [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Delete',
                      style: 'destructive',
                      onPress: async () => {
                        await permanentlyDeleteNotes(ids);
                        clearSelection();
                        bumpNotes();
                      },
                    },
                  ]);
                } else {
                  await bulkUpdateNotes(ids, { isDeleted: true });
                  pushUndo({
                    id: `del_${Date.now()}`,
                    label: `Moved ${ids.length} note(s) to Trash`,
                    undo: async () => {
                      await bulkUpdateNotes(ids, { isDeleted: false });
                    },
                  });
                  clearSelection();
                  bumpNotes();
                }
              }}
              style={styles.bulkBtn}
            >
              <Trash2 size={16} color={tokens.danger} />
            </Pressable>
            <Pressable onPress={openBulkActions} style={styles.bulkBtn}>
              <MoreHorizontal size={18} color={tokens.accent} />
            </Pressable>
          </MorphSurface>
        )}

        {/* Note Action Sheet */}
        <NoteActionSheet
          visible={actionSheetVisible}
          targetNotes={actionTargets}
          isTrashView={smartView === 'trash'}
          folders={folders}
          categories={categories}
          tags={tags}
          onClose={() => setActionSheetVisible(false)}
          onPinToggle={async (pin) => {
            await bulkUpdateNotes(actionTargets.map((n) => n.id), { isPinned: pin });
            clearSelection();
            bumpNotes();
          }}
          onFavToggle={async (fav) => {
            await bulkUpdateNotes(actionTargets.map((n) => n.id), { isFavourite: fav });
            clearSelection();
            bumpNotes();
          }}
          onArchiveToggle={async (arch) => {
            const ids = actionTargets.map((n) => n.id);
            await bulkUpdateNotes(ids, { isArchived: arch });
            pushUndo({
              id: `undo_arch_${Date.now()}`,
              label: arch ? 'Archived' : 'Restored from archive',
              undo: async () => {
                await bulkUpdateNotes(ids, { isArchived: !arch });
              },
            });
            clearSelection();
            bumpNotes();
          }}
          onLockToggle={async (lock) => {
            const ok = await requestAuthentication(
              lock ? 'Authenticate to encrypt and lock notes' : 'Authenticate to unlock notes',
            );
            if (!ok || !masterKey) return;
            for (const n of actionTargets) {
              await lockOrUnlockNote(n.id, lock, masterKey);
            }
            clearSelection();
            bumpNotes();
          }}
          onHideToggle={async (hide) => {
            if (hide) {
              const ok = await requestAuthentication('Verify PIN/Biometric to hide notes');
              if (!ok) return;
            }
            const ids = actionTargets.map((n) => n.id);
            await bulkUpdateNotes(ids, { isHidden: hide });
            clearSelection();
            bumpNotes();
          }}
          onDuplicate={async () => {
            for (const n of actionTargets) {
              await duplicateNote(n.id, masterKey);
            }
            clearSelection();
            bumpNotes();
          }}
          onMoveFolder={async (fid) => {
            await bulkUpdateNotes(actionTargets.map((n) => n.id), { folderId: fid });
            clearSelection();
            bumpNotes();
          }}
          onChangeCategory={async (cid) => {
            await bulkUpdateNotes(actionTargets.map((n) => n.id), { categoryId: cid });
            clearSelection();
            bumpNotes();
          }}
          onChangeColor={async (hex) => {
            await bulkUpdateNotes(actionTargets.map((n) => n.id), { colorHex: hex });
            clearSelection();
            bumpNotes();
          }}
          onAddTag={async (tid) => {
            await bulkAddTagToNotes(actionTargets.map((n) => n.id), tid);
            clearSelection();
            bumpMeta();
            bumpNotes();
          }}
          onShare={() => handleBulkExport(actionTargets)}
          onDelete={async () => {
            const ids = actionTargets.map((n) => n.id);
            await bulkUpdateNotes(ids, { isDeleted: true });
            pushUndo({
              id: `undo_del_${Date.now()}`,
              label: `Moved ${ids.length} note(s) to Trash`,
              undo: async () => {
                await bulkUpdateNotes(ids, { isDeleted: false });
              },
            });
            clearSelection();
            bumpNotes();
          }}
          onRestore={async () => {
            await bulkUpdateNotes(actionTargets.map((n) => n.id), { isDeleted: false });
            clearSelection();
            bumpNotes();
          }}
          onPermanentDelete={async () => {
            await permanentlyDeleteNotes(actionTargets.map((n) => n.id));
            clearSelection();
            bumpNotes();
          }}
        />

        {/* Display, Layout, Preview & Sorting Customisation Modal */}
        <Modal
          visible={displayModalVisible}
          transparent
          animationType="slide"
          onRequestClose={() => setDisplayModalVisible(false)}
        >
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => setDisplayModalVisible(false)}
          >
            <Pressable onPress={(e) => e.stopPropagation()}>
              <MorphSurface variant="elevated" radius={tokens.radiusLg} style={styles.modalSheet}>
                <View style={styles.modalHeader}>
                  <View style={styles.rowCenter}>
                    <LayoutGrid size={18} color={tokens.accent} />
                    <Text style={[styles.modalTitle, { color: tokens.text }]}>
                      Layout, Previews & Sorting
                    </Text>
                  </View>
                  <Pressable onPress={() => setDisplayModalVisible(false)}>
                    <X size={20} color={tokens.textMuted} />
                  </Pressable>
                </View>

                <ScrollView style={{ maxHeight: 480 }} showsVerticalScrollIndicator={false}>
                  <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>
                    LAYOUT MODE
                  </Text>
                  <View style={styles.wrapRow}>
                    {LAYOUT_OPTIONS.map((o) => {
                      const active = settings.notesLayout === o.key;
                      return (
                        <Pressable
                          key={o.key}
                          onPress={() => updateSettings({ notesLayout: o.key })}
                          style={[
                            styles.optChip,
                            {
                              backgroundColor: active ? tokens.accent : tokens.surfaceInset,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              color: active ? tokens.accentOnAccent : tokens.text,
                              fontSize: 12.5,
                              fontWeight: '600',
                            }}
                          >
                            {o.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>
                    PREVIEW VISIBILITY
                  </Text>
                  <View style={styles.wrapRow}>
                    {PREVIEW_OPTIONS.map((o) => {
                      const active = settings.notesPreviewMode === o.key;
                      return (
                        <Pressable
                          key={o.key}
                          onPress={() => updateSettings({ notesPreviewMode: o.key })}
                          style={[
                            styles.optChip,
                            {
                              backgroundColor: active ? tokens.accent : tokens.surfaceInset,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              color: active ? tokens.accentOnAccent : tokens.text,
                              fontSize: 12.5,
                              fontWeight: '600',
                            }}
                          >
                            {o.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>
                    SORT ORDER
                  </Text>
                  <View style={styles.wrapRow}>
                    {SORT_OPTIONS.map((o) => {
                      const active = settings.notesSortBy === o.key;
                      return (
                        <Pressable
                          key={o.key}
                          onPress={() => updateSettings({ notesSortBy: o.key })}
                          style={[
                            styles.optChip,
                            {
                              backgroundColor: active ? tokens.accent : tokens.surfaceInset,
                            },
                          ]}
                        >
                          <ArrowDownUp
                            size={12}
                            color={active ? tokens.accentOnAccent : tokens.textMuted}
                          />
                          <Text
                            style={{
                              color: active ? tokens.accentOnAccent : tokens.text,
                              fontSize: 12.5,
                              fontWeight: '600',
                              marginLeft: 5,
                            }}
                          >
                            {o.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>
                    CARD SIZE & COLUMNS
                  </Text>
                  <View style={styles.wrapRow}>
                    {(['sm', 'md', 'lg'] as const).map((sz) => (
                      <Pressable
                        key={sz}
                        onPress={() => updateSettings({ notesCardSize: sz })}
                        style={[
                          styles.optChip,
                          {
                            backgroundColor:
                              settings.notesCardSize === sz
                                ? tokens.accent
                                : tokens.surfaceInset,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color:
                              settings.notesCardSize === sz
                                ? tokens.accentOnAccent
                                : tokens.text,
                            fontSize: 12.5,
                            fontWeight: '600',
                          }}
                        >
                          Size {sz.toUpperCase()}
                        </Text>
                      </Pressable>
                    ))}
                    {([1, 2, 3] as const).map((col) => (
                      <Pressable
                        key={col}
                        onPress={() =>
                          updateSettings({ notesLayout: 'custom', notesColumns: col })
                        }
                        style={[
                          styles.optChip,
                          {
                            backgroundColor:
                              settings.notesColumns === col && settings.notesLayout === 'custom'
                                ? tokens.accent
                                : tokens.surfaceInset,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color:
                              settings.notesColumns === col && settings.notesLayout === 'custom'
                                ? tokens.accentOnAccent
                                : tokens.text,
                            fontSize: 12.5,
                            fontWeight: '600',
                          }}
                        >
                          {col} Col
                        </Text>
                      </Pressable>
                    ))}
                  </View>

                  <View style={styles.toggleRow}>
                    <Pressable
                      onPress={() =>
                        updateSettings({ showThumbnails: !settings.showThumbnails })
                      }
                      style={[
                        styles.optChip,
                        {
                          backgroundColor: settings.showThumbnails
                            ? tokens.accentSoft
                            : tokens.surfaceInset,
                        },
                      ]}
                    >
                      <Text style={{ color: tokens.text, fontWeight: '600', fontSize: 12.5 }}>
                        Thumbnails: {settings.showThumbnails ? 'Shown' : 'Hidden'}
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() =>
                        updateSettings({ showMetadata: !settings.showMetadata })
                      }
                      style={[
                        styles.optChip,
                        {
                          backgroundColor: settings.showMetadata
                            ? tokens.accentSoft
                            : tokens.surfaceInset,
                        },
                      ]}
                    >
                      <Text style={{ color: tokens.text, fontWeight: '600', fontSize: 12.5 }}>
                        Metadata: {settings.showMetadata ? 'Shown' : 'Hidden'}
                      </Text>
                    </Pressable>
                  </View>
                </ScrollView>
              </MorphSurface>
            </Pressable>
          </Pressable>
        </Modal>

        {/* Folders, Collections, Smart Collections & Filters Modal */}
        <Modal
          visible={orgModalVisible}
          transparent
          animationType="slide"
          statusBarTranslucent
          onRequestClose={() => setOrgModalVisible(false)}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.modalBackdrop}
          >
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setOrgModalVisible(false)}
            />
            <MorphSurface variant="elevated" radius={tokens.radiusLg} style={styles.modalSheet}>
                <View style={styles.modalHeader}>
                  <Text style={[styles.modalTitle, { color: tokens.text }]}>
                    Filter & Organise
                  </Text>
                  <Pressable onPress={() => setOrgModalVisible(false)}>
                    <X size={20} color={tokens.textMuted} />
                  </Pressable>
                </View>

                <ScrollView style={{ maxHeight: 500 }} showsVerticalScrollIndicator={false}>
                  {hasSecondaryFilter && (
                    <Pressable
                      onPress={() => {
                        clearAllFilters();
                        setOrgModalVisible(false);
                      }}
                      style={[styles.clearFilterBtn, { backgroundColor: tokens.dangerSoft }]}
                    >
                      <Text style={{ color: tokens.danger, fontWeight: '700', fontSize: 13 }}>
                        Clear Active Filters
                      </Text>
                    </Pressable>
                  )}

                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, marginBottom: 8 }}>
                    <Text style={[styles.groupLabel, { color: tokens.textSecondary, marginTop: 0, marginBottom: 0 }]}>
                      {folderId ? 'FOLDER SORT ORDER' : 'SORT BY'}
                    </Text>
                    <Pressable
                      onPress={() =>
                        updateSettings({ notesPinnedFirst: !(settings.notesPinnedFirst ?? true) })
                      }
                      style={[
                        styles.miniPill,
                        {
                          backgroundColor:
                            (settings.notesPinnedFirst ?? true)
                              ? tokens.accentSoft
                              : tokens.surfaceInset,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color:
                            (settings.notesPinnedFirst ?? true)
                              ? tokens.accent
                              : tokens.textMuted,
                          fontSize: 11,
                          fontWeight: '700',
                        }}
                      >
                        Pinned First: {(settings.notesPinnedFirst ?? true) ? 'On' : 'Off'}
                      </Text>
                    </Pressable>
                  </View>
                  <View style={styles.wrapRow}>
                    {SORT_OPTIONS.map((o) => {
                      const active = effectiveSortOrder === o.key;
                      return (
                        <Pressable
                          key={o.key}
                          onPress={() => {
                            if (folderId) {
                              updateSettings({
                                folderSortOverrides: {
                                  ...(settings.folderSortOverrides ?? {}),
                                  [folderId]: o.key,
                                },
                              });
                            } else {
                              updateSettings({ notesSortBy: o.key });
                            }
                          }}
                          style={[
                            styles.optChip,
                            {
                              backgroundColor: active ? tokens.accent : tokens.surfaceInset,
                            },
                          ]}
                        >
                          <ArrowDownUp
                            size={12}
                            color={active ? tokens.accentOnAccent : tokens.textMuted}
                          />
                          <Text
                            style={{
                              color: active ? tokens.accentOnAccent : tokens.text,
                              fontSize: 12.5,
                              fontWeight: '600',
                              marginLeft: 5,
                            }}
                          >
                            {o.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>VIEWS</Text>
                  <View style={styles.wrapRow}>
                    {EXTRA_SMART_VIEWS.map((sv) => {
                      const active = smartView === sv.key && !folderId && !activeSmartCol;
                      const badgeCount = sv.key === 'trash' ? counts.trash : undefined;
                      return (
                        <Pressable
                          key={sv.key}
                          onPress={() => {
                            handleSelectSmartView(sv.key, sv.requiresAuth);
                            setOrgModalVisible(false);
                          }}
                          style={[
                            styles.optChip,
                            {
                              backgroundColor: active ? tokens.accent : tokens.surfaceInset,
                            },
                          ]}
                        >
                          {sv.requiresAuth && (
                            <EyeOff
                              size={12}
                              color={active ? tokens.accentOnAccent : tokens.textMuted}
                              style={{ marginRight: 5 }}
                            />
                          )}
                          <Text
                            style={{
                              color: active ? tokens.accentOnAccent : tokens.text,
                              fontWeight: '600',
                              fontSize: 12.5,
                            }}
                          >
                            {sv.label}
                            {badgeCount !== undefined && badgeCount > 0 ? ` (${badgeCount})` : ''}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {(archivedFolders.length > 0 || hiddenFolders.length > 0) && (
                    <>
                      <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>
                        ARCHIVED & HIDDEN FOLDERS
                      </Text>
                      <View style={styles.wrapRow}>
                        {archivedFolders.map((f) => (
                          <Pressable
                            key={f.id}
                            onPress={() => handleSelectFolder(f)}
                            onLongPress={() => {
                              setOrgModalVisible(false);
                              openManageFolder(f);
                            }}
                            style={[styles.optChip, { backgroundColor: tokens.surfaceInset }]}
                          >
                            <Archive size={12} color={tokens.textMuted} style={{ marginRight: 5 }} />
                            <Text style={{ color: tokens.text, fontWeight: '600', fontSize: 12.5 }}>
                              {f.name}
                            </Text>
                          </Pressable>
                        ))}
                        {hiddenFolders.map((f) => (
                          <Pressable
                            key={f.id}
                            onPress={async () => {
                              const ok = await requestAuthentication(`Unlock hidden folder "${f.name}"`);
                              if (!ok) return;
                              handleSelectFolder(f);
                            }}
                            onLongPress={() => {
                              setOrgModalVisible(false);
                              openManageFolder(f);
                            }}
                            style={[styles.optChip, { backgroundColor: tokens.warningSoft }]}
                          >
                            <EyeOff size={12} color={tokens.warning} style={{ marginRight: 5 }} />
                            <Text style={{ color: tokens.text, fontWeight: '600', fontSize: 12.5 }}>
                              {f.name}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    </>
                  )}

                  {/* Collections & Smart Collections */}
                  <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>
                    COLLECTIONS & SMART VIEWS
                  </Text>
                  <View style={styles.createRow}>
                    <TextInput
                      value={newCollectionName}
                      onChangeText={setNewCollectionName}
                      placeholder="New collection name…"
                      placeholderTextColor={tokens.textMuted}
                      style={[
                        styles.createInput,
                        { backgroundColor: tokens.surfaceInset, color: tokens.text },
                      ]}
                    />
                    <Pressable
                      onPress={handleCreateCollection}
                      style={[styles.createBtn, { backgroundColor: tokens.accent }]}
                    >
                      <Plus size={16} color={tokens.accentOnAccent} />
                    </Pressable>
                  </View>

                  <View style={styles.wrapRow}>
                    {collections.map((c) => {
                      const active = collectionId === c.id;
                      return (
                        <Pressable
                          key={c.id}
                          onPress={() => {
                            setCollectionId(active ? null : c.id);
                            setOrgModalVisible(false);
                          }}
                          style={[
                            styles.optChip,
                            {
                              backgroundColor: active ? tokens.accent : tokens.surfaceInset,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              color: active ? tokens.accentOnAccent : tokens.text,
                              fontWeight: '600',
                              fontSize: 12.5,
                            }}
                          >
                            {c.name}
                          </Text>
                        </Pressable>
                      );
                    })}

                    <Pressable
                      onPress={async () => {
                        await createSmartCollection({
                          name: 'Recent Favourites',
                          filter: { favouriteOnly: true, dateDaysBack: 30 },
                        });
                        bumpMeta();
                      }}
                      style={[styles.optChip, { backgroundColor: tokens.accentSoft }]}
                    >
                      <Sparkles size={12} color={tokens.accent} style={{ marginRight: 4 }} />
                      <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 12 }}>
                        + Smart Filter (Fav 30d)
                      </Text>
                    </Pressable>

                    {smartCollections.map((sc) => {
                      const active = activeSmartCol?.id === sc.id;
                      return (
                        <Pressable
                          key={sc.id}
                          onPress={() => {
                            setActiveSmartCol(active ? null : sc);
                            setOrgModalVisible(false);
                          }}
                          style={[
                            styles.optChip,
                            {
                              backgroundColor: active ? tokens.accent : tokens.accentSoft,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              color: active ? tokens.accentOnAccent : tokens.accent,
                              fontWeight: '600',
                              fontSize: 12.5,
                            }}
                          >
                            {sc.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {/* Categories & Colours & Tags */}
                  <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>
                    CATEGORIES
                  </Text>
                  <View style={styles.wrapRow}>
                    {categories.map((cat) => {
                      const active = categoryId === cat.id;
                      return (
                        <Pressable
                          key={cat.id}
                          onPress={() => {
                            setCategoryId(active ? null : cat.id);
                            setOrgModalVisible(false);
                          }}
                          style={[
                            styles.optChip,
                            {
                              backgroundColor: active ? tokens.accent : tokens.surfaceInset,
                            },
                          ]}
                        >
                          <View
                            style={{
                              width: 8,
                              height: 8,
                              borderRadius: 4,
                              backgroundColor: cat.colorHex,
                              marginRight: 6,
                            }}
                          />
                          <Text
                            style={{
                              color: active ? tokens.accentOnAccent : tokens.text,
                              fontWeight: '600',
                              fontSize: 12.5,
                            }}
                          >
                            {cat.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>
                    BY COLOUR
                  </Text>
                  <View style={styles.wrapRow}>
                    {NOTE_PASTEL_COLORS.filter((c) => c.hex).map((c) => {
                      const active = colorFilter === c.hex;
                      return (
                        <Pressable
                          key={c.id}
                          onPress={() => {
                            setColorFilter(active ? null : c.hex);
                            setOrgModalVisible(false);
                          }}
                          style={[
                            styles.colorDot,
                            {
                              backgroundColor:
                                (tokens.isDark ? c.darkHex : c.hex) ?? tokens.surface,
                              borderColor: active ? tokens.accent : tokens.border,
                              borderWidth: active ? 2.5 : 1,
                            },
                          ]}
                        />
                      );
                    })}
                  </View>

                  {tags.length > 0 && (
                    <>
                      <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>
                        TAGS
                      </Text>
                      <View style={styles.wrapRow}>
                        {tags.map((t) => {
                          const active = tagId === t.id;
                          return (
                            <Pressable
                              key={t.id}
                              onPress={() => {
                                setTagId(active ? null : t.id);
                                setOrgModalVisible(false);
                              }}
                              style={[
                                styles.optChip,
                                {
                                  backgroundColor: active ? t.colorHex : `${t.colorHex}20`,
                                },
                              ]}
                            >
                              <Text
                                style={{
                                  color: active ? '#fff' : t.colorHex,
                                  fontWeight: '600',
                                  fontSize: 12.5,
                                }}
                              >
                                #{t.name}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </>
                  )}
                </ScrollView>
              </MorphSurface>
          </KeyboardAvoidingView>
        </Modal>

        {/* Create Folder Modal */}
        <Modal
          visible={createFolderModalVisible}
          transparent
          animationType="slide"
          statusBarTranslucent
          onRequestClose={() => setCreateFolderModalVisible(false)}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.modalBackdrop}
          >
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setCreateFolderModalVisible(false)}
            />
            <MorphSurface variant="elevated" radius={tokens.radiusLg} style={styles.modalSheet}>
              <View style={styles.modalHeader}>
                <Text style={[styles.modalTitle, { color: tokens.text }]}>
                  {newFolderParentId ? 'New Subfolder' : 'New Folder'}
                </Text>
                <Pressable onPress={() => setCreateFolderModalVisible(false)}>
                  <X size={20} color={tokens.textMuted} />
                </Pressable>
              </View>

              <TextInput
                value={newFolderName}
                onChangeText={setNewFolderName}
                placeholder="Folder name…"
                placeholderTextColor={tokens.textMuted}
                selectionColor={tokens.accent}
                cursorColor={tokens.accent}
                returnKeyType="done"
                onSubmitEditing={handleCreateFolder}
                style={[
                  styles.folderNameInput,
                  {
                    backgroundColor: tokens.surfaceInset,
                    borderColor: tokens.border,
                    color: tokens.text,
                  },
                ]}
              />

                <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>COLOUR</Text>
                <View style={[styles.wrapRow, { marginBottom: 12 }]}>
                  {FOLDER_COLOR_CHOICES.map((hex) => (
                    <Pressable
                      key={hex}
                      onPress={() => setNewFolderColor(hex)}
                      style={[
                        styles.colorDot,
                        {
                          backgroundColor: hex,
                          borderColor: newFolderColor === hex ? tokens.text : 'transparent',
                          borderWidth: newFolderColor === hex ? 2.5 : 0,
                        },
                      ]}
                    />
                  ))}
                </View>

                {folders.filter((f) => !f.isArchived && !f.isHidden).length > 0 && (
                  <>
                    <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>
                      PARENT FOLDER (OPTIONAL)
                    </Text>
                    <View style={[styles.wrapRow, { marginBottom: 12 }]}>
                      <Pressable
                        onPress={() => setNewFolderParentId(null)}
                        style={[
                          styles.optChip,
                          { backgroundColor: !newFolderParentId ? tokens.accent : tokens.surfaceInset },
                        ]}
                      >
                        <Text style={{ color: !newFolderParentId ? tokens.accentOnAccent : tokens.text, fontWeight: '600', fontSize: 12 }}>
                          Top Level
                        </Text>
                      </Pressable>
                      {folders
                        .filter((f) => !f.isArchived && !f.isHidden && !f.parentId)
                        .map((pf) => (
                          <Pressable
                            key={pf.id}
                            onPress={() => setNewFolderParentId(pf.id)}
                            style={[
                              styles.optChip,
                              { backgroundColor: newFolderParentId === pf.id ? tokens.accent : tokens.surfaceInset },
                            ]}
                          >
                            <Text style={{ color: newFolderParentId === pf.id ? tokens.accentOnAccent : tokens.text, fontWeight: '600', fontSize: 12 }}>
                              {pf.name}
                            </Text>
                          </Pressable>
                        ))}
                    </View>
                  </>
                )}

                <View style={[styles.toggleRow, { marginTop: 4, justifyContent: 'space-between', alignItems: 'center' }]}>
                  <Pressable
                    onPress={() => setNewFolderPrivate((p) => !p)}
                    style={[
                      styles.optChip,
                      { backgroundColor: newFolderPrivate ? tokens.warningSoft : tokens.surfaceInset },
                    ]}
                  >
                    <Lock size={14} color={newFolderPrivate ? tokens.warning : tokens.textMuted} style={{ marginRight: 6 }} />
                    <Text style={{ color: tokens.text, fontWeight: '600', fontSize: 12.5 }}>
                      Private Folder ({newFolderPrivate ? 'Protected' : 'Off'})
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={handleCreateFolder}
                    style={[styles.optChip, { backgroundColor: tokens.accent, paddingHorizontal: 18 }]}
                  >
                    <Text style={{ color: tokens.accentOnAccent, fontWeight: '700', fontSize: 13 }}>
                      Create Folder
                    </Text>
                  </Pressable>
                </View>
            </MorphSurface>
          </KeyboardAvoidingView>
        </Modal>

        {/* Manage Folder Modal (Rename, Reorder, Subfolder, Colour, Favourite, Archive, Hide, Delete) */}
        <Modal
          visible={Boolean(managingFolder)}
          transparent
          animationType="slide"
          statusBarTranslucent
          onRequestClose={() => setManagingFolder(null)}
        >
          {managingFolder && (
            <KeyboardAvoidingView
              behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
              style={styles.modalBackdrop}
            >
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={() => setManagingFolder(null)}
              />
              <MorphSurface variant="elevated" radius={tokens.radiusLg} style={styles.modalSheet}>
                  <View style={styles.modalHeader}>
                    <Text style={[styles.modalTitle, { color: tokens.text }]} numberOfLines={1}>
                      Manage Folder
                    </Text>
                    <Pressable onPress={() => setManagingFolder(null)}>
                      <X size={20} color={tokens.textMuted} />
                    </Pressable>
                  </View>

                  <ScrollView style={{ maxHeight: 480 }} showsVerticalScrollIndicator={false}>
                    <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>RENAME</Text>
                    <View style={styles.createRow}>
                      <TextInput
                        value={renameFolderDraft}
                        onChangeText={setRenameFolderDraft}
                        placeholder="Folder name"
                        placeholderTextColor={tokens.textMuted}
                        style={[styles.createInput, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                      />
                      <Pressable
                        onPress={async () => {
                          if (!renameFolderDraft.trim()) return;
                          await updateFolder(managingFolder.id, { name: renameFolderDraft });
                          setManagingFolder({ ...managingFolder, name: renameFolderDraft.trim() });
                          bumpMeta();
                        }}
                        style={[styles.optChip, { backgroundColor: tokens.accent }]}
                      >
                        <Pencil size={13} color={tokens.accentOnAccent} style={{ marginRight: 4 }} />
                        <Text style={{ color: tokens.accentOnAccent, fontWeight: '700', fontSize: 12.5 }}>
                          Save
                        </Text>
                      </Pressable>
                    </View>

                    <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>COLOUR</Text>
                    <View style={[styles.wrapRow, { marginBottom: 10 }]}>
                      {FOLDER_COLOR_CHOICES.map((hex) => (
                        <Pressable
                          key={hex}
                          onPress={async () => {
                            await updateFolder(managingFolder.id, { colorHex: hex });
                            setManagingFolder({ ...managingFolder, colorHex: hex });
                            bumpMeta();
                          }}
                          style={[
                            styles.colorDot,
                            {
                              backgroundColor: hex,
                              borderColor: managingFolder.colorHex === hex ? tokens.text : 'transparent',
                              borderWidth: managingFolder.colorHex === hex ? 2.5 : 0,
                            },
                          ]}
                        />
                      ))}
                    </View>

                    <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>
                      REORDER & VISIBILITY
                    </Text>
                    <View style={[styles.wrapRow, { marginBottom: 10 }]}>
                      <Pressable
                        onPress={() => handleMoveFolderOrder(managingFolder, -1)}
                        style={[styles.optChip, { backgroundColor: tokens.surfaceInset }]}
                      >
                        <ArrowUp size={13} color={tokens.text} style={{ marginRight: 4 }} />
                        <Text style={{ color: tokens.text, fontWeight: '600', fontSize: 12.5 }}>Move Left</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => handleMoveFolderOrder(managingFolder, 1)}
                        style={[styles.optChip, { backgroundColor: tokens.surfaceInset }]}
                      >
                        <ArrowDown size={13} color={tokens.text} style={{ marginRight: 4 }} />
                        <Text style={{ color: tokens.text, fontWeight: '600', fontSize: 12.5 }}>Move Right</Text>
                      </Pressable>
                      <Pressable
                        onPress={async () => {
                          const next = !managingFolder.isFavourite;
                          await updateFolder(managingFolder.id, { isFavourite: next });
                          setManagingFolder({ ...managingFolder, isFavourite: next });
                          bumpMeta();
                        }}
                        style={[
                          styles.optChip,
                          { backgroundColor: managingFolder.isFavourite ? tokens.accentSoft : tokens.surfaceInset },
                        ]}
                      >
                        <Star
                          size={13}
                          color={managingFolder.isFavourite ? '#B57424' : tokens.textMuted}
                          fill={managingFolder.isFavourite ? '#B57424' : 'none'}
                          style={{ marginRight: 5 }}
                        />
                        <Text style={{ color: tokens.text, fontWeight: '600', fontSize: 12.5 }}>
                          {managingFolder.isFavourite ? 'Favourited' : 'Favourite'}
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={async () => {
                          const next = !managingFolder.isArchived;
                          await updateFolder(managingFolder.id, { isArchived: next });
                          if (folderId === managingFolder.id && next) setFolderId(null);
                          setManagingFolder(null);
                          bumpMeta();
                        }}
                        style={[styles.optChip, { backgroundColor: tokens.surfaceInset }]}
                      >
                        <Archive size={13} color={tokens.text} style={{ marginRight: 5 }} />
                        <Text style={{ color: tokens.text, fontWeight: '600', fontSize: 12.5 }}>
                          {managingFolder.isArchived ? 'Unarchive Folder' : 'Archive Folder'}
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={async () => {
                          const next = !managingFolder.isHidden;
                          const ok = await requestAuthentication(
                            next ? 'Verify identity to hide this folder' : 'Verify identity to unhide folder',
                          );
                          if (!ok) return;
                          await updateFolder(managingFolder.id, { isHidden: next });
                          if (folderId === managingFolder.id && next) setFolderId(null);
                          setManagingFolder(null);
                          bumpMeta();
                        }}
                        style={[
                          styles.optChip,
                          { backgroundColor: managingFolder.isHidden ? tokens.warningSoft : tokens.surfaceInset },
                        ]}
                      >
                        {managingFolder.isHidden ? (
                          <Eye size={13} color={tokens.text} style={{ marginRight: 5 }} />
                        ) : (
                          <EyeOff size={13} color={tokens.warning} style={{ marginRight: 5 }} />
                        )}
                        <Text style={{ color: tokens.text, fontWeight: '600', fontSize: 12.5 }}>
                          {managingFolder.isHidden ? 'Unhide Folder' : 'Hide Folder'}
                        </Text>
                      </Pressable>
                    </View>

                    <Text style={[styles.groupLabel, { color: tokens.textSecondary }]}>
                      MOVE TO SUBFOLDER
                    </Text>
                    <View style={[styles.wrapRow, { marginBottom: 14 }]}>
                      <Pressable
                        onPress={async () => {
                          await updateFolder(managingFolder.id, { parentId: null });
                          setManagingFolder({ ...managingFolder, parentId: null });
                          bumpMeta();
                        }}
                        style={[
                          styles.optChip,
                          { backgroundColor: !managingFolder.parentId ? tokens.accent : tokens.surfaceInset },
                        ]}
                      >
                        <Text style={{ color: !managingFolder.parentId ? tokens.accentOnAccent : tokens.text, fontWeight: '600', fontSize: 12 }}>
                          Top Level
                        </Text>
                      </Pressable>
                      {folders
                        .filter((f) => f.id !== managingFolder.id && !f.isArchived && !f.isHidden)
                        .map((pf) => (
                          <Pressable
                            key={pf.id}
                            onPress={async () => {
                              await updateFolder(managingFolder.id, { parentId: pf.id });
                              setManagingFolder({ ...managingFolder, parentId: pf.id });
                              bumpMeta();
                            }}
                            style={[
                              styles.optChip,
                              { backgroundColor: managingFolder.parentId === pf.id ? tokens.accent : tokens.surfaceInset },
                            ]}
                          >
                            <Text style={{ color: managingFolder.parentId === pf.id ? tokens.accentOnAccent : tokens.text, fontWeight: '600', fontSize: 12 }}>
                              Inside {pf.name}
                            </Text>
                          </Pressable>
                        ))}
                    </View>

                    <Pressable
                      onPress={() => {
                        Alert.alert(
                          'Delete Folder?',
                          `Remove "${managingFolder.name}"? Notes inside will remain safe in All Notes.`,
                          [
                            { text: 'Cancel', style: 'cancel' },
                            {
                              text: 'Delete',
                              style: 'destructive',
                              onPress: async () => {
                                await deleteFolder(managingFolder.id, null);
                                if (folderId === managingFolder.id) setFolderId(null);
                                setManagingFolder(null);
                                bumpMeta();
                                bumpNotes();
                              },
                            },
                          ],
                        );
                      }}
                      style={[styles.clearFilterBtn, { backgroundColor: tokens.dangerSoft }]}
                    >
                      <Text style={{ color: tokens.danger, fontWeight: '700', fontSize: 13 }}>
                        Delete Folder
                      </Text>
                    </Pressable>
                  </ScrollView>
                </MorphSurface>
            </KeyboardAvoidingView>
          )}
        </Modal>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  rowCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  roundBtn: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 11,
  },
  chipsScroll: {
    paddingHorizontal: 16,
    gap: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
  },
  filterChipText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  listPad: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 120,
  },
  trashBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 6,
  },
  timelineHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 8,
    marginBottom: 8,
  },
  timelineDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  timelineDate: {
    fontSize: 13,
    fontWeight: '700',
  },
  bulkBar: {
    position: 'absolute',
    bottom: 92,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: 10,
  },
  bulkBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  bulkText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,18,0.45)',
    justifyContent: 'flex-end',
    padding: 12,
  },
  modalSheet: {
    width: '100%',
    marginBottom: 8,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  groupLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
    marginTop: 12,
    marginBottom: 8,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  optChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 11,
  },
  toggleRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
    marginBottom: 8,
  },
  clearFilterBtn: {
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 8,
  },
  createRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  createInput: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    fontSize: 14,
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
  folderNameInput: {
    width: '100%',
    height: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    fontSize: 15,
    marginBottom: 12,
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
  privToggle: {
    width: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  createBtn: {
    width: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorDot: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  foldersHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 6,
  },
  foldersTitleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 2,
  },
  foldersHeading: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  miniPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 9,
  },
  emptyFolderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  folderCard: {
    width: 138,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderWidth: 1,
  },
  folderCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  folderDot: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  folderCardName: {
    fontSize: 13.5,
    fontWeight: '700',
    marginBottom: 2,
  },
});

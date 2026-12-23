import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bold,
  BookOpen,
  Cake,
  Calendar as CalIcon,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Cloud,
  Code,
  Edit3,
  EyeOff,
  FileText,
  Folder as FolderIcon,
  Heart,
  History,
  Italic,
  KeyRound,
  Link2,
  List,
  Lock,
  Maximize2,
  Mic,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Plus,
  Printer,
  Quote,
  Redo2,
  RotateCcw,
  Search,
  Settings,
  Sliders,
  Sparkles,
  StickyNote as StickyIcon,
  Sun,
  Trash2,
  Underline,
  Undo2,
  X,
} from 'lucide-react';
import {
  AudioNoteRecord,
  BirthdayRecord,
  CalendarEvent,
  ChecklistList,
  Folder,
  NoteKind,
  NoteRevisionRecord,
  PriorityLevel,
  RichBlock,
  SavedLinkRecord,
  StickyNote,
} from '@shared/types/models';
import {
  getDesktopDatabase,
  getOrCreateDesktopIdentity,
  mergeIncomingDesktopSyncOps,
  persistDesktopDb,
  pushDesktopBridgeMetadata,
  queryDesktopOutgoingSince,
} from './desktopDb';
import {
  createDesktopFolder,
  DEFAULT_DESKTOP_PREFS,
  deleteDesktopFolder,
  deleteDesktopNotePermanent,
  DesktopNoteRow,
  DesktopPreferences,
  listDesktopAudioNotes,
  listDesktopBirthdays,
  listDesktopChecklists,
  listDesktopEvents,
  listDesktopFolders,
  listDesktopLinks,
  listDesktopNotes,
  listDesktopStickies,
  listNoteRevisionsDesktop,
  loadDesktopSettings,
  newId,
  saveDesktopNote,
  saveDesktopSettings,
  updateDesktopFolder,
} from './desktopRepo';
import { VaultPanel } from './VaultPanel';
import { SyncPairingPanel } from './SyncPairingPanel';
import { CalendarWorkspace, BirthdaysWorkspace } from './components/CalendarWorkspaces';
import { LinksWorkspace, AudioWorkspace } from './components/LinksAudioWorkspaces';
import { ChecklistsWorkspace, StickiesWorkspace } from './components/ChecklistsStickiesWorkspaces';
import { StudioSettingsWorkspace } from './components/StudioSettingsWorkspace';

type NavSection =
  | 'notes'
  | 'journal'
  | 'memories'
  | 'stories'
  | 'checklists'
  | 'links'
  | 'audio'
  | 'calendar'
  | 'birthdays'
  | 'stickies'
  | 'vault'
  | 'studio'
  | 'sync'
  | 'settings';

const NOTE_SECTION_FILTER: Partial<Record<NavSection, NoteKind>> = {
  journal: 'journal',
  memories: 'memory',
  stories: 'story',
};

const FOLDER_COLORS = ['#B57424', '#3E8473', '#6D68B5', '#C25464', '#3F6EA6'];

function QuickCaptureWindow() {
  const [kind, setKind] = useState<'note' | 'journal' | 'memory' | 'gratitude'>('note');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');

  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10, height: '100%' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ color: 'var(--accent)', fontSize: 15 }}>Quick Capture</strong>
        <select className="select" style={{ width: 130 }} value={kind} onChange={(e) => setKind(e.target.value as any)}>
          <option value="note">Note</option>
          <option value="journal">Journal</option>
          <option value="memory">Memory</option>
          <option value="gratitude">Gratitude</option>
        </select>
      </div>
      <input className="input" placeholder="Title (optional)..." value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
      <textarea className="textarea" placeholder="Capture offline immediately..." value={body} onChange={(e) => setBody(e.target.value)} style={{ flex: 1, resize: 'none' }} />
      <button
        className="btn primary"
        style={{ justifyContent: 'center' }}
        onClick={() => window.myspaceDesktop?.submitQuickCapture({ kind, title, body })}
      >
        Save to MySpace
      </button>
    </div>
  );
}

export function App() {
  const isQuick = useMemo(() => new URLSearchParams(window.location.search).get('quick') === '1', []);
  if (isQuick) return <QuickCaptureWindow />;
  return <MainDesktopApp />;
}

function MainDesktopApp() {
  const [prefs, setPrefs] = useState<DesktopPreferences>(DEFAULT_DESKTOP_PREFS);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [section, setSection] = useState<NavSection>('notes');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [winWidth, setWinWidth] = useState(() => window.innerWidth);

  const [smartView, setSmartView] = useState<'all' | 'pinned' | 'favourites' | 'archived' | 'hidden' | 'locked' | 'trash'>('all');
  const [sortBy, setSortBy] = useState<DesktopPreferences['defaultNoteSort']>('pinned_first');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null | undefined>(undefined);
  const [foldersCollapsed, setFoldersCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [notes, setNotes] = useState<DesktopNoteRow[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [checklists, setChecklists] = useState<ChecklistList[]>([]);
  const [links, setLinks] = useState<SavedLinkRecord[]>([]);
  const [audioNotes, setAudioNotes] = useState<AudioNoteRecord[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [birthdays, setBirthdays] = useState<BirthdayRecord[]>([]);
  const [stickies, setStickies] = useState<StickyNote[]>([]);

  // Active Note & Editor state
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editBlocks, setEditBlocks] = useState<RichBlock[]>([]);
  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(null);
  const [isEditingMode, setIsEditingMode] = useState(false);
  const [undoStack, setUndoStack] = useState<Array<{ title: string; blocks: RichBlock[] }>>([]);
  const [redoStack, setRedoStack] = useState<Array<{ title: string; blocks: RichBlock[] }>>([]);
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [revisions, setRevisions] = useState<NoteRevisionRecord[]>([]);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  // Folder / Confirmation / Context menu state
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameFolderText, setRenameFolderText] = useState('');
  const [confirmModal, setConfirmModal] = useState<
    | null
    | { title: string; message: string; confirmLabel: string; danger?: boolean; onConfirm: () => Promise<void> }
  >(null);
  const [contextMenu, setContextMenu] = useState<
    | null
    | { x: number; y: number; type: 'note'; note: DesktopNoteRow }
    | { x: number; y: number; type: 'folder'; folder: Folder }
  >(null);

  // Resizable split pane
  const [splitRatio, setSplitRatio] = useState(0.31);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? '' : prev)), 3200);
  }, []);

  const applyThemeVars = useCallback((p: DesktopPreferences) => {
    const root = document.documentElement;
    root.dataset.theme = p.themeMode;
    root.dataset.accent = p.accentId;
    root.dataset.density = p.density;
    root.style.setProperty('--radius', `${p.cornerRadius}px`);
    root.style.setProperty('--font-scale', String(p.fontScale));
  }, []);

  const loadAll = useCallback(async () => {
    await getDesktopDatabase();
    const kind = NOTE_SECTION_FILTER[section] ?? 'all';
    const [nts, flds, chks, lnks, auds, evs, bdays, stks] = await Promise.all([
      listDesktopNotes({
        query: searchQuery,
        kind,
        smartView,
        folderId: selectedFolderId === undefined ? undefined : selectedFolderId,
        sortBy,
      }),
      listDesktopFolders(),
      listDesktopChecklists(),
      listDesktopLinks(),
      listDesktopAudioNotes(),
      listDesktopEvents(),
      listDesktopBirthdays(),
      listDesktopStickies(),
    ]);
    setNotes(nts);
    setFolders(flds);
    setChecklists(chks);
    setLinks(lnks);
    setAudioNotes(auds);
    setEvents(evs);
    setBirthdays(bdays);
    setStickies(stks);
  }, [section, searchQuery, smartView, selectedFolderId, sortBy]);

  // Boot & Electron Main IPC Sync RPC listeners
  useEffect(() => {
    (async () => {
      await getDesktopDatabase();
      await getOrCreateDesktopIdentity();
      await pushDesktopBridgeMetadata();
      const loaded = await loadDesktopSettings();
      setPrefs(loaded);
      setSidebarCollapsed(loaded.sidebarCollapsed);
      setSplitRatio(loaded.splitRatio || 0.31);
      setSortBy(loaded.defaultNoteSort || 'pinned_first');
      applyThemeVars(loaded);
      setPrefsLoaded(true);
      await loadAll();
    })();
  }, [applyThemeVars]);

  useEffect(() => {
    if (prefsLoaded) loadAll();
  }, [prefsLoaded, loadAll]);

  useEffect(() => {
    const onResize = () => setWinWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const unsubIncoming = window.myspaceDesktop?.onIncomingSyncOps(async ({ ops }) => {
      const count = await mergeIncomingDesktopSyncOps(ops || [], prefsRef.current.syncVaultOptIn);
      if (count > 0) loadAll();
    });
    const unsubApplyRpc = window.myspaceDesktop?.onApplyIncomingRpc?.(async ({ reqId, ops }) => {
      try {
        const applied = await mergeIncomingDesktopSyncOps(ops || [], prefsRef.current.syncVaultOptIn);
        await loadAll();
        window.myspaceDesktop?.replySyncRpc?.({ reqId, ok: true, data: { applied } });
      } catch (e: any) {
        window.myspaceDesktop?.replySyncRpc?.({ reqId, ok: false, error: e?.message || 'Commit failed' });
      }
    });
    const unsubFetchRpc = window.myspaceDesktop?.onFetchOutgoingRpc?.(async ({ reqId, sinceHlc, limit }) => {
      try {
        const res = await queryDesktopOutgoingSince(sinceHlc, limit ?? 350, prefsRef.current.syncVaultOptIn);
        window.myspaceDesktop?.replySyncRpc?.({ reqId, ok: true, data: res });
      } catch (e: any) {
        window.myspaceDesktop?.replySyncRpc?.({ reqId, ok: false, error: e?.message || 'Read failed' });
      }
    });
    const unsubQuick = window.myspaceDesktop?.onQuickCaptureNote(async (data) => {
      const created = await saveDesktopNote({
        title: data.title,
        kind: (data.kind as NoteKind) || 'note',
        document: {
          version: 1,
          blocks: [{ id: newId('blk'), type: 'paragraph', spans: [{ text: data.body || '' }] }],
        },
      });
      setSection('notes');
      setActiveNoteId(created.id);
      await loadAll();
    });
    const unsubQuitFlush = window.myspaceDesktop?.onPrepareQuitFlush?.(async () => {
      await persistDesktopDb();
      window.myspaceDesktop?.ackQuitFlush?.();
    });
    return () => {
      unsubIncoming?.();
      unsubApplyRpc?.();
      unsubFetchRpc?.();
      unsubQuick?.();
      unsubQuitFlush?.();
    };
  }, [loadAll]);

  const updatePrefs = async (patch: Partial<DesktopPreferences>) => {
    const next = await saveDesktopSettings(patch);
    setPrefs(next);
    applyThemeVars(next);
  };

  const activeNote = useMemo(() => notes.find((n) => n.id === activeNoteId) ?? null, [notes, activeNoteId]);

  const selectNote = useCallback(
    (note: DesktopNoteRow, startEditing?: boolean) => {
      setActiveNoteId(note.id);
      setEditTitle(note.title);
      setEditBlocks(
        note.document.blocks?.length
          ? note.document.blocks
          : [{ id: newId('blk'), type: 'paragraph', spans: [{ text: '' }] }],
      );
      setUndoStack([]);
      setRedoStack([]);
      const openEdit =
        startEditing !== undefined
          ? startEditing
          : prefs.noteOpenMode === 'edit'
          ? true
          : prefs.noteOpenMode === 'read'
          ? false
          : isEditingMode;
      setIsEditingMode(openEdit);
      setRevisionsOpen(false);
    },
    [prefs.noteOpenMode, isEditingMode],
  );

  const createNewNote = async (kindOverride?: NoteKind, initialTitle = '', initialBody = '') => {
    const kind = kindOverride ?? NOTE_SECTION_FILTER[section] ?? 'note';
    const created = await saveDesktopNote({
      title: initialTitle,
      kind,
      folderId: typeof selectedFolderId === 'string' ? selectedFolderId : null,
      document: {
        version: 1,
        blocks: [{ id: newId('blk'), type: 'paragraph', spans: [{ text: initialBody }] }],
      },
    });
    await loadAll();
    selectNote(created, true);
  };

  const saveCurrentNote = useCallback(async () => {
    if (!activeNote) return;
    await saveDesktopNote({
      ...activeNote,
      title: editTitle,
      document: { version: 1, blocks: editBlocks },
    });
    await loadAll();
    showToast('Saved locally');
  }, [activeNote, editTitle, editBlocks, loadAll, showToast]);

  // Split pane mouse resize handler
  useEffect(() => {
    if (!draggingSplit) return;
    const onMove = (e: MouseEvent) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const rawRatio = (e.clientX - rect.left) / Math.max(rect.width, 1);
      setSplitRatio(Math.max(0.22, Math.min(0.48, rawRatio)));
    };
    const onUp = () => {
      setDraggingSplit(false);
      updatePrefs({ splitRatio });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [draggingSplit, splitRatio]);

  // Keyboard shortcuts + Escape stack dismissal
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (contextMenu) { setContextMenu(null); return; }
        if (confirmModal) { setConfirmModal(null); return; }
        if (revisionsOpen) { setRevisionsOpen(false); return; }
      }
      if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        createNewNote();
      } else if (e.ctrlKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSection('notes');
        setTimeout(() => searchInputRef.current?.focus(), 40);
      } else if (e.ctrlKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveCurrentNote();
      } else if (e.ctrlKey && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setIsEditingMode((v) => !v);
      } else if (e.ctrlKey && e.key === '\\') {
        e.preventDefault();
        setSidebarCollapsed((v) => {
          const next = !v;
          updatePrefs({ sidebarCollapsed: next });
          return next;
        });
      } else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFocusMode((v) => !v);
      } else if (e.key === 'F11') {
        e.preventDefault();
        window.myspaceDesktop?.toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saveCurrentNote, contextMenu, confirmModal, revisionsOpen]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [contextMenu]);

  const pushHistory = (nextTitle: string, nextBlocks: RichBlock[]) => {
    setUndoStack((u) => [...u.slice(-24), { title: editTitle, blocks: editBlocks }]);
    setRedoStack([]);
    setEditTitle(nextTitle);
    setEditBlocks(nextBlocks);
  };

  const updateBlockText = (idx: number, text: string) => {
    const next = editBlocks.map((b, i) => (i === idx ? { ...b, spans: [{ text }] } : b));
    pushHistory(editTitle, next);
  };

  const insertBlock = (type: RichBlock['type']) => {
    const nb: RichBlock = {
      id: newId('blk'),
      type,
      checked: type === 'checklist' ? false : undefined,
      spans: [{ text: '' }],
    };
    const next = [...editBlocks, nb];
    pushHistory(editTitle, next);
    setFocusedBlockId(nb.id);
  };

  const applyFormatToFocused = (mark: 'bold' | 'italic' | 'underline') => {
    const targetIdx = editBlocks.findIndex((b) => b.id === focusedBlockId);
    const idx = targetIdx >= 0 ? targetIdx : editBlocks.length - 1;
    if (idx < 0) return;
    const next = editBlocks.map((b, i) =>
      i === idx
        ? {
            ...b,
            spans: b.spans.map((s) => ({
              ...s,
              style: { ...(s.style || {}), [mark]: !s.style?.[mark] },
            })),
          }
        : b,
    );
    pushHistory(editTitle, next);
  };

  const openHistory = async () => {
    if (!activeNote) return;
    setRevisions(await listNoteRevisionsDesktop(activeNote.id));
    setRevisionsOpen((v) => !v);
  };

  const runVoiceDictation = async () => {
    if (!window.myspaceDesktop?.listenVoiceOnce) {
      showToast('Voice dictation runs on Windows Desktop.');
      return;
    }
    setVoiceBusy(true);
    try {
      const res = await window.myspaceDesktop.listenVoiceOnce('en-IN');
      if (res.ok && res.text) {
        if (!isEditingMode) setIsEditingMode(true);
        const targetIdx = editBlocks.findIndex((b) => b.id === focusedBlockId);
        const idx = targetIdx >= 0 ? targetIdx : editBlocks.length - 1;
        if (idx >= 0) {
          const prevText = editBlocks[idx]?.spans.map((s) => s.text).join('') ?? '';
          const appended = prevText ? `${prevText} ${res.text}` : res.text;
          updateBlockText(idx, appended);
        } else {
          pushHistory(editTitle, [{ id: newId('blk'), type: 'paragraph', spans: [{ text: res.text }] }]);
        }
      } else if (res.error) {
        showToast(res.error);
      }
    } finally {
      setVoiceBusy(false);
    }
  };

  const effectiveSidebarCollapsed = sidebarCollapsed || winWidth < 900;
  const wordStats = useMemo(() => {
    const plain = editBlocks.map((b) => b.spans.map((s) => s.text).join('')).join(' ').trim();
    const words = plain ? plain.split(/\s+/).length : 0;
    return { words, chars: plain.length };
  }, [editBlocks]);

  const navItems: Array<{ id: NavSection; label: string; icon: React.ReactNode; count?: number }> = [
    { id: 'notes', label: 'Notes', icon: <FileText size={16} />, count: notes.filter((n) => !n.isDeleted && !n.isArchived).length },
    { id: 'journal', label: 'Journal', icon: <BookOpen size={16} /> },
    { id: 'memories', label: 'Memories', icon: <Sparkles size={16} /> },
    { id: 'stories', label: 'Stories', icon: <Quote size={16} /> },
    { id: 'checklists', label: 'Checklists', icon: <CheckSquare size={16} />, count: checklists.filter((c) => !c.isArchived).length },
    { id: 'links', label: 'Saved Links', icon: <Link2 size={16} />, count: links.length },
    { id: 'audio', label: 'Audio Notes', icon: <Mic size={16} />, count: audioNotes.length },
    { id: 'calendar', label: 'Calendar', icon: <CalIcon size={16} />, count: events.length },
    { id: 'birthdays', label: 'Birthdays', icon: <Cake size={16} />, count: birthdays.length },
    { id: 'stickies', label: 'Sticky Board', icon: <StickyIcon size={16} />, count: stickies.length },
    { id: 'vault', label: 'Vault', icon: <KeyRound size={16} /> },
    { id: 'studio', label: 'Studio', icon: <Sliders size={16} /> },
    { id: 'sync', label: 'Sync & Devices', icon: <Cloud size={16} /> },
    { id: 'settings', label: 'Settings', icon: <Settings size={16} /> },
  ];

  const isNotesDomain = section === 'notes' || section === 'journal' || section === 'memories' || section === 'stories';

  return (
    <div className="app-shell">
      {/* Collapsible Sidebar */}
      {!focusMode && (
        <aside className={`sidebar ${effectiveSidebarCollapsed ? 'collapsed' : ''}`}>
          <div className="brand-row">
            {!effectiveSidebarCollapsed && <span className="brand-title">MySpace</span>}
            <button
              className="btn"
              style={{ padding: 6 }}
              onClick={() => {
                const next = !sidebarCollapsed;
                setSidebarCollapsed(next);
                updatePrefs({ sidebarCollapsed: next });
              }}
              title="Toggle Sidebar (Ctrl+\)"
            >
              {effectiveSidebarCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
            </button>
          </div>

          <button
            className="btn primary"
            style={{ width: '100%', justifyContent: 'center', marginBottom: 10 }}
            onClick={() => {
              setSection(isNotesDomain ? section : 'notes');
              createNewNote();
            }}
            title="New Note (Ctrl+N)"
          >
            <Plus size={15} /> {!effectiveSidebarCollapsed && 'New Note'}
          </button>

          <div className="sidebar-nav-scroll">
            {navItems.map((it) => (
              <button
                key={it.id}
                className={`nav-btn ${section === it.id ? 'active' : ''}`}
                onClick={() => {
                  setSection(it.id);
                  if (it.id === 'notes') setSelectedFolderId(undefined);
                }}
                title={it.label}
              >
                {it.icon}
                {!effectiveSidebarCollapsed && <span style={{ flex: 1 }}>{it.label}</span>}
                {!effectiveSidebarCollapsed && typeof it.count === 'number' && it.count > 0 && (
                  <span className="nav-count">{it.count}</span>
                )}
              </button>
            ))}
          </div>

          <div className="sidebar-footer">
            <button
              className="btn"
              style={{ flex: 1, padding: 6 }}
              onClick={() => updatePrefs({ themeMode: prefs.themeMode === 'light' ? 'dark' : 'light' })}
              title="Toggle Light / Dark Theme"
            >
              {prefs.themeMode === 'light' ? <Moon size={14} /> : <Sun size={14} />}
            </button>
            {!effectiveSidebarCollapsed && (
              <button
                className="btn"
                style={{ flex: 1, padding: 6 }}
                onClick={() => window.myspaceDesktop?.toggleFullscreen()}
                title="Fullscreen (F11)"
              >
                <Maximize2 size={14} />
              </button>
            )}
          </div>
        </aside>
      )}

      {/* Main Content */}
      <main className="main-area">
        {toastMsg && (
          <div style={{ position: 'fixed', bottom: 16, right: 18, zIndex: 80 }} className="badge">
            {toastMsg}
          </div>
        )}

        {isNotesDomain ? (
          <div ref={splitContainerRef} className="workspace-split narrow-single-stack">
            {!focusMode && (
              <>
                <div className="list-pane" style={{ width: `${Math.round(splitRatio * 100)}%` }}>
                  <div style={{ padding: 10, borderBottom: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 6, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 9, padding: '0 8px' }}>
                        <Search size={14} color="var(--text-muted)" />
                        <input
                          ref={searchInputRef}
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Search notes... (Ctrl+K)"
                          style={{ border: 'none', outline: 'none', background: 'transparent', width: '100%', padding: '7px 0', color: 'var(--text)', fontSize: 13 }}
                        />
                        {searchQuery && (
                          <button className="btn" style={{ border: 'none', padding: 2 }} onClick={() => setSearchQuery('')}>
                            <X size={13} />
                          </button>
                        )}
                      </div>
                      <button className="btn primary" style={{ padding: '6px 10px' }} onClick={() => createNewNote()}>
                        <Plus size={15} />
                      </button>
                    </div>

                    {/* Clean compact filter strip + More Views dropdown */}
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                      {(['all', 'pinned', 'favourites'] as const).map((v) => (
                        <button
                          key={v}
                          className={`chip ${smartView === v ? 'active' : ''}`}
                          onClick={() => setSmartView(v)}
                        >
                          {v[0].toUpperCase() + v.slice(1)}
                        </button>
                      ))}
                      <select
                        className="select"
                        style={{ width: 'auto', padding: '4px 8px', fontSize: 12, borderRadius: 999 }}
                        value={['archived', 'hidden', 'locked', 'trash'].includes(smartView) ? smartView : ''}
                        onChange={(e) => setSmartView((e.target.value || 'all') as any)}
                      >
                        <option value="">More views...</option>
                        <option value="archived">Archived</option>
                        <option value="hidden">Hidden</option>
                        <option value="locked">Locked</option>
                        <option value="trash">Trash</option>
                      </select>
                    </div>

                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <select
                        className="select"
                        style={{ padding: '5px 8px', fontSize: 12 }}
                        value={sortBy}
                        onChange={(e) => {
                          const s = e.target.value as DesktopPreferences['defaultNoteSort'];
                          setSortBy(s);
                          updatePrefs({ defaultNoteSort: s });
                        }}
                      >
                        <option value="pinned_first">Sort: Pinned First + Updated</option>
                        <option value="updated_desc">Modified: Newest First</option>
                        <option value="updated_asc">Modified: Oldest First</option>
                        <option value="created_desc">Created: Newest First</option>
                        <option value="created_asc">Created: Oldest First</option>
                        <option value="alpha_asc">Title A → Z</option>
                        <option value="alpha_desc">Title Z → A</option>
                        <option value="priority_desc">Priority</option>
                        <option value="recent_accessed">Recently Opened</option>
                      </select>
                      {smartView === 'trash' && notes.length > 0 && (
                        <button
                          className="btn danger"
                          style={{ padding: '5px 8px', fontSize: 11.5 }}
                          onClick={() =>
                            setConfirmModal({
                              title: 'Empty Trash?',
                              message: `Permanently delete all ${notes.length} note(s) in Trash? This cannot be undone.`,
                              confirmLabel: 'Empty Trash',
                              danger: true,
                              onConfirm: async () => {
                                for (const n of notes) await deleteDesktopNotePermanent(n.id);
                                setActiveNoteId(null);
                                setConfirmModal(null);
                                await loadAll();
                              },
                            })
                          }
                        >
                          Empty
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Folders Section */}
                  {smartView === 'all' && section === 'notes' && (
                    <div style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: foldersCollapsed ? 0 : 6 }}>
                        <button
                          className="btn"
                          style={{ border: 'none', padding: 0, fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}
                          onClick={() => setFoldersCollapsed((v) => !v)}
                        >
                          {foldersCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />} FOLDERS ({folders.filter((f) => !f.isArchived && !f.isHidden).length})
                        </button>
                        {selectedFolderId !== undefined && (
                          <button className="chip" onClick={() => setSelectedFolderId(undefined)}>
                            Show All
                          </button>
                        )}
                      </div>

                      {!foldersCollapsed && (
                        <>
                          <div style={{ display: 'flex', gap: 5, marginBottom: 6 }}>
                            <input
                              className="input"
                              style={{ padding: '4px 8px', fontSize: 12 }}
                              placeholder="New folder..."
                              value={newFolderName}
                              onChange={(e) => setNewFolderName(e.target.value)}
                              onKeyDown={async (e) => {
                                if (e.key === 'Enter' && newFolderName.trim()) {
                                  await createDesktopFolder(newFolderName.trim());
                                  setNewFolderName('');
                                  await loadAll();
                                }
                              }}
                            />
                            <button
                              className="btn soft"
                              style={{ padding: '4px 8px', fontSize: 12 }}
                              disabled={!newFolderName.trim()}
                              onClick={async () => {
                                if (!newFolderName.trim()) return;
                                await createDesktopFolder(newFolderName.trim());
                                setNewFolderName('');
                                await loadAll();
                              }}
                            >
                              Create
                            </button>
                          </div>

                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                            {folders
                              .filter((f) => !f.isArchived && !f.isHidden)
                              .map((f) => (
                                <button
                                  key={f.id}
                                  className={`folder-chip ${selectedFolderId === f.id ? 'active' : ''}`}
                                  onClick={() => setSelectedFolderId(selectedFolderId === f.id ? undefined : f.id)}
                                  onContextMenu={(e) => {
                                    e.preventDefault();
                                    setContextMenu({ x: e.clientX, y: e.clientY, type: 'folder', folder: f });
                                  }}
                                >
                                  <span style={{ width: 8, height: 8, borderRadius: 99, background: f.colorHex }} />
                                  {f.name}
                                </button>
                              ))}
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {/* Notes List */}
                  <div className="scroll-y" style={{ padding: 10 }}>
                    {notes.length === 0 ? (
                      <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5 }}>
                        No notes in this view. Click + to create one offline.
                      </div>
                    ) : (
                      notes.map((n) => (
                        <div
                          key={n.id}
                          className={`note-item ${n.id === activeNoteId ? 'active' : ''}`}
                          onClick={() => selectNote(n)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setContextMenu({ x: e.clientX, y: e.clientY, type: 'note', note: n });
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                            <strong style={{ fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {n.isPinned ? '📌 ' : ''}{n.isLocked ? '🔒 ' : ''}{n.title || 'Untitled Note'}
                            </strong>
                            {n.priority && n.priority !== 'medium' && (
                              <span className="badge" style={{ fontSize: 10 }}>{n.priority}</span>
                            )}
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {n.isLocked ? 'Protected entry' : n.excerpt || 'Empty note'}
                          </div>
                          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 4 }}>
                            {new Date(n.updatedAt).toLocaleDateString()}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Draggable Split Resizer */}
                <div
                  className={`split-resizer ${draggingSplit ? 'dragging' : ''}`}
                  onMouseDown={() => setDraggingSplit(true)}
                  onDoubleClick={() => {
                    setSplitRatio(0.31);
                    updatePrefs({ splitRatio: 0.31 });
                  }}
                  title="Drag to resize list pane (double-click to reset)"
                />
              </>
            )}

            {/* Right Editor Pane */}
            <div className="editor-pane">
              {!activeNote ? (
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', gap: 10, padding: 24, textAlign: 'center' }}>
                  <FileText size={38} color="var(--accent)" />
                  <strong style={{ fontSize: 16, color: 'var(--text)' }}>Select a note or press Ctrl+N to write</strong>
                  <div style={{ fontSize: 12.5 }}>Works 100% offline · Instant SQLite persistence</div>
                  <button className="btn primary" onClick={() => createNewNote()}>
                    <Plus size={14} /> Create Note
                  </button>
                </div>
              ) : (
                <>
                  {/* Editor Toolbar */}
                  <div className="toolbar">
                    {activeNote.isDeleted ? (
                      <>
                        <button
                          className="btn primary"
                          onClick={async () => {
                            await saveDesktopNote({ ...activeNote, isDeleted: false });
                            await loadAll();
                            showToast('Note restored from Trash');
                          }}
                        >
                          <RotateCcw size={14} /> Restore Note
                        </button>
                        <button
                          className="btn danger"
                          onClick={() =>
                            setConfirmModal({
                              title: 'Delete Permanently?',
                              message: `Permanently delete "${activeNote.title || 'Untitled Note'}"? This cannot be undone.`,
                              confirmLabel: 'Delete Permanently',
                              danger: true,
                              onConfirm: async () => {
                                await deleteDesktopNotePermanent(activeNote.id);
                                setActiveNoteId(null);
                                setConfirmModal(null);
                                await loadAll();
                              },
                            })
                          }
                        >
                          <Trash2 size={14} /> Delete Forever
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          className={`btn ${isEditingMode ? 'primary' : 'soft'}`}
                          onClick={async () => {
                            if (isEditingMode) await saveCurrentNote();
                            setIsEditingMode((v) => !v);
                          }}
                        >
                          {isEditingMode ? <><Check size={14} /> Done</> : <><Edit3 size={14} /> Edit</>}
                        </button>

                        {isEditingMode && (
                          <>
                            <button className="btn" style={{ padding: '6px 8px' }} disabled={undoStack.length === 0} onClick={() => {
                              const prev = undoStack[undoStack.length - 1];
                              if (!prev) return;
                              setRedoStack((r) => [...r, { title: editTitle, blocks: editBlocks }]);
                              setUndoStack((u) => u.slice(0, -1));
                              setEditTitle(prev.title);
                              setEditBlocks(prev.blocks);
                            }} title="Undo"><Undo2 size={14} /></button>
                            <button className="btn" style={{ padding: '6px 8px' }} disabled={redoStack.length === 0} onClick={() => {
                              const nxt = redoStack[redoStack.length - 1];
                              if (!nxt) return;
                              setUndoStack((u) => [...u, { title: editTitle, blocks: editBlocks }]);
                              setRedoStack((r) => r.slice(0, -1));
                              setEditTitle(nxt.title);
                              setEditBlocks(nxt.blocks);
                            }} title="Redo"><Redo2 size={14} /></button>
                            <button className="btn" onClick={() => applyFormatToFocused('bold')} title="Bold"><Bold size={14} /></button>
                            <button className="btn" onClick={() => applyFormatToFocused('italic')} title="Italic"><Italic size={14} /></button>
                            <button className="btn" onClick={() => applyFormatToFocused('underline')} title="Underline"><Underline size={14} /></button>
                            <button className="btn" onClick={() => insertBlock('h1')}>H1</button>
                            <button className="btn" onClick={() => insertBlock('h2')}>H2</button>
                            <button className="btn" onClick={() => insertBlock('checklist')} title="Add Checklist Block"><CheckSquare size={14} /></button>
                            <button className="btn" onClick={() => insertBlock('bullet')} title="Bullet"><List size={14} /></button>
                            <button className="btn" onClick={() => insertBlock('quote')} title="Quote"><Quote size={14} /></button>
                            <button className="btn" onClick={() => insertBlock('code')} title="Code"><Code size={14} /></button>
                          </>
                        )}

                        <button className="btn" disabled={voiceBusy} onClick={runVoiceDictation} title="Windows Voice Dictation">
                          <Mic size={14} /> {voiceBusy ? 'Listening...' : 'Dictate'}
                        </button>

                        <button
                          className="btn"
                          title="Pin note"
                          onClick={async () => {
                            await saveDesktopNote({ ...activeNote, isPinned: !activeNote.isPinned });
                            await loadAll();
                          }}
                        >
                          <Pin size={14} color={activeNote.isPinned ? 'var(--accent)' : undefined} />
                        </button>
                        <button
                          className="btn"
                          title="Favourite"
                          onClick={async () => {
                            await saveDesktopNote({ ...activeNote, isFavourite: !activeNote.isFavourite });
                            await loadAll();
                          }}
                        >
                          <Heart size={14} color={activeNote.isFavourite ? '#c94256' : undefined} />
                        </button>

                        <select
                          className="select"
                          style={{ width: 'auto', padding: '5px 8px', fontSize: 12 }}
                          value={activeNote.folderId ?? ''}
                          onChange={async (e) => {
                            await saveDesktopNote({ ...activeNote, folderId: e.target.value || null });
                            await loadAll();
                          }}
                        >
                          <option value="">No Folder</option>
                          {folders.filter((f) => !f.isArchived && !f.isHidden).map((f) => (
                            <option key={f.id} value={f.id}>{f.name}</option>
                          ))}
                        </select>

                        <select
                          className="select"
                          style={{ width: 'auto', padding: '5px 8px', fontSize: 12 }}
                          value={activeNote.priority}
                          onChange={async (e) => {
                            await saveDesktopNote({ ...activeNote, priority: e.target.value as PriorityLevel });
                            await loadAll();
                          }}
                        >
                          <option value="low">Low</option>
                          <option value="medium">Medium</option>
                          <option value="high">High</option>
                          <option value="urgent">Urgent</option>
                        </select>

                        <button className="btn" onClick={openHistory} title="Revision & Conflict History"><History size={14} /></button>
                        <button className="btn" onClick={() => window.print()} title="Print / PDF"><Printer size={14} /></button>
                        <button className="btn" onClick={() => setFocusMode((v) => !v)} title="Focus Mode (Ctrl+Shift+F)"><Maximize2 size={14} /></button>

                        <button
                          className="btn danger"
                          title="Move to Trash"
                          onClick={() =>
                            setConfirmModal({
                              title: 'Move Note to Trash?',
                              message: `"${activeNote.title || 'Untitled Note'}" will move to Trash where you can restore it anytime.`,
                              confirmLabel: 'Move to Trash',
                              danger: true,
                              onConfirm: async () => {
                                await saveDesktopNote({ ...activeNote, isDeleted: true });
                                setActiveNoteId(null);
                                setConfirmModal(null);
                                await loadAll();
                              },
                            })
                          }
                        >
                          <Trash2 size={14} />
                        </button>
                        <button className="btn primary" onClick={saveCurrentNote}>Save (Ctrl+S)</button>
                      </>
                    )}
                  </div>

                  {/* Note Body Canvas */}
                  <div className="scroll-y" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {revisionsOpen && (
                      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <strong>Revision &amp; Conflict History ({revisions.length})</strong>
                          <button className="btn" onClick={() => setRevisionsOpen(false)}><X size={13} /></button>
                        </div>
                        {revisions.length === 0 ? (
                          <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>No saved revisions yet.</div>
                        ) : (
                          revisions.map((r) => (
                            <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 8, borderRadius: 8, background: 'var(--surface-inset)' }}>
                              <div>
                                <strong>{r.title || 'Snapshot'}</strong>
                                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{r.reason} · {new Date(r.createdAt).toLocaleString()}</div>
                              </div>
                              <button
                                className="btn soft"
                                onClick={async () => {
                                  try {
                                    const doc = JSON.parse(r.documentJson);
                                    setEditTitle(r.title);
                                    setEditBlocks(doc.blocks || []);
                                    setIsEditingMode(true);
                                    setRevisionsOpen(false);
                                    showToast('Restored draft snapshot. Press Save to keep.');
                                  } catch {}
                                }}
                              >
                                Restore Snapshot
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    )}

                    <div style={{ maxWidth: 820, width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {isEditingMode ? (
                        <input
                          value={editTitle}
                          onChange={(e) => pushHistory(e.target.value, editBlocks)}
                          placeholder="Note title..."
                          style={{
                            border: 'none',
                            outline: 'none',
                            background: 'transparent',
                            fontSize: 24,
                            fontWeight: 800,
                            color: 'var(--text)',
                          }}
                        />
                      ) : (
                        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>{editTitle || 'Untitled Note'}</h1>
                      )}

                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                        <span>{wordStats.words} words · {wordStats.chars} characters</span>
                        <span>Updated {new Date(activeNote.updatedAt).toLocaleString()}</span>
                        <span>Mode: {isEditingMode ? 'Editing' : 'Reading (click Edit to modify)'}</span>
                      </div>

                      {editBlocks.map((b, idx) => {
                        const txt = b.spans.map((s) => s.text).join('');
                        const isHeading = b.type === 'h1' || b.type === 'h2' || b.type === 'h3';
                        const spanStyle = b.spans[0]?.style;
                        const styleObj: React.CSSProperties = {
                          fontWeight: spanStyle?.bold || isHeading ? 700 : 400,
                          fontStyle: spanStyle?.italic ? 'italic' : 'normal',
                          textDecoration: spanStyle?.underline ? 'underline' : 'none',
                          fontSize: b.type === 'h1' ? 21 : b.type === 'h2' ? 18 : b.type === 'h3' ? 16 : 14.5,
                          fontFamily: b.type === 'code' ? 'Consolas, monospace' : 'inherit',
                        };
                        return (
                          <div key={b.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                            {b.type === 'checklist' && (
                              <input
                                type="checkbox"
                                checked={Boolean(b.checked)}
                                onChange={async () => {
                                  const next = editBlocks.map((x, i) => (i === idx ? { ...x, checked: !x.checked } : x));
                                  pushHistory(editTitle, next);
                                  if (!isEditingMode) {
                                    await saveDesktopNote({ ...activeNote, title: editTitle, document: { version: 1, blocks: next } });
                                    await loadAll();
                                  }
                                }}
                                style={{ marginTop: 6 }}
                              />
                            )}
                            {b.type === 'bullet' && <span style={{ marginTop: 2 }}>•</span>}
                            {isEditingMode ? (
                              <textarea
                                value={txt}
                                onFocus={() => setFocusedBlockId(b.id)}
                                onChange={(e) => updateBlockText(idx, e.target.value)}
                                placeholder={idx === 0 ? 'Start writing...' : ''}
                                rows={Math.max(1, txt.split('\n').length)}
                                style={{
                                  flex: 1,
                                  border: 'none',
                                  outline: 'none',
                                  resize: 'none',
                                  background: b.type === 'code' ? 'var(--surface-inset)' : 'transparent',
                                  borderLeft: b.type === 'quote' ? '3px solid var(--accent)' : 'none',
                                  paddingLeft: b.type === 'quote' ? 12 : b.type === 'code' ? 10 : 0,
                                  padding: b.type === 'code' ? 8 : undefined,
                                  borderRadius: b.type === 'code' ? 6 : 0,
                                  color: 'var(--text)',
                                  ...styleObj,
                                }}
                              />
                            ) : (
                              <div
                                style={{
                                  flex: 1,
                                  whiteSpace: 'pre-wrap',
                                  lineHeight: 1.6,
                                  background: b.type === 'code' ? 'var(--surface-inset)' : 'transparent',
                                  borderLeft: b.type === 'quote' ? '3px solid var(--accent)' : 'none',
                                  paddingLeft: b.type === 'quote' ? 12 : b.type === 'code' ? 10 : 0,
                                  padding: b.type === 'code' ? 8 : undefined,
                                  borderRadius: b.type === 'code' ? 6 : 0,
                                  ...styleObj,
                                }}
                              >
                                {txt || (idx === 0 ? ' ' : '')}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        ) : section === 'checklists' ? (
          <ChecklistsWorkspace checklists={checklists} onReload={loadAll} />
        ) : section === 'links' ? (
          <LinksWorkspace
            links={links}
            networkPreviewEnabled={prefs.linkPreviewsNetworkEnabled}
            onReload={loadAll}
          />
        ) : section === 'audio' ? (
          <AudioWorkspace
            audioNotes={audioNotes}
            onReload={loadAll}
            onCreateNoteFromTranscript={async (tTitle, tText) => {
              await createNewNote('note', `${tTitle} · Transcript`, tText);
              setSection('notes');
            }}
          />
        ) : section === 'calendar' ? (
          <CalendarWorkspace
            events={events}
            birthdays={birthdays}
            notes={notes}
            checklists={checklists}
            compactCalendar={prefs.compactCalendar}
            defaultView={prefs.calendarDefaultView}
            onToggleCompact={() => updatePrefs({ compactCalendar: !prefs.compactCalendar })}
            onReload={loadAll}
            onOpenNote={(nid) => {
              const target = notes.find((n) => n.id === nid);
              setSection('notes');
              if (target) selectNote(target);
            }}
          />
        ) : section === 'birthdays' ? (
          <BirthdaysWorkspace birthdays={birthdays} onReload={loadAll} />
        ) : section === 'stickies' ? (
          <StickiesWorkspace stickies={stickies} onReload={loadAll} />
        ) : section === 'vault' ? (
          <VaultPanel />
        ) : section === 'sync' ? (
          <SyncPairingPanel onSynced={loadAll} />
        ) : (
          <StudioSettingsWorkspace
            mode={section === 'studio' ? 'studio' : 'settings'}
            prefs={prefs}
            onUpdatePrefs={updatePrefs}
            onOpenSync={() => setSection('sync')}
            onReload={loadAll}
          />
        )}
      </main>

      {/* Right-Click Context Menu */}
      {contextMenu && (
        <div
          className="context-menu"
          style={{ left: Math.min(contextMenu.x, winWidth - 210), top: Math.min(contextMenu.y, window.innerHeight - 230) }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.type === 'note' ? (
            <>
              <button className="context-item" onClick={async () => { await saveDesktopNote({ ...contextMenu.note, isPinned: !contextMenu.note.isPinned }); setContextMenu(null); await loadAll(); }}>
                <Pin size={13} /> {contextMenu.note.isPinned ? 'Unpin' : 'Pin to Top'}
              </button>
              <button className="context-item" onClick={async () => { await saveDesktopNote({ ...contextMenu.note, isFavourite: !contextMenu.note.isFavourite }); setContextMenu(null); await loadAll(); }}>
                <Heart size={13} /> {contextMenu.note.isFavourite ? 'Unfavourite' : 'Favourite'}
              </button>
              <button className="context-item" onClick={async () => { await saveDesktopNote({ ...contextMenu.note, isArchived: !contextMenu.note.isArchived }); setContextMenu(null); await loadAll(); }}>
                <FolderIcon size={13} /> {contextMenu.note.isArchived ? 'Unarchive' : 'Archive'}
              </button>
              <button className="context-item" onClick={async () => { await saveDesktopNote({ ...contextMenu.note, isHidden: !contextMenu.note.isHidden }); setContextMenu(null); await loadAll(); }}>
                <EyeOff size={13} /> {contextMenu.note.isHidden ? 'Unhide' : 'Hide Note'}
              </button>
              {contextMenu.note.isDeleted ? (
                <button className="context-item" onClick={async () => { await saveDesktopNote({ ...contextMenu.note, isDeleted: false }); setContextMenu(null); await loadAll(); }}>
                  <RotateCcw size={13} /> Restore
                </button>
              ) : (
                <button className="context-item danger" onClick={async () => { await saveDesktopNote({ ...contextMenu.note, isDeleted: true }); setContextMenu(null); await loadAll(); }}>
                  <Trash2 size={13} /> Move to Trash
                </button>
              )}
            </>
          ) : (
            <>
              <button
                className="context-item"
                onClick={() => {
                  setRenamingFolderId(contextMenu.folder.id);
                  setRenameFolderText(contextMenu.folder.name);
                  setContextMenu(null);
                }}
              >
                <Edit3 size={13} /> Rename Folder
              </button>
              <div style={{ display: 'flex', gap: 6, padding: '6px 10px' }}>
                {FOLDER_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={async () => {
                      await updateDesktopFolder(contextMenu.folder.id, { colorHex: hex });
                      setContextMenu(null);
                      await loadAll();
                    }}
                    style={{ width: 16, height: 16, borderRadius: 99, background: hex, border: '1px solid var(--border)', cursor: 'pointer' }}
                  />
                ))}
              </div>
              <button
                className="context-item danger"
                onClick={() => {
                  const target = contextMenu.folder;
                  setContextMenu(null);
                  setConfirmModal({
                    title: 'Delete Folder?',
                    message: `Remove "${target.name}"? Notes inside will remain safe in All Notes.`,
                    confirmLabel: 'Delete Folder',
                    danger: true,
                    onConfirm: async () => {
                      await deleteDesktopFolder(target.id);
                      if (selectedFolderId === target.id) setSelectedFolderId(undefined);
                      setConfirmModal(null);
                      await loadAll();
                    },
                  });
                }}
              >
                <Trash2 size={13} /> Delete Folder
              </button>
            </>
          )}
        </div>
      )}

      {/* Rename Folder Modal */}
      {renamingFolderId && (
        <div className="modal-backdrop" onClick={() => setRenamingFolderId(null)}>
          <form
            className="modal-card"
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              await updateDesktopFolder(renamingFolderId, { name: renameFolderText });
              setRenamingFolderId(null);
              await loadAll();
            }}
          >
            <strong>Rename Folder</strong>
            <input className="input" value={renameFolderText} onChange={(e) => setRenameFolderText(e.target.value)} autoFocus required />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn" onClick={() => setRenamingFolderId(null)}>Cancel</button>
              <button type="submit" className="btn primary">Save</button>
            </div>
          </form>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmModal && (
        <div className="modal-backdrop" onClick={() => setConfirmModal(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <strong style={{ fontSize: 16 }}>{confirmModal.title}</strong>
            <div style={{ fontSize: 13.5, color: 'var(--text-muted)' }}>{confirmModal.message}</div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="btn" onClick={() => setConfirmModal(null)}>Cancel</button>
              <button
                className={`btn ${confirmModal.danger ? 'danger-solid' : 'primary'}`}
                onClick={confirmModal.onConfirm}
              >
                {confirmModal.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

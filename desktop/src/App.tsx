import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bold,
  BookOpen,
  Calendar as CalIcon,
  Check,
  CheckSquare,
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
  MoreVertical,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Plus,
  Quote,
  Search,
  Settings,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  StickyNote as StickyIcon,
  Sun,
  Trash2,
  Underline,
  Cake,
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
  RichBlock,
  SavedLinkRecord,
  StickyNote,
} from '@shared/types/models';
import { getDesktopDatabase, mergeIncomingDesktopSyncOps } from './desktopDb';
import {
  createDesktopFolder,
  deleteDesktopAudioNote,
  deleteDesktopChecklist,
  deleteDesktopFolder,
  DesktopNoteRow,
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
  renameDesktopAudioNote,
  saveDesktopAudioNote,
  saveDesktopBirthday,
  saveDesktopChecklist,
  saveDesktopEvent,
  saveDesktopLink,
  saveDesktopNote,
  saveDesktopSettings,
  saveDesktopSticky,
} from './desktopRepo';
import { VaultPanel } from './VaultPanel';
import { SyncPairingPanel } from './SyncPairingPanel';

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

export function App() {
  const isQuickMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('quick') === '1';

  const [ready, setReady] = useState(false);
  const [section, setSection] = useState<NavSection>('notes');
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>('light');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [distractionFree, setDistractionFree] = useState(false);
  const [listWidth, setListWidth] = useState(320);

  // Notes & Editor state
  const [folders, setFolders] = useState<Folder[]>([]);
  const [notes, setNotes] = useState<DesktopNoteRow[]>([]);
  const [activeFolderId, setActiveFolderId] = useState<string | null | undefined>(undefined);
  const [smartFilter, setSmartFilter] = useState<
    'all' | 'pinned' | 'favourites' | 'archived' | 'hidden' | 'locked' | 'trash'
  >('all');
  const [sortBy, setSortBy] = useState<
    'pinned_first' | 'updated_desc' | 'created_desc' | 'alpha_asc'
  >('pinned_first');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNote, setSelectedNote] = useState<DesktopNoteRow | null>(null);
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [showRevisions, setShowRevisions] = useState(false);
  const [revisions, setRevisions] = useState<NoteRevisionRecord[]>([]);
  const [newFolderName, setNewFolderName] = useState('');
  const [findInNote, setFindInNote] = useState('');
  const [findOpen, setFindOpen] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceLang, setVoiceLang] = useState<'en-IN' | 'hi-IN' | 'en-US'>('en-IN');
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const draftBodyRef = useRef<HTMLTextAreaElement | null>(null);

  // Feature collections state
  const [checklists, setChecklists] = useState<ChecklistList[]>([]);
  const [newChecklistTitle, setNewChecklistTitle] = useState('');
  const [newChecklistItemText, setNewChecklistItemText] = useState<Record<string, string>>({});
  const [chkSearch, setChkSearch] = useState('');
  const [chkFilter, setChkFilter] = useState<'all' | 'active' | 'completed' | 'pinned' | 'favourite' | 'archived'>('all');
  const [chkSortBy, setChkSortBy] = useState<'updated_desc' | 'created_desc' | 'alpha_asc' | 'completion_desc'>('updated_desc');
  const [chkFilterOpen, setChkFilterOpen] = useState(false);
  const [chkSortOpen, setChkSortOpen] = useState(false);
  const [chkMenuId, setChkMenuId] = useState<string | null>(null);
  const [chkReorderId, setChkReorderId] = useState<string | null>(null);
  const [links, setLinks] = useState<SavedLinkRecord[]>([]);
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [newLinkTitle, setNewLinkTitle] = useState('');
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [birthdays, setBirthdays] = useState<BirthdayRecord[]>([]);
  const [stickies, setStickies] = useState<StickyNote[]>([]);
  const [calCompact, setCalCompact] = useState(true);
  const [newEvTitle, setNewEvTitle] = useState('');
  const [newEvDate, setNewEvDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newBdayName, setNewBdayName] = useState('');
  const [newBdayDate, setNewBdayDate] = useState('1998-05-15');
  const [audioClips, setAudioClips] = useState<AudioNoteRecord[]>([]);
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [audioStatus, setAudioStatus] = useState<string | null>(null);
  const [recStartedAt, setRecStartedAt] = useState<number | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const resizingRef = useRef(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Quick capture popup state
  const [qcTitle, setQcTitle] = useState('');
  const [qcBody, setQcBody] = useState('');

  const loadAll = useCallback(async () => {
    await getDesktopDatabase();
    const prefs = await loadDesktopSettings();
    setThemeMode(prefs.themeMode);
    setSidebarCollapsed(prefs.sidebarCollapsed);
    setCalCompact(prefs.compactCalendar);

    const kindFilter: NoteKind | 'all' =
      section === 'journal'
        ? 'journal'
        : section === 'memories'
        ? 'memory'
        : section === 'stories'
        ? 'story'
        : 'all';

    const [flds, nts, chks, lnks, evs, bdays, stks, auds] = await Promise.all([
      listDesktopFolders(),
      listDesktopNotes({
        query: searchQuery,
        kind: kindFilter,
        smartView: smartFilter,
        folderId: activeFolderId,
        sortBy,
      }),
      listDesktopChecklists(),
      listDesktopLinks(),
      listDesktopEvents(),
      listDesktopBirthdays(),
      listDesktopStickies(),
      listDesktopAudioNotes(),
    ]);
    setFolders(flds);
    setNotes(nts);
    setChecklists(chks);
    setLinks(lnks);
    setEvents(evs);
    setBirthdays(bdays);
    setStickies(stks);
    setAudioClips(auds);
    setReady(true);
  }, [section, searchQuery, smartFilter, activeFolderId, sortBy]);

  useEffect(() => {
    if (isQuickMode) return;
    loadAll();
  }, [loadAll, isQuickMode]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', themeMode);
  }, [themeMode]);

  useEffect(() => {
    const unsubOps = window.myspaceDesktop?.onIncomingSyncOps(async ({ ops }) => {
      if (ops && ops.length > 0) {
        await mergeIncomingDesktopSyncOps(ops);
        loadAll();
      }
    });
    const unsubQc = window.myspaceDesktop?.onQuickCaptureNote(async (data) => {
      await saveDesktopNote({
        title: data.title,
        kind: 'note',
        document: {
          version: 1,
          blocks: [{ id: newId('blk'), type: 'paragraph', spans: [{ text: data.body }] }],
        },
      });
      loadAll();
    });
    return () => {
      unsubOps?.();
      unsubQc?.();
    };
  }, [loadAll]);

  const selectNoteForView = async (n: DesktopNoteRow, forceEdit = false) => {
    setSelectedNote(n);
    setDraftTitle(n.title);
    setDraftBody(n.plainText);
    setIsEditingNote(forceEdit);
    if (showRevisions) {
      setRevisions(await listNoteRevisionsDesktop(n.id));
    }
  };

  const handleSaveCurrentNote = useCallback(async () => {
    if (!selectedNote) return;
    const blocks: RichBlock[] = draftBody.split('\n').map((line) => ({
      id: newId('blk'),
      type: 'paragraph',
      spans: [{ text: line }],
    }));
    const saved = await saveDesktopNote({
      ...selectedNote,
      title: draftTitle,
      document: { version: 1, blocks },
    });
    setSelectedNote(saved);
    setIsEditingNote(false);
    await loadAll();
  }, [selectedNote, draftTitle, draftBody, loadAll]);

  const handleCreateNewNote = useCallback(
    async (kindOverride?: NoteKind) => {
      const k: NoteKind =
        kindOverride ??
        (section === 'journal'
          ? 'journal'
          : section === 'memories'
          ? 'memory'
          : section === 'stories'
          ? 'story'
          : 'note');
      const created = await saveDesktopNote({
        title: '',
        kind: k,
        folderId: typeof activeFolderId === 'string' ? activeFolderId : null,
      });
      await loadAll();
      selectNoteForView(created, true);
    },
    [section, activeFolderId, loadAll],
  );

  // Desktop keyboard shortcuts
  useEffect(() => {
    if (isQuickMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        handleCreateNewNote();
      } else if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveCurrentNote();
      } else if (mod && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        if (selectedNote) setIsEditingNote((v) => !v);
      } else if (mod && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (e.shiftKey) setDistractionFree((v) => !v);
        else setFindOpen((v) => !v);
      } else if (mod && e.key === '\\') {
        e.preventDefault();
        setSidebarCollapsed((v) => !v);
      } else if (mod && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setSection('vault');
      } else if (e.key === 'F11') {
        e.preventDefault();
        window.myspaceDesktop?.toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isQuickMode, handleCreateNewNote, handleSaveCurrentNote, selectedNote]);

  // Drag-and-drop resizer
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!resizingRef.current) return;
      const offsetLeft = sidebarCollapsed ? 62 : 214;
      setListWidth(Math.max(240, Math.min(500, e.clientX - offsetLeft)));
    };
    const onUp = () => {
      resizingRef.current = false;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [sidebarCollapsed]);

  const applySpokenText = (txt: string, target: 'note' | 'checklist' | 'calendar' = 'note', checklistId?: string) => {
    const clean = txt.trim();
    if (!clean) return;
    if (target === 'checklist' && checklistId) {
      setNewChecklistItemText((p) => ({
        ...p,
        [checklistId]: p[checklistId]?.trim() ? `${p[checklistId].trimEnd()} ${clean}` : clean,
      }));
      return;
    }
    if (target === 'calendar') {
      setNewEvTitle((prev) => (prev.trim() ? `${prev.trimEnd()} ${clean}` : clean));
      return;
    }
    setIsEditingNote(true);
    const el = draftBodyRef.current;
    const start = el?.selectionStart ?? draftBody.length;
    const end = el?.selectionEnd ?? start;
    setDraftBody((prev) => {
      const before = prev.slice(0, start);
      const after = prev.slice(end);
      const lead = before.length > 0 && !/\s$/.test(before) ? ' ' : '';
      const trail = after.length > 0 && !/^\s/.test(after) ? ' ' : '';
      return `${before}${lead}${clean}${trail}${after}`;
    });
  };

  const startVoiceDictation = async (
    target: 'note' | 'checklist' | 'calendar' = 'note',
    checklistId?: string,
  ) => {
    if (voiceListening) return;
    setVoiceStatus(null);
    const w = window as unknown as {
      SpeechRecognition?: new () => any;
      webkitSpeechRecognition?: new () => any;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;

    if (window.myspaceDesktop?.listenVoiceOnce && window.myspaceDesktop?.platform === 'win32') {
      setVoiceListening(true);
      setVoiceStatus('Listening via Windows Speech... Speak now');
      try {
        const res = await window.myspaceDesktop.listenVoiceOnce(voiceLang);
        setVoiceListening(false);
        if (res?.ok && res.text) {
          setVoiceStatus(null);
          applySpokenText(res.text, target, checklistId);
          return;
        }
        setVoiceStatus(res?.error || 'No speech heard. Try speaking clearly near the mic.');
        return;
      } catch {
        setVoiceListening(false);
        setVoiceStatus('Could not access Windows Speech engine right now.');
        return;
      }
    }

    if (!Ctor) {
      setVoiceStatus('Voice typing is unavailable in this window.');
      return;
    }
    const rec = new Ctor();
    rec.lang = voiceLang;
    rec.interimResults = false;
    setVoiceListening(true);
    setVoiceStatus('Listening... Speak now');
    rec.onresult = (ev: any) => {
      const txt = ev.results?.[0]?.[0]?.transcript || '';
      if (txt) {
        applySpokenText(txt, target, checklistId);
        setVoiceStatus(null);
      }
    };
    rec.onend = () => setVoiceListening(false);
    rec.onerror = () => {
      setVoiceListening(false);
      setVoiceStatus('Voice typing requires microphone access.');
    };
    rec.start();
  };

  const toggleAudioRecording = async () => {
    setAudioStatus(null);
    if (recordingAudio && mediaRecRef.current) {
      mediaRecRef.current.stop();
      setRecordingAudio(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const started = Date.now();
      setRecStartedAt(started);
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        try {
          const blob = new Blob(chunks, { type: 'audio/webm' });
          const id = newId('aud');
          const buf = new Uint8Array(await blob.arrayBuffer());
          const savedUri = window.myspaceDesktop?.saveAudioFile
            ? await window.myspaceDesktop.saveAudioFile(`${id}.webm`, Array.from(buf))
            : URL.createObjectURL(blob);
          const now = Date.now();
          const rec: AudioNoteRecord = {
            id,
            title: `Voice Note ${new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
            audioUri: savedUri,
            durationMs: Math.max(500, now - started),
            sizeBytes: buf.byteLength,
            waveform: [0.3, 0.55, 0.7, 0.45, 0.65, 0.4],
            transcript: '',
            linkedNoteId: null,
            folderId: null,
            categoryId: null,
            tags: [],
            isPinned: false,
            isFavourite: false,
            isArchived: false,
            isHidden: false,
            isLocked: false,
            isDeleted: false,
            createdAt: now,
            updatedAt: now,
          };
          await saveDesktopAudioNote(rec);
          setRecStartedAt(null);
          await loadAll();
        } catch {
          setAudioStatus('Could not save audio recording on disk.');
        }
      };
      mediaRecRef.current = mr;
      mr.start(250);
      setRecordingAudio(true);
    } catch {
      setAudioStatus('Please allow microphone access in Windows Privacy settings to record audio.');
    }
  };

  const wrapFormatting = (prefix: string, suffix: string) => {
    if (!isEditingNote) setIsEditingNote(true);
    setDraftBody((prev) => `${prev}${prev.endsWith('\n') || !prev ? '' : '\n'}${prefix}text${suffix}`);
  };

  if (isQuickMode) {
    return (
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10, height: '100vh', background: 'var(--bg)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ color: 'var(--accent)' }}>MySpace Quick Capture</strong>
          <span className="badge">Ctrl+Alt+N</span>
        </div>
        <input
          className="input"
          placeholder="Quick title..."
          value={qcTitle}
          onChange={(e) => setQcTitle(e.target.value)}
          autoFocus
        />
        <textarea
          className="textarea"
          style={{ flex: 1, resize: 'none' }}
          placeholder="Jot down a thought, reminder or link..."
          value={qcBody}
          onChange={(e) => setQcBody(e.target.value)}
        />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn" onClick={() => window.close()}>Cancel</button>
          <button
            className="btn primary"
            onClick={() => {
              window.myspaceDesktop?.submitQuickCapture({ kind: 'note', title: qcTitle, body: qcBody });
            }}
          >
            Save to MySpace
          </button>
        </div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div style={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center' }}>
        <strong>Loading MySpace Desktop workspace...</strong>
      </div>
    );
  }

  const isNotesLike = section === 'notes' || section === 'journal' || section === 'memories' || section === 'stories';

  return (
    <div className="app-shell">
      {/* Left Collapsible Navigation Sidebar */}
      {!distractionFree && (
        <aside className="sidebar" style={{ width: sidebarCollapsed ? 62 : 214 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: sidebarCollapsed ? 'center' : 'space-between', padding: '4px 6px 10px' }}>
            {!sidebarCollapsed && <strong style={{ fontSize: 17, color: 'var(--accent)' }}>MySpace</strong>}
            <button
              className="btn"
              style={{ padding: 6 }}
              onClick={() => setSidebarCollapsed((v) => !v)}
              title="Toggle Sidebar (Ctrl+\)"
            >
              {sidebarCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
            </button>
          </div>

          {!sidebarCollapsed && (
            <button
              className="btn primary"
              style={{ justifyContent: 'center', marginBottom: 8 }}
              onClick={() => handleCreateNewNote()}
            >
              <Plus size={15} /> New Note (Ctrl+N)
            </button>
          )}

          {(
            [
              ['notes', 'Notes', FileText],
              ['journal', 'Journal', BookOpen],
              ['memories', 'Memories', Sparkles],
              ['stories', 'Stories', Quote],
              ['checklists', 'Checklists', CheckSquare],
              ['links', 'Saved Links', Link2],
              ['audio', 'Audio Notes', Mic],
              ['calendar', 'Calendar', CalIcon],
              ['birthdays', 'Birthdays', Cake],
              ['stickies', 'Sticky Board', StickyIcon],
              ['vault', 'Credentials Vault', KeyRound],
              ['studio', 'MySpace Studio', Sliders],
              ['sync', 'Sync & Devices', Cloud],
              ['settings', 'Settings', Settings],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              className={`sidebar-btn ${section === id ? 'active' : ''}`}
              onClick={() => {
                setSection(id);
                setActiveFolderId(undefined);
              }}
              title={label}
            >
              <Icon size={16} />
              {!sidebarCollapsed && <span>{label}</span>}
            </button>
          ))}

          <div style={{ flex: 1 }} />

          <div style={{ display: 'flex', gap: 6, justifyContent: sidebarCollapsed ? 'center' : 'space-between', paddingTop: 8, borderTop: '1px solid var(--border)' }}>
            <button
              className="btn"
              style={{ padding: 6 }}
              onClick={() => {
                const next = themeMode === 'light' ? 'dark' : 'light';
                setThemeMode(next);
                saveDesktopSettings({ themeMode: next, sidebarCollapsed, splitRatio: 0.32, compactCalendar: calCompact });
              }}
              title="Toggle Light / Dark Theme"
            >
              {themeMode === 'light' ? <Moon size={15} /> : <Sun size={15} />}
            </button>
            {!sidebarCollapsed && (
              <button
                className="btn"
                style={{ padding: 6 }}
                onClick={() => window.myspaceDesktop?.toggleFullscreen()}
                title="Fullscreen (F11)"
              >
                <Maximize2 size={15} />
              </button>
            )}
          </div>
        </aside>
      )}

      {/* Split View for Notes / Journal / Memories / Stories */}
      {isNotesLike ? (
        <>
          {!distractionFree && (
            <>
              <div className="list-pane" style={{ width: listWidth }}>
                <div style={{ padding: 10, borderBottom: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <div style={{ position: 'relative', flex: 1 }}>
                      <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--text-muted)' }} />
                      <input
                        ref={searchInputRef}
                        className="input"
                        style={{ paddingLeft: 30 }}
                        placeholder="Search (Ctrl+K)..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                      />
                    </div>
                    <button className="btn primary" onClick={() => handleCreateNewNote()}>
                      <Plus size={14} />
                    </button>
                  </div>

                  {/* Quick Filters + Sort */}
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {(['all', 'pinned', 'favourites', 'archived', 'locked', 'trash'] as const).map((sf) => (
                      <button
                        key={sf}
                        className={`btn ${smartFilter === sf ? 'soft' : ''}`}
                        style={{ padding: '4px 8px', fontSize: 11.5 }}
                        onClick={() => setSmartFilter(sf)}
                      >
                        {sf.charAt(0).toUpperCase() + sf.slice(1)}
                      </button>
                    ))}
                  </div>
                  <select
                    className="input"
                    style={{ padding: '5px 8px', fontSize: 12 }}
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as any)}
                  >
                    <option value="pinned_first">Pinned First + Updated</option>
                    <option value="updated_desc">Date Modified (Newest)</option>
                    <option value="created_desc">Date Created (Newest)</option>
                    <option value="alpha_asc">Title A–Z</option>
                  </select>
                </div>

                {/* Folders section directly on Notes page */}
                {section === 'notes' && (
                  <div style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <strong style={{ fontSize: 11, color: 'var(--text-muted)' }}>FOLDERS</strong>
                      {activeFolderId !== undefined && (
                        <button className="btn" style={{ padding: '2px 7px', fontSize: 11 }} onClick={() => setActiveFolderId(undefined)}>
                          All Notes
                        </button>
                      )}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 6 }}>
                      {folders.map((f) => (
                        <button
                          key={f.id}
                          className={`btn ${activeFolderId === f.id ? 'primary' : ''}`}
                          style={{ padding: '4px 8px', fontSize: 11.5 }}
                          onClick={() => setActiveFolderId(activeFolderId === f.id ? undefined : f.id)}
                        >
                          <FolderIcon size={12} color={activeFolderId === f.id ? '#fff' : f.colorHex} /> {f.name}
                        </button>
                      ))}
                    </div>
                    <div style={{ display: 'flex', gap: 5 }}>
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
                            loadAll();
                          }
                        }}
                      />
                    </div>
                  </div>
                )}

                <div className="scroll-y" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {notes.length === 0 ? (
                    <div style={{ padding: 16, textAlign: 'center', fontSize: 12.5, color: 'var(--text-muted)' }}>
                      No items here. Click + to create one offline.
                    </div>
                  ) : (
                    notes.map((n) => (
                      <button
                        key={n.id}
                        className="card"
                        style={{
                          textAlign: 'left',
                          cursor: 'pointer',
                          borderColor: selectedNote?.id === n.id ? 'var(--accent)' : 'var(--border)',
                          background: selectedNote?.id === n.id ? 'var(--accent-soft)' : 'var(--surface)',
                        }}
                        onClick={() => selectNoteForView(n, false)}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          {n.isPinned && <Pin size={12} color="var(--accent)" />}
                          {n.isLocked && <Lock size={12} color="var(--danger)" />}
                          <strong style={{ fontSize: 13.5, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {n.isLocked ? 'Locked Note' : n.title || 'Untitled Note'}
                          </strong>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {n.isLocked ? 'Verify identity to view' : n.excerpt || 'Empty note'}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>

              <div
                className="resizer"
                onMouseDown={() => {
                  resizingRef.current = true;
                }}
              />
            </>
          )}

          {/* Dedicated Note Editor / Reader Pane */}
          <div
            className="main-pane"
            onDragOver={(e) => e.preventDefault()}
            onDrop={async (e) => {
              e.preventDefault();
              const file = e.dataTransfer.files?.[0];
              if (!file || !selectedNote) return;
              const buf = new Uint8Array(await file.arrayBuffer());
              const savedPath = await window.myspaceDesktop?.saveAttachmentFile(file.name, Array.from(buf));
              if (savedPath) {
                setIsEditingNote(true);
                setDraftBody((prev) => `${prev}\n[Attached File: ${file.name}](${savedPath})`);
              }
            }}
          >
            {selectedNote ? (
              <>
                <div className="toolbar" style={{ justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <button
                      className={`btn ${isEditingNote ? 'primary' : 'soft'}`}
                      onClick={() => (isEditingNote ? handleSaveCurrentNote() : setIsEditingNote(true))}
                    >
                      {isEditingNote ? (
                        <>
                          <Check size={14} /> Done (Ctrl+S)
                        </>
                      ) : (
                        <>
                          <Edit3 size={14} /> Edit (Ctrl+E)
                        </>
                      )}
                    </button>

                    <button
                      className="btn"
                      onClick={async () => {
                        await saveDesktopNote({ ...selectedNote, isPinned: !selectedNote.isPinned });
                        loadAll();
                      }}
                    >
                      <Pin size={14} color={selectedNote.isPinned ? 'var(--accent)' : undefined} />
                    </button>

                    <button
                      className="btn"
                      onClick={async () => {
                        await saveDesktopNote({ ...selectedNote, isFavourite: !selectedNote.isFavourite });
                        loadAll();
                      }}
                    >
                      <Heart size={14} color={selectedNote.isFavourite ? '#c25464' : undefined} />
                    </button>

                    <button
                      className="btn"
                      onClick={async () => {
                        const nextRev = !showRevisions;
                        setShowRevisions(nextRev);
                        if (nextRev) setRevisions(await listNoteRevisionsDesktop(selectedNote.id));
                      }}
                    >
                      <History size={14} /> History
                    </button>

                    <button className="btn" onClick={() => setDistractionFree((v) => !v)}>
                      {distractionFree ? 'Exit Focus' : 'Focus Mode'}
                    </button>
                  </div>

                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <select
                      className="input"
                      style={{ width: 105, padding: '5px 6px', fontSize: 12 }}
                      value={voiceLang}
                      onChange={(e) => setVoiceLang(e.target.value as any)}
                    >
                      <option value="en-IN">English IN</option>
                      <option value="hi-IN">Hindi (हिन्दी)</option>
                      <option value="en-US">English US</option>
                    </select>
                    <button
                      className={`btn ${voiceListening ? 'danger' : 'soft'}`}
                      onClick={() => startVoiceDictation('note')}
                      title={voiceStatus || 'Dictate voice into note'}
                    >
                      <Mic size={14} /> {voiceListening ? 'Listening...' : 'Voice Type'}
                    </button>
                    <button
                      className="btn danger"
                      onClick={async () => {
                        await saveDesktopNote({ ...selectedNote, isDeleted: true });
                        setSelectedNote(null);
                        loadAll();
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {isEditingNote && (
                  <div className="toolbar" style={{ padding: '6px 14px', background: 'var(--bg)' }}>
                    <button className="btn" onClick={() => wrapFormatting('**', '**')}><Bold size={13} /></button>
                    <button className="btn" onClick={() => wrapFormatting('_', '_')}><Italic size={13} /></button>
                    <button className="btn" onClick={() => wrapFormatting('<u>', '</u>')}><Underline size={13} /></button>
                    <button className="btn" onClick={() => wrapFormatting('# ', '')}>H1</button>
                    <button className="btn" onClick={() => wrapFormatting('• ', '')}><List size={13} /></button>
                    <button className="btn" onClick={() => wrapFormatting('☐ ', '')}><CheckSquare size={13} /></button>
                    <button className="btn" onClick={() => wrapFormatting('> ', '')}><Quote size={13} /></button>
                    <button className="btn" onClick={() => wrapFormatting('`', '`')}><Code size={13} /></button>
                    {findOpen && (
                      <input
                        className="input"
                        style={{ width: 180, padding: '4px 8px', marginLeft: 'auto' }}
                        placeholder="Find in note..."
                        value={findInNote}
                        onChange={(e) => setFindInNote(e.target.value)}
                      />
                    )}
                  </div>
                )}

                {voiceStatus && (
                  <div style={{ padding: '6px 14px', fontSize: 12, color: 'var(--accent)', borderBottom: '1px solid var(--border)' }}>
                    {voiceStatus}
                  </div>
                )}

                <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
                  <div className="scroll-y" style={{ padding: '22px 28px', maxWidth: 820, margin: '0 auto', width: '100%' }}>
                    {isEditingNote ? (
                      <>
                        <input
                          className="input"
                          style={{ fontSize: 22, fontWeight: 700, border: 'none', background: 'transparent', padding: 0, marginBottom: 14 }}
                          placeholder="Note title..."
                          value={draftTitle}
                          onChange={(e) => setDraftTitle(e.target.value)}
                        />
                        <textarea
                          ref={draftBodyRef}
                          className="textarea"
                          style={{
                            minHeight: '65vh',
                            border: 'none',
                            background: 'transparent',
                            padding: 0,
                            fontSize: 15,
                            lineHeight: 1.65,
                            resize: 'none',
                          }}
                          placeholder="Start typing or drop files here to attach..."
                          value={draftBody}
                          onChange={(e) => setDraftBody(e.target.value)}
                        />
                      </>
                    ) : (
                      <div style={{ userSelect: 'text' }}>
                        <h1 style={{ margin: '0 0 12px', fontSize: 24 }}>{selectedNote.title || 'Untitled Note'}</h1>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 18 }}>
                          Created: {new Date(selectedNote.createdAt).toLocaleString()} · Updated:{' '}
                          {new Date(selectedNote.updatedAt).toLocaleString()}
                        </div>
                        <div style={{ whiteSpace: 'pre-wrap', fontSize: 15.5, lineHeight: 1.7 }}>
                          {findInNote.trim()
                            ? selectedNote.plainText
                            : selectedNote.plainText || 'No content yet. Click Edit (Ctrl+E) to begin writing.'}
                        </div>
                      </div>
                    )}
                  </div>

                  {showRevisions && (
                    <div style={{ width: 260, borderLeft: '1px solid var(--border)', padding: 12, overflowY: 'auto', background: 'var(--bg)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                        <strong style={{ fontSize: 13 }}>Revision History ({revisions.length})</strong>
                        <button className="btn" style={{ padding: 4 }} onClick={() => setShowRevisions(false)}><X size={13} /></button>
                      </div>
                      {revisions.map((rev) => (
                        <div key={rev.id} className="card" style={{ marginBottom: 8, padding: 8 }}>
                          <div style={{ fontSize: 12, fontWeight: 700 }}>{rev.reason.toUpperCase()}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            {new Date(rev.createdAt).toLocaleString()}
                          </div>
                          <button
                            className="btn soft"
                            style={{ marginTop: 6, padding: '3px 8px', fontSize: 11 }}
                            onClick={async () => {
                              try {
                                const doc = JSON.parse(rev.documentJson);
                                setDraftTitle(rev.title);
                                setDraftBody((doc.blocks || []).map((b: any) => (b.spans || []).map((s: any) => s.text).join('')).join('\n'));
                                setIsEditingNote(true);
                              } catch {}
                            }}
                          >
                            Restore Version
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', flexDirection: 'column', gap: 10 }}>
                <FileText size={32} color="var(--accent)" />
                <strong>Select a note or press Ctrl+N to start writing</strong>
              </div>
            )}
          </div>
        </>
      ) : section === 'checklists' ? (
        <div className="scroll-y" style={{ maxWidth: 920 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h2 style={{ margin: 0 }}>Checklists</h2>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="input"
                style={{ width: 220 }}
                placeholder="New checklist title..."
                value={newChecklistTitle}
                onChange={(e) => setNewChecklistTitle(e.target.value)}
                onKeyDown={async (e) => {
                  if (e.key === 'Enter' && newChecklistTitle.trim()) {
                    await saveDesktopChecklist({
                      id: newId('chk'),
                      title: newChecklistTitle.trim(),
                      description: '',
                      categoryId: null,
                      colorHex: '#B57424',
                      sortMode: 'manual',
                      isPinned: false,
                      linkedNoteId: null,
                      isSample: false,
                      items: [],
                      createdAt: Date.now(),
                      updatedAt: Date.now(),
                    });
                    setNewChecklistTitle('');
                    loadAll();
                  }
                }}
              />
              <button
                className="btn primary"
                onClick={async () => {
                  if (!newChecklistTitle.trim()) return;
                  await saveDesktopChecklist({
                    id: newId('chk'),
                    title: newChecklistTitle.trim(),
                    description: '',
                    categoryId: null,
                    colorHex: '#B57424',
                    sortMode: 'manual',
                    isPinned: false,
                    linkedNoteId: null,
                    isSample: false,
                    items: [],
                    createdAt: Date.now(),
                    updatedAt: Date.now(),
                  });
                  setNewChecklistTitle('');
                  loadAll();
                }}
              >
                <Plus size={14} /> Create List
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 14, position: 'relative' }}>
            <div style={{ position: 'relative', flex: 1 }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--text-muted)' }} />
              <input
                className="input"
                style={{ paddingLeft: 30 }}
                placeholder="Search lists or items..."
                value={chkSearch}
                onChange={(e) => setChkSearch(e.target.value)}
              />
            </div>
            <div style={{ position: 'relative' }}>
              <button
                className={`btn ${chkFilter !== 'all' ? 'soft' : ''}`}
                onClick={() => {
                  setChkFilterOpen((v) => !v);
                  setChkSortOpen(false);
                }}
              >
                <SlidersHorizontal size={14} /> Filter{chkFilter !== 'all' ? ' •' : ''}
              </button>
              {chkFilterOpen && (
                <div className="card" style={{ position: 'absolute', right: 0, top: 38, zIndex: 30, minWidth: 190, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {(
                    [
                      ['all', 'All Lists'],
                      ['active', 'Active'],
                      ['completed', 'Completed'],
                      ['pinned', 'Pinned'],
                      ['favourite', 'Favourites'],
                      ['archived', 'Archived'],
                    ] as const
                  ).map(([fk, lbl]) => (
                    <button
                      key={fk}
                      className={`btn ${chkFilter === fk ? 'primary' : ''}`}
                      style={{ justifyContent: 'flex-start' }}
                      onClick={() => {
                        setChkFilter(fk);
                        setChkFilterOpen(false);
                      }}
                    >
                      {lbl}
                    </button>
                  ))}
                  {chkFilter !== 'all' && (
                    <button
                      className="btn soft"
                      onClick={() => {
                        setChkFilter('all');
                        setChkFilterOpen(false);
                      }}
                    >
                      Reset Filter
                    </button>
                  )}
                </div>
              )}
            </div>

            <div style={{ position: 'relative' }}>
              <button
                className="btn"
                onClick={() => {
                  setChkSortOpen((v) => !v);
                  setChkFilterOpen(false);
                }}
              >
                <ArrowUpDown size={14} /> Sort
              </button>
              {chkSortOpen && (
                <div className="card" style={{ position: 'absolute', right: 0, top: 38, zIndex: 30, minWidth: 200, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {(
                    [
                      ['updated_desc', 'Date Modified'],
                      ['created_desc', 'Date Created'],
                      ['alpha_asc', 'Title A–Z'],
                      ['completion_desc', 'Completion %'],
                    ] as const
                  ).map(([sk, lbl]) => (
                    <button
                      key={sk}
                      className={`btn ${chkSortBy === sk ? 'primary' : ''}`}
                      style={{ justifyContent: 'flex-start' }}
                      onClick={() => {
                        setChkSortBy(sk);
                        setChkSortOpen(false);
                      }}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))', gap: 12 }}>
            {checklists
              .filter((cl) => {
                if (chkFilter === 'archived' && !cl.isArchived) return false;
                if (chkFilter !== 'archived' && cl.isArchived) return false;
                const done = cl.items.filter((i) => i.completed).length;
                const isDone = cl.items.length > 0 && done === cl.items.length;
                if (chkFilter === 'active' && isDone) return false;
                if (chkFilter === 'completed' && !isDone) return false;
                if (chkFilter === 'pinned' && !cl.isPinned) return false;
                if (chkFilter === 'favourite' && !cl.isFavourite) return false;
                const q = chkSearch.trim().toLowerCase();
                if (!q) return true;
                return (
                  cl.title.toLowerCase().includes(q) ||
                  cl.items.some((i) => i.text.toLowerCase().includes(q))
                );
              })
              .sort((a, b) => {
                if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
                if (chkSortBy === 'created_desc') return b.createdAt - a.createdAt;
                if (chkSortBy === 'alpha_asc') return a.title.localeCompare(b.title);
                if (chkSortBy === 'completion_desc') {
                  const pa = a.items.length ? a.items.filter((i) => i.completed).length / a.items.length : 0;
                  const pb = b.items.length ? b.items.filter((i) => i.completed).length / b.items.length : 0;
                  return pb - pa;
                }
                return b.updatedAt - a.updatedAt;
              })
              .map((cl) => {
                const doneCount = cl.items.filter((i) => i.completed).length;
                const pct = cl.items.length ? Math.round((doneCount / cl.items.length) * 100) : 0;
                const reord = chkReorderId === cl.id;
                const displayItems =
                  cl.sortMode === 'completion'
                    ? [...cl.items].sort((a, b) => Number(a.completed) - Number(b.completed))
                    : cl.sortMode === 'alpha'
                    ? [...cl.items].sort((a, b) => a.text.localeCompare(b.text))
                    : cl.items;
                return (
                  <div key={cl.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8, position: 'relative' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <strong>{cl.title}</strong>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                          {doneCount}/{cl.items.length} done · {pct}%
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 4 }}>
                        {reord ? (
                          <button className="btn soft" style={{ padding: '4px 8px', fontSize: 11.5 }} onClick={() => setChkReorderId(null)}>
                            Done
                          </button>
                        ) : (
                          <button
                            className="btn"
                            style={{ padding: 5 }}
                            onClick={() => setChkMenuId(chkMenuId === cl.id ? null : cl.id)}
                          >
                            <MoreVertical size={15} />
                          </button>
                        )}
                      </div>
                    </div>

                    <div style={{ height: 5, borderRadius: 4, background: 'var(--border)', overflow: 'hidden' }}>
                      <div style={{ height: '100%', width: `${pct}%`, background: cl.colorHex || 'var(--accent)' }} />
                    </div>

                    {chkMenuId === cl.id && (
                      <div className="card" style={{ position: 'absolute', right: 12, top: 44, zIndex: 25, minWidth: 185, display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <button
                          className="btn"
                          style={{ justifyContent: 'flex-start' }}
                          onClick={async () => {
                            setChkMenuId(null);
                            await saveDesktopChecklist({ ...cl, isPinned: !cl.isPinned });
                            loadAll();
                          }}
                        >
                          {cl.isPinned ? 'Unpin' : 'Pin'}
                        </button>
                        <button
                          className="btn"
                          style={{ justifyContent: 'flex-start' }}
                          onClick={async () => {
                            setChkMenuId(null);
                            await saveDesktopChecklist({
                              ...cl,
                              sortMode: cl.sortMode === 'completion' ? 'manual' : 'completion',
                            });
                            loadAll();
                          }}
                        >
                          Sort: {cl.sortMode === 'completion' ? 'Manual Order' : 'Pending First'}
                        </button>
                        <button
                          className="btn"
                          style={{ justifyContent: 'flex-start' }}
                          onClick={() => {
                            setChkMenuId(null);
                            setChkReorderId(cl.id);
                          }}
                        >
                          Reorder Items
                        </button>
                        {doneCount > 0 && (
                          <button
                            className="btn"
                            style={{ justifyContent: 'flex-start' }}
                            onClick={async () => {
                              setChkMenuId(null);
                              await saveDesktopChecklist({
                                ...cl,
                                items: cl.items.filter((i) => !i.completed),
                              });
                              loadAll();
                            }}
                          >
                            Clear Completed ({doneCount})
                          </button>
                        )}
                        <button
                          className="btn danger"
                          style={{ justifyContent: 'flex-start' }}
                          onClick={async () => {
                            setChkMenuId(null);
                            await deleteDesktopChecklist(cl.id);
                            loadAll();
                          }}
                        >
                          Delete List
                        </button>
                      </div>
                    )}

                    {displayItems.map((it, idx) => (
                      <div key={it.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                        <input
                          type="checkbox"
                          checked={it.completed}
                          onChange={async () => {
                            const updated = {
                              ...cl,
                              items: cl.items.map((x) => (x.id === it.id ? { ...x, completed: !x.completed } : x)),
                            };
                            await saveDesktopChecklist(updated);
                            loadAll();
                          }}
                        />
                        <span style={{ flex: 1, textDecoration: it.completed ? 'line-through' : 'none', opacity: it.completed ? 0.65 : 1 }}>
                          {it.text}
                        </span>
                        {reord && (
                          <div style={{ display: 'flex', gap: 2 }}>
                            <button
                              className="btn"
                              style={{ padding: 3 }}
                              disabled={idx === 0}
                              onClick={async () => {
                                const arr = [...cl.items];
                                const cur = arr.findIndex((x) => x.id === it.id);
                                if (cur <= 0) return;
                                [arr[cur - 1], arr[cur]] = [arr[cur], arr[cur - 1]];
                                await saveDesktopChecklist({
                                  ...cl,
                                  sortMode: 'manual',
                                  items: arr.map((x, i) => ({ ...x, sortOrder: i })),
                                });
                                loadAll();
                              }}
                            >
                              <ArrowUp size={12} />
                            </button>
                            <button
                              className="btn"
                              style={{ padding: 3 }}
                              disabled={idx === displayItems.length - 1}
                              onClick={async () => {
                                const arr = [...cl.items];
                                const cur = arr.findIndex((x) => x.id === it.id);
                                if (cur < 0 || cur >= arr.length - 1) return;
                                [arr[cur + 1], arr[cur]] = [arr[cur], arr[cur + 1]];
                                await saveDesktopChecklist({
                                  ...cl,
                                  sortMode: 'manual',
                                  items: arr.map((x, i) => ({ ...x, sortOrder: i })),
                                });
                                loadAll();
                              }}
                            >
                              <ArrowDown size={12} />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                    <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                      <input
                        className="input"
                        placeholder="Add item..."
                        value={newChecklistItemText[cl.id] ?? ''}
                        onChange={(e) => setNewChecklistItemText((p) => ({ ...p, [cl.id]: e.target.value }))}
                      />
                      <button
                        className="btn"
                        title="Dictate checklist item"
                        onClick={() => startVoiceDictation('checklist', cl.id)}
                      >
                        <Mic size={13} />
                      </button>
                      <button
                        className="btn soft"
                        onClick={async () => {
                          const txt = (newChecklistItemText[cl.id] ?? '').trim();
                          if (!txt) return;
                          await saveDesktopChecklist({
                            ...cl,
                            items: [
                              ...cl.items,
                              {
                                id: newId('ci'),
                                listId: cl.id,
                                section: 'General',
                                text: txt,
                                description: '',
                                completed: false,
                                priority: 'medium',
                                colorHex: null,
                                dueDate: null,
                                reminderAt: null,
                                sortOrder: cl.items.length,
                                createdAt: Date.now(),
                              },
                            ],
                          });
                          setNewChecklistItemText((p) => ({ ...p, [cl.id]: '' }));
                          loadAll();
                        }}
                      >
                        + Add
                      </button>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      ) : section === 'links' ? (
        <div className="scroll-y" style={{ maxWidth: 840 }}>
          <h2>Saved Links &amp; Rich Bookmarks</h2>
          <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
            <input className="input" placeholder="Paste https:// link..." value={newLinkUrl} onChange={(e) => setNewLinkUrl(e.target.value)} />
            <input className="input" placeholder="Title (optional)..." value={newLinkTitle} onChange={(e) => setNewLinkTitle(e.target.value)} />
            <button
              className="btn primary"
              onClick={async () => {
                if (!newLinkUrl.trim()) return;
                const u = newLinkUrl.trim().startsWith('http') ? newLinkUrl.trim() : `https://${newLinkUrl.trim()}`;
                const domain = new URL(u).hostname.replace(/^www\./, '');
                await saveDesktopLink({
                  id: newId('lnk'),
                  url: u,
                  domain,
                  title: newLinkTitle.trim() || domain,
                  description: '',
                  personalNote: '',
                  imageUrl: null,
                  cachedThumbUri: null,
                  faviconUrl: null,
                  categoryId: null,
                  collectionId: null,
                  tags: [],
                  isPinned: false,
                  isFavourite: false,
                  isArchived: false,
                  isHidden: false,
                  isLocked: false,
                  isDeleted: false,
                  fetchedAt: null,
                  createdAt: Date.now(),
                  updatedAt: Date.now(),
                });
                setNewLinkUrl('');
                setNewLinkTitle('');
                loadAll();
              }}
            >
              Save Link
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 10 }}>
            {links.map((l) => (
              <div key={l.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <strong>{l.title}</strong>
                <div style={{ fontSize: 12, color: 'var(--accent)' }}>{l.domain}</div>
                <button className="btn soft" style={{ alignSelf: 'flex-start' }} onClick={() => window.myspaceDesktop?.openExternalUrl(l.url)}>
                  Open Link
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : section === 'audio' ? (
        <div className="scroll-y" style={{ maxWidth: 720 }}>
          <h2>Audio Notes</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button className={`btn ${recordingAudio ? 'danger' : 'primary'}`} onClick={toggleAudioRecording}>
              <Mic size={15} /> {recordingAudio ? 'Stop & Save Memo' : 'Record Audio Memo Offline'}
            </button>
            {recordingAudio && recStartedAt && (
              <span className="badge">Recording...</span>
            )}
          </div>
          {audioStatus && (
            <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--danger)' }}>
              {audioStatus}
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
            {audioClips.length === 0 ? (
              <div className="card" style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                No audio memos recorded yet. Recordings save offline directly to this device.
              </div>
            ) : (
              audioClips.map((c) => (
                <div key={c.id} className="card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <input
                      className="input"
                      style={{ fontWeight: 700, border: 'none', padding: 0, background: 'transparent' }}
                      value={c.title}
                      onChange={(e) =>
                        setAudioClips((prev) =>
                          prev.map((x) => (x.id === c.id ? { ...x, title: e.target.value } : x)),
                        )
                      }
                      onBlur={async () => {
                        await renameDesktopAudioNote(c.id, c.title);
                      }}
                    />
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                      {Math.max(1, Math.round(c.durationMs / 1000))}s
                    </span>
                    <button
                      className="btn danger"
                      style={{ padding: 5 }}
                      onClick={async () => {
                        await deleteDesktopAudioNote(c.id);
                        loadAll();
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <audio controls src={c.audioUri} style={{ width: '100%', marginTop: 8 }} />
                </div>
              ))
            )}
          </div>
        </div>
      ) : section === 'calendar' || section === 'birthdays' ? (
        <div className="scroll-y" style={{ maxWidth: 880, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2>{section === 'birthdays' ? 'Birthdays' : 'Calendar & Events'}</h2>
            <button className="btn" onClick={() => setCalCompact((v) => !v)}>
              View: {calCompact ? 'Compact' : 'Expanded'}
            </button>
          </div>
          <div className="card" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input className="input" style={{ flex: 2 }} placeholder="Event title..." value={newEvTitle} onChange={(e) => setNewEvTitle(e.target.value)} />
            <button className="btn" title="Voice input for event" onClick={() => startVoiceDictation('calendar')}>
              <Mic size={14} />
            </button>
            <input className="input" style={{ flex: 1 }} type="date" value={newEvDate} onChange={(e) => setNewEvDate(e.target.value)} />
            <button
              className="btn primary"
              onClick={async () => {
                if (!newEvTitle.trim()) return;
                await saveDesktopEvent({
                  id: newId('evt'),
                  title: newEvTitle.trim(),
                  description: '',
                  dateISO: newEvDate,
                  timeStart: '09:00',
                  timeEnd: null,
                  colorHex: '#B57424',
                  categoryId: null,
                  recurrence: 'none',
                  reminderMinutesBefore: 15,
                  notificationId: null,
                  linkedNoteId: null,
                  attachmentUri: null,
                  isImportant: false,
                  isSample: false,
                  createdAt: Date.now(),
                  updatedAt: Date.now(),
                });
                window.myspaceDesktop?.notify('Event Scheduled', `${newEvTitle.trim()} on ${newEvDate}`);
                setNewEvTitle('');
                loadAll();
              }}
            >
              + Add Event
            </button>
          </div>
          <div className="card" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input className="input" style={{ flex: 2 }} placeholder="Person's birthday name..." value={newBdayName} onChange={(e) => setNewBdayName(e.target.value)} />
            <input className="input" style={{ flex: 1 }} type="date" value={newBdayDate} onChange={(e) => setNewBdayDate(e.target.value)} />
            <button
              className="btn soft"
              onClick={async () => {
                if (!newBdayName.trim()) return;
                await saveDesktopBirthday({
                  id: newId('bday'),
                  personName: newBdayName.trim(),
                  birthDateISO: newBdayDate,
                  relationship: '',
                  photoUri: null,
                  note: '',
                  reminderOffsets: [0, 1440],
                  notificationIds: [],
                  createdAt: Date.now(),
                  updatedAt: Date.now(),
                });
                setNewBdayName('');
                loadAll();
              }}
            >
              + Save Birthday
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="card">
              <strong>Scheduled Events ({events.length})</strong>
              {events.map((ev) => (
                <div key={ev.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                  <div style={{ fontWeight: 600 }}>{ev.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{ev.dateISO}</div>
                </div>
              ))}
            </div>
            <div className="card">
              <strong>Birthdays ({birthdays.length})</strong>
              {birthdays.map((b) => (
                <div key={b.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                  <div style={{ fontWeight: 600 }}>{b.personName}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{b.birthDateISO}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : section === 'stickies' ? (
        <div className="scroll-y">
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 14 }}>
            <h2>Desktop Sticky Notes</h2>
            <button
              className="btn primary"
              onClick={async () => {
                await saveDesktopSticky({
                  id: newId('stk'),
                  title: 'Quick Sticky',
                  content: 'Click inside to jot a thought...',
                  colorHex: '#FFF3B0',
                  bgStyle: 'matte',
                  size: 'medium',
                  isPinned: false,
                  isChecklist: false,
                  checklistRows: [],
                  isCollapsed: false,
                  posX: 16,
                  posY: 16,
                  zIndex: 1,
                  isSample: false,
                  createdAt: Date.now(),
                  updatedAt: Date.now(),
                });
                loadAll();
              }}
            >
              + New Sticky
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 }}>
            {stickies.map((st) => (
              <div key={st.id} className="card" style={{ background: st.colorHex, color: '#221d15' }}>
                <strong>{st.title || 'Sticky Note'}</strong>
                <p style={{ fontSize: 13 }}>{st.content}</p>
              </div>
            ))}
          </div>
        </div>
      ) : section === 'vault' ? (
        <VaultPanel />
      ) : section === 'sync' ? (
        <SyncPairingPanel onSynced={loadAll} />
      ) : (
        <div className="scroll-y" style={{ maxWidth: 680 }}>
          <h2>{section === 'studio' ? 'MySpace Desktop Studio' : 'Settings'}</h2>
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Theme Mode</span>
              <button className="btn soft" onClick={() => setThemeMode((t) => (t === 'light' ? 'dark' : 'light'))}>
                {themeMode === 'light' ? 'Switch to Dark' : 'Switch to Light'}
              </button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Quick Capture Floating Window (Ctrl+Alt+N)</span>
              <button className="btn primary" onClick={() => window.myspaceDesktop?.openQuickCapture()}>
                Open Quick Capture
              </button>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Shortcuts: Ctrl+N New Note · Ctrl+K Search · Ctrl+E Read/Edit · Ctrl+S Save · Ctrl+\ Sidebar · Ctrl+Shift+F Focus Mode · F11 Fullscreen
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  Copy,
  ExternalLink,
  Heart,
  Link2,
  Mic,
  Pause,
  Pin,
  Play,
  Plus,
  Search,
  Square,
  Trash2,
} from 'lucide-react';
import { AudioNoteRecord, SavedLinkRecord } from '@shared/types/models';
import {
  deleteDesktopAudioNote,
  deleteDesktopLink,
  newId,
  renameDesktopAudioNote,
  saveDesktopAudioNote,
  saveDesktopLink,
} from '../desktopRepo';

export function normalizeUrlSafe(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(candidate);
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname.includes('.')) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function LinksWorkspace({
  links,
  networkPreviewEnabled,
  onReload,
}: {
  links: SavedLinkRecord[];
  networkPreviewEnabled: boolean;
  onReload: () => Promise<void> | void;
}) {
  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'pinned' | 'favourite' | 'archived'>('all');
  const [editing, setEditing] = useState<SavedLinkRecord | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [confirmDelId, setConfirmDelId] = useState<string | null>(null);

  const visibleLinks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return links.filter((l) => {
      if (filter === 'archived' ? !l.isArchived : l.isArchived) return false;
      if (filter === 'pinned' && !l.isPinned) return false;
      if (filter === 'favourite' && !l.isFavourite) return false;
      if (!q) return true;
      return (
        l.title.toLowerCase().includes(q) ||
        l.domain.toLowerCase().includes(q) ||
        l.url.toLowerCase().includes(q) ||
        l.personalNote.toLowerCase().includes(q) ||
        l.tags.join(' ').toLowerCase().includes(q)
      );
    });
  }, [links, filter, search]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const valid = normalizeUrlSafe(urlInput);
    if (!valid) {
      setStatusMsg('Enter a valid website address (e.g. https://example.com).');
      return;
    }
    const domain = new URL(valid).hostname.replace(/^www\./, '');
    const tags = tagsInput.split(',').map((t) => t.trim()).filter(Boolean);
    const now = Date.now();
    await saveDesktopLink({
      id: editing?.id ?? newId('lnk'),
      url: valid,
      domain,
      title: titleInput.trim() || editing?.title || domain,
      description: editing?.description || '',
      personalNote: noteInput.trim(),
      imageUrl: editing?.imageUrl ?? null,
      cachedThumbUri: editing?.cachedThumbUri ?? null,
      faviconUrl: networkPreviewEnabled ? `https://${domain}/favicon.ico` : null,
      categoryId: null,
      collectionId: null,
      tags,
      isPinned: editing?.isPinned ?? false,
      isFavourite: editing?.isFavourite ?? false,
      isArchived: editing?.isArchived ?? false,
      isHidden: editing?.isHidden ?? false,
      isLocked: editing?.isLocked ?? false,
      isDeleted: false,
      fetchedAt: networkPreviewEnabled ? now : null,
      createdAt: editing?.createdAt ?? now,
      updatedAt: now,
    });
    setEditing(null);
    setUrlInput('');
    setTitleInput('');
    setNoteInput('');
    setTagsInput('');
    setStatusMsg('Bookmark saved offline.');
    await onReload();
  };

  return (
    <div className="scroll-y" style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 980 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <strong style={{ fontSize: 18 }}>Saved Links &amp; Bookmarks</strong>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {(['all', 'pinned', 'favourite', 'archived'] as const).map((f) => (
            <button key={f} className={`chip ${filter === f ? 'active' : ''}`} onClick={() => setFilter(f)}>
              {f[0].toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleSave} className="card" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
        <input className="input" placeholder="Paste URL (https://...)" value={urlInput} onChange={(e) => setUrlInput(e.target.value)} required />
        <input className="input" placeholder="Title (optional)" value={titleInput} onChange={(e) => setTitleInput(e.target.value)} />
        <input className="input" placeholder="Personal note (optional)" value={noteInput} onChange={(e) => setNoteInput(e.target.value)} />
        <input className="input" placeholder="Tags comma-separated" value={tagsInput} onChange={(e) => setTagsInput(e.target.value)} />
        <button type="submit" className="btn primary">
          <Link2 size={14} /> {editing ? 'Update Bookmark' : 'Save Bookmark'}
        </button>
      </form>

      {statusMsg && <div style={{ fontSize: 12.5, color: 'var(--accent)', fontWeight: 700 }}>{statusMsg}</div>}

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, maxWidth: 360 }}>
        <Search size={14} color="var(--text-muted)" />
        <input className="input" placeholder="Search links, tags, domains..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 10 }}>
        {visibleLinks.map((lk) => (
          <div key={lk.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <div style={{ minWidth: 0 }}>
                <strong style={{ fontSize: 14, wordBreak: 'break-word' }}>{lk.title || lk.domain}</strong>
                <div style={{ fontSize: 11.5, color: 'var(--accent)' }}>{lk.domain}</div>
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  className="btn"
                  style={{ padding: '4px 7px' }}
                  title="Pin link"
                  onClick={async () => {
                    await saveDesktopLink({ ...lk, isPinned: !lk.isPinned });
                    await onReload();
                  }}
                >
                  <Pin size={12} color={lk.isPinned ? 'var(--accent)' : undefined} />
                </button>
                <button
                  className="btn"
                  style={{ padding: '4px 7px' }}
                  title="Favourite link"
                  onClick={async () => {
                    await saveDesktopLink({ ...lk, isFavourite: !lk.isFavourite });
                    await onReload();
                  }}
                >
                  <Heart size={12} color={lk.isFavourite ? '#c94256' : undefined} />
                </button>
              </div>
            </div>
            {lk.personalNote && <div style={{ fontSize: 12.5 }}>{lk.personalNote}</div>}
            {lk.tags.length > 0 && (
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {lk.tags.map((t) => <span key={t} className="badge">#{t}</span>)}
              </div>
            )}
            <div style={{ fontSize: 11, color: 'var(--text-muted)', wordBreak: 'break-all' }}>{lk.url}</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
              <button className="btn soft" style={{ padding: '4px 8px', fontSize: 12 }} onClick={() => window.myspaceDesktop?.openExternalUrl(lk.url)}>
                <ExternalLink size={12} /> Open
              </button>
              <button
                className="btn"
                style={{ padding: '4px 8px', fontSize: 12 }}
                onClick={() => {
                  navigator.clipboard?.writeText(lk.url);
                  setStatusMsg('Link copied.');
                }}
              >
                <Copy size={12} /> Copy
              </button>
              <button
                className="btn"
                style={{ padding: '4px 8px', fontSize: 12 }}
                onClick={() => {
                  setEditing(lk);
                  setUrlInput(lk.url);
                  setTitleInput(lk.title);
                  setNoteInput(lk.personalNote);
                  setTagsInput(lk.tags.join(', '));
                }}
              >
                Edit
              </button>
              <button
                className="btn"
                style={{ padding: '4px 8px', fontSize: 12 }}
                onClick={async () => {
                  await saveDesktopLink({ ...lk, isArchived: !lk.isArchived });
                  await onReload();
                }}
              >
                <Archive size={12} />
              </button>
              {confirmDelId === lk.id ? (
                <button
                  className="btn danger-solid"
                  style={{ padding: '4px 8px', fontSize: 12 }}
                  onClick={async () => {
                    await deleteDesktopLink(lk.id);
                    setConfirmDelId(null);
                    await onReload();
                  }}
                >
                  Confirm
                </button>
              ) : (
                <button className="btn danger" style={{ padding: '4px 8px', fontSize: 12 }} onClick={() => setConfirmDelId(lk.id)}>
                  <Trash2 size={12} />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AudioWorkspace({
  audioNotes,
  onReload,
  onCreateNoteFromTranscript,
}: {
  audioNotes: AudioNoteRecord[];
  onReload: () => Promise<void> | void;
  onCreateNoteFromTranscript: (title: string, transcript: string) => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [recording, setRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [statusMsg, setStatusMsg] = useState('');
  const [speed, setSpeed] = useState(1);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [confirmDelId, setConfirmDelId] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return audioNotes.filter((a) => !q || a.title.toLowerCase().includes(q) || a.transcript.toLowerCase().includes(q));
  }, [audioNotes, search]);

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      const startedAt = Date.now();
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (timerRef.current) window.clearInterval(timerRef.current);
        setRecording(false);
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        const arrBuf = await blob.arrayBuffer();
        const bytes = Array.from(new Uint8Array(arrBuf));
        const name = `voice_${Date.now()}.webm`;
        const fileUrl = (await window.myspaceDesktop?.saveAudioFile(name, bytes)) ?? URL.createObjectURL(blob);
        const durationMs = Math.max(500, Date.now() - startedAt);
        await saveDesktopAudioNote({
          id: newId('aud'),
          title: `Voice Note · ${new Date().toLocaleTimeString()}`,
          audioUri: fileUrl,
          durationMs,
          sizeBytes: bytes.length,
          waveform: [0.25, 0.55, 0.8, 0.45, 0.7, 0.35, 0.6],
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
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
        setRecSec(0);
        setStatusMsg('Recording saved safely offline.');
        await onReload();
      };
      recorderRef.current = mr;
      mr.start();
      setRecording(true);
      setRecSec(0);
      timerRef.current = window.setInterval(() => setRecSec((s) => s + 1), 1000);
    } catch {
      setStatusMsg('Microphone access denied or unavailable on this PC.');
    }
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
  };

  return (
    <div className="scroll-y" style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 920 }}>
      <div className="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <strong style={{ fontSize: 18 }}>Audio Notes Studio</strong>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Dedicated voice recordings saved directly to local storage ({audioNotes.length} saved)
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <select className="select" style={{ width: 'auto' }} value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            <option value={0.75}>0.75x</option>
            <option value={1}>1.0x</option>
            <option value={1.25}>1.25x</option>
            <option value={1.5}>1.5x</option>
            <option value={2}>2.0x</option>
          </select>
          {recording ? (
            <button className="btn danger-solid" onClick={stopRecording}>
              <Square size={14} /> Stop &amp; Save ({recSec}s)
            </button>
          ) : (
            <button className="btn primary" onClick={startRecording}>
              <Mic size={14} /> Record Voice Note
            </button>
          )}
        </div>
      </div>

      {statusMsg && <div style={{ fontSize: 12.5, color: 'var(--accent)', fontWeight: 700 }}>{statusMsg}</div>}

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, maxWidth: 360 }}>
        <Search size={14} color="var(--text-muted)" />
        <input className="input" placeholder="Search audio titles or transcripts..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      {filtered.length === 0 ? (
        <div className="card" style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          No audio recordings match right now. Click <strong>Record Voice Note</strong> above to capture audio offline.
        </div>
      ) : (
        filtered.map((a) => (
          <div key={a.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {renamingId === a.id ? (
                <div style={{ display: 'flex', gap: 6, flex: 1 }}>
                  <input className="input" value={renameText} onChange={(e) => setRenameText(e.target.value)} />
                  <button
                    className="btn primary"
                    onClick={async () => {
                      await renameDesktopAudioNote(a.id, renameText);
                      setRenamingId(null);
                      await onReload();
                    }}
                  >
                    Save
                  </button>
                </div>
              ) : (
                <div>
                  <strong style={{ fontSize: 14.5 }}>{a.title}</strong>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    {Math.round((a.durationMs || 0) / 1000)}s · {new Date(a.createdAt).toLocaleString()}
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  className="btn soft"
                  onClick={() => {
                    const el = audioElsRef.current.get(a.id);
                    if (!el) return;
                    el.playbackRate = speed;
                    if (playingId === a.id && !el.paused) {
                      el.pause();
                      setPlayingId(null);
                    } else {
                      audioElsRef.current.forEach((other, oid) => {
                        if (oid !== a.id) other.pause();
                      });
                      el.play().catch(() => {});
                      setPlayingId(a.id);
                    }
                  }}
                >
                  {playingId === a.id ? <Pause size={13} /> : <Play size={13} />} {playingId === a.id ? 'Pause' : 'Play'}
                </button>
                <button className="btn" onClick={() => { setRenamingId(a.id); setRenameText(a.title); }}>
                  Rename
                </button>
                {a.transcript && (
                  <button className="btn soft" onClick={() => onCreateNoteFromTranscript(a.title, a.transcript)}>
                    <Plus size={12} /> Copy to Note
                  </button>
                )}
                {confirmDelId === a.id ? (
                  <button
                    className="btn danger-solid"
                    onClick={async () => {
                      await deleteDesktopAudioNote(a.id);
                      setConfirmDelId(null);
                      await onReload();
                    }}
                  >
                    Confirm Delete
                  </button>
                ) : (
                  <button className="btn danger" onClick={() => setConfirmDelId(a.id)}>
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </div>
            <audio
              ref={(el) => {
                if (el) audioElsRef.current.set(a.id, el);
              }}
              src={a.audioUri}
              controls
              onPlay={() => setPlayingId(a.id)}
              onPause={() => setPlayingId((prev) => (prev === a.id ? null : prev))}
              style={{ width: '100%', height: 34 }}
            />
            {a.transcript && (
              <div style={{ fontSize: 12.5, padding: 8, borderRadius: 8, background: 'var(--surface-inset)' }}>
                {a.transcript}
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}

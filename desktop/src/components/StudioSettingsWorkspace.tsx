import React, { useRef, useState } from 'react';
import { Download, Moon, RotateCcw, Sparkles, Sun, Upload } from 'lucide-react';
import {
  DEFAULT_DESKTOP_PREFS,
  DesktopPreferences,
  exportDesktopBackupZip,
  importDesktopBackupZip,
} from '../desktopRepo';

const PRESETS: Array<{
  name: string;
  patch: Partial<DesktopPreferences>;
  desc: string;
}> = [
  { name: 'Classic Warm Ivory', desc: 'Signature amber cream workspace', patch: { themeMode: 'light', accentId: 'amber', density: 'balanced', cornerRadius: 12, fontScale: 1 } },
  { name: 'Minimal Focus', desc: 'Compact spacing with soft sage', patch: { themeMode: 'light', accentId: 'sage', density: 'compact', cornerRadius: 8, fontScale: 0.96 } },
  { name: 'Night Owl Obsidian', desc: 'Deep dark mode with soft amber', patch: { themeMode: 'dark', accentId: 'amber', density: 'balanced', cornerRadius: 12, fontScale: 1 } },
  { name: 'Journal Spacious', desc: 'Airy comfortable writing canvas', patch: { themeMode: 'light', accentId: 'rose', density: 'spacious', cornerRadius: 16, fontScale: 1.06 } },
  { name: 'Cobalt Study Desk', desc: 'Cool slate blue crisp cards', patch: { themeMode: 'light', accentId: 'cobalt', density: 'balanced', cornerRadius: 10, fontScale: 1 } },
  { name: 'Lavender Vault', desc: 'Quiet deep violet dark theme', patch: { themeMode: 'dark', accentId: 'lavender', density: 'balanced', cornerRadius: 14, fontScale: 1 } },
];

export function StudioSettingsWorkspace({
  mode,
  prefs,
  onUpdatePrefs,
  onOpenSync,
  onReload,
}: {
  mode: 'studio' | 'settings';
  prefs: DesktopPreferences;
  onUpdatePrefs: (patch: Partial<DesktopPreferences>) => Promise<void>;
  onOpenSync: () => void;
  onReload: () => Promise<void> | void;
}) {
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleExportZip = async () => {
    setBusy(true);
    try {
      const { bytes, fileName } = await exportDesktopBackupZip();
      const savedPath = await window.myspaceDesktop?.exportFileDialog(fileName, Array.from(bytes));
      if (savedPath) {
        setStatusMsg(`Backup archive saved cleanly to: ${savedPath}`);
      } else {
        const url = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: 'application/zip' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        URL.revokeObjectURL(url);
        setStatusMsg('Backup ZIP downloaded.');
      }
    } catch {
      setStatusMsg('Could not create backup archive right now.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportZip = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const res = await importDesktopBackupZip(buf);
      await onReload();
      setStatusMsg(`Restored ${res.imported} items into your local MySpace workspace.`);
    } catch {
      setStatusMsg('Could not read that backup file. Select a valid MySpace ZIP backup.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="scroll-y" style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 880 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <strong style={{ fontSize: 18 }}>
            {mode === 'studio' ? 'MySpace Desktop Studio' : 'MySpace Desktop Settings'}
          </strong>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Live personalisation, editor behaviour, backups &amp; shortcuts (v2.2.0)
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className="btn soft"
            onClick={() => onUpdatePrefs({ themeMode: prefs.themeMode === 'light' ? 'dark' : 'light' })}
          >
            {prefs.themeMode === 'light' ? <Moon size={14} /> : <Sun size={14} />}
            {prefs.themeMode === 'light' ? 'Dark Mode' : 'Light Mode'}
          </button>
          <button
            className="btn"
            onClick={async () => {
              await onUpdatePrefs(DEFAULT_DESKTOP_PREFS);
              setStatusMsg('Restored default Studio theme & preferences.');
            }}
          >
            <RotateCcw size={13} /> Reset Defaults
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="badge" style={{ alignSelf: 'flex-start' }}>{statusMsg}</div>
      )}

      {/* Theme Presets & Visual Customisation */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <strong style={{ fontSize: 14.5 }}>
          <Sparkles size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
          Theme Presets &amp; Studio Appearance
        </strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(195px, 1fr))', gap: 8 }}>
          {PRESETS.map((p) => (
            <button
              key={p.name}
              type="button"
              className="btn"
              style={{ flexDirection: 'column', alignItems: 'flex-start', padding: 10 }}
              onClick={() => onUpdatePrefs(p.patch)}
            >
              <strong>{p.name}</strong>
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 400 }}>{p.desc}</span>
            </button>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
          <label style={{ fontSize: 12.5 }}>
            Accent Palette
            <select
              className="select"
              style={{ marginTop: 4 }}
              value={prefs.accentId}
              onChange={(e) => onUpdatePrefs({ accentId: e.target.value as any })}
            >
              <option value="amber">Warm Amber</option>
              <option value="lavender">Muted Lavender</option>
              <option value="sage">Sage Green</option>
              <option value="rose">Terracotta Rose</option>
              <option value="cobalt">Slate Cobalt</option>
            </select>
          </label>
          <label style={{ fontSize: 12.5 }}>
            Layout Density
            <select
              className="select"
              style={{ marginTop: 4 }}
              value={prefs.density}
              onChange={(e) => onUpdatePrefs({ density: e.target.value as any })}
            >
              <option value="compact">Compact</option>
              <option value="balanced">Balanced</option>
              <option value="spacious">Spacious</option>
            </select>
          </label>
          <label style={{ fontSize: 12.5 }}>
            Corner Roundness ({prefs.cornerRadius}px)
            <input
              type="range"
              min={6}
              max={20}
              value={prefs.cornerRadius}
              onChange={(e) => onUpdatePrefs({ cornerRadius: Number(e.target.value) })}
              style={{ width: '100%', marginTop: 8 }}
            />
          </label>
          <label style={{ fontSize: 12.5 }}>
            Text Scale ({Math.round(prefs.fontScale * 100)}%)
            <input
              type="range"
              min={0.9}
              max={1.2}
              step={0.05}
              value={prefs.fontScale}
              onChange={(e) => onUpdatePrefs({ fontScale: Number(e.target.value) })}
              style={{ width: '100%', marginTop: 8 }}
            />
          </label>
        </div>
      </div>

      {/* Notes & Calendar Behaviour */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <strong style={{ fontSize: 14.5 }}>Notes, Calendar &amp; Privacy Behaviour</strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
          <label style={{ fontSize: 12.5 }}>
            Default Note Open Mode
            <select
              className="select"
              style={{ marginTop: 4 }}
              value={prefs.noteOpenMode}
              onChange={(e) => onUpdatePrefs({ noteOpenMode: e.target.value as any })}
            >
              <option value="read">Reading Mode (safe scroll + Edit button)</option>
              <option value="edit">Editing Mode immediately</option>
              <option value="last">Remember Last Mode</option>
            </select>
          </label>
          <label style={{ fontSize: 12.5 }}>
            Default Calendar View
            <select
              className="select"
              style={{ marginTop: 4 }}
              value={prefs.calendarDefaultView}
              onChange={(e) => onUpdatePrefs({ calendarDefaultView: e.target.value as any })}
            >
              <option value="monthly">Monthly</option>
              <option value="weekly">Weekly</option>
              <option value="daily">Daily</option>
              <option value="agenda">Agenda</option>
            </select>
          </label>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
          <input
            type="checkbox"
            checked={prefs.compactCalendar}
            onChange={(e) => onUpdatePrefs({ compactCalendar: e.target.checked })}
          />
          Compact Monthly Calendar cells by default
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
          <input
            type="checkbox"
            checked={prefs.linkPreviewsNetworkEnabled}
            onChange={(e) => onUpdatePrefs({ linkPreviewsNetworkEnabled: e.target.checked })}
          />
          Allow fetching website favicons &amp; previews for saved bookmarks
        </label>
      </div>

      {/* Offline Backup, Restore & Quick Capture */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <strong style={{ fontSize: 14.5 }}>Offline Local Backups &amp; Sync</strong>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn primary" disabled={busy} onClick={handleExportZip}>
            <Download size={14} /> Export Backup ZIP
          </button>
          <button className="btn soft" disabled={busy} onClick={() => fileRef.current?.click()}>
            <Upload size={14} /> Restore From ZIP Backup
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".zip"
            style={{ display: 'none' }}
            onChange={(e) => handleImportZip(e.target.files?.[0])}
          />
          <button className="btn" onClick={onOpenSync}>
            Open Sync &amp; Devices
          </button>
          <button className="btn" onClick={() => window.myspaceDesktop?.openQuickCapture()}>
            Quick Capture Window (Ctrl+Alt+N)
          </button>
        </div>
      </div>

      {/* Keyboard Shortcuts Reference */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <strong style={{ fontSize: 14.5 }}>Keyboard Shortcuts</strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 6, fontSize: 12.5, color: 'var(--text-muted)' }}>
          <div><code>Ctrl + N</code> — New Note / Item</div>
          <div><code>Ctrl + K</code> — Focus Global Search</div>
          <div><code>Ctrl + E</code> — Toggle Read / Edit Mode</div>
          <div><code>Ctrl + S</code> — Save Note &amp; Snapshot</div>
          <div><code>Ctrl + \</code> — Collapse / Expand Sidebar</div>
          <div><code>Ctrl + Alt + N</code> — Global Quick Capture</div>
          <div><code>F11</code> — Toggle Fullscreen</div>
          <div><code>Esc</code> — Close Dialog / Menu</div>
        </div>
      </div>
    </div>
  );
}

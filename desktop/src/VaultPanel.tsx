import React, { useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  authenticateWithWindowsHello,
  getOrCreateDesktopMasterKey,
  hasDesktopPin,
  setupDesktopPin,
  verifyDesktopPin,
} from './desktopCrypto';
import {
  deleteDesktopVaultCredential,
  DesktopVaultMeta,
  listDesktopVaultEntries,
  saveDesktopVaultCredential,
} from './desktopRepo';
import { VaultEntryPayload } from '@shared/types/models';

export function VaultPanel() {
  const [pinConfigured, setPinConfigured] = useState<boolean | null>(null);
  const [unlockedKey, setUnlockedKey] = useState<Uint8Array | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [authError, setAuthError] = useState('');

  const [entries, setEntries] = useState<Array<DesktopVaultMeta & { payload: VaultEntryPayload }>>([]);
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [showMore, setShowMore] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDelId, setConfirmDelId] = useState<string | null>(null);

  useEffect(() => {
    hasDesktopPin().then(setPinConfigured).catch(() => setPinConfigured(false));
  }, []);

  useEffect(() => {
    if (unlockedKey) {
      listDesktopVaultEntries(unlockedKey).then(setEntries).catch(() => {});
    }
  }, [unlockedKey]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.title.toLowerCase().includes(q) ||
        e.folderName.toLowerCase().includes(q) ||
        (e.payload.username || '').toLowerCase().includes(q) ||
        (e.payload.url || '').toLowerCase().includes(q),
    );
  }, [entries, search]);

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (pinInput.length < 4) {
      setAuthError('Enter at least 4 digits.');
      return;
    }
    if (!pinConfigured) {
      await setupDesktopPin(pinInput);
      setPinConfigured(true);
      setUnlockedKey(await getOrCreateDesktopMasterKey());
      setPinInput('');
      return;
    }
    const ok = await verifyDesktopPin(pinInput);
    if (!ok) {
      setAuthError('Incorrect PIN. Please try again.');
      return;
    }
    setUnlockedKey(await getOrCreateDesktopMasterKey());
    setPinInput('');
  };

  const handleWindowsHello = async () => {
    setAuthError('');
    const res = await authenticateWithWindowsHello();
    if (res.ok) {
      setUnlockedKey(await getOrCreateDesktopMasterKey());
    } else {
      setAuthError(
        res.status === 'Canceled'
          ? 'Windows Hello cancelled. Use PIN below.'
          : 'Windows Hello unavailable on this account. Use your Vault PIN.',
      );
    }
  };

  const resetForm = () => {
    setEditingId(undefined);
    setUsername('');
    setPassword('');
    setTitle('');
    setUrl('');
    setNotes('');
    setShowMore(false);
    setShowAdd(false);
  };

  const handleSaveCred = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockedKey || (!username.trim() && !password.trim())) return;
    await saveDesktopVaultCredential({
      id: editingId,
      title: title.trim() || undefined,
      payload: {
        username: username.trim(),
        password,
        url: url.trim(),
        pinCode: '',
        recoveryInfo: '',
        notes: notes.trim(),
        customFields: [],
      },
      masterKey: unlockedKey,
    });
    resetForm();
    setEntries(await listDesktopVaultEntries(unlockedKey));
  };

  if (!unlockedKey) {
    return (
      <div className="scroll-y" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <form onSubmit={handlePinSubmit} className="card" style={{ width: 'min(390px, 100%)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Lock size={20} color="var(--accent)" />
            <div>
              <div style={{ fontWeight: 700, fontSize: 16 }}>
                {pinConfigured === false ? 'Create Vault PIN' : 'Unlock Credentials Vault'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Encrypted AES-256-GCM credentials stored locally offline
              </div>
            </div>
          </div>

          <input
            className="input"
            type="password"
            placeholder={pinConfigured === false ? 'Choose a 4+ digit PIN...' : 'Enter Vault PIN...'}
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            autoFocus
          />

          {authError && <div style={{ color: 'var(--danger)', fontSize: 12 }}>{authError}</div>}

          <button type="submit" className="btn primary" style={{ justifyContent: 'center' }}>
            <ShieldCheck size={15} />
            {pinConfigured === false ? 'Save PIN & Unlock' : 'Unlock with PIN'}
          </button>

          {pinConfigured && window.myspaceDesktop?.platform === 'win32' && (
            <button type="button" onClick={handleWindowsHello} className="btn soft" style={{ justifyContent: 'center' }}>
              <KeyRound size={15} /> Unlock with Windows Hello
            </button>
          )}
        </form>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div className="toolbar" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <KeyRound size={18} color="var(--accent)" />
          <strong style={{ fontSize: 15 }}>Credentials Vault</strong>
          <span className="badge">{entries.length} saved</span>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, width: 200 }}>
            <Search size={13} color="var(--text-muted)" />
            <input className="input" placeholder="Search vault..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <button
            className="btn primary"
            onClick={() => {
              if (showAdd) resetForm();
              else {
                setEditingId(undefined);
                setShowAdd(true);
              }
            }}
          >
            <Plus size={14} /> {showAdd ? 'Close' : 'Add Credential'}
          </button>
          <button className="btn" onClick={() => setUnlockedKey(null)}>
            <Lock size={14} /> Lock
          </button>
        </div>
      </div>

      <div className="scroll-y" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {showAdd && (
          <form onSubmit={handleSaveCred} className="card" style={{ maxWidth: 540, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <strong style={{ fontSize: 14 }}>{editingId ? 'Edit Credential' : 'Quick Save Credential'}</strong>
            <input
              className="input"
              placeholder="Username or Email *"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
            <input
              className="input"
              type="password"
              placeholder="Password *"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button
              type="button"
              className="btn"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => setShowMore((v) => !v)}
            >
              {showMore ? 'Hide details' : 'More details (Title, Website, Notes)'}
            </button>
            {(showMore || editingId) && (
              <>
                <input
                  className="input"
                  placeholder="Title (optional — auto-named if empty)"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
                <input
                  className="input"
                  placeholder="Website or App (e.g. github.com)"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
                <textarea
                  className="textarea"
                  placeholder="Notes (optional)"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="submit" className="btn primary">
                Save Credential
              </button>
              <button type="button" className="btn" onClick={resetForm}>
                Cancel
              </button>
            </div>
          </form>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: 10 }}>
          {filtered.map((item) => {
            const shown = Boolean(revealedIds[item.id]);
            return (
              <div key={item.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <strong style={{ fontSize: 14 }}>{item.title}</strong>
                  <span className="badge">{item.folderName}</span>
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                  {item.payload.username || 'No username'}
                </div>
                {item.payload.url && (
                  <div style={{ fontSize: 11.5, color: 'var(--accent)' }}>{item.payload.url}</div>
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                  <code style={{ flex: 1, fontSize: 12, padding: '4px 8px', borderRadius: 6, background: 'var(--surface-inset)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {shown ? item.payload.password : '••••••••••••'}
                  </code>
                  <button
                    className="btn"
                    style={{ padding: '4px 8px' }}
                    title={shown ? 'Hide password' : 'Reveal password'}
                    onClick={() => setRevealedIds((p) => ({ ...p, [item.id]: !p[item.id] }))}
                  >
                    {shown ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                  <button
                    className="btn soft"
                    style={{ padding: '4px 8px' }}
                    onClick={() => {
                      const secret = item.payload.password;
                      navigator.clipboard?.writeText(secret);
                      setCopiedId(item.id);
                      setTimeout(() => setCopiedId(null), 1800);
                      setTimeout(() => {
                        navigator.clipboard?.readText().then((cur) => {
                          if (cur === secret) navigator.clipboard?.writeText('');
                        }).catch(() => {});
                      }, 30_000);
                    }}
                  >
                    <Copy size={13} /> {copiedId === item.id ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    className="btn"
                    style={{ padding: '4px 7px' }}
                    title="Edit credential"
                    onClick={() => {
                      setEditingId(item.id);
                      setTitle(item.title);
                      setUsername(item.payload.username);
                      setPassword(item.payload.password);
                      setUrl(item.payload.url);
                      setNotes(item.payload.notes);
                      setShowMore(true);
                      setShowAdd(true);
                    }}
                  >
                    <Edit3 size={12} />
                  </button>
                  {confirmDelId === item.id ? (
                    <button
                      className="btn danger-solid"
                      style={{ padding: '4px 7px', fontSize: 11 }}
                      onClick={async () => {
                        await deleteDesktopVaultCredential(item.id);
                        setConfirmDelId(null);
                        setEntries(await listDesktopVaultEntries(unlockedKey));
                      }}
                    >
                      Confirm
                    </button>
                  ) : (
                    <button
                      className="btn danger"
                      style={{ padding: '4px 7px' }}
                      title="Delete credential"
                      onClick={() => setConfirmDelId(item.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

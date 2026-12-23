import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Cloud,
  Copy,
  KeyRound,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Trash2,
  Wifi,
} from 'lucide-react';
import { loadDesktopSettings, saveDesktopSettings } from './desktopRepo';
import {
  DesktopPairedDevice,
  DesktopSyncMode,
  exportDesktopRecoveryKey,
  generateDesktopQrSession,
  getDesktopPendingSyncCount,
  importDesktopRecoveryKey,
  listDesktopPairedDevices,
  persistDesktopPairedPeer,
  revokeDesktopPairedDevice,
  runDesktopSyncCycle,
} from './desktopSyncCoordinator';

export function SyncPairingPanel({ onSynced }: { onSynced: () => void }) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [pairingUri, setPairingUri] = useState('');
  const [lanHost, setLanHost] = useState('127.0.0.1');
  const [lanHosts, setLanHosts] = useState<string[]>([]);
  const [lanPort, setLanPort] = useState(0);
  const [pendingOps, setPendingOps] = useState(0);
  const [pairedDevices, setPairedDevices] = useState<DesktopPairedDevice[]>([]);
  const [syncMode, setSyncMode] = useState<DesktopSyncMode>('disabled');
  const [syncVaultOptIn, setSyncVaultOptIn] = useState(false);
  const [googleClientId, setGoogleClientId] = useState('');
  const [driveEmail, setDriveEmail] = useState<string | null>(null);
  const [recoveryPass, setRecoveryPass] = useState('');
  const [wrappedRecovery, setWrappedRecovery] = useState('');
  const [importRecoveryJson, setImportRecoveryJson] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [statusError, setStatusError] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [sasCode, setSasCode] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);

  const loadInfo = useCallback(async () => {
    const [prefs, paired, lan, email, savedClientId] = await Promise.all([
      loadDesktopSettings(),
      listDesktopPairedDevices(),
      window.myspaceDesktop?.getLanSyncInfo().catch(() => null),
      window.myspaceDesktop?.secureGet('desktop_gdrive_email').catch(() => null),
      window.myspaceDesktop?.secureGet('desktop_gdrive_client_id').catch(() => null),
    ]);
    setSyncMode(prefs.syncMode);
    setSyncVaultOptIn(prefs.syncVaultOptIn);
    setLastSyncedAt(prefs.lastSyncedAt);
    setPairedDevices(paired);
    setPendingOps(await getDesktopPendingSyncCount(prefs.syncMode, prefs.syncVaultOptIn));
    if (lan) {
      setLanHost(lan.host);
      setLanHosts(lan.hosts || [lan.host]);
      setLanPort(lan.port);
    }
    if (email) setDriveEmail(email);
    if (savedClientId) setGoogleClientId(savedClientId);
  }, []);

  useEffect(() => {
    loadInfo();
    const unsubPair = window.myspaceDesktop?.onPairingCompleted(async (peer: any) => {
      const { verifyCode } = await persistDesktopPairedPeer(peer);
      setSasCode(verifyCode);
      setStatusError(false);
      setStatusMsg(`Paired securely with ${peer.deviceName || peer.deviceId}`);
      await loadInfo();
      onSynced();
    });
    return () => {
      unsubPair?.();
    };
  }, [loadInfo, onSynced]);

  const handleModeChange = async (nextMode: DesktopSyncMode) => {
    setSyncMode(nextMode);
    await saveDesktopSettings({ syncMode: nextMode });
    setPendingOps(await getDesktopPendingSyncCount(nextMode, syncVaultOptIn));
    setStatusError(false);
    setStatusMsg(`Sync mode set to ${nextMode.toUpperCase()}.`);
  };

  const handleVaultOptInChange = async (next: boolean) => {
    setSyncVaultOptIn(next);
    await saveDesktopSettings({ syncVaultOptIn: next });
    setPendingOps(await getDesktopPendingSyncCount(syncMode, next));
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    setStatusError(false);
    setStatusMsg('Checking paired devices and encrypted deltas...');
    try {
      const res = await runDesktopSyncCycle(syncMode, syncVaultOptIn);
      if (res.ok) {
        const now = Date.now();
        await saveDesktopSettings({ lastSyncedAt: now });
        setLastSyncedAt(now);
        setStatusError(false);
        setStatusMsg(res.message);
        if (res.pulledOps > 0) onSynced();
      } else {
        setStatusError(true);
        setStatusMsg(res.message);
      }
      await loadInfo();
    } finally {
      setSyncing(false);
    }
  };

  const generateQrCode = async () => {
    const res = await generateDesktopQrSession();
    setLanHost(res.host);
    setLanHosts(res.hosts);
    setLanPort(res.port);
    setPairingUri(res.uri);
    const png = await QRCode.toDataURL(res.uri, { width: 220, margin: 1 });
    setQrDataUrl(png);
    setStatusError(false);
    setStatusMsg(`Pairing QR ready on ${res.host}:${res.port} for 5 minutes.`);
  };

  const confirmAndRevoke = async (deviceId: string) => {
    await revokeDesktopPairedDevice(deviceId);
    setConfirmRevokeId(null);
    setStatusError(false);
    setStatusMsg('Device revoked across both database and LAN trust list.');
    await loadInfo();
  };

  const connectDrive = async () => {
    try {
      await window.myspaceDesktop?.secureSet('desktop_gdrive_client_id', googleClientId.trim());
      const sess = await window.myspaceDesktop?.googleOAuthStart(googleClientId);
      if (sess) {
        await window.myspaceDesktop?.secureSet('desktop_gdrive_session', JSON.stringify(sess));
        await window.myspaceDesktop?.secureSet('desktop_gdrive_email', sess.email);
        setDriveEmail(sess.email);
        setStatusError(false);
        setStatusMsg(`Connected Google Drive: ${sess.email}`);
      }
    } catch (e: any) {
      setStatusError(true);
      setStatusMsg(e?.message || 'Google Drive sign-in was cancelled.');
    }
  };

  const disconnectDrive = async () => {
    await window.myspaceDesktop?.secureSet('desktop_gdrive_session', null);
    await window.myspaceDesktop?.secureSet('desktop_gdrive_email', null);
    setDriveEmail(null);
    setStatusError(false);
    setStatusMsg('Disconnected Google Drive from this desktop.');
  };

  return (
    <div className="scroll-y" style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 900 }}>
      <div className="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <strong style={{ fontSize: 16 }}>Hybrid Multi-Device Sync &amp; Connected Devices</strong>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4 }}>
            LAN Listener: <code>{lanHost}:{lanPort}</code>
            {lanHosts.length > 1 ? ` (+${lanHosts.length - 1} alt IP)` : ''} ·{' '}
            <strong>{syncMode === 'disabled' ? 'Sync Off' : `${pendingOps} pending change(s)`}</strong>
            {lastSyncedAt ? ` · Last synced: ${new Date(lastSyncedAt).toLocaleString()}` : ''}
          </div>
          {statusMsg && (
            <div style={{ color: statusError ? '#c94256' : 'var(--accent)', fontSize: 12.5, fontWeight: 700, marginTop: 6 }}>
              {statusMsg}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn soft" onClick={loadInfo} title="Refresh peer & queue counts">
            <RefreshCw size={14} /> Refresh
          </button>
          <button className="btn primary" disabled={syncing || syncMode === 'disabled'} onClick={handleSyncNow}>
            <CheckCircle2 size={14} /> {syncing ? 'Syncing...' : 'Sync Now'}
          </button>
        </div>
      </div>

      {/* Sync Transport Mode + Vault Opt-in */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <strong style={{ fontSize: 14 }}>Synchronisation Mode</strong>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {(
            [
              ['hybrid', 'Hybrid (Wi-Fi + Google Drive)'],
              ['wifi', 'Local Wi-Fi Only'],
              ['drive', 'Google Drive Only'],
              ['disabled', 'Disabled (Local Only)'],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              className={`btn ${syncMode === k ? 'primary' : ''}`}
              onClick={() => handleModeChange(k)}
            >
              {k === 'wifi' || k === 'hybrid' ? <Wifi size={13} /> : <Cloud size={13} />} {lbl}
            </button>
          ))}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer', marginTop: 2 }}>
          <input
            type="checkbox"
            checked={syncVaultOptIn}
            onChange={(e) => handleVaultOptInChange(e.target.checked)}
          />
          <span>Sync Credentials Vault (end-to-end encrypted opt-in; off by default)</span>
        </label>
      </div>

      {/* Pair New Device QR */}
      <div className="card" style={{ display: 'flex', gap: 18, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 260, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <strong style={{ fontSize: 14.5 }}>Pair Mobile Device via QR Code</strong>
          <p style={{ fontSize: 12.5, color: 'var(--text-muted)', margin: 0 }}>
            Point your Android Camera app at the QR code (opens directly in MySpace), or copy the link into Mobile → Sync &amp; Devices → Pair Desktop.
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn primary" onClick={generateQrCode}>
              <QrCode size={15} /> {qrDataUrl ? 'Regenerate Pairing QR' : 'Pair New Device (Show QR)'}
            </button>
            {pairingUri && (
              <button
                className="btn soft"
                onClick={() => {
                  navigator.clipboard?.writeText(pairingUri);
                  setStatusMsg('Pairing link copied to clipboard.');
                }}
              >
                <Copy size={14} /> Copy Link
              </button>
            )}
          </div>
          {sasCode && (
            <div className="badge" style={{ alignSelf: 'flex-start' }}>
              Verified Confirmation Code: {sasCode}
            </div>
          )}
        </div>
        {qrDataUrl && (
          <div style={{ padding: 10, background: '#fff', borderRadius: 12, border: '1px solid var(--border)' }}>
            <img src={qrDataUrl} alt="MySpace Pairing QR" style={{ width: 176, height: 176, display: 'block' }} />
          </div>
        )}
      </div>

      {/* Paired Devices */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <strong style={{ fontSize: 14 }}>Paired Devices ({pairedDevices.length})</strong>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <ShieldAlert size={14} /> Revoking rejects all future Wi-Fi exchanges immediately without erasing existing local notes.
        </div>
        {pairedDevices.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>No paired devices yet.</div>
        ) : (
          pairedDevices.map((d) => (
            <div
              key={d.device_id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: 10,
                borderRadius: 10,
                background: 'var(--surface-inset)',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Smartphone size={16} color="var(--accent)" />
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13.5 }}>{d.name}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    {d.platform} · {d.trusted ? `Trusted (${d.verify_code || 'verified'})` : 'Revoked'}
                    {d.last_sync_at ? ` · Last: ${new Date(d.last_sync_at).toLocaleTimeString()}` : ''}
                  </div>
                </div>
              </div>
              {d.trusted ? (
                confirmRevokeId === d.device_id ? (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button className="btn danger" onClick={() => confirmAndRevoke(d.device_id)}>
                      Confirm Revoke
                    </button>
                    <button className="btn soft" onClick={() => setConfirmRevokeId(null)}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button className="btn danger" onClick={() => setConfirmRevokeId(d.device_id)}>
                    <Trash2 size={13} /> Revoke Trust
                  </button>
                )
              ) : null}
            </div>
          ))
        )}
      </div>

      {/* Google Drive & Recovery Key */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <strong style={{ fontSize: 14 }}>Google Drive appDataFolder &amp; Encryption Recovery Key</strong>
        {driveEmail ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div className="badge">Connected Account: {driveEmail}</div>
            <button className="btn danger" onClick={disconnectDrive}>Disconnect</button>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              className="input"
              style={{ flex: 1, minWidth: 240 }}
              placeholder="Google OAuth Desktop Client ID (12345.apps.googleusercontent.com)"
              value={googleClientId}
              onChange={(e) => setGoogleClientId(e.target.value)}
            />
            <button className="btn primary" onClick={connectDrive}>Connect Drive</button>
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            className="input"
            type="password"
            style={{ flex: 1, minWidth: 220 }}
            placeholder="Recovery passphrase to wrap or unlock account sync key..."
            value={recoveryPass}
            onChange={(e) => setRecoveryPass(e.target.value)}
          />
          <button
            className="btn soft"
            onClick={async () => {
              if (recoveryPass.trim().length < 6) {
                setStatusError(true);
                setStatusMsg('Use a recovery passphrase with at least 6 characters.');
                return;
              }
              const wrapped = await exportDesktopRecoveryKey(recoveryPass);
              setWrappedRecovery(wrapped);
              navigator.clipboard?.writeText(wrapped);
              setStatusError(false);
              setStatusMsg('Recovery bundle created and copied to clipboard.');
            }}
          >
            <KeyRound size={13} /> Export Recovery Key
          </button>
        </div>

        {wrappedRecovery && (
          <textarea className="input" readOnly rows={2} value={wrappedRecovery} />
        )}

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            className="input"
            style={{ flex: 1, minWidth: 220 }}
            placeholder="Paste recovery JSON from phone to decrypt synced Drive items..."
            value={importRecoveryJson}
            onChange={(e) => setImportRecoveryJson(e.target.value)}
          />
          <button
            className="btn primary"
            onClick={async () => {
              try {
                await importDesktopRecoveryKey(importRecoveryJson.trim(), recoveryPass);
                setImportRecoveryJson('');
                setStatusError(false);
                setStatusMsg('Account sync recovery key imported cleanly.');
              } catch {
                setStatusError(true);
                setStatusMsg('Recovery JSON or passphrase did not match.');
              }
            }}
          >
            Import Recovery Key
          </button>
        </div>
      </div>
    </div>
  );
}

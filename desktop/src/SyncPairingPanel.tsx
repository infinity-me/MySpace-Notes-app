import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Cloud, QrCode, RefreshCw, ShieldAlert, Smartphone, Trash2, Wifi } from 'lucide-react';
import {
  computeSasVerifyCode,
  createPairingQrSession,
  encodePairingQrUri,
  generateAccountSyncKey,
  wrapAccountSyncKeyWithPassphrase,
} from '@shared/sync/deviceIdentity';
import { getDesktopSqlAdapter, getOrCreateDesktopIdentity, persistDesktopDb } from './desktopDb';
import { countPendingSyncOps } from '@shared/sync/opLog';

interface PairedRow {
  device_id: string;
  name: string;
  platform: string;
  public_key_b64: string;
  verify_code: string;
  trusted: number;
  last_sync_at: number | null;
}

export function SyncPairingPanel({ onSynced }: { onSynced: () => void }) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [pairingUri, setPairingUri] = useState<string>('');
  const [lanHost, setLanHost] = useState<string>('127.0.0.1');
  const [lanPort, setLanPort] = useState<number>(0);
  const [pendingOps, setPendingOps] = useState<number>(0);
  const [pairedDevices, setPairedDevices] = useState<PairedRow[]>([]);
  const [syncMode, setSyncMode] = useState<'hybrid' | 'wifi' | 'drive' | 'disabled'>('hybrid');
  const [googleClientId, setGoogleClientId] = useState('');
  const [driveEmail, setDriveEmail] = useState<string | null>(null);
  const [recoveryPass, setRecoveryPass] = useState('');
  const [wrappedRecovery, setWrappedRecovery] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [sasCode, setSasCode] = useState('');

  const loadInfo = useCallback(async () => {
    const adapter = await getDesktopSqlAdapter();
    setPendingOps(await countPendingSyncOps(adapter));
    const rows = await adapter.getAllAsync<PairedRow>('SELECT * FROM paired_devices ORDER BY created_at DESC');
    setPairedDevices(rows);
    const lan = await window.myspaceDesktop?.getLanSyncInfo();
    if (lan) {
      setLanHost(lan.host);
      setLanPort(lan.port);
    }
    const email = await window.myspaceDesktop?.secureGet('desktop_gdrive_email');
    if (email) setDriveEmail(email);
  }, []);

  useEffect(() => {
    loadInfo();
    const unsubPair = window.myspaceDesktop?.onPairingCompleted(async (peer: any) => {
      const adapter = await getDesktopSqlAdapter();
      const identity = await getOrCreateDesktopIdentity();
      const code = computeSasVerifyCode(identity.ed25519PublicB64, peer.ed25519PublicB64 || '', 'paired');
      setSasCode(peer.verifyCode || code);
      await adapter.runAsync(
        `INSERT OR REPLACE INTO paired_devices
         (device_id, name, platform, public_key_b64, verify_code, host, port, last_sync_at, trusted, revoked_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?)`,
        peer.deviceId,
        peer.deviceName || 'Mobile Device',
        peer.platform || 'android',
        peer.ed25519PublicB64 || '',
        peer.verifyCode || code,
        peer.host || '',
        Number(peer.port || 0),
        Date.now(),
        Date.now(),
      );
      await persistDesktopDb();
      setStatusMsg(`Paired securely with ${peer.deviceName || peer.deviceId}`);
      loadInfo();
      onSynced();
    });
    return () => {
      unsubPair?.();
    };
  }, [loadInfo, onSynced]);

  const generateQrCode = async () => {
    const identity = await getOrCreateDesktopIdentity();
    const lan = await window.myspaceDesktop?.getLanSyncInfo();
    const host = lan?.host || lanHost;
    const port = lan?.port || lanPort;
    const session = createPairingQrSession(identity, host, port, 5 * 60_000);
    await window.myspaceDesktop?.startPairingSession(session);
    const uri = encodePairingQrUri(session);
    setPairingUri(uri);
    const png = await QRCode.toDataURL(uri, { width: 220, margin: 1 });
    setQrDataUrl(png);
    setStatusMsg('Temporary single-use QR pairing code active for 5 minutes.');
  };

  const revokeDevice = async (deviceId: string) => {
    const adapter = await getDesktopSqlAdapter();
    await adapter.runAsync(
      'UPDATE paired_devices SET trusted = 0, revoked_at = ? WHERE device_id = ?',
      Date.now(),
      deviceId,
    );
    await persistDesktopDb();
    setStatusMsg('Device revoked. Future connections will be rejected.');
    loadInfo();
  };

  const connectDrive = async () => {
    try {
      const sess = await window.myspaceDesktop?.googleOAuthStart(googleClientId);
      if (sess) {
        await window.myspaceDesktop?.secureSet('desktop_gdrive_session', JSON.stringify(sess));
        await window.myspaceDesktop?.secureSet('desktop_gdrive_email', sess.email);
        setDriveEmail(sess.email);
        setStatusMsg(`Connected Google Drive: ${sess.email}`);
      }
    } catch (e: any) {
      setStatusMsg(e?.message || 'Google Drive connection was cancelled.');
    }
  };

  return (
    <div className="scroll-y" style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 880 }}>
      <div className="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <strong style={{ fontSize: 16 }}>Hybrid Multi-Device Sync & Connected Devices</strong>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 3 }}>
            Local Wi-Fi server listening on <code>{lanHost}:{lanPort}</code> · {pendingOps} pending local changes
          </div>
          {statusMsg && <div style={{ color: 'var(--accent)', fontSize: 12.5, fontWeight: 700, marginTop: 6 }}>{statusMsg}</div>}
        </div>
        <button className="btn primary" onClick={loadInfo}>
          <RefreshCw size={14} /> Refresh Status
        </button>
      </div>

      {/* Sync Transport Mode */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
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
              onClick={() => setSyncMode(k)}
            >
              {k === 'wifi' || k === 'hybrid' ? <Wifi size={13} /> : <Cloud size={13} />} {lbl}
            </button>
          ))}
        </div>
      </div>

      {/* Pair New Device QR */}
      <div className="card" style={{ display: 'flex', gap: 18, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 260, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <strong style={{ fontSize: 14.5 }}>Pair Mobile Device via QR Code</strong>
          <p style={{ fontSize: 12.5, color: 'var(--text-muted)', margin: 0 }}>
            Open MySpace on Android → Sync &amp; Connected Devices → Scan QR Code. Only public Ed25519/X25519 keys and a single-use challenge are shared.
          </p>
          <button className="btn primary" onClick={generateQrCode} style={{ alignSelf: 'flex-start' }}>
            <QrCode size={15} /> {qrDataUrl ? 'Regenerate Pairing QR' : 'Pair New Device (Show QR)'}
          </button>
          {sasCode && (
            <div className="badge" style={{ alignSelf: 'flex-start' }}>
              Verified Confirmation Code: {sasCode}
            </div>
          )}
          {pairingUri && (
            <input className="input" readOnly value={pairingUri} onClick={(e) => (e.target as HTMLInputElement).select()} />
          )}
        </div>
        {qrDataUrl && (
          <div style={{ padding: 10, background: '#fff', borderRadius: 12, border: '1px solid var(--border)' }}>
            <img src={qrDataUrl} alt="MySpace Pairing QR" style={{ width: 180, height: 180, display: 'block' }} />
          </div>
        )}
      </div>

      {/* Paired Devices */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <strong style={{ fontSize: 14 }}>Paired Devices ({pairedDevices.length})</strong>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <ShieldAlert size={14} /> Revoking a device prevents future sync access but cannot erase offline copies already synced to it.
        </div>
        {pairedDevices.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>No paired devices yet.</div>
        ) : (
          pairedDevices.map((d) => (
            <div key={d.device_id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 8, borderRadius: 10, background: 'var(--surface-inset)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Smartphone size={16} color="var(--accent)" />
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13.5 }}>{d.name}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    {d.platform} · {d.trusted ? 'Trusted' : 'Revoked'}
                  </div>
                </div>
              </div>
              {d.trusted ? (
                <button className="btn danger" onClick={() => revokeDevice(d.device_id)}>
                  <Trash2 size={13} /> Revoke Trust
                </button>
              ) : null}
            </div>
          ))
        )}
      </div>

      {/* Google Drive & Recovery Key */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <strong style={{ fontSize: 14 }}>Google Drive appDataFolder &amp; Encryption Recovery Key</strong>
        {driveEmail ? (
          <div className="badge" style={{ alignSelf: 'flex-start' }}>Connected Account: {driveEmail}</div>
        ) : (
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="input"
              placeholder="Google OAuth Desktop Client ID (12345.apps.googleusercontent.com)"
              value={googleClientId}
              onChange={(e) => setGoogleClientId(e.target.value)}
            />
            <button className="btn primary" onClick={connectDrive}>Connect Drive</button>
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            className="input"
            type="password"
            placeholder="Recovery passphrase to wrap account sync key..."
            value={recoveryPass}
            onChange={(e) => setRecoveryPass(e.target.value)}
          />
          <button
            className="btn soft"
            onClick={async () => {
              if (!recoveryPass.trim()) return;
              const wrapped = await wrapAccountSyncKeyWithPassphrase(generateAccountSyncKey(), recoveryPass);
              setWrappedRecovery(wrapped);
            }}
          >
            Generate Encrypted Recovery Bundle
          </button>
        </div>
        {wrappedRecovery && (
          <textarea className="textarea" readOnly rows={2} value={wrappedRecovery} />
        )}
      </div>
    </div>
  );
}

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as Clipboard from 'expo-clipboard';
import { RouteProp, useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { RootStackParamList } from '../types/navigation';
import {
  ArrowLeft,
  CheckCircle2,
  Cloud,
  Copy,
  KeyRound,
  Laptop,
  Pencil,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Trash2,
  Wifi,
  X,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAppData } from '../state/AppDataContext';
import { SyncTransportMode, SyncFrequency } from '../types/models';
import {
  CloudSyncMode,
  fetchNativeSyncStatus,
  recordCloudSyncState,
  triggerNativeOneTimeSync,
  updateCloudSyncSchedule,
} from '../services/syncManager';
import {
  connectGoogleDriveAccount,
  getStoredGoogleSession,
} from '../services/googleDriveBackup';
import {
  getMobilePendingSyncCount,
  runHybridSyncCycle,
} from '../sync/syncCoordinator';
import {
  DiscoveredLanPeer,
  discoverLocalWifiPeers,
  listPairedDevices,
  PairedDeviceRecord,
  pairWithQrPayload,
  renamePairedDevice,
  revokePairedDevice,
  syncWithPairedWifiPeer,
} from '../sync/wifiSync';
import {
  computeSasVerifyCode,
  decodePairingQrUri,
  DeviceIdentitySecrets,
  unwrapAccountSyncKeyWithPassphrase,
  wrapAccountSyncKeyWithPassphrase,
} from '../sync/deviceIdentity';
import {
  getOrCreateAccountSyncKey,
  getOrCreateMobileDeviceIdentity,
  setImportedAccountSyncKey,
} from '../sync/mobileSyncStore';
import { formatReadableDate } from '../utils/date';
import { MorphSurface } from '../components/common/MorphSurface';
import { MorphButton } from '../components/common/MorphButton';
import { QrSvg } from '../components/common/QrSvg';

const TRANSPORT_MODES: Array<{ key: SyncTransportMode; label: string; desc: string }> = [
  {
    key: 'hybrid',
    label: 'Hybrid — Local Wi-Fi + Google Drive',
    desc: 'Uses direct private Wi-Fi sync when devices are together, and encrypted Google Drive away from home.',
  },
  {
    key: 'wifi',
    label: 'Local Wi-Fi Only',
    desc: 'Direct device-to-device sync on your own Wi-Fi network without any cloud storage.',
  },
  {
    key: 'drive',
    label: 'Google Drive Only',
    desc: 'Encrypted changes stored privately in your hidden Drive app space.',
  },
  {
    key: 'disabled',
    label: 'Multi-Device Sync Disabled',
    desc: 'Keep notes strictly on this device only.',
  },
];

const FREQUENCIES: Array<{ key: SyncFrequency; label: string }> = [
  { key: 'launch', label: 'On Launch' },
  { key: 'resume', label: 'On Resume' },
  { key: 'on_change', label: 'On Change' },
  { key: '15m', label: 'Every 15m' },
  { key: '1h', label: 'Hourly' },
  { key: '6h', label: 'Every 6h' },
  { key: '12h', label: 'Every 12h' },
  { key: 'daily', label: 'Daily' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'manual', label: 'Manual Only' },
];

export function SyncCentreScreen() {
  const { settings, tokens, updateSettings } = useTheme();
  const { bumpAll } = useAppData();
  const nav = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'SyncCentre'>>();

  const [driveEmail, setDriveEmail] = useState<string | null>(
    settings.googleDriveConnectedEmail ?? null,
  );
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'succeeded' | 'failed'>(
    settings.cloudSyncLastStatus ?? 'idle',
  );
  const [lastSuccessAt, setLastSuccessAt] = useState<number | null>(
    settings.lastSyncedAt ?? null,
  );
  const [lastAttemptAt, setLastAttemptAt] = useState<number | null>(null);
  const [errorText, setErrorText] = useState<string | null>(
    settings.cloudSyncLastError ?? null,
  );
  const [busyMsg, setBusyMsg] = useState('');
  const [pendingCount, setPendingCount] = useState(0);

  const [deviceIdentity, setDeviceIdentity] = useState<DeviceIdentitySecrets | null>(null);
  const [pairedDevices, setPairedDevices] = useState<PairedDeviceRecord[]>([]);
  const [discoveredPeers, setDiscoveredPeers] = useState<DiscoveredLanPeer[]>([]);
  const [discoveringLan, setDiscoveringLan] = useState(false);

  // Pair device modal
  const [pairModalOpen, setPairModalOpen] = useState(false);
  const [pairInputUri, setPairInputUri] = useState('');
  const [pairingBusy, setPairingBusy] = useState(false);
  const [pairFeedback, setPairFeedback] = useState<string | null>(null);
  const [showMyQr, setShowMyQr] = useState(false);

  // Rename device modal
  const [renameTarget, setRenameTarget] = useState<PairedDeviceRecord | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Recovery key modal
  const [recoveryModalOpen, setRecoveryModalOpen] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState<'export' | 'import'>('export');
  const [recoveryPass, setRecoveryPass] = useState('');
  const [recoveryCodeText, setRecoveryCodeText] = useState('');
  const [recoveryFeedback, setRecoveryFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [sess, nat, pending, idSec, paired] = await Promise.all([
      getStoredGoogleSession().catch(() => null),
      fetchNativeSyncStatus().catch(() => null),
      getMobilePendingSyncCount(
        settings.syncTransportMode ?? 'disabled',
        Boolean(settings.syncVaultOptIn),
      ).catch(() => 0),
      getOrCreateMobileDeviceIdentity().catch(() => null),
      listPairedDevices().catch(() => []),
    ]);
    if (sess?.email) setDriveEmail(sess.email);
    if (nat) {
      setSyncStatus(nat.status);
      if (nat.lastSuccessAt) setLastSuccessAt(nat.lastSuccessAt);
      if (nat.lastAttemptAt) setLastAttemptAt(nat.lastAttemptAt);
      if (nat.errorMessage) setErrorText(nat.errorMessage);
    }
    setPendingCount(pending);
    if (idSec) setDeviceIdentity(idSec);
    setPairedDevices(paired);
  }, [settings.syncTransportMode, settings.syncVaultOptIn]);

  useEffect(() => {
    load();
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Accept incoming myspace://pair?... links from navigation param or OS intent
  useEffect(() => {
    const inspectPairUrl = (url: string | null | undefined) => {
      if (url && url.startsWith('myspace://pair')) {
        setPairInputUri(url);
        setShowMyQr(false);
        setPairFeedback(null);
        setPairModalOpen(true);
      }
    };
    if (route.params?.pairUri) {
      inspectPairUrl(route.params.pairUri);
    }
    Linking.getInitialURL().then(inspectPairUrl).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => inspectPairUrl(url));
    return () => sub.remove();
  }, [route.params?.pairUri]);

  const decodedPreview = useMemo(() => {
    if (!pairInputUri.trim() || !deviceIdentity) return null;
    const dec = decodePairingQrUri(pairInputUri);
    if (!dec.ok) return { error: dec.error };
    const code = computeSasVerifyCode(
      deviceIdentity.ed25519PublicB64,
      dec.payload.edPub,
      dec.payload.challenge,
    );
    return {
      deviceName: dec.payload.deviceName,
      platform: dec.payload.platform,
      host: dec.payload.host,
      port: dec.payload.port,
      verifyCode: code,
    };
  }, [pairInputUri, deviceIdentity]);

  const transportMode = settings.syncTransportMode ?? 'disabled';
  const freq = settings.syncFrequency ?? 'manual';

  const setTransport = async (mode: SyncTransportMode) => {
    await updateSettings({
      syncTransportMode: mode,
      cloudSyncEnabled: mode !== 'disabled',
    });
    if (mode === 'disabled') {
      await updateCloudSyncSchedule({
        mode: 'off',
        wifiOnly: settings.cloudSyncWifiOnly ?? true,
        chargingOnly: settings.cloudSyncChargingOnly ?? false,
      });
    } else if (freq !== 'manual') {
      await updateCloudSyncSchedule({
        mode: freq as CloudSyncMode,
        wifiOnly: settings.cloudSyncWifiOnly ?? true,
        chargingOnly: settings.cloudSyncChargingOnly ?? false,
      });
    }
  };

  const setFrequency = async (nextFreq: SyncFrequency) => {
    await updateSettings({ syncFrequency: nextFreq });
    await updateCloudSyncSchedule({
      mode: transportMode === 'disabled' ? 'off' : (nextFreq as CloudSyncMode),
      wifiOnly: settings.cloudSyncWifiOnly ?? true,
      chargingOnly: settings.cloudSyncChargingOnly ?? false,
    });
  };

  const handleScanNearbyLan = async () => {
    setDiscoveringLan(true);
    try {
      const found = await discoverLocalWifiPeers(2000);
      setDiscoveredPeers(found);
      if (found.length === 0) {
        setBusyMsg(
          'No nearby computer answered on this Wi-Fi network yet. Ensure MySpace Desktop is open on the same Wi-Fi.',
        );
      } else {
        setBusyMsg(`Found ${found.length} nearby MySpace device(s) on your Wi-Fi.`);
      }
    } finally {
      setDiscoveringLan(false);
    }
  };

  const runManualSync = async () => {
    setSyncStatus('syncing');
    setErrorText(null);
    setBusyMsg('Checking trusted devices and encrypted delta queue...');
    try {
      await recordCloudSyncState({ status: 'syncing' });
      const res = await runHybridSyncCycle(transportMode, {
        includeVault: Boolean(settings.syncVaultOptIn),
      });
      if (res.pulledOps > 0) {
        bumpAll();
      }
      if (res.ok && (transportMode === 'drive' || transportMode === 'hybrid') && res.transportUsed === 'drive' && driveEmail) {
        await triggerNativeOneTimeSync().catch(() => {});
      }
      const now = Date.now();
      setLastAttemptAt(now);
      setPendingCount(
        await getMobilePendingSyncCount(transportMode, Boolean(settings.syncVaultOptIn)).catch(() => 0),
      );
      setPairedDevices(await listPairedDevices().catch(() => pairedDevices));

      if (res.ok) {
        setLastSuccessAt(now);
        setSyncStatus('succeeded');
        setErrorText(null);
        setBusyMsg(res.message);
        await updateSettings({
          lastSyncedAt: now,
          cloudSyncLastStatus: 'succeeded',
          cloudSyncLastError: null,
        });
        await recordCloudSyncState({ status: 'succeeded', lastSuccessAt: now });
      } else {
        setSyncStatus('failed');
        setErrorText(res.message);
        setBusyMsg('');
        await updateSettings({
          cloudSyncLastStatus: 'failed',
          cloudSyncLastError: res.message,
        });
        await recordCloudSyncState({ status: 'failed', errorMessage: res.message });
      }
    } catch {
      const msg =
        'Sync could not complete right now. All your notes remain safely stored on this device.';
      setLastAttemptAt(Date.now());
      setSyncStatus('failed');
      setErrorText(msg);
      setBusyMsg('');
      await recordCloudSyncState({ status: 'failed', errorMessage: msg });
    }
  };

  const handleConfirmPair = async () => {
    if (!pairInputUri.trim()) {
      setPairFeedback('Paste a pairing link from MySpace Desktop first.');
      return;
    }
    setPairingBusy(true);
    setPairFeedback(null);
    try {
      const res = await pairWithQrPayload(pairInputUri.trim());
      if (!res.ok) {
        setPairFeedback(res.error || 'Could not pair with that device.');
        return;
      }
      setPairModalOpen(false);
      setPairInputUri('');
      setPairedDevices(await listPairedDevices().catch(() => []));
      Alert.alert(
        'Device Paired',
        `${res.device?.name ?? 'Device'} is now trusted (Verification code: ${res.verifyCode}).`,
      );
    } finally {
      setPairingBusy(false);
    }
  };

  const handleSyncSinglePeer = async (peer: PairedDeviceRecord) => {
    if (!peer.trusted || peer.revokedAt) {
      Alert.alert('Access Revoked', 'This device was disconnected and cannot sync.');
      return;
    }
    setSyncStatus('syncing');
    setBusyMsg(`Exchanging encrypted changes with ${peer.name}...`);
    try {
      const matchedLan = discoveredPeers.find((d) => d.deviceId === peer.deviceId);
      const res = await syncWithPairedWifiPeer(
        matchedLan ? { ...peer, host: matchedLan.host, port: matchedLan.port } : peer,
        {
          includeVault: Boolean(settings.syncVaultOptIn),
          discoveredHosts: matchedLan?.hosts,
        },
      );
      if (!res.ok) {
        setSyncStatus('failed');
        const msg =
          res.error ||
          `Could not reach ${peer.name} on this Wi-Fi network. Make sure MySpace Desktop is open.`;
        setErrorText(msg);
        setBusyMsg('');
        return;
      }
      if (res.pulledOps > 0) bumpAll();
      const now = Date.now();
      setSyncStatus('succeeded');
      setErrorText(null);
      setLastSuccessAt(now);
      setLastAttemptAt(now);
      setPendingCount(
        await getMobilePendingSyncCount(transportMode, Boolean(settings.syncVaultOptIn)).catch(() => 0),
      );
      setPairedDevices(await listPairedDevices().catch(() => []));
      setBusyMsg(
        `Wi-Fi sync with ${peer.name} finished (${res.pushedOps} sent, ${res.pulledOps} received).`,
      );
    } catch {
      setSyncStatus('failed');
      setBusyMsg('Wi-Fi sync could not complete. Your local data is untouched.');
    }
  };

  const handleRevokeDevice = (peer: PairedDeviceRecord) => {
    Alert.alert(
      `Disconnect ${peer.name}?`,
      'Revoking trust stops any future sync with this device immediately. Notes already stored offline on that device stay there until removed manually.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect Device',
          style: 'destructive',
          onPress: async () => {
            await revokePairedDevice(peer.deviceId);
            setPairedDevices(await listPairedDevices().catch(() => []));
          },
        },
      ],
    );
  };

  const handleExportRecoveryKey = async () => {
    if (recoveryPass.trim().length < 6) {
      setRecoveryFeedback('Choose a recovery passphrase with at least 6 characters.');
      return;
    }
    try {
      const key = await getOrCreateAccountSyncKey();
      const wrapped = await wrapAccountSyncKeyWithPassphrase(key, recoveryPass);
      setRecoveryCodeText(wrapped);
      await Clipboard.setStringAsync(wrapped);
      setRecoveryFeedback(
        'Encrypted recovery code created and copied. Save this text and your passphrase somewhere safe.',
      );
    } catch {
      setRecoveryFeedback('Could not create a recovery code right now. Please try again.');
    }
  };

  const handleImportRecoveryKey = async () => {
    if (!recoveryCodeText.trim() || !recoveryPass) {
      setRecoveryFeedback('Enter both the recovery code and its passphrase.');
      return;
    }
    try {
      const unwrapped = await unwrapAccountSyncKeyWithPassphrase(
        recoveryCodeText.trim(),
        recoveryPass,
      );
      await setImportedAccountSyncKey(unwrapped);
      setRecoveryFeedback(
        'Shared encryption key restored successfully. Your devices can now decrypt synced notes.',
      );
      setRecoveryPass('');
    } catch {
      setRecoveryFeedback(
        'That recovery code or passphrase did not match. Double-check both entries and try again.',
      );
    }
  };

  return (
    <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        <View style={styles.header}>
          <Pressable
            onPress={() => nav.goBack()}
            style={[styles.iconBtn, { backgroundColor: tokens.surface }]}
          >
            <ArrowLeft size={18} color={tokens.text} />
          </Pressable>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={[styles.title, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
              Sync & Connected Devices
            </Text>
            <Text style={{ color: tokens.textMuted, fontSize: 12 }}>
              Offline-first private Wi-Fi + encrypted Google Drive
            </Text>
          </View>
        </View>

        <ScrollView contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false}>
          {/* Live Status Summary Dashboard */}
          <MorphSurface variant="elevated" style={{ marginBottom: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              {syncStatus === 'succeeded' ? (
                <CheckCircle2 size={20} color={tokens.success} />
              ) : (
                <RefreshCw size={20} color={tokens.accent} />
              )}
              <View style={{ flex: 1 }}>
                <Text style={{ color: tokens.text, fontWeight: '800', fontSize: 15 }}>
                  {transportMode === 'disabled'
                    ? 'Sync Disabled (Local Only)'
                    : syncStatus === 'syncing'
                    ? 'Synchronising...'
                    : pendingCount > 0 && syncStatus !== 'failed'
                    ? `${pendingCount} Pending Change(s)`
                    : syncStatus === 'succeeded'
                    ? 'Up to Date'
                    : syncStatus === 'failed'
                    ? 'Sync Needs Attention'
                    : 'Ready to Sync'}
                </Text>
                <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                  Last successful: {lastSuccessAt ? formatReadableDate(lastSuccessAt) : 'Not synced yet'}
                  {lastAttemptAt ? ` · Attempted: ${formatReadableDate(lastAttemptAt)}` : ''}
                </Text>
              </View>
              <View style={[styles.countPill, { backgroundColor: tokens.surfaceInset }]}>
                <Text style={{ color: tokens.accent, fontWeight: '800', fontSize: 12 }}>
                  {pendingCount} queued
                </Text>
              </View>
            </View>
            {!!busyMsg && (
              <Text style={{ color: tokens.accent, fontSize: 12.5, fontWeight: '600', marginBottom: 8 }}>
                {busyMsg}
              </Text>
            )}
            {!!errorText && syncStatus === 'failed' && (
              <Text style={{ color: tokens.danger, fontSize: 12, marginBottom: 8 }}>{errorText}</Text>
            )}
            <MorphButton
              label={syncStatus === 'syncing' ? 'Syncing...' : 'Sync Now'}
              variant="primary"
              disabled={syncStatus === 'syncing'}
              onPress={runManualSync}
            />
          </MorphSurface>

          {/* Device Pairing & Nearby Wi-Fi Devices */}
          <Text style={[styles.kicker, { color: tokens.textSecondary }]}>
            PAIRED & NEARBY DEVICES
          </Text>
          <MorphSurface variant="card" style={{ gap: 10, marginBottom: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Smartphone size={18} color={tokens.accent} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 14 }}>
                  {deviceIdentity?.deviceName ?? 'This Phone'}
                </Text>
                <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                  Trusted private device key stored securely offline
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  setPairFeedback(null);
                  setShowMyQr(false);
                  setPairModalOpen(true);
                }}
                style={[styles.pill, { backgroundColor: tokens.accent }]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <QrCode size={14} color={tokens.accentOnAccent} />
                  <Text style={{ color: tokens.accentOnAccent, fontWeight: '700', fontSize: 12 }}>
                    Pair Desktop
                  </Text>
                </View>
              </Pressable>
            </View>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable
                onPress={handleScanNearbyLan}
                disabled={discoveringLan}
                style={[styles.actionMiniBtn, { backgroundColor: tokens.surfaceInset, flex: 1 }]}
              >
                <Wifi size={15} color={tokens.accent} />
                <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 12 }}>
                  {discoveringLan ? 'Searching Wi-Fi...' : 'Find Nearby Desktops'}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setRecoveryFeedback(null);
                  setRecoveryModalOpen(true);
                }}
                style={[styles.actionMiniBtn, { backgroundColor: tokens.surfaceInset, flex: 1 }]}
              >
                <KeyRound size={15} color={tokens.accent} />
                <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 12 }}>
                  Recovery Key
                </Text>
              </Pressable>
            </View>

            {discoveredPeers.length > 0 && (
              <View style={{ gap: 6, marginTop: 2 }}>
                <Text style={{ color: tokens.textSecondary, fontSize: 11, fontWeight: '700' }}>
                  REACHABLE ON CURRENT WI-FI
                </Text>
                {discoveredPeers.map((peer) => {
                  const isPaired = pairedDevices.some(
                    (pd) => pd.deviceId === peer.deviceId && pd.trusted && !pd.revokedAt,
                  );
                  return (
                    <View
                      key={peer.deviceId}
                      style={[styles.peerRow, { backgroundColor: tokens.surfaceInset }]}
                    >
                      <Laptop size={16} color={tokens.accent} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 13 }}>
                          {peer.deviceName}
                        </Text>
                        <Text style={{ color: tokens.textMuted, fontSize: 11 }}>
                          {peer.host} · {isPaired ? 'Paired & ready' : 'Scan QR from desktop to pair'}
                        </Text>
                      </View>
                      {!isPaired && (
                        <Pressable
                          onPress={() => {
                            setPairModalOpen(true);
                            setShowMyQr(false);
                          }}
                          style={[styles.pill, { backgroundColor: tokens.accentSoft }]}
                        >
                          <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 11.5 }}>
                            Enter Code
                          </Text>
                        </Pressable>
                      )}
                    </View>
                  );
                })}
              </View>
            )}

            {pairedDevices.length === 0 ? (
              <View style={[styles.emptyBox, { backgroundColor: tokens.surfaceInset }]}>
                <Text style={{ color: tokens.textMuted, fontSize: 12, textAlign: 'center' }}>
                  No paired devices yet. Open MySpace Desktop → Sync & Pair → Show Pairing QR Code, then paste or scan it here.
                </Text>
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                {pairedDevices.map((dev) => {
                  const revoked = !dev.trusted || Boolean(dev.revokedAt);
                  return (
                    <View
                      key={dev.deviceId}
                      style={[
                        styles.deviceCard,
                        {
                          backgroundColor: tokens.surfaceInset,
                          opacity: revoked ? 0.65 : 1,
                        },
                      ]}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        {dev.platform === 'windows' || dev.platform === 'macos' || dev.platform === 'linux' ? (
                          <Laptop size={18} color={revoked ? tokens.danger : tokens.accent} />
                        ) : (
                          <Smartphone size={18} color={revoked ? tokens.danger : tokens.accent} />
                        )}
                        <View style={{ flex: 1 }}>
                          <Text style={{ color: tokens.text, fontWeight: '800', fontSize: 13.5 }}>
                            {dev.name}
                          </Text>
                          <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                            {revoked ? 'Access revoked' : `Verify code: ${dev.verifyCode}`} ·{' '}
                            {dev.lastSyncAt
                              ? `Last sync: ${formatReadableDate(dev.lastSyncAt)}`
                              : 'Never synced'}
                          </Text>
                        </View>
                      </View>
                      <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                        {!revoked && (
                          <Pressable
                            onPress={() => handleSyncSinglePeer(dev)}
                            style={[styles.pill, { backgroundColor: tokens.accent }]}
                          >
                            <Text style={{ color: tokens.accentOnAccent, fontWeight: '700', fontSize: 11.5 }}>
                              Sync via Wi-Fi
                            </Text>
                          </Pressable>
                        )}
                        <Pressable
                          onPress={() => {
                            setRenameTarget(dev);
                            setRenameDraft(dev.name);
                          }}
                          style={[styles.pill, { backgroundColor: tokens.surface }]}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                            <Pencil size={12} color={tokens.text} />
                            <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 11.5 }}>
                              Rename
                            </Text>
                          </View>
                        </Pressable>
                        {!revoked && (
                          <Pressable
                            onPress={() => handleRevokeDevice(dev)}
                            style={[styles.pill, { backgroundColor: tokens.surface }]}
                          >
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                              <Trash2 size={12} color={tokens.danger} />
                              <Text style={{ color: tokens.danger, fontWeight: '700', fontSize: 11.5 }}>
                                Disconnect
                              </Text>
                            </View>
                          </Pressable>
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </MorphSurface>

          {/* Transport Mode */}
          <Text style={[styles.kicker, { color: tokens.textSecondary }]}>SYNCHRONISATION MODE</Text>
          <MorphSurface variant="card" style={{ gap: 8, marginBottom: 14 }}>
            {TRANSPORT_MODES.map((tm) => {
              const active = transportMode === tm.key;
              return (
                <Pressable
                  key={tm.key}
                  onPress={() => setTransport(tm.key)}
                  style={[
                    styles.modeCard,
                    {
                      backgroundColor: active ? tokens.accentSoft : tokens.surfaceInset,
                      borderColor: active ? tokens.accent : 'transparent',
                      borderWidth: active ? 1.2 : 0,
                    },
                  ]}
                >
                  {tm.key === 'hybrid' || tm.key === 'wifi' ? (
                    <Wifi size={16} color={active ? tokens.accent : tokens.textMuted} />
                  ) : (
                    <Cloud size={16} color={active ? tokens.accent : tokens.textMuted} />
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 13.5 }}>
                      {tm.label}
                    </Text>
                    <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>{tm.desc}</Text>
                  </View>
                </Pressable>
              );
            })}
          </MorphSurface>

          {/* Background Schedule */}
          <Text style={[styles.kicker, { color: tokens.textSecondary }]}>
            REQUESTED SYNC SCHEDULE
          </Text>
          <MorphSurface variant="card" style={{ marginBottom: 14 }}>
            <Text style={{ color: tokens.textMuted, fontSize: 11.5, marginBottom: 8 }}>
              Note: Android battery rules determine exact background timing windows for periodic tasks.
            </Text>
            <View style={styles.chipWrap}>
              {FREQUENCIES.map((f) => {
                const active = freq === f.key;
                return (
                  <Pressable
                    key={f.key}
                    onPress={() => setFrequency(f.key)}
                    style={[
                      styles.pill,
                      { backgroundColor: active ? tokens.accent : tokens.surfaceInset },
                    ]}
                  >
                    <Text
                      style={{
                        color: active ? tokens.accentOnAccent : tokens.text,
                        fontSize: 12,
                        fontWeight: '700',
                      }}
                    >
                      {f.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.switchRow}>
              <Text style={{ color: tokens.text, fontWeight: '600', flex: 1 }}>
                Wi-Fi only for background transfers
              </Text>
              <Switch
                value={settings.cloudSyncWifiOnly ?? true}
                onValueChange={(v) => updateSettings({ cloudSyncWifiOnly: v })}
                trackColor={{ true: tokens.accent }}
              />
            </View>

            <View style={styles.switchRow}>
              <Text style={{ color: tokens.text, fontWeight: '600', flex: 1 }}>
                Sync only while charging
              </Text>
              <Switch
                value={Boolean(settings.cloudSyncChargingOnly)}
                onValueChange={(v) => updateSettings({ cloudSyncChargingOnly: v })}
                trackColor={{ true: tokens.accent }}
              />
            </View>

            <View style={styles.switchRow}>
              <Text style={{ color: tokens.text, fontWeight: '600', flex: 1 }}>
                Sync Credentials Vault (Extra End-to-End Encrypted Opt-in)
              </Text>
              <Switch
                value={Boolean(settings.syncVaultOptIn)}
                onValueChange={(v) => updateSettings({ syncVaultOptIn: v })}
                trackColor={{ true: tokens.accent }}
              />
            </View>
          </MorphSurface>

          {/* Google Account */}
          <Text style={[styles.kicker, { color: tokens.textSecondary }]}>GOOGLE DRIVE</Text>
          <MorphSurface variant="card" style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Cloud size={18} color={tokens.accent} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 14 }}>
                  {driveEmail ? `Connected: ${driveEmail}` : 'Google Drive Private App Space'}
                </Text>
                <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                  Encrypted changes & attachments stored inside your private Drive space.
                </Text>
              </View>
              {!driveEmail && (
                <Pressable
                  onPress={async () => {
                    try {
                      const s = await connectGoogleDriveAccount();
                      setDriveEmail(s.email);
                      await updateSettings({ googleDriveConnectedEmail: s.email });
                    } catch {
                      Alert.alert(
                        'Sign-In Notice',
                        'Complete Google Drive sign-in in Backup & Restore settings.',
                      );
                    }
                  }}
                  style={[styles.pill, { backgroundColor: tokens.accentSoft }]}
                >
                  <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 12 }}>Connect</Text>
                </Pressable>
              )}
            </View>
          </MorphSurface>
        </ScrollView>
      </SafeAreaView>

      {/* Pair Device Modal */}
      <Modal
        visible={pairModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setPairModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: tokens.surface }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
              <Text style={{ color: tokens.text, fontWeight: '800', fontSize: 17, flex: 1 }}>
                Pair with Desktop Device
              </Text>
              <Pressable onPress={() => setPairModalOpen(false)}>
                <X size={20} color={tokens.textMuted} />
              </Pressable>
            </View>

            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
              <Pressable
                onPress={() => setShowMyQr(false)}
                style={[
                  styles.pill,
                  { backgroundColor: !showMyQr ? tokens.accent : tokens.surfaceInset, flex: 1, alignItems: 'center' },
                ]}
              >
                <Text
                  style={{
                    color: !showMyQr ? tokens.accentOnAccent : tokens.text,
                    fontWeight: '700',
                    fontSize: 12,
                  }}
                >
                  Enter Pairing Code
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setShowMyQr(true)}
                style={[
                  styles.pill,
                  { backgroundColor: showMyQr ? tokens.accent : tokens.surfaceInset, flex: 1, alignItems: 'center' },
                ]}
              >
                <Text
                  style={{
                    color: showMyQr ? tokens.accentOnAccent : tokens.text,
                    fontWeight: '700',
                    fontSize: 12,
                  }}
                >
                  This Phone Info
                </Text>
              </Pressable>
            </View>

            {showMyQr ? (
              <View style={{ gap: 10, paddingVertical: 8 }}>
                <View style={[styles.verifyCard, { backgroundColor: tokens.surfaceInset }]}>
                  <Smartphone size={18} color={tokens.accent} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 13 }}>
                      {deviceIdentity?.deviceName || 'This Android Device'}
                    </Text>
                    <Text style={{ color: tokens.textMuted, fontSize: 11.5, marginTop: 2 }}>
                      ID: {deviceIdentity?.deviceId || 'Generating...'}
                    </Text>
                  </View>
                </View>
                <Text style={{ color: tokens.textSecondary, fontSize: 12.5, lineHeight: 18 }}>
                  MySpace Desktop hosts the local encrypted Wi-Fi server so your phone initiates pairing safely without exposing open ports on mobile battery.
                </Text>
                <Text style={{ color: tokens.textMuted, fontSize: 12, lineHeight: 18 }}>
                  1. Open MySpace Desktop → Sync &amp; Devices → Show Pairing QR.{"\n"}
                  2. Scan that QR code using your phone Camera app (it opens directly here), or copy the link into the "Enter Pairing Code" tab.
                </Text>
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                <Text style={{ color: tokens.textMuted, fontSize: 12.5 }}>
                  Scan the temporary QR code shown in MySpace Desktop with your camera app, or paste its pairing link below:
                </Text>
                <TextInput
                  value={pairInputUri}
                  onChangeText={(t) => {
                    setPairInputUri(t);
                    setPairFeedback(null);
                  }}
                  placeholder="myspace://pair?v=2&..."
                  placeholderTextColor={tokens.textMuted}
                  multiline
                  style={[
                    styles.textBox,
                    {
                      backgroundColor: tokens.surfaceInset,
                      color: tokens.text,
                      borderColor: tokens.border,
                    },
                  ]}
                />
                {decodedPreview && !('error' in decodedPreview) && (
                  <View style={[styles.verifyCard, { backgroundColor: tokens.accentSoft }]}>
                    <ShieldAlert size={16} color={tokens.accent} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 12.5 }}>
                        Ready to pair with {decodedPreview.deviceName}
                      </Text>
                      <Text style={{ color: tokens.accent, fontWeight: '800', fontSize: 18, marginTop: 2 }}>
                        Verification Code: {decodedPreview.verifyCode}
                      </Text>
                      <Text style={{ color: tokens.textMuted, fontSize: 11 }}>
                        Confirm that this 6-digit number matches your desktop screen.
                      </Text>
                    </View>
                  </View>
                )}
                {decodedPreview && 'error' in decodedPreview && pairInputUri.trim().length > 10 && (
                  <Text style={{ color: tokens.danger, fontSize: 12 }}>{decodedPreview.error}</Text>
                )}
                {!!pairFeedback && (
                  <Text style={{ color: tokens.danger, fontSize: 12 }}>{pairFeedback}</Text>
                )}
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <MorphButton
                    label="Paste Clipboard"
                    variant="soft"
                    onPress={async () => {
                      const clip = await Clipboard.getStringAsync();
                      if (clip) setPairInputUri(clip);
                    }}
                  />
                  <View style={{ flex: 1 }}>
                    <MorphButton
                      label={pairingBusy ? 'Confirming...' : 'Confirm & Trust'}
                      variant="primary"
                      disabled={pairingBusy}
                      onPress={handleConfirmPair}
                    />
                  </View>
                </View>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Rename Device Modal */}
      <Modal
        visible={Boolean(renameTarget)}
        animationType="fade"
        transparent
        onRequestClose={() => setRenameTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: tokens.surface }]}>
            <Text style={{ color: tokens.text, fontWeight: '800', fontSize: 16, marginBottom: 8 }}>
              Rename Paired Device
            </Text>
            <TextInput
              value={renameDraft}
              onChangeText={setRenameDraft}
              placeholder="e.g. Work Laptop"
              placeholderTextColor={tokens.textMuted}
              style={[
                styles.singleInput,
                { backgroundColor: tokens.surfaceInset, color: tokens.text, borderColor: tokens.border },
              ]}
            />
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <MorphButton label="Cancel" variant="ghost" onPress={() => setRenameTarget(null)} />
              <View style={{ flex: 1 }}>
                <MorphButton
                  label="Save Name"
                  variant="primary"
                  onPress={async () => {
                    if (renameTarget) {
                      await renamePairedDevice(renameTarget.deviceId, renameDraft);
                      setPairedDevices(await listPairedDevices().catch(() => []));
                    }
                    setRenameTarget(null);
                  }}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* Encryption Recovery Key Modal */}
      <Modal
        visible={recoveryModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setRecoveryModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: tokens.surface }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
              <Text style={{ color: tokens.text, fontWeight: '800', fontSize: 17, flex: 1 }}>
                Sync Encryption Recovery Key
              </Text>
              <Pressable onPress={() => setRecoveryModalOpen(false)}>
                <X size={20} color={tokens.textMuted} />
              </Pressable>
            </View>
            <Text style={{ color: tokens.textMuted, fontSize: 12, marginBottom: 10 }}>
              Protected notes stay encrypted even inside Google Drive. Use a recovery passphrase to share or restore access on a new device.
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
              <Pressable
                onPress={() => {
                  setRecoveryMode('export');
                  setRecoveryFeedback(null);
                }}
                style={[
                  styles.pill,
                  {
                    backgroundColor: recoveryMode === 'export' ? tokens.accent : tokens.surfaceInset,
                    flex: 1,
                    alignItems: 'center',
                  },
                ]}
              >
                <Text
                  style={{
                    color: recoveryMode === 'export' ? tokens.accentOnAccent : tokens.text,
                    fontWeight: '700',
                    fontSize: 12,
                  }}
                >
                  Save Recovery Code
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setRecoveryMode('import');
                  setRecoveryFeedback(null);
                }}
                style={[
                  styles.pill,
                  {
                    backgroundColor: recoveryMode === 'import' ? tokens.accent : tokens.surfaceInset,
                    flex: 1,
                    alignItems: 'center',
                  },
                ]}
              >
                <Text
                  style={{
                    color: recoveryMode === 'import' ? tokens.accentOnAccent : tokens.text,
                    fontWeight: '700',
                    fontSize: 12,
                  }}
                >
                  Restore on This Phone
                </Text>
              </Pressable>
            </View>

            <TextInput
              value={recoveryPass}
              onChangeText={setRecoveryPass}
              secureTextEntry
              placeholder="Enter recovery passphrase (6+ characters)"
              placeholderTextColor={tokens.textMuted}
              style={[
                styles.singleInput,
                { backgroundColor: tokens.surfaceInset, color: tokens.text, borderColor: tokens.border },
              ]}
            />

            {recoveryMode === 'import' ? (
              <TextInput
                value={recoveryCodeText}
                onChangeText={setRecoveryCodeText}
                placeholder="Paste your saved recovery code here"
                placeholderTextColor={tokens.textMuted}
                multiline
                style={[
                  styles.textBox,
                  {
                    marginTop: 8,
                    backgroundColor: tokens.surfaceInset,
                    color: tokens.text,
                    borderColor: tokens.border,
                  },
                ]}
              />
            ) : recoveryCodeText ? (
              <Pressable
                onPress={() => Clipboard.setStringAsync(recoveryCodeText)}
                style={[styles.verifyCard, { backgroundColor: tokens.surfaceInset, marginTop: 8 }]}
              >
                <Copy size={15} color={tokens.accent} />
                <Text
                  numberOfLines={3}
                  style={{ color: tokens.text, fontSize: 11.5, flex: 1 }}
                >
                  {recoveryCodeText}
                </Text>
              </Pressable>
            ) : null}

            {!!recoveryFeedback && (
              <Text style={{ color: tokens.accent, fontSize: 12, marginTop: 8 }}>
                {recoveryFeedback}
              </Text>
            )}

            <View style={{ marginTop: 12 }}>
              <MorphButton
                label={
                  recoveryMode === 'export'
                    ? 'Generate & Copy Recovery Code'
                    : 'Unlock Sync Access'
                }
                variant="primary"
                onPress={
                  recoveryMode === 'export' ? handleExportRecoveryKey : handleImportRecoveryKey
                }
              />
            </View>
          </View>
        </View>
      </Modal>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
  },
  scrollPad: {
    paddingHorizontal: 16,
    paddingBottom: 90,
  },
  kicker: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  countPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
  },
  modeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 12,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  pill: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  actionMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  peerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 10,
  },
  deviceCard: {
    padding: 11,
    borderRadius: 12,
  },
  emptyBox: {
    padding: 12,
    borderRadius: 10,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 15, 10, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    borderRadius: 18,
    padding: 16,
  },
  textBox: {
    minHeight: 74,
    maxHeight: 120,
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    fontSize: 12.5,
    textAlignVertical: 'top',
  },
  singleInput: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
  },
  verifyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 12,
  },
});

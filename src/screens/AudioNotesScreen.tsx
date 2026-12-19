import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Sharing from 'expo-sharing';
import {
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
  RecordingPresets,
} from 'expo-audio';
import {
  Archive,
  ArrowLeft,
  Copy,
  EyeOff,
  FileText,
  Folder as FolderIcon,
  Heart,
  Lock,
  Mic,
  MoreVertical,
  Pause,
  Pin,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Share2,
  Square,
  Trash2,
  X,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useSecurity } from '../security/SecurityContext';
import { useAppData } from '../state/AppDataContext';
import { RootStackParamList } from '../types/navigation';
import { AudioNoteRecord, Category, Folder } from '../types/models';
import {
  AudioNoteFilter,
  AudioNoteSort,
  createAudioNote,
  deleteAudioNoteForever,
  duplicateAudioNote,
  InterruptedAudioDraft,
  listAudioNotes,
  loadInterruptedAudioDraft,
  saveInterruptedAudioDraft,
  toggleAudioNoteFlag,
  transcribeAudioNoteToNewNote,
  updateAudioNoteMeta,
} from '../db/audioRepo';
import { listCategories, listFolders } from '../db/foldersRepo';
import {
  prepareRecordingAudioSession,
  requestAudioMicPermission,
  restorePlaybackAudioSession,
} from '../services/audio';
import { formatBytes } from '../services/attachments';
import { formatDurationMs, formatFullDateISO, toDateISO } from '../utils/date';
import { mapAppError } from '../utils/errors';
import { MorphSurface } from '../components/common/MorphSurface';
import { MorphButton } from '../components/common/MorphButton';
import { VoiceTypingModal } from '../components/common/VoiceTypingModal';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const FILTERS: Array<{ key: AudioNoteFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'pinned', label: 'Pinned' },
  { key: 'favourite', label: 'Favourites' },
  { key: 'archived', label: 'Archived' },
  { key: 'hidden', label: 'Hidden' },
  { key: 'locked', label: 'Locked' },
  { key: 'trash', label: 'Trash' },
];

const SORTS: Array<{ key: AudioNoteSort; label: string }> = [
  { key: 'updated_desc', label: 'Recent' },
  { key: 'created_desc', label: 'Newest' },
  { key: 'alpha', label: 'Title A–Z' },
  { key: 'duration_desc', label: 'Longest' },
];

export function AudioNotesScreen() {
  const { tokens } = useTheme();
  const { requestAuthentication } = useSecurity();
  const { bumpNotes } = useAppData();
  const nav = useNavigation<Nav>();
  const route = useRoute<RouteProp<RootStackParamList, 'AudioNotes'>>();

  const [items, setItems] = useState<AudioNoteRecord[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [interruptedDraft, setInterruptedDraft] = useState<InterruptedAudioDraft | null>(null);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<AudioNoteFilter>('all');
  const [sort, setSort] = useState<AudioNoteSort>('updated_desc');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);

  // Active Player state
  const [playingItem, setPlayingItem] = useState<AudioNoteRecord | null>(null);
  const [playbackSpeed, setPlaybackSpeed] = useState(1.0);
  const [waveWidth, setWaveWidth] = useState(220);

  const player = useAudioPlayer(playingItem?.audioUri ?? null, { updateInterval: 150 });
  const playerStatus = useAudioPlayerStatus(player);

  // Recorder Modal state
  const [recorderOpen, setRecorderOpen] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recDurationMs, setRecDurationMs] = useState(0);
  const [liveWave, setLiveWave] = useState<number[]>([]);
  const [recTitleDraft, setRecTitleDraft] = useState('');
  const [recFolderId, setRecFolderId] = useState<string | null>(null);
  const [recCategoryId, setRecCategoryId] = useState<string | null>(null);
  const [recTagsText, setRecTagsText] = useState('');
  const [savingAudio, setSavingAudio] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);
  const [pendingSaveDraft, setPendingSaveDraft] = useState<{
    uri: string;
    durationMs: number;
    waveform: number[];
  } | null>(null);

  // Manage / Rename / Transcribe Modal
  const [manageItem, setManageItem] = useState<AudioNoteRecord | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editTagsText, setEditTagsText] = useState('');
  const [editTranscript, setEditTranscript] = useState('');
  const [editFolderId, setEditFolderId] = useState<string | null>(null);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);

  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true,
  });
  const recState = useAudioRecorderState(recorder, 180);
  const lastDurationRef = useRef(0);
  const autoStartHandledRef = useRef(false);

  const load = useCallback(async () => {
    const [recs, flds, cats, draft] = await Promise.all([
      listAudioNotes({
        query,
        filter,
        sort,
        folderId: selectedFolderId,
      }),
      listFolders(),
      listCategories(),
      loadInterruptedAudioDraft(),
    ]);
    setItems(recs);
    setFolders(flds);
    setCategories(cats);
    setInterruptedDraft(draft);

    if (route.params?.audioId && !playingItem) {
      const match = recs.find((r) => r.id === route.params?.audioId);
      if (match) setPlayingItem(match);
    }
  }, [query, filter, sort, selectedFolderId, route.params?.audioId]);

  useEffect(() => {
    load();
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  useEffect(() => {
    if (route.params?.startRecording && !autoStartHandledRef.current) {
      autoStartHandledRef.current = true;
      setRecorderOpen(true);
      startOrResumeRecording();
    }
  }, [route.params?.startRecording]);

  useEffect(() => {
    if (recState.isRecording) {
      if (recState.durationMillis > 0) {
        lastDurationRef.current = recState.durationMillis;
        setRecDurationMs(recState.durationMillis);
      }
      const db = recState.metering ?? -30;
      const norm = Math.max(0.12, Math.min(1, (db + 60) / 60));
      setLiveWave((prev) => {
        const nextWave = [...prev.slice(-39), norm];
        const draftUri = recorder.uri ?? recState.url;
        if (draftUri && nextWave.length % 10 === 0) {
          saveInterruptedAudioDraft({
            uri: draftUri,
            durationMs: recState.durationMillis || lastDurationRef.current,
            waveform: nextWave,
            recordedAt: Date.now(),
          }).catch(() => {});
        }
        return nextWave;
      });
    }
  }, [recState.isRecording, recState.durationMillis, recState.metering]);

  const handleSelectFilter = async (nextFilter: AudioNoteFilter) => {
    if (nextFilter === 'hidden' || nextFilter === 'locked') {
      const ok = await requestAuthentication('Verify your identity to view private audio notes.');
      if (!ok) return;
    }
    setFilter(nextFilter);
  };

  const handleOpenAudioItem = async (item: AudioNoteRecord) => {
    if (item.isLocked || item.isHidden) {
      const ok = await requestAuthentication('Unlock to play this protected recording.');
      if (!ok) return;
    }
    await restorePlaybackAudioSession().catch(() => {});
    if (playingItem?.id === item.id) {
      if (playerStatus.playing) {
        player.pause();
      } else {
        if (playerStatus.didJustFinish) player.seekTo(0);
        player.play();
      }
      return;
    }
    setPlayingItem(item);
    setPlaybackSpeed(1.0);
    setTimeout(() => {
      try {
        player.play();
      } catch {
        // User can press Play in dock if engine needs extra ms
      }
    }, 120);
  };

  const cyclePlaybackSpeed = () => {
    const speeds = [0.75, 1.0, 1.25, 1.5, 2.0];
    const next = speeds[(speeds.indexOf(playbackSpeed) + 1) % speeds.length];
    setPlaybackSpeed(next);
    player.setPlaybackRate(next);
  };

  const skipSeconds = (delta: number) => {
    const durationSec =
      playerStatus.duration > 0
        ? playerStatus.duration
        : (playingItem?.durationMs ?? 0) / 1000;
    const next = Math.max(0, Math.min(durationSec, (playerStatus.currentTime || 0) + delta));
    player.seekTo(next);
  };

  const startOrResumeRecording = async () => {
    try {
      setRecError(null);
      const ok = await requestAudioMicPermission();
      if (!ok) {
        Alert.alert(
          'Microphone Access Needed',
          'Enable microphone access in Android Settings to record audio notes.',
        );
        return;
      }
      await prepareRecordingAudioSession();
      if (!isPaused) {
        setLiveWave([]);
        lastDurationRef.current = 0;
        setRecDurationMs(0);
        await recorder.prepareToRecordAsync();
      }
      recorder.record();
      setIsPaused(false);
    } catch (e) {
      const friendly = mapAppError(e, 'recording');
      setRecError(friendly.message);
    }
  };

  const pauseRecording = async () => {
    try {
      if (recState.durationMillis > 0) {
        lastDurationRef.current = recState.durationMillis;
        setRecDurationMs(recState.durationMillis);
      }
      recorder.pause();
      setIsPaused(true);
      const uri = recorder.uri ?? recState.url;
      if (uri) {
        await saveInterruptedAudioDraft({
          uri,
          durationMs: recState.durationMillis || lastDurationRef.current,
          waveform: liveWave,
          recordedAt: Date.now(),
        });
      }
    } catch {
      // Non-fatal
    }
  };

  const cancelRecording = async () => {
    try {
      if (recState.isRecording || isPaused) {
        await recorder.stop();
      }
      await restorePlaybackAudioSession();
      await saveInterruptedAudioDraft(null);
    } catch {
      // Ignore cleanup issues
    }
    setIsPaused(false);
    setRecDurationMs(0);
    setLiveWave([]);
    setPendingSaveDraft(null);
    setRecError(null);
    setRecorderOpen(false);
  };

  const stopAndSaveRecording = async () => {
    if (savingAudio) return;
    setSavingAudio(true);
    setRecError(null);
    let stoppedUri = pendingSaveDraft?.uri ?? null;
    let durationMs = pendingSaveDraft?.durationMs ?? Math.max(recState.durationMillis || 0, lastDurationRef.current, recDurationMs);
    let wave = pendingSaveDraft?.waveform ?? liveWave;
    try {
      if (!stoppedUri) {
        const uriBeforeStop = recorder.uri ?? recState.url;
        await recorder.stop();
        await restorePlaybackAudioSession();
        stoppedUri = recorder.uri ?? recState.url ?? uriBeforeStop ?? null;
        if (!stoppedUri) {
          throw new Error('Recording file unavailable');
        }
        // Preserve recorded URI before attempting database persistence so retry never loses audio.
        const capturedDraft = {
          uri: stoppedUri,
          durationMs,
          waveform: wave,
        };
        setPendingSaveDraft(capturedDraft);
        await saveInterruptedAudioDraft({
          uri: stoppedUri,
          durationMs,
          waveform: wave,
          recordedAt: Date.now(),
        }).catch(() => {});
      }
      const tags = recTagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const created = await createAudioNote({
        title: recTitleDraft.trim() || undefined,
        tempUri: stoppedUri,
        durationMs,
        waveform: wave,
        folderId: recFolderId,
        categoryId: recCategoryId,
        tags,
      });
      await saveInterruptedAudioDraft(null).catch(() => {});
      setPendingSaveDraft(null);
      setInterruptedDraft(null);
      setRecorderOpen(false);
      setRecTitleDraft('');
      setRecTagsText('');
      setIsPaused(false);
      setRecDurationMs(0);
      setLiveWave([]);
      setPlayingItem(created);
      bumpNotes();
      await load();
    } catch (e) {
      const friendly = mapAppError(e, 'recording');
      setRecError(friendly.message);
    } finally {
      setSavingAudio(false);
    }
  };

  const recoverDraft = async () => {
    if (!interruptedDraft) return;
    try {
      const restored = await createAudioNote({
        title: `Recovered Recording · ${toDateISO(new Date(interruptedDraft.recordedAt))}`,
        tempUri: interruptedDraft.uri,
        durationMs: interruptedDraft.durationMs,
        waveform: interruptedDraft.waveform,
      });
      await saveInterruptedAudioDraft(null);
      setInterruptedDraft(null);
      setPlayingItem(restored);
      await load();
    } catch {
      await saveInterruptedAudioDraft(null);
      setInterruptedDraft(null);
    }
  };

  const openManageModal = async (item: AudioNoteRecord) => {
    if (item.isLocked || item.isHidden) {
      const ok = await requestAuthentication('Verify your identity to manage this recording.');
      if (!ok) return;
    }
    setManageItem(item);
    setEditTitle(item.title);
    setEditTagsText(item.tags.join(', '));
    setEditTranscript(item.transcript);
    setEditFolderId(item.folderId);
  };

  const saveMetaChanges = async () => {
    if (!manageItem) return;
    await updateAudioNoteMeta(manageItem.id, {
      title: editTitle,
      transcript: editTranscript,
      folderId: editFolderId,
      tags: editTagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    });
    setManageItem(null);
    await load();
  };

  const handleTranscribeToNote = async () => {
    if (!manageItem) return;
    const savedId = await transcribeAudioNoteToNewNote(manageItem.id, editTranscript);
    setManageItem(null);
    bumpNotes();
    await load();
    if (savedId) {
      nav.navigate('NoteEditor', { noteId: savedId });
    }
  };

  const handleShareAudio = async (item: AudioNoteRecord) => {
    try {
      const avail = await Sharing.isAvailableAsync();
      if (!avail) {
        Alert.alert('Share Unavailable', 'Sharing is not supported on this device.');
        return;
      }
      await Sharing.shareAsync(item.audioUri, {
        mimeType: 'audio/mp4',
        dialogTitle: item.title,
      });
    } catch {
      Alert.alert('Could Not Share', 'Please try exporting this recording again.');
    }
  };

  const playingDurationSec = useMemo(() => {
    if (!playingItem) return 0;
    return playerStatus.duration > 0
      ? playerStatus.duration
      : (playingItem.durationMs || 0) / 1000;
  }, [playingItem, playerStatus.duration]);

  const progressRatio =
    playingDurationSec > 0 ? Math.min(1, (playerStatus.currentTime || 0) / playingDurationSec) : 0;

  return (
    <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        {/* Header */}
        <View style={styles.header}>
          <Pressable
            onPress={() => nav.goBack()}
            style={[styles.iconBtn, { backgroundColor: tokens.surface }]}
          >
            <ArrowLeft size={18} color={tokens.text} />
          </Pressable>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={[styles.title, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
              Audio Notes
            </Text>
            <Text style={{ color: tokens.textMuted, fontSize: 12 }}>
              {items.length} recording{items.length === 1 ? '' : 's'}
            </Text>
          </View>
          <Pressable
            onPress={() => setRecorderOpen(true)}
            style={[styles.recordHeaderBtn, { backgroundColor: tokens.accent }]}
          >
            <Mic size={16} color={tokens.accentOnAccent} />
            <Text style={{ color: tokens.accentOnAccent, fontWeight: '700', fontSize: 13 }}>
              Record
            </Text>
          </Pressable>
        </View>

        {/* Search */}
        <View style={[styles.searchBox, { backgroundColor: tokens.surface }]}>
          <Search size={16} color={tokens.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search recordings, transcripts, tags..."
            placeholderTextColor={tokens.textMuted}
            style={[styles.searchInput, { color: tokens.text }]}
          />
          {query.length > 0 && (
            <Pressable onPress={() => setQuery('')}>
              <X size={16} color={tokens.textMuted} />
            </Pressable>
          )}
        </View>

        {/* Filter & Sort Strips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipStrip}
          style={{ maxHeight: 40 }}
        >
          {FILTERS.map((f) => {
            const active = filter === f.key;
            return (
              <Pressable
                key={f.key}
                onPress={() => handleSelectFilter(f.key)}
                style={[
                  styles.filterPill,
                  { backgroundColor: active ? tokens.accent : tokens.surface },
                ]}
              >
                <Text
                  style={{
                    color: active ? tokens.accentOnAccent : tokens.textSecondary,
                    fontSize: 12.5,
                    fontWeight: '700',
                  }}
                >
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.chipStrip, { paddingTop: 6 }]}
          style={{ maxHeight: 40, marginBottom: 4 }}
        >
          {SORTS.map((s) => {
            const active = sort === s.key;
            return (
              <Pressable
                key={s.key}
                onPress={() => setSort(s.key)}
                style={[
                  styles.smallPill,
                  { backgroundColor: active ? tokens.accentSoft : tokens.surfaceInset },
                ]}
              >
                <Text
                  style={{
                    color: active ? tokens.accent : tokens.textSecondary,
                    fontSize: 11.5,
                    fontWeight: '700',
                  }}
                >
                  {s.label}
                </Text>
              </Pressable>
            );
          })}
          {folders.length > 0 && (
            <Pressable
              onPress={() =>
                setSelectedFolderId((curr) =>
                  curr === null ? folders[0].id : null,
                )
              }
              style={[
                styles.smallPill,
                {
                  backgroundColor: selectedFolderId ? tokens.accentSoft : tokens.surfaceInset,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                },
              ]}
            >
              <FolderIcon size={12} color={selectedFolderId ? tokens.accent : tokens.textSecondary} />
              <Text
                style={{
                  color: selectedFolderId ? tokens.accent : tokens.textSecondary,
                  fontSize: 11.5,
                  fontWeight: '700',
                }}
              >
                {selectedFolderId
                  ? folders.find((f) => f.id === selectedFolderId)?.name ?? 'Folder'
                  : 'All Folders'}
              </Text>
            </Pressable>
          )}
        </ScrollView>

        {/* Interrupted Recording Recovery Banner */}
        {interruptedDraft && (
          <MorphSurface variant="elevated" style={{ marginHorizontal: 16, marginBottom: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 13.5 }}>
                  Unsaved Recording Found
                </Text>
                <Text style={{ color: tokens.textSecondary, fontSize: 12 }}>
                  Duration: {formatDurationMs(interruptedDraft.durationMs)}
                </Text>
              </View>
              <Pressable
                onPress={recoverDraft}
                style={[styles.smallPill, { backgroundColor: tokens.accent }]}
              >
                <Text style={{ color: tokens.accentOnAccent, fontWeight: '700', fontSize: 12 }}>
                  Recover
                </Text>
              </Pressable>
              <Pressable
                onPress={async () => {
                  await saveInterruptedAudioDraft(null);
                  setInterruptedDraft(null);
                }}
              >
                <X size={16} color={tokens.textMuted} />
              </Pressable>
            </View>
          </MorphSurface>
        )}

        {/* Audio List */}
        <ScrollView contentContainerStyle={styles.listPad} showsVerticalScrollIndicator={false}>
          {items.length === 0 ? (
            <MorphSurface variant="card" style={{ alignItems: 'center', paddingVertical: 28 }}>
              <Mic size={28} color={tokens.accent} />
              <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 16, marginTop: 10 }}>
                No audio notes here
              </Text>
              <Text style={{ color: tokens.textMuted, fontSize: 13, textAlign: 'center', marginTop: 4 }}>
                Tap Record above to capture voice memos, lectures, or ideas offline.
              </Text>
            </MorphSurface>
          ) : (
            <View style={{ gap: 10 }}>
              {items.map((item) => {
                const isPlayingRow = playingItem?.id === item.id;
                const bars =
                  item.waveform.length > 0
                    ? item.waveform
                    : [0.3, 0.55, 0.4, 0.8, 0.5, 0.7, 0.35, 0.6];
                return (
                  <MorphSurface
                    key={item.id}
                    variant={isPlayingRow ? 'elevated' : 'card'}
                    noPadding
                    style={{ padding: 12 }}
                  >
                    <View style={styles.cardRow}>
                      <Pressable
                        onPress={() => handleOpenAudioItem(item)}
                        style={[
                          styles.playBtn,
                          {
                            backgroundColor: isPlayingRow ? tokens.accent : tokens.accentSoft,
                          },
                        ]}
                      >
                        {isPlayingRow && playerStatus.playing ? (
                          <Pause size={18} color={tokens.accentOnAccent} />
                        ) : (
                          <Play
                            size={18}
                            color={isPlayingRow ? tokens.accentOnAccent : tokens.accent}
                          />
                        )}
                      </Pressable>

                      <Pressable onPress={() => handleOpenAudioItem(item)} style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                          {item.isPinned && <Pin size={12} color={tokens.accent} />}
                          {item.isFavourite && <Heart size={12} color="#C25464" fill="#C25464" />}
                          {item.isLocked && <Lock size={12} color={tokens.warning} />}
                          <Text
                            style={{ color: tokens.text, fontWeight: '700', fontSize: 14.5, flex: 1 }}
                            numberOfLines={1}
                          >
                            {item.title}
                          </Text>
                        </View>
                        <Text style={{ color: tokens.textMuted, fontSize: 11.5, marginTop: 2 }}>
                          {formatDurationMs(item.durationMs)} · {formatFullDateISO(toDateISO(new Date(item.createdAt)))} · {formatBytes(item.sizeBytes)}
                        </Text>

                        <View style={styles.miniWave}>
                          {bars.slice(0, 26).map((amp, i) => (
                            <View
                              key={i}
                              style={{
                                flex: 1,
                                height: Math.max(4, Math.round(amp * 18)),
                                borderRadius: 2,
                                backgroundColor: isPlayingRow ? tokens.accent : tokens.border,
                              }}
                            />
                          ))}
                        </View>

                        {!!item.transcript && (
                          <Text
                            numberOfLines={1}
                            style={{ color: tokens.textSecondary, fontSize: 12, marginTop: 4 }}
                          >
                            {item.transcript}
                          </Text>
                        )}
                      </Pressable>

                      <Pressable onPress={() => openManageModal(item)} hitSlop={10}>
                        <MoreVertical size={18} color={tokens.textMuted} />
                      </Pressable>
                    </View>
                  </MorphSurface>
                );
              })}
            </View>
          )}
        </ScrollView>

        {/* Active Player Bar */}
        {playingItem && (
          <MorphSurface variant="elevated" radius={18} style={styles.playerDock}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: tokens.text, fontWeight: '800', fontSize: 14 }} numberOfLines={1}>
                  {playingItem.title}
                </Text>
                <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                  {formatDurationMs((playerStatus.currentTime || 0) * 1000)} /{' '}
                  {formatDurationMs(playingDurationSec * 1000)}
                </Text>
              </View>
              <Pressable
                onPress={cyclePlaybackSpeed}
                style={[styles.smallPill, { backgroundColor: tokens.surfaceInset, marginRight: 8 }]}
              >
                <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 12 }}>
                  {playbackSpeed}x
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  player.pause();
                  setPlayingItem(null);
                }}
              >
                <X size={18} color={tokens.textMuted} />
              </Pressable>
            </View>

            {/* Interactive Seekable Waveform */}
            <Pressable
              onLayout={(e) => setWaveWidth(Math.max(120, e.nativeEvent.layout.width))}
              onPress={(e) => {
                if (playingDurationSec <= 0) return;
                const ratio = Math.max(0, Math.min(1, e.nativeEvent.locationX / waveWidth));
                player.seekTo(ratio * playingDurationSec);
              }}
              style={styles.seekWaveRow}
            >
              {(playingItem.waveform.length > 0
                ? playingItem.waveform
                : [0.3, 0.6, 0.45, 0.85, 0.5, 0.7, 0.35, 0.6, 0.8, 0.4, 0.55, 0.3]
              )
                .slice(0, 32)
                .map((amp, i, arr) => {
                  const barRatio = i / arr.length;
                  return (
                    <View
                      key={i}
                      style={{
                        flex: 1,
                        height: Math.max(5, Math.round(amp * 26)),
                        borderRadius: 2,
                        backgroundColor:
                          barRatio <= progressRatio ? tokens.accent : tokens.border,
                      }}
                    />
                  );
                })}
            </Pressable>

            <View style={styles.playerControls}>
              <Pressable onPress={() => skipSeconds(-15)} style={styles.skipBtn}>
                <RotateCcw size={18} color={tokens.text} />
                <Text style={{ color: tokens.textMuted, fontSize: 10, fontWeight: '700' }}>15s</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  if (playerStatus.playing) player.pause();
                  else {
                    if (playerStatus.didJustFinish) player.seekTo(0);
                    player.play();
                  }
                }}
                style={[styles.mainPlayCircle, { backgroundColor: tokens.accent }]}
              >
                {playerStatus.playing ? (
                  <Pause size={20} color={tokens.accentOnAccent} />
                ) : (
                  <Play size={20} color={tokens.accentOnAccent} />
                )}
              </Pressable>
              <Pressable onPress={() => skipSeconds(15)} style={styles.skipBtn}>
                <RotateCw size={18} color={tokens.text} />
                <Text style={{ color: tokens.textMuted, fontSize: 10, fontWeight: '700' }}>15s</Text>
              </Pressable>
            </View>
          </MorphSurface>
        )}

        {/* Audio Recorder Modal */}
        <Modal
          visible={recorderOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setRecorderOpen(false)}
        >
          <Pressable style={styles.modalBackdrop} onPress={() => {}}>
            <MorphSurface variant="elevated" radius={22} style={{ padding: 18 }}>
              <View style={styles.modalHeader}>
                <Text style={{ color: tokens.text, fontWeight: '800', fontSize: 18 }}>
                  Voice Recorder
                </Text>
                <Pressable onPress={cancelRecording}>
                  <X size={20} color={tokens.textMuted} />
                </Pressable>
              </View>

              {!!recError && (
                <Text style={{ color: tokens.danger, fontSize: 12.5, marginBottom: 8 }}>
                  {recError}
                </Text>
              )}

              <TextInput
                value={recTitleDraft}
                onChangeText={setRecTitleDraft}
                placeholder="Recording title (optional)"
                placeholderTextColor={tokens.textMuted}
                style={[styles.input, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
              />

              <Text
                style={{
                  color: tokens.accent,
                  fontSize: 32,
                  fontWeight: '800',
                  textAlign: 'center',
                  marginVertical: 10,
                }}
              >
                {formatDurationMs(recDurationMs)}
              </Text>

              {/* Live Waveform */}
              <View style={[styles.seekWaveRow, { height: 42, marginBottom: 14 }]}>
                {(liveWave.length > 0 ? liveWave : new Array(24).fill(0.16)).map((amp, idx) => (
                  <View
                    key={idx}
                    style={{
                      flex: 1,
                      height: Math.max(4, Math.round(amp * 38)),
                      borderRadius: 2,
                      backgroundColor: recState.isRecording ? tokens.accent : tokens.border,
                    }}
                  />
                ))}
              </View>

              {/* Folder & Tags */}
              {folders.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <Pressable
                      onPress={() => setRecFolderId(null)}
                      style={[
                        styles.smallPill,
                        { backgroundColor: !recFolderId ? tokens.accent : tokens.surfaceInset },
                      ]}
                    >
                      <Text
                        style={{
                          color: !recFolderId ? tokens.accentOnAccent : tokens.text,
                          fontSize: 11.5,
                          fontWeight: '700',
                        }}
                      >
                        No Folder
                      </Text>
                    </Pressable>
                    {folders.slice(0, 8).map((f) => (
                      <Pressable
                        key={f.id}
                        onPress={() => setRecFolderId(f.id)}
                        style={[
                          styles.smallPill,
                          {
                            backgroundColor:
                              recFolderId === f.id ? tokens.accent : tokens.surfaceInset,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: recFolderId === f.id ? tokens.accentOnAccent : tokens.text,
                            fontSize: 11.5,
                            fontWeight: '700',
                          }}
                        >
                          {f.name}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>
              )}

              {categories.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {categories.slice(0, 6).map((c) => (
                      <Pressable
                        key={c.id}
                        onPress={() =>
                          setRecCategoryId((curr) => (curr === c.id ? null : c.id))
                        }
                        style={[
                          styles.smallPill,
                          {
                            backgroundColor:
                              recCategoryId === c.id ? tokens.accentSoft : tokens.surfaceInset,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: recCategoryId === c.id ? tokens.accent : tokens.textSecondary,
                            fontSize: 11.5,
                            fontWeight: '700',
                          }}
                        >
                          {c.name}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>
              )}

              <TextInput
                value={recTagsText}
                onChangeText={setRecTagsText}
                placeholder="Tags (comma-separated, optional)"
                placeholderTextColor={tokens.textMuted}
                style={[styles.input, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
              />

              <View style={styles.recControlRow}>
                {pendingSaveDraft ? (
                  <>
                    <MorphButton
                      label="Discard"
                      variant="soft"
                      onPress={cancelRecording}
                      style={{ flex: 1 }}
                    />
                    <MorphButton
                      label={savingAudio ? 'Saving...' : 'Retry Save'}
                      variant="primary"
                      onPress={stopAndSaveRecording}
                      style={{ flex: 1 }}
                    />
                  </>
                ) : !recState.isRecording && !isPaused ? (
                  <MorphButton
                    label="Start Recording"
                    variant="primary"
                    onPress={startOrResumeRecording}
                    style={{ flex: 1 }}
                  />
                ) : (
                  <>
                    <MorphButton
                      label={isPaused ? 'Resume' : 'Pause'}
                      variant="soft"
                      onPress={isPaused ? startOrResumeRecording : pauseRecording}
                      style={{ flex: 1 }}
                    />
                    <MorphButton
                      label={savingAudio ? 'Saving...' : 'Save Recording'}
                      variant="primary"
                      onPress={stopAndSaveRecording}
                      style={{ flex: 1 }}
                    />
                  </>
                )}
              </View>
            </MorphSurface>
          </Pressable>
        </Modal>

        {/* Manage / Edit / Transcribe Modal */}
        <Modal
          visible={Boolean(manageItem)}
          transparent
          animationType="slide"
          onRequestClose={() => setManageItem(null)}
        >
          {manageItem && (
            <Pressable style={styles.modalBackdrop} onPress={() => setManageItem(null)}>
              <Pressable onPress={(e) => e.stopPropagation()} style={{ maxHeight: '88%' }}>
                <MorphSurface variant="elevated" radius={22} style={{ padding: 18 }}>
                  <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                    <View style={styles.modalHeader}>
                      <Text style={{ color: tokens.text, fontWeight: '800', fontSize: 17 }}>
                        Recording Options
                      </Text>
                      <Pressable onPress={() => setManageItem(null)}>
                        <X size={20} color={tokens.textMuted} />
                      </Pressable>
                    </View>

                    <TextInput
                      value={editTitle}
                      onChangeText={setEditTitle}
                      placeholder="Recording title"
                      placeholderTextColor={tokens.textMuted}
                      style={[styles.input, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                    />
                    <TextInput
                      value={editTagsText}
                      onChangeText={setEditTagsText}
                      placeholder="Tags (comma-separated)"
                      placeholderTextColor={tokens.textMuted}
                      style={[styles.input, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                    />
                    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
                      <TextInput
                        value={editTranscript}
                        onChangeText={setEditTranscript}
                        placeholder="Optional transcript or voice notes..."
                        placeholderTextColor={tokens.textMuted}
                        multiline
                        style={[
                          styles.input,
                          { flex: 1, backgroundColor: tokens.surfaceInset, color: tokens.text, minHeight: 74 },
                        ]}
                      />
                      <Pressable
                        onPress={() => setVoiceModalOpen(true)}
                        style={[styles.iconBtn, { backgroundColor: tokens.accentSoft, marginTop: 2 }]}
                      >
                        <Mic size={16} color={tokens.accent} />
                      </Pressable>
                    </View>

                    {/* Quick Flags & Export */}
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                      <Pressable
                        onPress={async () => {
                          await toggleAudioNoteFlag(manageItem.id, 'is_pinned', !manageItem.isPinned);
                          setManageItem({ ...manageItem, isPinned: !manageItem.isPinned });
                          load();
                        }}
                        style={[
                          styles.actionChip,
                          {
                            backgroundColor: manageItem.isPinned
                              ? tokens.accentSoft
                              : tokens.surfaceInset,
                          },
                        ]}
                      >
                        <Pin size={13} color={tokens.accent} />
                        <Text style={{ color: tokens.text, fontSize: 12, fontWeight: '600' }}>
                          {manageItem.isPinned ? 'Unpin' : 'Pin'}
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={async () => {
                          await toggleAudioNoteFlag(
                            manageItem.id,
                            'is_favourite',
                            !manageItem.isFavourite,
                          );
                          setManageItem({ ...manageItem, isFavourite: !manageItem.isFavourite });
                          load();
                        }}
                        style={[
                          styles.actionChip,
                          {
                            backgroundColor: manageItem.isFavourite
                              ? tokens.accentSoft
                              : tokens.surfaceInset,
                          },
                        ]}
                      >
                        <Heart size={13} color="#C25464" />
                        <Text style={{ color: tokens.text, fontSize: 12, fontWeight: '600' }}>
                          Favourite
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={async () => {
                          await toggleAudioNoteFlag(
                            manageItem.id,
                            'is_archived',
                            !manageItem.isArchived,
                          );
                          setManageItem(null);
                          load();
                        }}
                        style={[styles.actionChip, { backgroundColor: tokens.surfaceInset }]}
                      >
                        <Archive size={13} color={tokens.text} />
                        <Text style={{ color: tokens.text, fontSize: 12, fontWeight: '600' }}>
                          {manageItem.isArchived ? 'Unarchive' : 'Archive'}
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={async () => {
                          await toggleAudioNoteFlag(
                            manageItem.id,
                            'is_hidden',
                            !manageItem.isHidden,
                          );
                          setManageItem(null);
                          load();
                        }}
                        style={[styles.actionChip, { backgroundColor: tokens.surfaceInset }]}
                      >
                        <EyeOff size={13} color={tokens.text} />
                        <Text style={{ color: tokens.text, fontSize: 12, fontWeight: '600' }}>
                          {manageItem.isHidden ? 'Unhide' : 'Hide'}
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={async () => {
                          await toggleAudioNoteFlag(
                            manageItem.id,
                            'is_locked',
                            !manageItem.isLocked,
                          );
                          setManageItem({ ...manageItem, isLocked: !manageItem.isLocked });
                          load();
                        }}
                        style={[styles.actionChip, { backgroundColor: tokens.surfaceInset }]}
                      >
                        <Lock size={13} color={tokens.warning} />
                        <Text style={{ color: tokens.text, fontSize: 12, fontWeight: '600' }}>
                          {manageItem.isLocked ? 'Unlock' : 'Lock'}
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={async () => {
                          await duplicateAudioNote(manageItem.id);
                          setManageItem(null);
                          load();
                        }}
                        style={[styles.actionChip, { backgroundColor: tokens.surfaceInset }]}
                      >
                        <Copy size={13} color={tokens.text} />
                        <Text style={{ color: tokens.text, fontSize: 12, fontWeight: '600' }}>
                          Duplicate
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => handleShareAudio(manageItem)}
                        style={[styles.actionChip, { backgroundColor: tokens.accentSoft }]}
                      >
                        <Share2 size={13} color={tokens.accent} />
                        <Text style={{ color: tokens.accent, fontSize: 12, fontWeight: '700' }}>
                          Share / Export
                        </Text>
                      </Pressable>
                    </View>

                    <View style={{ gap: 8 }}>
                      <MorphButton label="Save Changes" variant="primary" onPress={saveMetaChanges} />
                      <MorphButton
                        label="Create Companion Text Note"
                        variant="soft"
                        onPress={handleTranscribeToNote}
                      />
                      {manageItem.isDeleted ? (
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <MorphButton
                            label="Restore"
                            variant="soft"
                            onPress={async () => {
                              await toggleAudioNoteFlag(manageItem.id, 'is_deleted', false);
                              setManageItem(null);
                              load();
                            }}
                            style={{ flex: 1 }}
                          />
                          <MorphButton
                            label="Delete Forever"
                            variant="danger"
                            onPress={async () => {
                              if (playingItem?.id === manageItem.id) {
                                player.pause();
                                setPlayingItem(null);
                              }
                              await deleteAudioNoteForever(manageItem.id);
                              setManageItem(null);
                              load();
                            }}
                            style={{ flex: 1 }}
                          />
                        </View>
                      ) : (
                        <MorphButton
                          label="Move to Trash"
                          variant="danger"
                          onPress={async () => {
                            if (playingItem?.id === manageItem.id) {
                              player.pause();
                              setPlayingItem(null);
                            }
                            await toggleAudioNoteFlag(manageItem.id, 'is_deleted', true);
                            setManageItem(null);
                            load();
                          }}
                        />
                      )}
                    </View>
                  </ScrollView>
                </MorphSurface>
              </Pressable>
            </Pressable>
          )}
        </Modal>

        <VoiceTypingModal
          visible={voiceModalOpen}
          title="Voice Transcript"
          onClose={() => setVoiceModalOpen(false)}
          onInsertText={(text) =>
            setEditTranscript((prev) => (prev.trim() ? `${prev.trimEnd()} ${text}` : text))
          }
        />
      </SafeAreaView>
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
    fontSize: 21,
    fontWeight: '700',
  },
  recordHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 2,
  },
  chipStrip: {
    paddingHorizontal: 16,
    gap: 8,
    alignItems: 'center',
  },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  smallPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  listPad: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 170,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  playBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniWave: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    height: 20,
    marginTop: 6,
  },
  playerDock: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 14,
    padding: 14,
  },
  seekWaveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 28,
  },
  playerControls: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 26,
    marginTop: 10,
  },
  skipBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  mainPlayCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,18,0.5)',
    justifyContent: 'flex-end',
    padding: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  input: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    fontSize: 14,
    marginBottom: 8,
  },
  recControlRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  actionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
  },
});

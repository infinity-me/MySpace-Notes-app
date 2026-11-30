import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import * as Sharing from 'expo-sharing';
import {
  RecordingPresets,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  ExternalLink,
  FileText,
  ImagePlus,
  Link2,
  Mic,
  Paperclip,
  Pause,
  Play,
  Square,
  Trash2,
  X,
} from 'lucide-react-native';
import { AttachmentItem, LinkPreviewItem } from '../../types/models';
import { useTheme } from '../../theme/ThemeContext';
import {
  attachUrlWithPreview,
  formatBytes,
  pickAndAttachDocuments,
  pickAndAttachImages,
  previewLocalFile,
} from '../../services/attachments';
import {
  prepareRecordingAudioSession,
  requestAudioMicPermission,
  restorePlaybackAudioSession,
  saveRecordedAudioAttachment,
} from '../../services/audio';
import {
  deleteAttachmentRecord,
  deleteLinkPreviewRecord,
  reorderAttachments,
  SaveNoteInput,
  updateAttachmentMeta,
} from '../../db/notesRepo';
import { formatDurationMs } from '../../utils/date';
import { mapAppError } from '../../utils/errors';
import { MorphSurface } from '../common/MorphSurface';

interface AttachmentStripProps {
  noteId: string;
  attachments: AttachmentItem[];
  links: LinkPreviewItem[];
  onRefreshAttachments: () => Promise<void>;
  onEnsureNoteSaved?: () => Promise<void>;
  parentContext?: Partial<SaveNoteInput>;
  autoOpenRecorder?: boolean;
  autoOpenPicker?: boolean;
}

function AudioAttachmentRow({
  item,
  onDelete,
  onUpdateMeta,
}: {
  item: AttachmentItem;
  onDelete: () => void;
  onUpdateMeta: (patch: { name?: string; transcript?: string }) => void;
}) {
  const { tokens } = useTheme();
  const player = useAudioPlayer(item.uri, { updateInterval: 200 });
  const status = useAudioPlayerStatus(player);
  const [speed, setSpeed] = useState(1.0);
  const [editing, setEditing] = useState(false);
  const [nameDraft, setNameDraft] = useState(item.name.replace(/\.m4a$/i, ''));
  const [transcriptDraft, setTranscriptDraft] = useState(item.transcript ?? '');

  const cycleSpeed = () => {
    const speeds = [0.75, 1.0, 1.25, 1.5, 2.0];
    const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length];
    setSpeed(next);
    player.setPlaybackRate(next);
  };

  const bars = item.waveform && item.waveform.length > 0
    ? item.waveform
    : [0.3, 0.6, 0.45, 0.85, 0.5, 0.7, 0.35, 0.6, 0.8, 0.4, 0.55, 0.3];

  const durationSec = status.duration > 0 ? status.duration : (item.durationMs || 0) / 1000;
  const progress = durationSec > 0 ? Math.min(1, status.currentTime / durationSec) : 0;

  return (
    <MorphSurface variant="card" noPadding style={styles.audioCard}>
      <View style={styles.audioTopRow}>
        <Pressable
          onPress={() => {
            if (status.playing) player.pause();
            else {
              if (status.didJustFinish || (durationSec > 0 && status.currentTime >= durationSec - 0.1)) {
                player.seekTo(0);
              }
              player.play();
            }
          }}
          style={[styles.playCircle, { backgroundColor: tokens.accent }]}
        >
          {status.playing ? (
            <Pause size={16} color={tokens.accentOnAccent} />
          ) : (
            <Play size={16} color={tokens.accentOnAccent} />
          )}
        </Pressable>

        <View style={{ flex: 1 }}>
          <Pressable onPress={() => setEditing((e) => !e)}>
            <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 13.5 }} numberOfLines={1}>
              {item.name}
            </Text>
          </Pressable>
          <View style={styles.waveformRow}>
            {bars.slice(0, 24).map((amp, i) => {
              const activeBar = i / Math.min(bars.length, 24) <= progress;
              return (
                <View
                  key={i}
                  style={{
                    flex: 1,
                    height: Math.max(4, Math.round(amp * 22)),
                    borderRadius: 2,
                    backgroundColor: activeBar ? tokens.accent : tokens.border,
                  }}
                />
              );
            })}
          </View>
          <Text style={{ color: tokens.textMuted, fontSize: 11 }}>
            {formatDurationMs(status.currentTime * 1000)} / {formatDurationMs(durationSec * 1000)}
          </Text>
        </View>

        <Pressable
          onPress={cycleSpeed}
          style={[styles.speedPill, { backgroundColor: tokens.surfaceInset }]}
        >
          <Text style={{ color: tokens.text, fontSize: 11.5, fontWeight: '700' }}>
            {speed}x
          </Text>
        </Pressable>

        <Pressable onPress={onDelete} hitSlop={8}>
          <Trash2 size={16} color={tokens.danger} />
        </Pressable>
      </View>

      {editing && (
        <View style={[styles.audioEditBox, { borderTopColor: tokens.divider }]}>
          <TextInput
            value={nameDraft}
            onChangeText={setNameDraft}
            placeholder="Recording name"
            placeholderTextColor={tokens.textMuted}
            style={[styles.miniInput, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
          />
          <TextInput
            value={transcriptDraft}
            onChangeText={setTranscriptDraft}
            placeholder="Optional transcription / notes…"
            placeholderTextColor={tokens.textMuted}
            multiline
            style={[styles.miniInput, { backgroundColor: tokens.surfaceInset, color: tokens.text, minHeight: 50 }]}
          />
          <Pressable
            onPress={() => {
              onUpdateMeta({
                name: `${nameDraft.trim() || 'Voice Note'}.m4a`,
                transcript: transcriptDraft,
              });
              setEditing(false);
            }}
            style={[styles.saveSmallBtn, { backgroundColor: tokens.accent }]}
          >
            <Text style={{ color: tokens.accentOnAccent, fontWeight: '700', fontSize: 12 }}>
              Save Details
            </Text>
          </Pressable>
        </View>
      )}
    </MorphSurface>
  );
}

export function AttachmentStrip({
  noteId,
  attachments,
  links,
  onRefreshAttachments,
  onEnsureNoteSaved,
  parentContext,
  autoOpenRecorder = false,
  autoOpenPicker = false,
}: AttachmentStripProps) {
  const { tokens } = useTheme();
  const [recorderOpen, setRecorderOpen] = useState(autoOpenRecorder);
  const [isPaused, setIsPaused] = useState(false);
  const [liveWave, setLiveWave] = useState<number[]>([]);
  const [savingAudio, setSavingAudio] = useState(false);
  const [displayDurationMs, setDisplayDurationMs] = useState(0);
  const [recError, setRecError] = useState<string | null>(null);
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkInput, setLinkInput] = useState('');
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [captionEditingId, setCaptionEditingId] = useState<string | null>(null);
  const [captionDraft, setCaptionDraft] = useState('');

  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true,
  });
  const recState = useAudioRecorderState(recorder, 180);
  const didAutoPickRef = useRef(false);
  const lastDurationRef = useRef(0);
  const pendingSaveRef = useRef<{
    uri: string;
    durationMs: number;
    waveform: number[];
  } | null>(null);

  useEffect(() => {
    if (autoOpenPicker && !didAutoPickRef.current) {
      didAutoPickRef.current = true;
      handlePickDocument();
    }
  }, [autoOpenPicker]);

  useEffect(() => {
    if (recState.isRecording) {
      if (recState.durationMillis > 0) {
        lastDurationRef.current = recState.durationMillis;
        setDisplayDurationMs(recState.durationMillis);
      }
      const db = recState.metering ?? -30;
      const norm = Math.max(0.12, Math.min(1, (db + 60) / 60));
      setLiveWave((prev) => [...prev.slice(-31), norm]);
    }
  }, [recState.isRecording, recState.durationMillis, recState.metering]);

  const images = attachments.filter((a) => a.type === 'image');
  const docs = attachments.filter((a) => a.type === 'pdf' || a.type === 'document');
  const audios = attachments.filter((a) => a.type === 'audio');

  const handleAddImages = async (fromCamera: boolean) => {
    try {
      await onEnsureNoteSaved?.();
      const res = await pickAndAttachImages(
        noteId,
        fromCamera,
        attachments.length,
        parentContext,
      );
      if (res.error) Alert.alert('Notice', res.error);
      if (res.items.length > 0) await onRefreshAttachments();
    } catch (e) {
      const friendly = mapAppError(e, 'attachment');
      Alert.alert(friendly.title, friendly.message);
    }
  };

  const handlePickDocument = async () => {
    try {
      await onEnsureNoteSaved?.();
      const res = await pickAndAttachDocuments(
        noteId,
        attachments.length,
        parentContext,
      );
      if (res.error) Alert.alert('Notice', res.error);
      if (res.items.length > 0) await onRefreshAttachments();
    } catch (e) {
      const friendly = mapAppError(e, 'attachment');
      Alert.alert(friendly.title, friendly.message);
    }
  };

  const startOrResumeRecording = async () => {
    try {
      setRecError(null);
      pendingSaveRef.current = null;
      const ok = await requestAudioMicPermission();
      if (!ok) {
        Alert.alert(
          'Microphone Permission Needed',
          'Enable microphone access in Android Settings to record voice notes.',
        );
        return;
      }
      await prepareRecordingAudioSession();
      if (!isPaused) {
        setLiveWave([]);
        lastDurationRef.current = 0;
        setDisplayDurationMs(0);
        await recorder.prepareToRecordAsync();
      }
      recorder.record();
      setIsPaused(false);
    } catch (e) {
      const friendly = mapAppError(e, 'recording');
      setRecError(friendly.message);
    }
  };

  const pauseRecording = () => {
    if (recState.durationMillis > 0) {
      lastDurationRef.current = recState.durationMillis;
      setDisplayDurationMs(recState.durationMillis);
    }
    recorder.pause();
    setIsPaused(true);
  };

  const persistPendingAudio = async (payload: {
    uri: string;
    durationMs: number;
    waveform: number[];
  }) => {
    setSavingAudio(true);
    setRecError(null);
    try {
      await onEnsureNoteSaved?.();
      await saveRecordedAudioAttachment({
        noteId,
        tempUri: payload.uri,
        durationMs: payload.durationMs,
        waveform: payload.waveform,
        sortOrder: attachments.length,
        parentContext,
      });
      pendingSaveRef.current = null;
      lastDurationRef.current = 0;
      setDisplayDurationMs(0);
      setIsPaused(false);
      setRecorderOpen(false);
      await onRefreshAttachments();
    } catch (e) {
      const friendly = mapAppError(e, 'recording');
      setRecError(friendly.message);
      Alert.alert(friendly.title, friendly.message);
    } finally {
      setSavingAudio(false);
    }
  };

  const stopAndSaveRecording = async () => {
    if (savingAudio) return;
    try {
      if (pendingSaveRef.current) {
        await persistPendingAudio(pendingSaveRef.current);
        return;
      }
      const durationMs = Math.max(recState.durationMillis || 0, lastDurationRef.current);
      const uriBeforeStop = recorder.uri ?? recState.url;
      await recorder.stop();
      await restorePlaybackAudioSession();
      const uri = recorder.uri ?? recState.url ?? uriBeforeStop;
      if (!uri) {
        setRecError('No audio was captured. Tap Record and try again.');
        return;
      }
      const payload = {
        uri,
        durationMs,
        waveform: [...liveWave],
      };
      pendingSaveRef.current = payload;
      await persistPendingAudio(payload);
    } catch (e) {
      const friendly = mapAppError(e, 'recording');
      setRecError(friendly.message);
      Alert.alert(friendly.title, friendly.message);
    }
  };

  const handleAddLink = async () => {
    if (!linkInput.trim()) return;
    try {
      await onEnsureNoteSaved?.();
      await attachUrlWithPreview(noteId, linkInput, parentContext);
      setLinkInput('');
      setLinkModalOpen(false);
      await onRefreshAttachments();
    } catch (e) {
      const friendly = mapAppError(e, 'attachment');
      Alert.alert(friendly.title, friendly.message);
    }
  };

  const handleMoveImage = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= images.length) return;
    const reorderedImages = [...images];
    const [moved] = reorderedImages.splice(index, 1);
    reorderedImages.splice(target, 0, moved);
    const otherIds = attachments.filter((a) => a.type !== 'image').map((a) => a.id);
    await reorderAttachments(noteId, [...reorderedImages.map((i) => i.id), ...otherIds]);
    await onRefreshAttachments();
  };

  return (
    <View style={styles.root}>
      {/* Compact Add Media / Attachments Action Bar */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.addStrip}
      >
        <Pressable
          onPress={() => handleAddImages(false)}
          style={[styles.addBtn, { backgroundColor: tokens.surfaceInset }]}
        >
          <ImagePlus size={15} color={tokens.accent} />
          <Text style={[styles.addBtnText, { color: tokens.text }]}>Photos</Text>
        </Pressable>
        <Pressable
          onPress={() => handleAddImages(true)}
          style={[styles.addBtn, { backgroundColor: tokens.surfaceInset }]}
        >
          <Camera size={15} color={tokens.accent} />
          <Text style={[styles.addBtnText, { color: tokens.text }]}>Camera</Text>
        </Pressable>
        <Pressable
          onPress={handlePickDocument}
          style={[styles.addBtn, { backgroundColor: tokens.surfaceInset }]}
        >
          <Paperclip size={15} color={tokens.accent} />
          <Text style={[styles.addBtnText, { color: tokens.text }]}>PDF / File</Text>
        </Pressable>
        <Pressable
          onPress={() => setRecorderOpen((v) => !v)}
          style={[
            styles.addBtn,
            {
              backgroundColor: recorderOpen ? tokens.accentSoft : tokens.surfaceInset,
            },
          ]}
        >
          <Mic size={15} color={tokens.accent} />
          <Text style={[styles.addBtnText, { color: tokens.text }]}>Voice Note</Text>
        </Pressable>
        <Pressable
          onPress={() => setLinkModalOpen(true)}
          style={[styles.addBtn, { backgroundColor: tokens.surfaceInset }]}
        >
          <Link2 size={15} color={tokens.accent} />
          <Text style={[styles.addBtnText, { color: tokens.text }]}>Web Link</Text>
        </Pressable>
      </ScrollView>

      {/* Built-in Voice Recorder Panel */}
      {recorderOpen && (
        <MorphSurface variant="card" style={styles.recBox}>
          <View style={styles.recHeader}>
            <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 14 }}>
              {savingAudio
                ? 'Saving Recording…'
                : recState.isRecording
                ? 'Recording Voice Note…'
                : isPaused
                ? 'Recording Paused'
                : 'Ready to Record'}
            </Text>
            <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 14 }}>
              {formatDurationMs(
                Math.max(recState.durationMillis || 0, displayDurationMs),
              )}
            </Text>
          </View>

          {recError && (
            <View
              style={{
                backgroundColor: tokens.dangerSoft,
                borderRadius: 9,
                paddingHorizontal: 10,
                paddingVertical: 7,
                marginBottom: 8,
              }}
            >
              <Text style={{ color: tokens.danger, fontSize: 12, fontWeight: '600' }}>
                {recError}
              </Text>
            </View>
          )}

          <View style={styles.liveWave}>
            {Array.from({ length: 24 }).map((_, i) => {
              const amp = liveWave[liveWave.length - 24 + i] ?? 0.14;
              return (
                <View
                  key={i}
                  style={{
                    flex: 1,
                    height: Math.max(4, Math.round(amp * 28)),
                    borderRadius: 2,
                    backgroundColor: recState.isRecording ? tokens.accent : tokens.border,
                  }}
                />
              );
            })}
          </View>

          <View style={styles.recControls}>
            {!recState.isRecording ? (
              <Pressable
                onPress={startOrResumeRecording}
                style={[styles.recAction, { backgroundColor: tokens.accent }]}
              >
                <Mic size={15} color={tokens.accentOnAccent} />
                <Text style={{ color: tokens.accentOnAccent, fontWeight: '700', fontSize: 13 }}>
                  {isPaused ? 'Resume' : 'Record'}
                </Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={pauseRecording}
                style={[styles.recAction, { backgroundColor: tokens.warningSoft }]}
              >
                <Pause size={15} color={tokens.warning} />
                <Text style={{ color: tokens.warning, fontWeight: '700', fontSize: 13 }}>
                  Pause
                </Text>
              </Pressable>
            )}
            {(recState.isRecording || isPaused || displayDurationMs > 0 || Boolean(pendingSaveRef.current)) && (
              <Pressable
                onPress={stopAndSaveRecording}
                disabled={savingAudio}
                style={[styles.recAction, { backgroundColor: tokens.successSoft, opacity: savingAudio ? 0.6 : 1 }]}
              >
                <Square size={14} color={tokens.success} />
                <Text style={{ color: tokens.success, fontWeight: '700', fontSize: 13 }}>
                  {savingAudio
                    ? 'Saving…'
                    : pendingSaveRef.current
                    ? 'Retry Save'
                    : 'Save Recording'}
                </Text>
              </Pressable>
            )}
          </View>
        </MorphSurface>
      )}

      {/* Images Gallery */}
      {images.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.mediaRow}
        >
          {images.map((img, idx) => (
            <View key={img.id} style={styles.imgCard}>
              <Pressable onPress={() => setViewerIndex(idx)}>
                <Image
                  source={{ uri: img.thumbnailUri || img.uri }}
                  style={[styles.imgThumb, { borderRadius: tokens.radiusSm }]}
                  contentFit="cover"
                />
              </Pressable>
              <View style={styles.imgToolbar}>
                <Pressable onPress={() => handleMoveImage(idx, -1)} disabled={idx === 0}>
                  <ArrowLeft size={13} color={idx === 0 ? tokens.border : tokens.textSecondary} />
                </Pressable>
                <Pressable
                  onPress={() => {
                    setCaptionEditingId(img.id);
                    setCaptionDraft(img.caption ?? '');
                  }}
                >
                  <Text style={{ fontSize: 10.5, color: tokens.accent, fontWeight: '600' }} numberOfLines={1}>
                    {img.caption ? img.caption : 'Caption'}
                  </Text>
                </Pressable>
                <Pressable onPress={() => handleMoveImage(idx, 1)} disabled={idx === images.length - 1}>
                  <ArrowRight
                    size={13}
                    color={idx === images.length - 1 ? tokens.border : tokens.textSecondary}
                  />
                </Pressable>
                <Pressable
                  onPress={async () => {
                    await deleteAttachmentRecord(img.id, noteId);
                    await onRefreshAttachments();
                  }}
                >
                  <Trash2 size={13} color={tokens.danger} />
                </Pressable>
              </View>
            </View>
          ))}
        </ScrollView>
      )}

      {/* Audio Attachments */}
      {audios.length > 0 && (
        <View style={{ gap: 8, marginTop: 8 }}>
          {audios.map((a) => (
            <AudioAttachmentRow
              key={a.id}
              item={a}
              onDelete={async () => {
                await deleteAttachmentRecord(a.id, noteId);
                await onRefreshAttachments();
              }}
              onUpdateMeta={async (patch) => {
                await updateAttachmentMeta(a.id, noteId, patch);
                await onRefreshAttachments();
              }}
            />
          ))}
        </View>
      )}

      {/* Document & PDF Attachments */}
      {docs.length > 0 && (
        <View style={{ gap: 8, marginTop: 8 }}>
          {docs.map((doc) => (
            <MorphSurface key={doc.id} variant="card" noPadding style={styles.docRow}>
              <Pressable
                onPress={async () => {
                  const previewed = await previewLocalFile(doc.uri);
                  if (!previewed && (await Sharing.isAvailableAsync())) {
                    await Sharing.shareAsync(doc.uri);
                  }
                }}
                style={styles.docMain}
              >
                <View style={[styles.docIcon, { backgroundColor: tokens.accentSoft }]}>
                  <FileText size={17} color={tokens.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: tokens.text, fontWeight: '600', fontSize: 13.5 }} numberOfLines={1}>
                    {doc.name}
                  </Text>
                  <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                    {doc.type.toUpperCase()} · {formatBytes(doc.sizeBytes)}
                  </Text>
                </View>
              </Pressable>
              <Pressable
                onPress={async () => {
                  if (await Sharing.isAvailableAsync()) {
                    await Sharing.shareAsync(doc.uri);
                  }
                }}
                style={{ padding: 6 }}
              >
                <ExternalLink size={15} color={tokens.accent} />
              </Pressable>
              <Pressable
                onPress={async () => {
                  await deleteAttachmentRecord(doc.id, noteId);
                  await onRefreshAttachments();
                }}
                style={{ padding: 6 }}
              >
                <Trash2 size={15} color={tokens.danger} />
              </Pressable>
            </MorphSurface>
          ))}
        </View>
      )}

      {/* Link Preview Cards */}
      {links.length > 0 && (
        <View style={{ gap: 8, marginTop: 8 }}>
          {links.map((lk) => (
            <MorphSurface key={lk.id} variant="card" noPadding style={styles.docRow}>
              <Pressable
                onPress={() => Linking.openURL(lk.url).catch(() => {})}
                style={styles.docMain}
              >
                {lk.imageUrl ? (
                  <Image
                    source={{ uri: lk.imageUrl }}
                    style={styles.linkThumb}
                    contentFit="cover"
                  />
                ) : (
                  <View style={[styles.docIcon, { backgroundColor: tokens.accentSoft }]}>
                    <Link2 size={16} color={tokens.accent} />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 13.5 }} numberOfLines={1}>
                    {lk.title}
                  </Text>
                  <Text style={{ color: tokens.accent, fontSize: 11.5 }} numberOfLines={1}>
                    {lk.domain}
                  </Text>
                </View>
              </Pressable>
              <Pressable
                onPress={async () => {
                  await deleteLinkPreviewRecord(lk.id, noteId);
                  await onRefreshAttachments();
                }}
                style={{ padding: 6 }}
              >
                <Trash2 size={15} color={tokens.danger} />
              </Pressable>
            </MorphSurface>
          ))}
        </View>
      )}

      {/* Fullscreen Image Viewer Modal */}
      {viewerIndex !== null && images[viewerIndex] && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setViewerIndex(null)}>
          <View style={styles.fullscreenBg}>
            <Pressable
              onPress={() => setViewerIndex(null)}
              style={styles.fullscreenClose}
            >
              <X size={24} color="#FFF" />
            </Pressable>
            <Image
              source={{ uri: images[viewerIndex].uri }}
              style={styles.fullscreenImg}
              contentFit="contain"
            />
            {!!images[viewerIndex].caption && (
              <Text style={styles.fullscreenCaption}>{images[viewerIndex].caption}</Text>
            )}
          </View>
        </Modal>
      )}

      {/* Image Caption Modal */}
      <Modal
        visible={Boolean(captionEditingId)}
        transparent
        animationType="fade"
        onRequestClose={() => setCaptionEditingId(null)}
      >
        <View style={styles.modalBackdrop}>
          <MorphSurface variant="elevated" style={styles.modalCard}>
            <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 16, marginBottom: 10 }}>
              Photo Caption
            </Text>
            <TextInput
              value={captionDraft}
              onChangeText={setCaptionDraft}
              placeholder="Write a caption for this memory…"
              placeholderTextColor={tokens.textMuted}
              style={[styles.miniInput, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
            />
            <View style={styles.modalActions}>
              <Pressable onPress={() => setCaptionEditingId(null)}>
                <Text style={{ color: tokens.textSecondary, fontWeight: '600', padding: 8 }}>
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                onPress={async () => {
                  if (captionEditingId) {
                    await updateAttachmentMeta(captionEditingId, noteId, {
                      caption: captionDraft,
                    });
                    await onRefreshAttachments();
                  }
                  setCaptionEditingId(null);
                }}
                style={[styles.saveSmallBtn, { backgroundColor: tokens.accent }]}
              >
                <Text style={{ color: tokens.accentOnAccent, fontWeight: '700' }}>Save</Text>
              </Pressable>
            </View>
          </MorphSurface>
        </View>
      </Modal>

      {/* Attach URL Modal */}
      <Modal
        visible={linkModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setLinkModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <MorphSurface variant="elevated" style={styles.modalCard}>
            <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 16, marginBottom: 10 }}>
              Attach Website Link
            </Text>
            <TextInput
              value={linkInput}
              onChangeText={setLinkInput}
              placeholder="https://…"
              placeholderTextColor={tokens.textMuted}
              autoCapitalize="none"
              keyboardType="url"
              style={[styles.miniInput, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
            />
            <View style={styles.modalActions}>
              <Pressable onPress={() => setLinkModalOpen(false)}>
                <Text style={{ color: tokens.textSecondary, fontWeight: '600', padding: 8 }}>
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                onPress={handleAddLink}
                style={[styles.saveSmallBtn, { backgroundColor: tokens.accent }]}
              >
                <Text style={{ color: tokens.accentOnAccent, fontWeight: '700' }}>Attach</Text>
              </Pressable>
            </View>
          </MorphSurface>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { marginBottom: 14 },
  addStrip: {
    gap: 8,
    paddingVertical: 4,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 11,
  },
  addBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  recBox: {
    marginTop: 10,
  },
  recHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  liveWave: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 32,
    gap: 3,
    marginBottom: 10,
  },
  recControls: {
    flexDirection: 'row',
    gap: 10,
  },
  recAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 11,
  },
  mediaRow: {
    gap: 10,
    marginTop: 10,
  },
  imgCard: {
    width: 144,
  },
  imgThumb: {
    width: 144,
    height: 110,
  },
  imgToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 5,
    paddingHorizontal: 2,
  },
  audioCard: {
    padding: 10,
  },
  audioTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  playCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  waveformRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 24,
    gap: 2.5,
    marginVertical: 4,
  },
  speedPill: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
  },
  audioEditBox: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  miniInput: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 9,
    fontSize: 13.5,
  },
  saveSmallBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 9,
    alignSelf: 'flex-end',
  },
  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    gap: 8,
  },
  docMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  docIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkThumb: {
    width: 44,
    height: 44,
    borderRadius: 10,
  },
  fullscreenBg: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.95)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullscreenClose: {
    position: 'absolute',
    top: 52,
    right: 20,
    zIndex: 10,
    padding: 8,
  },
  fullscreenImg: {
    width: '94%',
    height: '76%',
  },
  fullscreenCaption: {
    color: '#F3F4F9',
    marginTop: 14,
    fontSize: 14,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,18,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 12,
  },
});

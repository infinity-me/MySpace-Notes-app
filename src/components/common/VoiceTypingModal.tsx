import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Mic, MicOff, Pause, Play, RotateCcw, Square, X } from 'lucide-react-native';
import { useTheme } from '../../theme/ThemeContext';
import {
  getVoiceAvailability,
  openOfflineSpeechSettings,
  VoiceAvailability,
  VoiceLanguageMode,
  VoiceTypingSession,
} from '../../services/voiceToText';
import { requestAudioMicPermission } from '../../services/audio';
import { formatDurationMs } from '../../utils/date';
import { MorphSurface } from './MorphSurface';
import { MorphButton } from './MorphButton';

interface VoiceTypingModalProps {
  visible: boolean;
  title?: string;
  onClose: () => void;
  onInsertText: (text: string, mode: 'cursor' | 'append') => void;
  onUndoLastInsertion?: () => void;
  canUndoInsertion?: boolean;
}

const LANG_OPTIONS: Array<{ key: VoiceLanguageMode; label: string }> = [
  { key: 'auto', label: 'Auto' },
  { key: 'en-IN', label: 'English (IN)' },
  { key: 'hi-IN', label: 'हिन्दी (Devanagari)' },
  { key: 'hi-Latn', label: 'Hindi (Roman)' },
  { key: 'hinglish', label: 'Hinglish' },
  { key: 'en-US', label: 'English (US)' },
];

export function VoiceTypingModal({
  visible,
  title = 'Voice Typing',
  onClose,
  onInsertText,
  onUndoLastInsertion,
  canUndoInsertion = false,
}: VoiceTypingModalProps) {
  const { tokens, settings, updateSettings } = useTheme();
  const [lang, setLang] = useState<VoiceLanguageMode>(
    settings.voiceHindiScript === 'roman' && settings.voiceTypingLanguage === 'hi-IN'
      ? 'hi-Latn'
      : (settings.voiceTypingLanguage as VoiceLanguageMode) || 'auto',
  );
  const [preferOffline, setPreferOffline] = useState(
    !settings.voiceOnlineConsentGranted,
  );
  const [availability, setAvailability] = useState<VoiceAvailability>({
    available: true,
    onDeviceAvailable: false,
    engineName: 'Device Speech',
  });

  const [listening, setListening] = useState(false);
  const [paused, setPaused] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [wave, setWave] = useState<number[]>(new Array(24).fill(0.14));

  const [committedText, setCommittedText] = useState('');
  const [partialText, setPartialText] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [needsPackSetup, setNeedsPackSetup] = useState(false);

  const sessionRef = useRef<VoiceTypingSession | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!visible) {
      sessionRef.current?.cancel().catch(() => {});
      if (timerRef.current) clearInterval(timerRef.current);
      setListening(false);
      setPaused(false);
      setNeedsPackSetup(false);
      return;
    }
    getVoiceAvailability().then(setAvailability).catch(() => {});
    setPartialText('');
    setStatusMsg('');
    setNeedsPackSetup(false);
    // Begin dictation automatically so voice typing feels immediate like a keyboard mic.
    const t = setTimeout(() => {
      startSession(lang, preferOffline).catch(() => {});
    }, 180);
    return () => clearTimeout(t);
  }, [visible]);

  useEffect(() => {
    if (listening && !paused) {
      timerRef.current = setInterval(() => {
        setElapsedMs((ms) => ms + 250);
      }, 250);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [listening, paused]);

  const previewValue = partialText
    ? `${committedText}${committedText ? ' ' : ''}${partialText}`
    : committedText;

  const startSession = async (targetLang = lang, offlineMode = preferOffline) => {
    const ok = await requestAudioMicPermission();
    if (!ok) {
      setStatusMsg('Please allow microphone permission in Android settings to dictate.');
      return;
    }
    setStatusMsg('');
    setNeedsPackSetup(false);
    setPaused(false);
    setListening(true);
    if (!sessionRef.current) {
      sessionRef.current = new VoiceTypingSession();
    }
    await sessionRef.current.start(targetLang, offlineMode, {
      onPartial: (text) => setPartialText(text),
      onFinal: (text) => {
        setPartialText('');
        setCommittedText((prev) => (prev ? `${prev} ${text}` : text));
      },
      onRms: (norm) => {
        setWave((prev) => [...prev.slice(-23), norm]);
      },
      onState: (state, msg, meta) => {
        if (state === 'error') {
          setListening(false);
          if (msg) setStatusMsg(msg);
          setNeedsPackSetup(Boolean(meta?.needsOfflinePack));
        } else if (state === 'stopped') {
          setListening(false);
        } else if (state === 'listening') {
          setListening(true);
          setNeedsPackSetup(false);
        }
      },
    });
  };

  const pauseSession = async () => {
    setPaused(true);
    setListening(false);
    await sessionRef.current?.stop();
    if (partialText.trim()) {
      setCommittedText((prev) => (prev ? `${prev} ${partialText}` : partialText));
      setPartialText('');
    }
  };

  const stopSession = async () => {
    setListening(false);
    setPaused(false);
    await sessionRef.current?.stop();
    if (partialText.trim()) {
      setCommittedText((prev) => (prev ? `${prev} ${partialText}` : partialText));
      setPartialText('');
    }
  };

  const cancelAll = async () => {
    await sessionRef.current?.cancel();
    setListening(false);
    setPaused(false);
    setCommittedText('');
    setPartialText('');
    setElapsedMs(0);
    onClose();
  };

  const handleToggleOnline = (useOnline: boolean) => {
    updateSettings({ voiceOnlineConsentGranted: useOnline });
    setPreferOffline(!useOnline);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable onPress={(e) => e.stopPropagation()} style={{ maxHeight: '90%' }}>
          <MorphSurface variant="elevated" radius={22} style={styles.sheet}>
            <View style={styles.header}>
              <View>
                <Text style={{ color: tokens.text, fontWeight: '800', fontSize: 17 }}>
                  {title}
                </Text>
                <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                  {preferOffline
                    ? availability.onDeviceAvailable
                      ? 'On-device offline recognition'
                      : 'Prefer offline (device pack required)'
                    : 'Enhanced online speech service'}
                </Text>
              </View>
              <Pressable onPress={onClose}>
                <X size={20} color={tokens.textMuted} />
              </Pressable>
            </View>

            {/* Language Selector */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginBottom: 10 }}
              contentContainerStyle={{ gap: 6 }}
            >
              {LANG_OPTIONS.map((opt) => {
                const active = lang === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => {
                      setLang(opt.key);
                      if (opt.key === 'hi-Latn') {
                        updateSettings({
                          voiceTypingLanguage: 'hi-IN',
                          voiceHindiScript: 'roman',
                        });
                      } else if (opt.key === 'hi-IN') {
                        updateSettings({
                          voiceTypingLanguage: 'hi-IN',
                          voiceHindiScript: 'devanagari',
                        });
                      } else {
                        updateSettings({ voiceTypingLanguage: opt.key });
                      }
                    }}
                    style={[
                      styles.langPill,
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
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {/* Offline vs Online Consent Switch */}
            <View style={[styles.modeRow, { backgroundColor: tokens.surfaceInset }]}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={{ color: tokens.text, fontSize: 12.5, fontWeight: '700' }}>
                  Allow online enhancement
                </Text>
                <Text style={{ color: tokens.textMuted, fontSize: 11 }}>
                  Keep off to stay strictly on-device when offline speech is available.
                </Text>
              </View>
              <Switch
                value={!preferOffline}
                onValueChange={handleToggleOnline}
              />
            </View>

            {/* Waveform & Timer */}
            <View style={styles.waveBox}>
              <View style={styles.waveBars}>
                {wave.map((amp, i) => (
                  <View
                    key={i}
                    style={{
                      flex: 1,
                      height: Math.max(4, Math.round(amp * 34)),
                      borderRadius: 2,
                      backgroundColor: listening ? tokens.accent : tokens.border,
                    }}
                  />
                ))}
              </View>
              <Text style={{ color: tokens.accent, fontWeight: '800', fontSize: 14 }}>
                {formatDurationMs(elapsedMs)}
              </Text>
            </View>

            {!!statusMsg && (
              <View style={{ marginBottom: 8 }}>
                <Text style={{ color: tokens.warning, fontSize: 12 }}>
                  {statusMsg}
                </Text>
                {needsPackSetup && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                    <Pressable
                      onPress={() => openOfflineSpeechSettings()}
                      style={[styles.langPill, { backgroundColor: tokens.accentSoft }]}
                    >
                      <Text style={{ color: tokens.accent, fontSize: 11.5, fontWeight: '700' }}>
                        Download Offline Language Pack
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        handleToggleOnline(true);
                        startSession(lang, false);
                      }}
                      style={[styles.langPill, { backgroundColor: tokens.surfaceInset }]}
                    >
                      <Text style={{ color: tokens.text, fontSize: 11.5, fontWeight: '700' }}>
                        Enable Online Recognition
                      </Text>
                    </Pressable>
                  </View>
                )}
              </View>
            )}

            {/* Editable Live Preview */}
            <TextInput
              value={previewValue}
              onChangeText={(t) => {
                setPartialText('');
                setCommittedText(t);
              }}
              multiline
              placeholder="Tap Start Listening and speak naturally in Hindi, English, or Hinglish..."
              placeholderTextColor={tokens.textMuted}
              style={[
                styles.previewInput,
                { backgroundColor: tokens.surfaceInset, color: tokens.text },
              ]}
            />

            {/* Voice Transport Controls */}
            <View style={styles.transportRow}>
              {!listening ? (
                <Pressable
                  onPress={() => startSession()}
                  style={[styles.micBtn, { backgroundColor: tokens.accent }]}
                >
                  <Mic size={17} color={tokens.accentOnAccent} />
                  <Text style={{ color: tokens.accentOnAccent, fontWeight: '700', fontSize: 13 }}>
                    {paused ? 'Resume' : 'Start Listening'}
                  </Text>
                </Pressable>
              ) : (
                <>
                  <Pressable
                    onPress={pauseSession}
                    style={[styles.micBtn, { backgroundColor: tokens.surfaceInset }]}
                  >
                    <Pause size={16} color={tokens.text} />
                    <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 13 }}>
                      Pause
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={stopSession}
                    style={[styles.micBtn, { backgroundColor: tokens.accentSoft }]}
                  >
                    <Square size={15} color={tokens.accent} />
                    <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 13 }}>
                      Stop
                    </Text>
                  </Pressable>
                </>
              )}
              <Pressable
                onPress={cancelAll}
                style={[styles.micBtn, { backgroundColor: tokens.surfaceInset }]}
              >
                <MicOff size={15} color={tokens.danger} />
                <Text style={{ color: tokens.danger, fontWeight: '700', fontSize: 12.5 }}>
                  Cancel
                </Text>
              </Pressable>
            </View>

            {/* Insertion Actions */}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <MorphButton
                label="Insert"
                variant="primary"
                onPress={() => {
                  const text = previewValue.trim();
                  if (!text) return;
                  onInsertText(text, 'cursor');
                  setCommittedText('');
                  setPartialText('');
                  onClose();
                }}
                style={{ flex: 1 }}
              />
              <MorphButton
                label="Append"
                variant="soft"
                onPress={() => {
                  const text = previewValue.trim();
                  if (!text) return;
                  onInsertText(text, 'append');
                  setCommittedText('');
                  setPartialText('');
                  onClose();
                }}
                style={{ flex: 1 }}
              />
              {canUndoInsertion && onUndoLastInsertion && (
                <Pressable
                  onPress={onUndoLastInsertion}
                  style={[styles.undoBtn, { backgroundColor: tokens.surfaceInset }]}
                >
                  <RotateCcw size={16} color={tokens.text} />
                </Pressable>
              )}
            </View>
          </MorphSurface>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,18,0.52)',
    justifyContent: 'flex-end',
    padding: 12,
  },
  sheet: {
    padding: 18,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  langPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 9,
  },
  modeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 11,
    marginBottom: 10,
  },
  waveBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 10,
  },
  waveBars: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 36,
  },
  previewInput: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 96,
    maxHeight: 160,
    fontSize: 15,
    textAlignVertical: 'top',
  },
  transportRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  micBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 11,
  },
  undoBtn: {
    width: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

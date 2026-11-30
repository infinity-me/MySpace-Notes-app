import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import ViewShot, { ViewShotRef } from 'react-native-view-shot';
import { LinearGradient } from 'expo-linear-gradient';
import {
  FileCode2,
  FileText,
  Image as ImageIcon,
  Printer,
  Share2,
  Type,
  X,
} from 'lucide-react-native';
import { NoteRecord } from '../../types/models';
import { useTheme } from '../../theme/ThemeContext';
import {
  getContrastTextColor,
  NOTE_GRADIENTS,
  NOTE_WALLPAPERS,
  resolveFontFamily,
} from '../../theme/tokens';
import { blockPlainText, getActiveBlocks } from '../../utils/richText';
import {
  shareGeneratedImageUri,
  shareNoteAsFormattedHtml,
  shareNoteAsMarkdown,
  shareNoteAsPdf,
  shareNoteAsPlainText,
} from '../../services/exportShare';
import { MorphSurface } from '../common/MorphSurface';

interface ExportModalProps {
  visible: boolean;
  note: NoteRecord;
  onClose: () => void;
}

type PosterAspect = 'portrait_4_5' | 'square_1_1' | 'story_9_16' | 'wide_16_10';

const ASPECT_OPTIONS: Array<{
  key: PosterAspect;
  label: string;
  width: number;
  minHeight: number;
}> = [
  { key: 'portrait_4_5', label: 'Portrait 4:5', width: 290, minHeight: 362 },
  { key: 'square_1_1', label: 'Square 1:1', width: 290, minHeight: 290 },
  { key: 'story_9_16', label: 'Story 9:16', width: 250, minHeight: 444 },
  { key: 'wide_16_10', label: 'Wide 16:10', width: 320, minHeight: 200 },
];

export function ExportModal({ visible, note, onClose }: ExportModalProps) {
  const { tokens } = useTheme();
  const [imagePreviewMode, setImagePreviewMode] = useState(false);
  const [aspect, setAspect] = useState<PosterAspect>('portrait_4_5');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const shotRef = useRef<ViewShotRef>(null);

  if (!visible) return null;

  const selectedAspect =
    ASPECT_OPTIONS.find((a) => a.key === aspect) ?? ASPECT_OPTIONS[0];

  const resolvePosterColors = (): {
    grad: [string, string];
    textColor: string;
  } => {
    const app = note.appearance;
    if (app.backgroundType === 'gradient' && app.gradientId) {
      const g = NOTE_GRADIENTS.find((x) => x.id === app.gradientId);
      if (g) return { grad: g.colors, textColor: g.textColor };
    }
    if (app.backgroundType === 'wallpaper' && app.wallpaperId) {
      const w = NOTE_WALLPAPERS.find((x) => x.id === app.wallpaperId);
      if (w) return { grad: [w.colors[0], w.colors[2]], textColor: w.textColor };
    }
    if (app.backgroundType === 'solid' && app.backgroundColor) {
      return {
        grad: [app.backgroundColor, app.backgroundColor],
        textColor:
          app.textColor ?? getContrastTextColor(app.backgroundColor, '#1E1F26'),
      };
    }
    if (note.colorHex) {
      return {
        grad: [note.colorHex, note.colorHex],
        textColor: getContrastTextColor(note.colorHex, '#1E1F26'),
      };
    }
    return {
      grad: [tokens.surfaceElevated, tokens.surface],
      textColor: tokens.text,
    };
  };

  const poster = resolvePosterColors();
  const fontFam = resolveFontFamily(note.appearance.fontFamily ?? 'system');
  const blocks = getActiveBlocks(note.document);

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCaptureImage = async () => {
    if (!shotRef.current) return;
    await runAction(async () => {
      const uri = await shotRef.current!.capture();
      await shareGeneratedImageUri(uri, note.title || 'Note');
    });
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable onPress={(e) => e.stopPropagation()}>
          <MorphSurface variant="elevated" radius={tokens.radiusLg} style={styles.sheet}>
            <View style={styles.header}>
              <Text style={[styles.title, { color: tokens.text }]}>
                {imagePreviewMode ? 'Share Note as Image' : 'Share & Export'}
              </Text>
              <Pressable
                onPress={() => {
                  if (imagePreviewMode) setImagePreviewMode(false);
                  else onClose();
                }}
              >
                <X size={20} color={tokens.textMuted} />
              </Pressable>
            </View>

            {!!error && (
              <Text style={{ color: tokens.danger, fontSize: 12.5, marginBottom: 8 }}>
                {error}
              </Text>
            )}

            {busy && (
              <View style={styles.busyBar}>
                <ActivityIndicator color={tokens.accent} />
                <Text style={{ color: tokens.textSecondary, fontSize: 13 }}>
                  Preparing export…
                </Text>
              </View>
            )}

            {!imagePreviewMode ? (
              <View style={styles.optionsGrid}>
                {[
                  {
                    label: 'Plain Text',
                    sub: 'Clean text anywhere',
                    icon: <Type size={19} color={tokens.accent} />,
                    onPress: () => runAction(() => shareNoteAsPlainText(note)),
                  },
                  {
                    label: 'Formatted Text',
                    sub: 'Rich HTML document',
                    icon: <FileText size={19} color="#3E8473" />,
                    onPress: () => runAction(() => shareNoteAsFormattedHtml(note)),
                  },
                  {
                    label: 'Markdown (.md)',
                    sub: 'Portable syntax',
                    icon: <FileCode2 size={19} color="#8C6D9B" />,
                    onPress: () => runAction(() => shareNoteAsMarkdown(note)),
                  },
                  {
                    label: 'PDF Document',
                    sub: 'Print-ready layout',
                    icon: <Printer size={19} color="#A85C6F" />,
                    onPress: () => runAction(() => shareNoteAsPdf(note)),
                  },
                  {
                    label: 'Styled Image',
                    sub: 'Preserves theme & fonts',
                    icon: <ImageIcon size={19} color="#B68536" />,
                    onPress: () => setImagePreviewMode(true),
                  },
                ].map((opt) => (
                  <Pressable
                    key={opt.label}
                    onPress={opt.onPress}
                    style={[
                      styles.optRow,
                      { backgroundColor: tokens.surfaceInset, borderRadius: tokens.radiusSm },
                    ]}
                  >
                    <View style={[styles.optIcon, { backgroundColor: tokens.surface }]}>
                      {opt.icon}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 14.5 }}>
                        {opt.label}
                      </Text>
                      <Text style={{ color: tokens.textMuted, fontSize: 12 }}>
                        {opt.sub}
                      </Text>
                    </View>
                    <Share2 size={16} color={tokens.textMuted} />
                  </Pressable>
                ))}
              </View>
            ) : (
              <ScrollView style={{ maxHeight: 520 }} showsVerticalScrollIndicator={false}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.aspectRow}
                >
                  {ASPECT_OPTIONS.map((a) => {
                    const active = aspect === a.key;
                    return (
                      <Pressable
                        key={a.key}
                        onPress={() => setAspect(a.key)}
                        style={[
                          styles.aspectPill,
                          {
                            backgroundColor: active ? tokens.accent : tokens.surfaceInset,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: active ? tokens.accentOnAccent : tokens.text,
                            fontSize: 12,
                            fontWeight: '700',
                          }}
                        >
                          {a.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <View style={styles.previewCenter}>
                  <ViewShot ref={shotRef as any} options={{ format: 'png', quality: 1 }}>
                    <LinearGradient
                      colors={poster.grad}
                      style={[
                        styles.posterCard,
                        {
                          width: selectedAspect.width,
                          minHeight: selectedAspect.minHeight,
                          borderRadius: note.appearance.cornerRadius ?? 20,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: `${poster.textColor}88`,
                          fontSize: 10,
                          fontWeight: '700',
                          letterSpacing: 1.2,
                          marginBottom: 8,
                        }}
                      >
                        {note.kind.toUpperCase()} · MYSPACE
                      </Text>
                      <Text
                        style={{
                          color: poster.textColor,
                          fontFamily: fontFam,
                          fontSize: 21,
                          fontWeight: '700',
                          marginBottom: 10,
                        }}
                      >
                        {note.title || 'Untitled Note'}
                      </Text>
                      {blocks.slice(0, 8).map((b) => {
                        const txt = blockPlainText(b);
                        if (!txt) return null;
                        return (
                          <Text
                            key={b.id}
                            style={{
                              color: `${poster.textColor}E6`,
                              fontFamily: fontFam,
                              fontSize: (note.appearance.fontSize ?? 15) - 1,
                              lineHeight: 21,
                              marginBottom: 6,
                            }}
                          >
                            {b.type === 'checklist'
                              ? `${b.checked ? '☑' : '☐'} ${txt}`
                              : b.type === 'bullet'
                              ? `• ${txt}`
                              : txt}
                          </Text>
                        );
                      })}
                      <View style={{ flex: 1 }} />
                      <Text
                        style={{
                          color: `${poster.textColor}70`,
                          fontSize: 10,
                          marginTop: 14,
                        }}
                      >
                        {new Date(note.updatedAt).toLocaleDateString()}
                      </Text>
                    </LinearGradient>
                  </ViewShot>
                </View>

                <View style={styles.posterActions}>
                  <Pressable
                    onPress={() => setImagePreviewMode(false)}
                    style={[styles.btn, { backgroundColor: tokens.surfaceInset }]}
                  >
                    <Text style={{ color: tokens.textSecondary, fontWeight: '600' }}>Back</Text>
                  </Pressable>
                  <Pressable
                    onPress={handleCaptureImage}
                    style={[styles.btn, { backgroundColor: tokens.accent, flex: 1 }]}
                  >
                    <Text style={{ color: tokens.accentOnAccent, fontWeight: '700' }}>
                      Export & Share PNG
                    </Text>
                  </Pressable>
                </View>
              </ScrollView>
            )}
          </MorphSurface>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,18,0.5)',
    justifyContent: 'flex-end',
    padding: 12,
  },
  sheet: {
    marginBottom: 8,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  busyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  optionsGrid: {
    gap: 8,
  },
  optRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
  },
  optIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aspectRow: {
    gap: 8,
    marginBottom: 12,
  },
  aspectPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  previewCenter: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  posterCard: {
    padding: 22,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  posterActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  btn: {
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

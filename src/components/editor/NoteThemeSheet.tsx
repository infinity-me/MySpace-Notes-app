import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Image as ImageIcon, RotateCcw, X } from 'lucide-react-native';
import {
  FontFamilyKey,
  MorphismStyle,
  NoteAppearance,
  PreviewMode,
} from '../../types/models';
import { useTheme } from '../../theme/ThemeContext';
import {
  MORPHISM_METADATA,
  NOTE_GRADIENTS,
  NOTE_PASTEL_COLORS,
  NOTE_WALLPAPERS,
  resolveFontFamily,
} from '../../theme/tokens';
import { pickCustomNoteBackgroundImage } from '../../services/attachments';
import { MorphSurface } from '../common/MorphSurface';

interface NoteThemeSheetProps {
  visible: boolean;
  appearance: NoteAppearance;
  previewOverride: PreviewMode | null;
  onChangeAppearance: (next: NoteAppearance) => void;
  onChangePreviewOverride: (next: PreviewMode | null) => void;
  onClose: () => void;
}

const TEXTURES = [
  { id: 'linen', name: 'Warm Linen', color: '#F8F4EA' },
  { id: 'parchment', name: 'Soft Parchment', color: '#F3EBD8' },
  { id: 'slate_grain', name: 'Cool Slate Grain', color: '#E8EDF2' },
  { id: 'charcoal_felt', name: 'Charcoal Felt', color: '#1E2028' },
];

const PREVIEW_OPTIONS: Array<{ key: PreviewMode | null; label: string }> = [
  { key: null, label: 'Follow Global' },
  { key: 'title_preview', label: 'Title & Preview' },
  { key: 'title_only', label: 'Title Only' },
  { key: 'title_date', label: 'Title & Date' },
  { key: 'title_image', label: 'Title & Image' },
  { key: 'full_preview', label: 'Full Preview' },
  { key: 'no_preview', label: 'Hidden Preview' },
];

export function NoteThemeSheet({
  visible,
  appearance,
  previewOverride,
  onChangeAppearance,
  onChangePreviewOverride,
  onClose,
}: NoteThemeSheetProps) {
  const { tokens } = useTheme();

  const handleUploadImage = async () => {
    const res = await pickCustomNoteBackgroundImage();
    if (res.uri) {
      onChangeAppearance({
        ...appearance,
        backgroundType: 'image',
        imageUri: res.uri,
        textColor: '#FFFFFF',
      });
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable onPress={(e) => e.stopPropagation()}>
          <MorphSurface variant="elevated" radius={tokens.radiusLg} style={styles.sheet}>
            <View style={styles.header}>
              <Text style={[styles.title, { color: tokens.text }]}>
                Note Appearance & Privacy
              </Text>
              <View style={styles.headerActions}>
                <Pressable
                  onPress={() => {
                    onChangeAppearance({ backgroundType: 'default' });
                    onChangePreviewOverride(null);
                  }}
                  hitSlop={8}
                  style={styles.resetBtn}
                >
                  <RotateCcw size={15} color={tokens.accent} />
                  <Text style={{ color: tokens.accent, fontSize: 12, fontWeight: '700' }}>
                    Reset
                  </Text>
                </Pressable>
                <Pressable onPress={onClose} hitSlop={10}>
                  <X size={20} color={tokens.textMuted} />
                </Pressable>
              </View>
            </View>

            <ScrollView style={{ maxHeight: 500 }} showsVerticalScrollIndicator={false}>
              {/* Solid Colors */}
              <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>
                BACKGROUND COLOUR
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={styles.rowGap}>
                  {NOTE_PASTEL_COLORS.map((c) => {
                    const active =
                      (c.hex === null && appearance.backgroundType === 'default') ||
                      (appearance.backgroundType === 'solid' &&
                        appearance.backgroundColor === c.hex);
                    return (
                      <Pressable
                        key={c.id}
                        onPress={() =>
                          onChangeAppearance(
                            c.hex
                              ? {
                                  ...appearance,
                                  backgroundType: 'solid',
                                  backgroundColor: c.hex,
                                  textColor: undefined,
                                }
                              : { ...appearance, backgroundType: 'default', backgroundColor: undefined },
                          )
                        }
                        style={[
                          styles.swatchCircle,
                          {
                            backgroundColor:
                              (tokens.isDark ? c.darkHex : c.hex) ?? tokens.surfaceInset,
                            borderColor: active ? tokens.accent : tokens.border,
                            borderWidth: active ? 2.5 : 1,
                          },
                        ]}
                      />
                    );
                  })}
                </View>
              </ScrollView>

              {/* Gradients */}
              <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>
                GRADIENT BACKGROUNDS
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={styles.rowGap}>
                  {NOTE_GRADIENTS.map((g) => {
                    const active =
                      appearance.backgroundType === 'gradient' &&
                      appearance.gradientId === g.id;
                    return (
                      <Pressable
                        key={g.id}
                        onPress={() =>
                          onChangeAppearance({
                            ...appearance,
                            backgroundType: 'gradient',
                            gradientId: g.id,
                            textColor: g.textColor,
                          })
                        }
                        style={[
                          styles.gradCard,
                          {
                            borderColor: active ? tokens.accent : tokens.border,
                            borderWidth: active ? 2.5 : 1,
                          },
                        ]}
                      >
                        <LinearGradient colors={g.colors} style={styles.gradFill}>
                          <Text style={{ color: g.textColor, fontSize: 10.5, fontWeight: '700' }}>
                            {g.name}
                          </Text>
                        </LinearGradient>
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>

              {/* Built-in Wallpapers & Textures + Upload Image */}
              <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>
                WALLPAPERS, TEXTURES & IMAGE
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={styles.rowGap}>
                  <Pressable
                    onPress={handleUploadImage}
                    style={[
                      styles.wallCard,
                      {
                        backgroundColor: tokens.accentSoft,
                        borderColor:
                          appearance.backgroundType === 'image'
                            ? tokens.accent
                            : tokens.border,
                      },
                    ]}
                  >
                    <ImageIcon size={18} color={tokens.accent} />
                    <Text style={{ color: tokens.accent, fontSize: 10.5, fontWeight: '700', marginTop: 4 }}>
                      Upload Photo
                    </Text>
                  </Pressable>
                  {NOTE_WALLPAPERS.map((w) => {
                    const active =
                      appearance.backgroundType === 'wallpaper' &&
                      appearance.wallpaperId === w.id;
                    return (
                      <Pressable
                        key={w.id}
                        onPress={() =>
                          onChangeAppearance({
                            ...appearance,
                            backgroundType: 'wallpaper',
                            wallpaperId: w.id,
                            textColor: w.textColor,
                          })
                        }
                        style={[
                          styles.gradCard,
                          {
                            borderColor: active ? tokens.accent : tokens.border,
                            borderWidth: active ? 2.5 : 1,
                          },
                        ]}
                      >
                        <LinearGradient colors={[w.colors[0], w.colors[2]]} style={styles.gradFill}>
                          <Text style={{ color: w.textColor, fontSize: 10.5, fontWeight: '700' }}>
                            {w.name}
                          </Text>
                        </LinearGradient>
                      </Pressable>
                    );
                  })}
                  {TEXTURES.map((tx) => {
                    const active =
                      appearance.backgroundType === 'texture' &&
                      appearance.textureId === tx.id;
                    return (
                      <Pressable
                        key={tx.id}
                        onPress={() =>
                          onChangeAppearance({
                            ...appearance,
                            backgroundType: 'texture',
                            textureId: tx.id,
                            backgroundColor: tx.color,
                            textColor: tx.id === 'charcoal_felt' ? '#F3F4FA' : '#23211E',
                          })
                        }
                        style={[
                          styles.wallCard,
                          {
                            backgroundColor: tx.color,
                            borderColor: active ? tokens.accent : tokens.border,
                            borderWidth: active ? 2.5 : 1,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: tx.id === 'charcoal_felt' ? '#F3F4FA' : '#23211E',
                            fontSize: 10.5,
                            fontWeight: '700',
                            textAlign: 'center',
                          }}
                        >
                          {tx.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>

              {/* Typography & Font Size */}
              <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>
                TYPOGRAPHY & TEXT SIZE
              </Text>
              <View style={styles.wrapRow}>
                {(['system', 'serif', 'mono', 'rounded'] as FontFamilyKey[]).map((fk) => {
                  const active = (appearance.fontFamily ?? 'system') === fk;
                  return (
                    <Pressable
                      key={fk}
                      onPress={() => onChangeAppearance({ ...appearance, fontFamily: fk })}
                      style={[
                        styles.chip,
                        { backgroundColor: active ? tokens.accent : tokens.surfaceInset },
                      ]}
                    >
                      <Text
                        style={{
                          color: active ? tokens.accentOnAccent : tokens.text,
                          fontFamily: resolveFontFamily(fk),
                          fontSize: 13,
                          fontWeight: '600',
                        }}
                      >
                        {fk}
                      </Text>
                    </Pressable>
                  );
                })}
                {[14, 16, 18, 20].map((sz) => {
                  const active = (appearance.fontSize ?? 16) === sz;
                  return (
                    <Pressable
                      key={sz}
                      onPress={() => onChangeAppearance({ ...appearance, fontSize: sz })}
                      style={[
                        styles.chip,
                        { backgroundColor: active ? tokens.accent : tokens.surfaceInset },
                      ]}
                    >
                      <Text
                        style={{
                          color: active ? tokens.accentOnAccent : tokens.text,
                          fontSize: 12.5,
                          fontWeight: '600',
                        }}
                      >
                        {sz}pt
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Corner Radius & Note Card Morphism Override */}
              <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>
                CARD STYLE & CORNERS
              </Text>
              <View style={styles.wrapRow}>
                {[8, 16, 24].map((r) => {
                  const active = appearance.cornerRadius === r;
                  return (
                    <Pressable
                      key={r}
                      onPress={() => onChangeAppearance({ ...appearance, cornerRadius: r })}
                      style={[
                        styles.chip,
                        { backgroundColor: active ? tokens.accent : tokens.surfaceInset },
                      ]}
                    >
                      <Text
                        style={{
                          color: active ? tokens.accentOnAccent : tokens.text,
                          fontSize: 12,
                          fontWeight: '600',
                        }}
                      >
                        Radius {r}
                      </Text>
                    </Pressable>
                  );
                })}
                {(Object.keys(MORPHISM_METADATA) as MorphismStyle[]).slice(0, 4).map((m) => {
                  const active = appearance.cardStyle === m;
                  return (
                    <Pressable
                      key={m}
                      onPress={() => onChangeAppearance({ ...appearance, cardStyle: m })}
                      style={[
                        styles.chip,
                        { backgroundColor: active ? tokens.accent : tokens.surfaceInset },
                      ]}
                    >
                      <Text
                        style={{
                          color: active ? tokens.accentOnAccent : tokens.text,
                          fontSize: 12,
                          fontWeight: '600',
                        }}
                      >
                        {MORPHISM_METADATA[m].name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Per-Note Preview Visibility Override */}
              <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>
                NOTE PREVIEW OVERRIDE (LISTINGS)
              </Text>
              <View style={styles.wrapRow}>
                {PREVIEW_OPTIONS.map((opt) => {
                  const active = previewOverride === opt.key;
                  return (
                    <Pressable
                      key={opt.label}
                      onPress={() => onChangePreviewOverride(opt.key)}
                      style={[
                        styles.chip,
                        { backgroundColor: active ? tokens.accent : tokens.surfaceInset },
                      ]}
                    >
                      <Text
                        style={{
                          color: active ? tokens.accentOnAccent : tokens.text,
                          fontSize: 12,
                          fontWeight: '600',
                        }}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          </MorphSurface>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,18,0.45)',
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
    marginBottom: 10,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  resetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
    marginTop: 14,
    marginBottom: 8,
  },
  rowGap: {
    flexDirection: 'row',
    gap: 10,
    paddingVertical: 2,
  },
  swatchCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
  },
  gradCard: {
    width: 100,
    height: 62,
    borderRadius: 12,
    overflow: 'hidden',
  },
  gradFill: {
    flex: 1,
    padding: 8,
    justifyContent: 'flex-end',
  },
  wallCard: {
    width: 96,
    height: 62,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 6,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
});

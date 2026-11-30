import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import {
  Check,
  CheckSquare,
  EyeOff,
  FileText,
  Heart,
  Link2,
  Lock,
  Mic,
  Paperclip,
  Pin,
} from 'lucide-react-native';
import {
  LayoutMode,
  NoteListItem,
  PreviewMode,
} from '../../types/models';
import { useTheme } from '../../theme/ThemeContext';
import {
  getContrastTextColor,
  NOTE_GRADIENTS,
  NOTE_PASTEL_COLORS,
  NOTE_WALLPAPERS,
  resolveFontFamily,
} from '../../theme/tokens';
import { formatReadableDate } from '../../utils/date';
import { MorphSurface } from '../common/MorphSurface';

interface NoteCardProps {
  note: NoteListItem;
  layout: LayoutMode;
  globalPreviewMode: PreviewMode;
  selected: boolean;
  selectionMode: boolean;
  onPress: (note: NoteListItem) => void;
  onLongPress: (note: NoteListItem) => void;
  cardWidth?: number;
}

function resolveNoteBg(
  note: NoteListItem,
  isDark: boolean,
): { bg: string | null; gradient: [string, string] | null; textColor: string | null } {
  const app = note.appearance;
  if (!note.isLocked && app) {
    if (app.backgroundType === 'gradient' && app.gradientId) {
      const g = NOTE_GRADIENTS.find((x) => x.id === app.gradientId);
      if (g) return { bg: null, gradient: g.colors, textColor: g.textColor };
    }
    if (app.backgroundType === 'wallpaper' && app.wallpaperId) {
      const w = NOTE_WALLPAPERS.find((x) => x.id === app.wallpaperId);
      if (w) return { bg: null, gradient: [w.colors[0], w.colors[2]], textColor: w.textColor };
    }
    if (app.backgroundType === 'solid' && app.backgroundColor) {
      return {
        bg: app.backgroundColor,
        gradient: null,
        textColor: app.textColor ?? getContrastTextColor(app.backgroundColor, '#1E1F26'),
      };
    }
  }
  if (note.colorHex) {
    const pastel = NOTE_PASTEL_COLORS.find((p) => p.hex === note.colorHex);
    const resolved = isDark ? pastel?.darkHex ?? note.colorHex : note.colorHex;
    return {
      bg: resolved,
      gradient: null,
      textColor: isDark && !pastel ? getContrastTextColor(resolved, '#F3F4F9') : null,
    };
  }
  return { bg: null, gradient: null, textColor: null };
}

export const NoteCard = React.memo(function NoteCard({
  note,
  layout,
  globalPreviewMode,
  selected,
  selectionMode,
  onPress,
  onLongPress,
  cardWidth,
}: NoteCardProps) {
  const { settings, tokens } = useTheme();
  const effectivePreview = note.previewOverride ?? globalPreviewMode;

  const { bg, gradient, textColor } = resolveNoteBg(note, tokens.isDark);
  const fg = textColor ?? tokens.text;
  const fgSecondary = textColor ? `${textColor}CC` : tokens.textSecondary;
  const fgMuted = textColor ? `${textColor}99` : tokens.textMuted;

  const customFont = note.appearance?.fontFamily
    ? resolveFontFamily(note.appearance.fontFamily)
    : tokens.fontFamily;

  const cornerRadius =
    note.appearance?.cornerRadius ??
    (layout === 'compact' ? tokens.radiusSm : tokens.radius);

  const showTitle = true;
  const showExcerpt =
    !note.isLocked &&
    effectivePreview !== 'title_only' &&
    effectivePreview !== 'title_date' &&
    effectivePreview !== 'no_preview' &&
    effectivePreview !== 'title_image';

  const showDate =
    settings.showMetadata &&
    effectivePreview !== 'title_only' &&
    effectivePreview !== 'no_preview';

  const showThumb =
    settings.showThumbnails &&
    !note.isLocked &&
    Boolean(note.coverThumbnailUri) &&
    effectivePreview !== 'title_only' &&
    effectivePreview !== 'title_date' &&
    effectivePreview !== 'no_preview' &&
    layout !== 'compact';

  const excerptLines =
    effectivePreview === 'full_preview'
      ? 8
      : layout === 'large'
      ? 5
      : layout === 'compact'
      ? 1
      : layout === 'grid' || layout === 'masonry'
      ? 4
      : 2;

  const padding =
    layout === 'compact'
      ? 10
      : layout === 'large'
      ? tokens.spacingUnit + 4
      : settings.notesCardSize === 'sm'
      ? 10
      : settings.notesCardSize === 'lg'
      ? 18
      : tokens.spacingUnit;

  const innerContent = (
    <View style={{ padding }}>
      {/* Top row: kind chip + badges + selection checkmark */}
      <View style={styles.topRow}>
        <View style={styles.badgesRow}>
          {note.kind !== 'note' && (
            <View
              style={[
                styles.kindPill,
                { backgroundColor: tokens.accentSoft },
              ]}
            >
              <Text style={[styles.kindText, { color: tokens.accent }]}>
                {note.kind.toUpperCase()}
              </Text>
            </View>
          )}
          {note.isPinned && <Pin size={13} color={tokens.accent} />}
          {note.isFavourite && <Heart size={13} color="#C94256" fill="#C94256" />}
          {note.isLocked && <Lock size={13} color={tokens.warning} />}
          {note.isHidden && <EyeOff size={13} color={fgMuted} />}
        </View>

        {selectionMode ? (
          <View
            style={[
              styles.checkCircle,
              {
                borderColor: selected ? tokens.accent : fgMuted,
                backgroundColor: selected ? tokens.accent : 'transparent',
              },
            ]}
          >
            {selected && <Check size={12} color={tokens.accentOnAccent} />}
          </View>
        ) : (
          showDate && (
            <Text style={[styles.dateText, { color: fgMuted }]} numberOfLines={1}>
              {formatReadableDate(note.updatedAt)}
            </Text>
          )
        )}
      </View>

      {/* Thumbnail if visible */}
      {showThumb && note.coverThumbnailUri && (
        <Image
          source={{ uri: note.coverThumbnailUri }}
          style={[
            styles.thumb,
            {
              height: layout === 'large' ? 160 : layout === 'masonry' ? 125 : 96,
              borderRadius: Math.max(8, cornerRadius - 6),
            },
          ]}
          contentFit="cover"
          transition={140}
        />
      )}

      {/* Title */}
      {showTitle && (
        <Text
          style={[
            styles.title,
            {
              color: fg,
              fontFamily: customFont,
              fontSize:
                (layout === 'compact' ? 14.5 : layout === 'large' ? 17.5 : 15.5) *
                tokens.fontScale,
            },
          ]}
          numberOfLines={layout === 'compact' ? 1 : 2}
        >
          {note.isLocked
            ? 'Locked Note'
            : effectivePreview === 'no_preview'
            ? 'Private Note (Preview Hidden)'
            : note.title || 'Untitled Note'}
        </Text>
      )}

      {/* Body Excerpt */}
      {showExcerpt && (
        <Text
          style={[
            styles.excerpt,
            {
              color: fgSecondary,
              fontFamily: customFont,
              fontSize: 13.5 * tokens.fontScale,
            },
          ]}
          numberOfLines={excerptLines}
        >
          {note.excerpt || 'Tap to start writing…'}
        </Text>
      )}

      {note.isLocked && (
        <Text style={[styles.lockedHint, { color: fgMuted }]}>
          Authenticate to view encrypted contents
        </Text>
      )}

      {/* Footer metadata: tags, attachments, checklists */}
      {settings.showMetadata &&
        effectivePreview !== 'title_only' &&
        effectivePreview !== 'no_preview' &&
        (note.tags.length > 0 ||
          note.attachmentCount > 0 ||
          note.checklistTotal > 0 ||
          note.hasAudio ||
          note.hasPdf ||
          note.hasLinks) && (
          <View style={styles.footerRow}>
            {note.tags.slice(0, 3).map((tag) => (
              <View
                key={tag.id}
                style={[styles.tagChip, { backgroundColor: `${tag.colorHex}22` }]}
              >
                <Text style={[styles.tagText, { color: tag.colorHex }]}>
                  #{tag.name}
                </Text>
              </View>
            ))}

            {note.checklistTotal > 0 && (
              <View style={styles.metaChip}>
                <CheckSquare size={12} color={fgMuted} />
                <Text style={[styles.metaCount, { color: fgMuted }]}>
                  {note.checklistDone}/{note.checklistTotal}
                </Text>
              </View>
            )}
            {note.hasAudio && <Mic size={12} color={fgMuted} />}
            {note.hasPdf && <FileText size={12} color={fgMuted} />}
            {note.hasLinks && <Link2 size={12} color={fgMuted} />}
            {note.attachmentCount > 0 && (
              <View style={styles.metaChip}>
                <Paperclip size={12} color={fgMuted} />
                <Text style={[styles.metaCount, { color: fgMuted }]}>
                  {note.attachmentCount}
                </Text>
              </View>
            )}
          </View>
        )}
    </View>
  );

  return (
    <Pressable
      onPress={() => onPress(note)}
      onLongPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        onLongPress(note);
      }}
      delayLongPress={260}
      style={({ pressed }) => [
        {
          width: cardWidth,
          opacity: pressed ? 0.9 : 1,
          transform: [{ scale: pressed ? 0.985 : 1 }],
        },
      ]}
    >
      <MorphSurface
        radius={cornerRadius}
        backgroundColorOverride={bg}
        noPadding
        style={[
          selected
            ? {
                borderColor: tokens.accent,
                borderWidth: 2,
              }
            : null,
          gradient ? { overflow: 'hidden' } : null,
        ]}
      >
        {gradient ? (
          <LinearGradient colors={gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
            {innerContent}
          </LinearGradient>
        ) : (
          innerContent
        )}
      </MorphSurface>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  badgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  kindPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  kindText: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  dateText: {
    fontSize: 11,
    fontWeight: '500',
  },
  checkCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumb: {
    width: '100%',
    marginBottom: 8,
  },
  title: {
    fontWeight: '700',
    lineHeight: 21,
    marginBottom: 4,
  },
  excerpt: {
    lineHeight: 19,
  },
  lockedHint: {
    fontSize: 12,
    fontStyle: 'italic',
    marginTop: 2,
  },
  footerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
  },
  tagChip: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 7,
  },
  tagText: {
    fontSize: 11,
    fontWeight: '600',
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  metaCount: {
    fontSize: 11,
    fontWeight: '600',
  },
});

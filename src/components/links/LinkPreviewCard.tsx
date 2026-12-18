import React from 'react';
import { Linking, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import * as Clipboard from 'expo-clipboard';
import {
  Copy,
  ExternalLink,
  Globe,
  Heart,
  Lock,
  Pin,
  RefreshCw,
  Share2,
  Trash2,
} from 'lucide-react-native';
import { useTheme } from '../../theme/ThemeContext';
import { MorphSurface } from '../common/MorphSurface';

interface LinkPreviewCardProps {
  title: string;
  description?: string;
  personalNote?: string;
  url: string;
  domain: string;
  imageUrl?: string | null;
  cachedThumbUri?: string | null;
  faviconUrl?: string | null;
  isPinned?: boolean;
  isFavourite?: boolean;
  isLocked?: boolean;
  compact?: boolean;
  onEdit?: () => void;
  onTogglePin?: () => void;
  onToggleFavourite?: () => void;
  onRefresh?: () => void;
  onRemove?: () => void;
  onCopied?: () => void;
}

export function LinkPreviewCard({
  title,
  description,
  personalNote,
  url,
  domain,
  imageUrl,
  cachedThumbUri,
  faviconUrl,
  isPinned,
  isFavourite,
  isLocked,
  compact = false,
  onEdit,
  onTogglePin,
  onToggleFavourite,
  onRefresh,
  onRemove,
  onCopied,
}: LinkPreviewCardProps) {
  const { tokens } = useTheme();
  const thumbUri = cachedThumbUri || imageUrl || null;

  const openUrl = () => {
    Linking.openURL(url).catch(() => {});
  };

  const copyUrl = async () => {
    await Clipboard.setStringAsync(url);
    onCopied?.();
  };

  const shareUrl = async () => {
    await Share.share({ message: `${title}\n${url}`, url });
  };

  return (
    <MorphSurface variant="card" noPadding style={styles.card}>
      <Pressable onPress={onEdit ?? openUrl} style={styles.topRow}>
        {thumbUri && !isLocked ? (
          <Image
            source={{ uri: thumbUri }}
            style={compact ? styles.thumbCompact : styles.thumb}
            contentFit="cover"
          />
        ) : (
          <View
            style={[
              compact ? styles.thumbCompact : styles.thumb,
              { backgroundColor: tokens.accentSoft, alignItems: 'center', justifyContent: 'center' },
            ]}
          >
            {isLocked ? (
              <Lock size={20} color={tokens.warning} />
            ) : faviconUrl ? (
              <Image source={{ uri: faviconUrl }} style={{ width: 24, height: 24, borderRadius: 6 }} />
            ) : (
              <Globe size={22} color={tokens.accent} />
            )}
          </View>
        )}

        <View style={styles.metaCol}>
          <View style={styles.domainRow}>
            {faviconUrl && !isLocked && (
              <Image source={{ uri: faviconUrl }} style={styles.favicon} />
            )}
            <Text style={{ color: tokens.accent, fontSize: 11.5, fontWeight: '700', flex: 1 }} numberOfLines={1}>
              {domain}
            </Text>
            {isPinned && <Pin size={12} color={tokens.accent} fill={tokens.accent} />}
            {isFavourite && <Heart size={12} color="#C94256" fill="#C94256" />}
          </View>

          <Text style={[styles.title, { color: tokens.text }]} numberOfLines={2}>
            {title || domain}
          </Text>

          {!!description && !isLocked && (
            <Text style={{ color: tokens.textSecondary, fontSize: 12, marginTop: 2 }} numberOfLines={2}>
              {description}
            </Text>
          )}

          {!!personalNote && !isLocked && (
            <Text style={{ color: tokens.textMuted, fontSize: 11.5, marginTop: 3, fontStyle: 'italic' }} numberOfLines={2}>
              “{personalNote}”
            </Text>
          )}
        </View>
      </Pressable>

      <View style={[styles.actionBar, { borderTopColor: tokens.divider }]}>
        <Pressable onPress={openUrl} style={styles.actionBtn} hitSlop={6}>
          <ExternalLink size={14} color={tokens.accent} />
          <Text style={{ color: tokens.accent, fontSize: 11.5, fontWeight: '700' }}>Open</Text>
        </Pressable>
        <Pressable onPress={copyUrl} style={styles.actionBtn} hitSlop={6}>
          <Copy size={14} color={tokens.textSecondary} />
          <Text style={{ color: tokens.textSecondary, fontSize: 11.5, fontWeight: '600' }}>Copy</Text>
        </Pressable>
        <Pressable onPress={shareUrl} style={styles.actionBtn} hitSlop={6}>
          <Share2 size={14} color={tokens.textSecondary} />
          <Text style={{ color: tokens.textSecondary, fontSize: 11.5, fontWeight: '600' }}>Share</Text>
        </Pressable>
        <View style={{ flex: 1 }} />
        {onTogglePin && (
          <Pressable onPress={onTogglePin} hitSlop={8} style={styles.iconAct}>
            <Pin size={14} color={isPinned ? tokens.accent : tokens.textMuted} fill={isPinned ? tokens.accent : 'none'} />
          </Pressable>
        )}
        {onToggleFavourite && (
          <Pressable onPress={onToggleFavourite} hitSlop={8} style={styles.iconAct}>
            <Heart size={14} color={isFavourite ? '#C94256' : tokens.textMuted} fill={isFavourite ? '#C94256' : 'none'} />
          </Pressable>
        )}
        {onRefresh && (
          <Pressable onPress={onRefresh} hitSlop={8} style={styles.iconAct}>
            <RefreshCw size={14} color={tokens.textMuted} />
          </Pressable>
        )}
        {onRemove && (
          <Pressable onPress={onRemove} hitSlop={8} style={styles.iconAct}>
            <Trash2 size={14} color={tokens.danger} />
          </Pressable>
        )}
      </View>
    </MorphSurface>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: 'hidden',
  },
  topRow: {
    flexDirection: 'row',
    padding: 10,
    gap: 10,
  },
  thumb: {
    width: 78,
    height: 78,
    borderRadius: 10,
  },
  thumbCompact: {
    width: 60,
    height: 60,
    borderRadius: 9,
  },
  metaCol: {
    flex: 1,
    minWidth: 0,
  },
  domainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 2,
  },
  favicon: {
    width: 14,
    height: 14,
    borderRadius: 3,
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 19,
  },
  actionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconAct: {
    paddingHorizontal: 3,
  },
});

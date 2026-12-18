import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  Accessibility,
  Bell,
  ChevronRight,
  Cloud,
  Database,
  FileText,
  HardDrive,
  Info,
  LayoutGrid,
  Mic,
  Palette,
  Search,
  Shield,
  Sliders,
  Sparkles,
  User,
  Wrench,
  X,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { RootStackParamList } from '../types/navigation';
import {
  SETTINGS_CATEGORIES,
  SettingsCategoryKey,
} from '../data/settingsCategories';
import { MorphSurface } from '../components/common/MorphSurface';

type Nav = NativeStackNavigationProp<RootStackParamList>;

function CategoryIcon({
  categoryKey,
  color,
}: {
  categoryKey: SettingsCategoryKey;
  color: string;
}) {
  switch (categoryKey) {
    case 'profile':
      return <User size={18} color={color} />;
    case 'appearance':
      return <Palette size={18} color={color} />;
    case 'personalise':
      return <Sparkles size={18} color={color} />;
    case 'notes_editor':
      return <FileText size={18} color={color} />;
    case 'organisation':
      return <Sliders size={18} color={color} />;
    case 'calendar':
      return <Bell size={18} color={color} />;
    case 'audio_voice':
      return <Mic size={18} color={color} />;
    case 'widgets':
      return <LayoutGrid size={18} color={color} />;
    case 'security':
      return <Shield size={18} color={color} />;
    case 'backup':
      return <HardDrive size={18} color={color} />;
    case 'sync':
      return <Cloud size={18} color={color} />;
    case 'storage':
      return <Database size={18} color={color} />;
    case 'accessibility':
      return <Accessibility size={18} color={color} />;
    case 'advanced':
      return <Wrench size={18} color={color} />;
    case 'about':
    default:
      return <Info size={18} color={color} />;
  }
}

export function SettingsScreen() {
  const { settings, tokens } = useTheme();
  const nav = useNavigation<Nav>();
  const [searchQuery, setSearchQuery] = useState('');

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return SETTINGS_CATEGORIES;
    return SETTINGS_CATEGORIES.filter(
      (cat) =>
        cat.title.toLowerCase().includes(q) ||
        cat.subtitle.toLowerCase().includes(q) ||
        cat.keywords.some((kw) => kw.includes(q)),
    );
  }, [searchQuery]);

  return (
    <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
            Settings
          </Text>
          <Text style={{ color: tokens.textMuted, fontSize: 12 }}>
            Personalise & configure MySpace
          </Text>
        </View>

        {/* Global Settings Search */}
        <View style={[styles.searchBar, { backgroundColor: tokens.surface }]}>
          <Search size={16} color={tokens.textMuted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search settings (e.g. Studio, Drive, Hindi, PIN, Widgets)..."
            placeholderTextColor={tokens.textMuted}
            style={[styles.searchInput, { color: tokens.text }]}
          />
          {searchQuery.length > 0 && (
            <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
              <X size={16} color={tokens.textMuted} />
            </Pressable>
          )}
        </View>

        <ScrollView contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false}>
          {/* Compact Profile Summary + Studio Shortcut */}
          {!searchQuery.trim() && (
            <MorphSurface variant="elevated" style={styles.topBanner}>
              <Pressable
                onPress={() =>
                  nav.navigate('SettingsCategory', {
                    categoryKey: 'profile',
                    title: 'Profile & Account',
                  })
                }
                style={styles.profileRow}
              >
                <View style={[styles.avatar, { backgroundColor: tokens.accentSoft }]}>
                  {settings.profileAvatarUri ? (
                    <Image
                      source={{ uri: settings.profileAvatarUri }}
                      style={{ width: '100%', height: '100%' }}
                      contentFit="cover"
                    />
                  ) : (
                    <User size={22} color={tokens.accent} />
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: tokens.text, fontWeight: '800', fontSize: 16 }}>
                    {settings.userName || 'Friend'}
                  </Text>
                  <Text style={{ color: tokens.textMuted, fontSize: 12 }}>
                    Offline-first workspace · Tap to edit profile
                  </Text>
                </View>
                <ChevronRight size={18} color={tokens.textMuted} />
              </Pressable>

              <View style={[styles.bannerDivider, { backgroundColor: tokens.divider }]} />

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable
                  onPress={() => nav.navigate('Studio')}
                  style={[styles.quickStudioPill, { backgroundColor: tokens.accentSoft }]}
                >
                  <Sparkles size={15} color={tokens.accent} />
                  <Text style={{ color: tokens.accent, fontWeight: '700', fontSize: 12.5 }}>
                    Open MySpace Studio
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => nav.navigate('SyncCentre')}
                  style={[styles.quickStudioPill, { backgroundColor: tokens.surfaceInset }]}
                >
                  <Cloud size={15} color={tokens.text} />
                  <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 12.5 }}>
                    Sync & Devices
                  </Text>
                </Pressable>
              </View>
            </MorphSurface>
          )}

          {/* 15 Category Directory Cards */}
          <MorphSurface variant="card" noPadding style={{ overflow: 'hidden' }}>
            {filtered.length === 0 ? (
              <View style={{ padding: 20, alignItems: 'center' }}>
                <Text style={{ color: tokens.textMuted, fontSize: 13.5 }}>
                  No settings match &ldquo;{searchQuery.trim()}&rdquo;
                </Text>
              </View>
            ) : (
              filtered.map((cat, idx) => (
                <Pressable
                  key={cat.key}
                  onPress={() =>
                    nav.navigate('SettingsCategory', {
                      categoryKey: cat.key,
                      title: cat.title,
                    })
                  }
                  style={[
                    styles.categoryRow,
                    idx > 0
                      ? {
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: tokens.divider,
                        }
                      : null,
                  ]}
                >
                  <View style={[styles.catIconBox, { backgroundColor: tokens.surfaceInset }]}>
                    <CategoryIcon categoryKey={cat.key} color={tokens.accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: tokens.text, fontWeight: '700', fontSize: 14.5 }}>
                      {cat.title}
                    </Text>
                    <Text style={{ color: tokens.textMuted, fontSize: 12 }} numberOfLines={1}>
                      {cat.subtitle}
                    </Text>
                  </View>
                  <ChevronRight size={17} color={tokens.textMuted} />
                </Pressable>
              ))
            )}
          </MorphSurface>
        </ScrollView>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8,
  },
  title: {
    fontSize: 23,
    fontWeight: '700',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 2,
  },
  scrollPad: {
    paddingHorizontal: 16,
    paddingBottom: 120,
  },
  topBanner: {
    marginBottom: 14,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  bannerDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 11,
  },
  quickStudioPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 11,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  catIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

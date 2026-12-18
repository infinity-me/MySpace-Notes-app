import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { FlashList } from '@shopify/flash-list';
import { useFocusEffect, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { ArrowLeft, Link2, Lock, Plus, Search, X } from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useSecurity } from '../security/SecurityContext';
import { RootStackParamList } from '../types/navigation';
import { Category, Collection, SavedLinkRecord } from '../types/models';
import {
  deleteSavedLinkPermanent,
  listSavedLinks,
  refreshSavedLinkMetadata,
  saveLinkRecord,
} from '../db/linksRepo';
import { listCategories, listCollections } from '../db/foldersRepo';
import { fetchRichLinkPreview, normalizeAndValidateUrl } from '../services/linkPreviews';
import { LinkPreviewCard } from '../components/links/LinkPreviewCard';
import { MorphSurface } from '../components/common/MorphSurface';
import { MorphButton } from '../components/common/MorphButton';
import { EmptyState } from '../components/common/EmptyState';

type LinkFilter = 'all' | 'pinned' | 'favourite' | 'archived' | 'hidden' | 'trash';
type LinkSort = 'updated_desc' | 'created_desc' | 'alpha_asc' | 'domain';

export function LinksScreen() {
  const { settings, tokens } = useTheme();
  const { requestAuthentication, isPrivateUnlocked } = useSecurity();
  const nav = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'Links'>>();

  const [links, setLinks] = useState<SavedLinkRecord[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [filter, setFilter] = useState<LinkFilter>('all');
  const [sortBy, setSortBy] = useState<LinkSort>('updated_desc');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [collectionFilter, setCollectionFilter] = useState<string | null>(null);
  const [banner, setBanner] = useState('');

  const [composerOpen, setComposerOpen] = useState(Boolean(route.params?.openComposer));
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [personalNoteInput, setPersonalNoteInput] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [catIdInput, setCatIdInput] = useState<string | null>(null);
  const [colIdInput, setColIdInput] = useState<string | null>(null);
  const [lockedInput, setLockedInput] = useState(false);
  const [hiddenInput, setHiddenInput] = useState(false);
  const [fetchingPreview, setFetchingPreview] = useState(false);

  const load = useCallback(async () => {
    if (filter === 'hidden' && !isPrivateUnlocked) {
      setLinks([]);
      return;
    }
    const [items, cats, cols] = await Promise.all([
      listSavedLinks({
        filter,
        categoryId: categoryFilter,
        collectionId: collectionFilter,
        search,
        sortBy,
      }),
      listCategories(),
      listCollections(),
    ]);
    setLinks(items);
    setCategories(cats);
    setCollections(cols);
  }, [filter, categoryFilter, collectionFilter, search, sortBy, isPrivateUnlocked]);

  useEffect(() => {
    load();
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const openNewComposer = () => {
    setEditingId(undefined);
    setUrlInput('');
    setTitleInput('');
    setPersonalNoteInput('');
    setTagsInput('');
    setCatIdInput(null);
    setColIdInput(null);
    setLockedInput(false);
    setHiddenInput(false);
    setComposerOpen(true);
  };

  const openEditComposer = async (item: SavedLinkRecord) => {
    if (item.isLocked) {
      const ok = await requestAuthentication('Unlock protected link');
      if (!ok) return;
    }
    setEditingId(item.id);
    setUrlInput(item.url);
    setTitleInput(item.title);
    setPersonalNoteInput(item.personalNote);
    setTagsInput(item.tags.join(', '));
    setCatIdInput(item.categoryId);
    setColIdInput(item.collectionId);
    setLockedInput(item.isLocked);
    setHiddenInput(item.isHidden);
    setComposerOpen(true);
  };

  const handleSaveLink = async () => {
    const valid = normalizeAndValidateUrl(urlInput);
    if (!valid) {
      Alert.alert('Check Link Address', 'Please enter a valid web address starting with https:// or example.com.');
      return;
    }

    const tags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    // Save locally immediately so offline / slow networks never block user!
    const saved = await saveLinkRecord({
      id: editingId,
      url: valid,
      title: titleInput.trim() || undefined,
      personalNote: personalNoteInput.trim(),
      tags,
      categoryId: catIdInput,
      collectionId: colIdInput,
      isLocked: lockedInput,
      isHidden: hiddenInput,
    });
    setComposerOpen(false);
    await load();

    if (settings.linkPreviewsNetworkEnabled !== false) {
      setFetchingPreview(true);
      fetchRichLinkPreview(valid, { allowNetwork: true })
        .then(async (meta) => {
          await saveLinkRecord({
            id: saved.id,
            url: meta.url,
            domain: meta.domain,
            title: titleInput.trim() || meta.title,
            description: meta.description,
            imageUrl: meta.imageUrl,
            cachedThumbUri: meta.cachedThumbUri,
            faviconUrl: meta.faviconUrl,
            fetchedAt: meta.fetchedAt,
          });
          await load();
        })
        .catch(() => {})
        .finally(() => setFetchingPreview(false));
    }
  };

  return (
    <LinearGradient colors={tokens.ambientGradient} style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <Pressable onPress={() => nav.goBack()} hitSlop={10}>
            <ArrowLeft size={22} color={tokens.text} />
          </Pressable>
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={[styles.title, { color: tokens.text, fontFamily: tokens.fontFamily }]}>
              Saved Links
            </Text>
            <Text style={{ color: tokens.textMuted, fontSize: 12 }}>
              {links.length} bookmark{links.length === 1 ? '' : 's'}
              {fetchingPreview ? ' · Fetching preview…' : ''}
            </Text>
          </View>
          <Pressable
            onPress={openNewComposer}
            style={[styles.addBtn, { backgroundColor: tokens.accent }]}
          >
            <Plus size={18} color={tokens.accentOnAccent} />
          </Pressable>
        </View>

        {!!banner && (
          <View style={[styles.banner, { backgroundColor: tokens.accentSoft }]}>
            <Text style={{ color: tokens.accent, fontSize: 12, fontWeight: '700' }}>{banner}</Text>
          </View>
        )}

        <View style={{ paddingHorizontal: 16, marginBottom: 8 }}>
          <View style={[styles.searchBar, { backgroundColor: tokens.surface, borderColor: tokens.border }]}>
            <Search size={16} color={tokens.textMuted} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search titles, domains, notes, tags…"
              placeholderTextColor={tokens.textMuted}
              style={{ flex: 1, color: tokens.text, fontSize: 13.5 }}
            />
            {search.length > 0 && (
              <Pressable onPress={() => setSearch('')} hitSlop={8}>
                <X size={15} color={tokens.textMuted} />
              </Pressable>
            )}
          </View>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsScroll}
          style={{ maxHeight: 38, marginBottom: 8 }}
        >
          {(
            [
              ['all', 'All'],
              ['pinned', 'Pinned'],
              ['favourite', 'Favourites'],
              ['archived', 'Archived'],
              ['hidden', 'Hidden'],
              ['trash', 'Trash'],
            ] as Array<[LinkFilter, string]>
          ).map(([fk, lbl]) => {
            const active = filter === fk;
            return (
              <Pressable
                key={fk}
                onPress={async () => {
                  if (fk === 'hidden' && !isPrivateUnlocked) {
                    const ok = await requestAuthentication('Unlock Hidden Links');
                    if (!ok) return;
                  }
                  setFilter(fk);
                }}
                style={[styles.chip, { backgroundColor: active ? tokens.accent : tokens.surface }]}
              >
                <Text style={{ color: active ? tokens.accentOnAccent : tokens.textSecondary, fontSize: 12, fontWeight: '700' }}>
                  {lbl}
                </Text>
              </Pressable>
            );
          })}
          {(
            [
              ['updated_desc', 'Recent'],
              ['created_desc', 'Created'],
              ['alpha_asc', 'Title A–Z'],
              ['domain', 'Domain'],
            ] as Array<[LinkSort, string]>
          ).map(([sk, lbl]) => (
            <Pressable
              key={sk}
              onPress={() => setSortBy(sk)}
              style={[
                styles.chip,
                { backgroundColor: sortBy === sk ? tokens.accentSoft : tokens.surfaceInset },
              ]}
            >
              <Text style={{ color: sortBy === sk ? tokens.accent : tokens.textMuted, fontSize: 11.5, fontWeight: '600' }}>
                {lbl}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        <FlashList
          data={links}
          keyExtractor={(it) => it.id}
          contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
          ListEmptyComponent={
            <EmptyState
              icon={<Link2 size={24} color={tokens.accent} />}
              title="No saved links yet"
              subtitle="Save articles, videos, documents or websites with offline rich preview cards."
              actionLabel="Save Link"
              onAction={openNewComposer}
            />
          }
          renderItem={({ item }) => (
            <View style={{ marginBottom: 10 }}>
              <LinkPreviewCard
                title={item.title}
                description={item.description}
                personalNote={item.personalNote}
                url={item.url}
                domain={item.domain}
                imageUrl={item.imageUrl}
                cachedThumbUri={item.cachedThumbUri}
                faviconUrl={item.faviconUrl}
                isPinned={item.isPinned}
                isFavourite={item.isFavourite}
                isLocked={item.isLocked}
                onEdit={() => openEditComposer(item)}
                onCopied={() => {
                  setBanner('Link copied to clipboard');
                  setTimeout(() => setBanner(''), 2500);
                }}
                onTogglePin={async () => {
                  await saveLinkRecord({ id: item.id, url: item.url, isPinned: !item.isPinned });
                  load();
                }}
                onToggleFavourite={async () => {
                  await saveLinkRecord({ id: item.id, url: item.url, isFavourite: !item.isFavourite });
                  load();
                }}
                onRefresh={async () => {
                  if (settings.linkPreviewsNetworkEnabled === false) {
                    setBanner('Automatic web previews are disabled in Privacy Settings');
                    setTimeout(() => setBanner(''), 3000);
                    return;
                  }
                  setFetchingPreview(true);
                  await refreshSavedLinkMetadata(item.id, true);
                  setFetchingPreview(false);
                  load();
                }}
                onRemove={async () => {
                  if (filter === 'trash') {
                    await deleteSavedLinkPermanent(item.id);
                  } else {
                    await saveLinkRecord({ id: item.id, url: item.url, isDeleted: true });
                  }
                  load();
                }}
              />
            </View>
          )}
        />

        {/* Save / Edit Link Modal */}
        <Modal
          visible={composerOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setComposerOpen(false)}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.modalBackdrop}
          >
            <MorphSurface variant="elevated" style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={{ color: tokens.text, fontSize: 17, fontWeight: '700' }}>
                  {editingId ? 'Edit Saved Link' : 'Save Link'}
                </Text>
                <Pressable onPress={() => setComposerOpen(false)}>
                  <X size={20} color={tokens.textMuted} />
                </Pressable>
              </View>

              <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>
                <TextInput
                  value={urlInput}
                  onChangeText={setUrlInput}
                  placeholder="https://example.com/article"
                  placeholderTextColor={tokens.textMuted}
                  autoCapitalize="none"
                  keyboardType="url"
                  style={[styles.input, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                />
                <TextInput
                  value={titleInput}
                  onChangeText={setTitleInput}
                  placeholder="Title (auto-detected if left blank)"
                  placeholderTextColor={tokens.textMuted}
                  style={[styles.input, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                />
                <TextInput
                  value={personalNoteInput}
                  onChangeText={setPersonalNoteInput}
                  placeholder="Personal note or description…"
                  placeholderTextColor={tokens.textMuted}
                  multiline
                  style={[styles.input, { backgroundColor: tokens.surfaceInset, color: tokens.text, minHeight: 64 }]}
                />
                <TextInput
                  value={tagsInput}
                  onChangeText={setTagsInput}
                  placeholder="Tags (comma-separated)"
                  placeholderTextColor={tokens.textMuted}
                  style={[styles.input, { backgroundColor: tokens.surfaceInset, color: tokens.text }]}
                />

                {collections.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {collections.map((c) => (
                        <Pressable
                          key={c.id}
                          onPress={() => setColIdInput(colIdInput === c.id ? null : c.id)}
                          style={[
                            styles.chip,
                            { backgroundColor: colIdInput === c.id ? tokens.accent : tokens.surfaceInset },
                          ]}
                        >
                          <Text style={{ color: colIdInput === c.id ? tokens.accentOnAccent : tokens.text, fontSize: 11.5, fontWeight: '600' }}>
                            {c.name}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </ScrollView>
                )}

                {categories.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {categories.slice(0, 8).map((c) => (
                        <Pressable
                          key={c.id}
                          onPress={() => setCatIdInput(catIdInput === c.id ? null : c.id)}
                          style={[
                            styles.chip,
                            { backgroundColor: catIdInput === c.id ? c.colorHex : tokens.surfaceInset },
                          ]}
                        >
                          <Text style={{ color: catIdInput === c.id ? '#FFF' : tokens.text, fontSize: 11.5, fontWeight: '600' }}>
                            {c.name}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </ScrollView>
                )}

                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                  <Pressable
                    onPress={() => setLockedInput((v) => !v)}
                    style={[styles.chip, { backgroundColor: lockedInput ? tokens.warningSoft : tokens.surfaceInset }]}
                  >
                    <Lock size={13} color={lockedInput ? tokens.warning : tokens.textMuted} />
                    <Text style={{ color: tokens.text, fontSize: 12, fontWeight: '600', marginLeft: 5 }}>
                      {lockedInput ? 'Locked' : 'Lock Link'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setHiddenInput((v) => !v)}
                    style={[styles.chip, { backgroundColor: hiddenInput ? tokens.accentSoft : tokens.surfaceInset }]}
                  >
                    <Text style={{ color: tokens.text, fontSize: 12, fontWeight: '600' }}>
                      {hiddenInput ? 'Hidden: On' : 'Hide Link'}
                    </Text>
                  </Pressable>
                </View>

                <MorphButton label="Save Link" variant="primary" onPress={handleSaveLink} />
                {fetchingPreview && <ActivityIndicator color={tokens.accent} style={{ marginTop: 8 }} />}
              </ScrollView>
            </MorphSurface>
          </KeyboardAvoidingView>
        </Modal>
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
  title: { fontSize: 22, fontWeight: '700' },
  addBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  banner: {
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 8,
    borderRadius: 10,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
  },
  chipsScroll: {
    paddingHorizontal: 16,
    gap: 7,
    alignItems: 'center',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 10,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,12,18,0.5)',
    justifyContent: 'flex-end',
    padding: 12,
  },
  modalCard: {
    width: '100%',
    marginBottom: 8,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  input: {
    width: '100%',
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    fontSize: 14,
    marginBottom: 8,
  },
});

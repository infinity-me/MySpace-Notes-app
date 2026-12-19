import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as DocumentPicker from 'expo-document-picker';
import { createId } from '../utils/id';
import { AttachmentItem, LinkPreviewItem } from '../types/models';
import { addAttachmentRecord, addLinkPreviewRecord, SaveNoteInput } from '../db/notesRepo';
import { mapAppError } from '../utils/errors';

function safeDeleteLocalFile(uri: string | null | undefined): void {
  if (!uri) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // Ignore cleanup errors
  }
}

function ensureMediaDirs(): { attachmentsDir: Directory; thumbsDir: Directory } {
  const attachmentsDir = new Directory(Paths.document, 'vellum_attachments');
  const thumbsDir = new Directory(Paths.document, 'vellum_thumbs');
  if (!attachmentsDir.exists) {
    attachmentsDir.create({ intermediates: true, idempotent: true });
  }
  if (!thumbsDir.exists) {
    thumbsDir.create({ intermediates: true, idempotent: true });
  }
  return { attachmentsDir, thumbsDir };
}

function normalizeLocalFileUri(uri: string): string {
  const trimmed = uri.trim();
  if (trimmed.startsWith('/')) {
    return `file://${trimmed}`;
  }
  return trimmed;
}

export async function copyUriToPrivateAttachments(
  sourceUri: string,
  preferredName: string,
): Promise<{ uri: string; sizeBytes: number }> {
  const { attachmentsDir } = ensureMediaDirs();
  const normalizedSourceUri = normalizeLocalFileUri(sourceUri);
  const safeName = `${createId('file')}_${preferredName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const srcFile = new File(normalizedSourceUri);
  const destFile = new File(attachmentsDir, safeName);
  if (!srcFile.exists) {
    throw new Error(`Recorded or selected file is missing at ${normalizedSourceUri}`);
  }
  try {
    await srcFile.copy(destFile);
    if (destFile.exists && (destFile.size || 0) > 0) {
      return { uri: destFile.uri, sizeBytes: destFile.size || srcFile.size || 0 };
    }
  } catch {
    // Fallback to raw byte read/write below when File.copy fails across providers/cache scopes.
  }
  try {
    const bytes = await srcFile.bytes();
    if (bytes && bytes.byteLength > 0) {
      destFile.write(bytes);
      if (destFile.exists) {
        return { uri: destFile.uri, sizeBytes: destFile.size || bytes.byteLength };
      }
    }
  } catch {
    // If byte copy also fails, keep sourceUri only when it genuinely exists with non-zero bytes.
  }
  if (srcFile.exists && (srcFile.size || 0) > 0) {
    return { uri: normalizedSourceUri, sizeBytes: srcFile.size || 0 };
  }
  throw new Error('Could not persist local file copy cleanly');
}

async function generateImageThumbnail(imageUri: string): Promise<string | null> {
  try {
    const result = await ImageManipulator.manipulateAsync(
      imageUri,
      [{ resize: { width: 420 } }],
      { compress: 0.72, format: ImageManipulator.SaveFormat.JPEG },
    );
    const { thumbsDir } = ensureMediaDirs();
    const thumbDest = new File(thumbsDir, `${createId('thumb')}.jpg`);
    const tempThumb = new File(result.uri);
    await tempThumb.copy(thumbDest);
    return thumbDest.uri;
  } catch {
    return null;
  }
}

export async function pickAndAttachImages(
  noteId: string,
  fromCamera: boolean,
  currentCount: number,
  parentContext?: Partial<SaveNoteInput>,
): Promise<{ items: AttachmentItem[]; error?: string }> {
  try {
    if (fromCamera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        return {
          items: [],
          error: 'Camera permission was denied. Enable camera access in Android Settings to capture photos.',
        };
      }
      const res = await ImagePicker.launchCameraAsync({
        quality: 0.88,
        allowsEditing: false,
      });
      if (res.canceled || !res.assets?.length) return { items: [] };
      const asset = res.assets[0];
      const name = asset.fileName || `photo_${Date.now()}.jpg`;
      const copied = await copyUriToPrivateAttachments(asset.uri, name);
      const thumb = await generateImageThumbnail(copied.uri);
      try {
        const saved = await addAttachmentRecord(
          {
            noteId,
            type: 'image',
            uri: copied.uri,
            thumbnailUri: thumb,
            name,
            mimeType: asset.mimeType || 'image/jpeg',
            sizeBytes: copied.sizeBytes || asset.fileSize || 0,
            caption: '',
            sortOrder: currentCount,
          },
          parentContext,
        );
        return { items: [saved] };
      } catch (dbErr) {
        if (copied.uri !== asset.uri) safeDeleteLocalFile(copied.uri);
        safeDeleteLocalFile(thumb);
        return { items: [], error: mapAppError(dbErr, 'attachment').message };
      }
    }

    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      return {
        items: [],
        error: 'Photo library permission was denied. Allow photo access in settings to attach images.',
      };
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      quality: 0.88,
      selectionLimit: 8,
    });
    if (res.canceled || !res.assets?.length) return { items: [] };

    const out: AttachmentItem[] = [];
    for (let i = 0; i < res.assets.length; i++) {
      const asset = res.assets[i];
      const name = asset.fileName || `image_${Date.now()}_${i}.jpg`;
      const copied = await copyUriToPrivateAttachments(asset.uri, name);
      const thumb = await generateImageThumbnail(copied.uri);
      try {
        const saved = await addAttachmentRecord(
          {
            noteId,
            type: 'image',
            uri: copied.uri,
            thumbnailUri: thumb,
            name,
            mimeType: asset.mimeType || 'image/jpeg',
            sizeBytes: copied.sizeBytes || asset.fileSize || 0,
            caption: '',
            sortOrder: currentCount + i,
          },
          parentContext,
        );
        out.push(saved);
      } catch (dbErr) {
        if (copied.uri !== asset.uri) safeDeleteLocalFile(copied.uri);
        safeDeleteLocalFile(thumb);
        return { items: out, error: mapAppError(dbErr, 'attachment').message };
      }
    }
    return { items: out };
  } catch (err) {
    return {
      items: [],
      error: mapAppError(err, 'attachment').message,
    };
  }
}

export async function pickCustomNoteBackgroundImage(): Promise<{
  uri: string | null;
  error?: string;
}> {
  try {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      return { uri: null, error: 'Media library permission is required.' };
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: false,
      quality: 0.82,
    });
    if (res.canceled || !res.assets?.length) return { uri: null };
    const asset = res.assets[0];
    const copied = await copyUriToPrivateAttachments(
      asset.uri,
      asset.fileName || `bg_${Date.now()}.jpg`,
    );
    return { uri: copied.uri };
  } catch (err) {
    return {
      uri: null,
      error: err instanceof Error ? err.message : 'Failed to pick wallpaper image',
    };
  }
}

export async function pickAndAttachDocuments(
  noteId: string,
  currentCount: number,
  parentContext?: Partial<SaveNoteInput>,
): Promise<{ items: AttachmentItem[]; error?: string }> {
  try {
    const res = await DocumentPicker.getDocumentAsync({
      multiple: true,
      copyToCacheDirectory: true,
      type: ['application/pdf', 'text/*', 'application/*', '*/*'],
    });
    if (res.canceled || !res.assets?.length) return { items: [] };

    const out: AttachmentItem[] = [];
    for (let i = 0; i < res.assets.length; i++) {
      const asset = res.assets[i];
      const mime = asset.mimeType || 'application/octet-stream';
      const isPdf = mime.includes('pdf') || asset.name.toLowerCase().endsWith('.pdf');
      const isImage = mime.startsWith('image/');
      const copied = await copyUriToPrivateAttachments(asset.uri, asset.name);
      const thumb = isImage ? await generateImageThumbnail(copied.uri) : null;
      try {
        const saved = await addAttachmentRecord(
          {
            noteId,
            type: isImage ? 'image' : isPdf ? 'pdf' : 'document',
            uri: copied.uri,
            thumbnailUri: thumb,
            name: asset.name,
            mimeType: mime,
            sizeBytes: copied.sizeBytes || asset.size || 0,
            caption: '',
            sortOrder: currentCount + i,
          },
          parentContext,
        );
        out.push(saved);
      } catch (dbErr) {
        if (copied.uri !== asset.uri) safeDeleteLocalFile(copied.uri);
        safeDeleteLocalFile(thumb);
        return { items: out, error: mapAppError(dbErr, 'attachment').message };
      }
    }
    return { items: out };
  } catch (err) {
    return {
      items: [],
      error: mapAppError(err, 'attachment').message,
    };
  }
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val < 10 && idx > 0 ? val.toFixed(1) : Math.round(val)} ${units[idx]}`;
}

export async function previewLocalFile(uri: string): Promise<boolean> {
  try {
    const file = new File(uri);
    if (!file.exists) return false;
    const can = await file.canPreview();
    if (can) {
      await file.preview();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function attachUrlWithPreview(
  noteId: string,
  rawUrl: string,
  parentContext?: Partial<SaveNoteInput>,
): Promise<LinkPreviewItem> {
  const normalized = /^https?:\/\//i.test(rawUrl.trim())
    ? rawUrl.trim()
    : `https://${rawUrl.trim()}`;
  let domain = normalized;
  try {
    domain = new URL(normalized).hostname.replace(/^www\./, '');
  } catch {
    // Keep normalized string fallback
  }

  let title = domain;
  let description = '';
  let imageUrl: string | undefined;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch(normalized, { signal: controller.signal });
    clearTimeout(timer);
    const contentType = resp.headers.get('content-type') || '';
    if (resp.ok && contentType.includes('text/html')) {
      const html = (await resp.text()).slice(0, 32000);
      const ogTitle =
        html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ??
        html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1];
      const ogDesc =
        html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)?.[1] ??
        html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)?.[1];
      const ogImage = html.match(
        /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i,
      )?.[1];

      if (ogTitle) title = ogTitle.trim();
      if (ogDesc) description = ogDesc.trim();
      if (ogImage && /^https?:\/\//i.test(ogImage)) imageUrl = ogImage.trim();
    }
  } catch {
    // Graceful offline / timeout fallback
  }

  return addLinkPreviewRecord(
    {
      noteId,
      url: normalized,
      title,
      description,
      imageUrl,
      domain,
    },
    parentContext,
  );
}

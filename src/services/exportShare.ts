import { Share } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { NoteRecord } from '../types/models';
import {
  documentToHtml,
  documentToMarkdown,
  documentToPlainText,
} from '../utils/richText';

export type ExportFormat = 'plain' | 'formatted' | 'markdown' | 'pdf' | 'image';

export async function shareNoteAsPlainText(note: NoteRecord): Promise<void> {
  const body = documentToPlainText(note.document);
  const message = note.title ? `${note.title}\n\n${body}` : body;
  await Share.share({
    title: note.title || 'Note',
    message,
  });
}

export async function shareMultipleNotesAsText(notes: NoteRecord[]): Promise<void> {
  const visible = notes.filter((n) => !n.isLocked);
  if (visible.length === 0) {
    throw new Error('Locked notes cannot be bulk-exported without unlocking first.');
  }
  const combined = visible
    .map((n) => `# ${n.title || 'Untitled'}\n\n${documentToPlainText(n.document)}`)
    .join('\n\n---\n\n');
  await Share.share({
    title: `${visible.length} Notes from MySpace`,
    message: combined,
  });
}

export async function shareNoteAsFormattedHtml(note: NoteRecord): Promise<void> {
  const html = documentToHtml(note.title, note.document, {
    bgColor: note.appearance.backgroundColor,
    textColor: note.appearance.textColor,
  });
  const safeSlug = (note.title || 'note').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
  const file = new File(Paths.cache, `${safeSlug}_${Date.now()}.html`);
  await file.write(html);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, {
      mimeType: 'text/html',
      dialogTitle: `Share ${note.title || 'Note'} (HTML)`,
    });
  } else {
    await Share.share({ title: note.title, message: documentToPlainText(note.document) });
  }
}

export async function shareNoteAsMarkdown(note: NoteRecord): Promise<void> {
  const md = documentToMarkdown(note.title, note.document);
  const safeSlug = (note.title || 'note').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
  const file = new File(Paths.cache, `${safeSlug}_${Date.now()}.md`);
  await file.write(md);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, {
      mimeType: 'text/markdown',
      dialogTitle: `Export ${note.title || 'Note'} (Markdown)`,
    });
  } else {
    await Share.share({ title: note.title, message: md });
  }
}

export async function shareNoteAsPdf(note: NoteRecord): Promise<void> {
  const html = documentToHtml(note.title, note.document, {
    bgColor: note.appearance.backgroundColor ?? '#FAF8F4',
    textColor: note.appearance.textColor ?? '#1E1F26',
  });
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/pdf',
      UTI: 'com.adobe.pdf',
      dialogTitle: `Export ${note.title || 'Note'} as PDF`,
    });
  }
}

export async function shareGeneratedImageUri(
  imageUri: string,
  title: string,
): Promise<void> {
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(imageUri, {
      mimeType: 'image/png',
      UTI: 'public.png',
      dialogTitle: `Share ${title || 'Note'} Image`,
    });
  }
}

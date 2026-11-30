import { File } from 'expo-file-system';
import {
  AudioModule,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
} from 'expo-audio';
import { copyUriToPrivateAttachments } from './attachments';
import { addAttachmentRecord, SaveNoteInput } from '../db/notesRepo';
import { AttachmentItem } from '../types/models';
import { AppUserError, logSafeDevError, mapAppError } from '../utils/errors';

export async function requestAudioMicPermission(): Promise<boolean> {
  try {
    const res = await requestRecordingPermissionsAsync();
    return res.granted;
  } catch {
    return false;
  }
}

export async function prepareRecordingAudioSession(): Promise<void> {
  await setAudioModeAsync({
    allowsRecording: true,
    playsInSilentMode: true,
  });
}

export async function restorePlaybackAudioSession(): Promise<void> {
  await setAudioModeAsync({
    allowsRecording: false,
    playsInSilentMode: true,
  });
}

function cleanupCopiedAudio(copiedUri: string, tempUri: string): void {
  if (!copiedUri || copiedUri === tempUri) return;
  try {
    const f = new File(copiedUri);
    if (f.exists) f.delete();
  } catch {
    // Ignore cleanup errors
  }
}

export async function saveRecordedAudioAttachment(params: {
  noteId: string;
  tempUri: string;
  title?: string;
  durationMs: number;
  waveform: number[];
  transcript?: string;
  sortOrder: number;
  parentContext?: Partial<SaveNoteInput>;
}): Promise<AttachmentItem> {
  if (!params.tempUri) {
    throw new AppUserError(
      'No voice audio file was created. Please tap Record and speak before saving.',
      { title: 'Recording Empty', category: 'recording', retryable: true },
    );
  }
  const name =
    (params.title?.trim() || `Voice Note ${new Date().toLocaleTimeString()}`) + '.m4a';
  const copied = await copyUriToPrivateAttachments(params.tempUri, name);
  try {
    return await addAttachmentRecord(
      {
        noteId: params.noteId,
        type: 'audio',
        uri: copied.uri,
        thumbnailUri: null,
        name,
        mimeType: 'audio/mp4',
        sizeBytes: copied.sizeBytes,
        caption: '',
        durationMs: Math.max(0, params.durationMs),
        waveform:
          params.waveform.length > 0 ? params.waveform : [0.25, 0.5, 0.7, 0.4, 0.6, 0.3],
        transcript: params.transcript ?? '',
        sortOrder: params.sortOrder,
      },
      params.parentContext,
    );
  } catch (err) {
    cleanupCopiedAudio(copied.uri, params.tempUri);
    logSafeDevError('saveRecordedAudioAttachment', err);
    const mapped = mapAppError(err, 'recording');
    throw new AppUserError(mapped.message, {
      title: mapped.title,
      category: 'recording',
      retryable: true,
    });
  }
}

export { AudioModule, RecordingPresets };

import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

export type VoiceLanguageMode =
  | 'auto'
  | 'hi-IN'
  | 'hi-Latn'
  | 'en-IN'
  | 'en-US'
  | 'hinglish';

export interface VoiceAvailability {
  available: boolean;
  onDeviceAvailable: boolean;
  engineName: string;
}

export interface VoiceSessionCallbacks {
  onPartial?: (text: string, rawText: string) => void;
  onFinal?: (text: string, rawText: string) => void;
  onRms?: (normalizedAmp: number) => void;
  onState?: (
    state: 'listening' | 'processing' | 'stopped' | 'error',
    message?: string,
    meta?: { errorCode?: number; needsOfflinePack?: boolean },
  ) => void;
}

const MySpaceSpeech = NativeModules.MySpaceSpeech as
  | {
      isAvailable: () => Promise<{ available: boolean; onDeviceAvailable: boolean }>;
      startListening: (languageTag: string, preferOffline: boolean) => Promise<boolean>;
      stopListening: () => Promise<boolean>;
      cancelListening: () => Promise<boolean>;
      openOfflineSpeechSettings?: () => Promise<boolean>;
    }
  | undefined;

export async function openOfflineSpeechSettings(): Promise<boolean> {
  if (Platform.OS === 'android' && MySpaceSpeech?.openOfflineSpeechSettings) {
    try {
      return await MySpaceSpeech.openOfflineSpeechSettings();
    } catch {
      return false;
    }
  }
  return false;
}

const DEVA_VOWELS: Record<string, string> = {
  'अ': 'a',
  'आ': 'aa',
  'इ': 'i',
  'ई': 'ee',
  'उ': 'u',
  'ऊ': 'oo',
  'ऋ': 'ri',
  'ए': 'e',
  'ऐ': 'ai',
  'ओ': 'o',
  'औ': 'au',
  'ऑ': 'o',
  'अं': 'an',
  'अः': 'ah',
};

const DEVA_CONSONANTS: Record<string, string> = {
  'क': 'k',
  'ख': 'kh',
  'ग': 'g',
  'घ': 'gh',
  'ङ': 'ng',
  'च': 'ch',
  'छ': 'chh',
  'ज': 'j',
  'झ': 'jh',
  'ञ': 'ny',
  'ट': 't',
  'ठ': 'th',
  'ड': 'd',
  'ढ': 'dh',
  'ण': 'n',
  'त': 't',
  'थ': 'th',
  'द': 'd',
  'ध': 'dh',
  'न': 'n',
  'प': 'p',
  'फ': 'ph',
  'ब': 'b',
  'भ': 'bh',
  'म': 'm',
  'य': 'y',
  'र': 'r',
  'ल': 'l',
  'व': 'v',
  'श': 'sh',
  'ष': 'sh',
  'स': 's',
  'ह': 'h',
  'क़': 'q',
  'ख़': 'kh',
  'ग़': 'gh',
  'ज़': 'z',
  'ड़': 'r',
  'ढ़': 'rh',
  'फ़': 'f',
  'य़': 'y',
  'ळ': 'l',
};

const DEVA_MATRAS: Record<string, string> = {
  'ा': 'aa',
  'ि': 'i',
  'ी': 'ee',
  'ु': 'u',
  'ू': 'oo',
  'ृ': 'ri',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
  'ॉ': 'o',
  'ँ': 'n',
  'ं': 'n',
  'ः': 'h',
  '़': '',
};

const DEVA_DIGITS: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

const VIRAMA = '्';

function transliterateDevanagariWord(word: string): string {
  // Handle common conjuncts and nasal vowels accurately for Hinglish legibility
  const chars = Array.from(word);
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (DEVA_DIGITS[ch] !== undefined) {
      out += DEVA_DIGITS[ch];
      continue;
    }
    if (ch === '।' || ch === '॥') {
      out += '.';
      continue;
    }
    if (DEVA_VOWELS[ch] !== undefined) {
      out += DEVA_VOWELS[ch];
      continue;
    }
    if (DEVA_CONSONANTS[ch] !== undefined) {
      const base = DEVA_CONSONANTS[ch];
      const next = chars[i + 1];
      if (next === VIRAMA) {
        out += base;
        i++;
      } else if (next && DEVA_MATRAS[next] !== undefined) {
        out += base + DEVA_MATRAS[next];
        i++;
      } else {
        // Drop schwa on final consonant for natural Hindi speech transliteration (e.g. आज -> aaj)
        const isLast = i === chars.length - 1;
        out += isLast ? base : `${base}a`;
      }
      continue;
    }
    if (DEVA_MATRAS[ch] !== undefined) {
      out += DEVA_MATRAS[ch];
      continue;
    }
    out += ch;
  }
  return out;
}

/**
 * Deterministic Devanagari -> readable Roman Hindi (Hinglish) transliterator.
 * Preserves Latin/English words verbatim and converts Devanagari script tokens cleanly.
 */
export function devanagariToRoman(input: string): string {
  if (!input) return '';
  return input
    .split(/(\s+)/)
    .map((tok) => (/[\u0900-\u097F]/.test(tok) ? transliterateDevanagariWord(tok) : tok))
    .join('');
}

const HINGLISH_ROMAN_TO_DEVA: Record<string, string> = {
  namaste: 'नमस्ते',
  aaj: 'आज',
  kal: 'कल',
  bahut: 'बहुत',
  achha: 'अच्छा',
  accha: 'अच्छा',
  achchha: 'अच्छा',
  theek: 'ठीक',
  thik: 'ठीक',
  hai: 'है',
  hain: 'हैं',
  haan: 'हाँ',
  nahi: 'नहीं',
  nahin: 'नहीं',
  kya: 'क्या',
  kyon: 'क्यों',
  aur: 'और',
  mera: 'मेरा',
  meri: 'मेरी',
  mere: 'मेरे',
  main: 'मैं',
  hum: 'हम',
  aap: 'आप',
  tum: 'तुम',
  subah: 'सुबह',
  shaam: 'शाम',
  raat: 'रात',
  din: 'दिन',
  kaam: 'काम',
  ghar: 'घर',
  yaad: 'याद',
  likho: 'लिखो',
  note: 'नोट',
  samay: 'समय',
  baje: 'बजे',
};

/**
 * Converts common spoken Roman Hindi words into Devanagari when Devanagari mode is chosen
 * while preserving pure English words intact (no translation or rewriting).
 */
export function convertRomanHindiHints(input: string, mode: VoiceLanguageMode): string {
  if (mode !== 'hi-IN') return input;
  return input
    .split(/(\s+)/)
    .map((tok) => {
      const clean = tok.toLowerCase().replace(/[.,!?]+$/, '');
      const suffix = tok.slice(clean.length);
      const deva = HINGLISH_ROMAN_TO_DEVA[clean];
      return deva ? deva + suffix : tok;
    })
    .join('');
}

/**
 * Applies explicit spoken punctuation commands cleanly without translating or altering meaning.
 */
export function formatSpokenTranscript(
  rawText: string,
  mode: VoiceLanguageMode,
): string {
  let out = rawText.trim();
  if (!out) return '';

  // Spoken punctuation normalization (case-insensitive)
  out = out
    .replace(/\bnew line\b/gi, '\n')
    .replace(/\bnext line\b/gi, '\n')
    .replace(/\bfull stop\b/gi, '.')
    .replace(/\bpurna viram\b/gi, '।')
    .replace(/\bcomma\b/gi, ',')
    .replace(/\bquestion mark\b/gi, '?')
    .replace(/\bexclamation mark\b/gi, '!')
    .replace(/\s+([,.?!।])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ');

  if (mode === 'hi-Latn') {
    out = devanagariToRoman(out);
  } else if (mode === 'hi-IN') {
    out = convertRomanHindiHints(out, mode);
  }

  return out.trim();
}

export function resolveAndroidSpeechLocale(mode: VoiceLanguageMode): string {
  switch (mode) {
    case 'hi-IN':
    case 'hi-Latn':
      return 'hi-IN';
    case 'en-US':
      return 'en-US';
    case 'en-IN':
    case 'hinglish':
    case 'auto':
    default:
      return 'en-IN';
  }
}

export async function getVoiceAvailability(): Promise<VoiceAvailability> {
  if (Platform.OS === 'android' && MySpaceSpeech) {
    const info = await MySpaceSpeech.isAvailable();
    return {
      available: info.available,
      onDeviceAvailable: info.onDeviceAvailable,
      engineName: 'Android Native SpeechRecognizer',
    };
  }
  if (typeof window !== 'undefined') {
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    const hasWebSpeech = Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
    return {
      available: hasWebSpeech,
      onDeviceAvailable: false,
      engineName: hasWebSpeech ? 'Desktop Speech Recognition' : 'Unavailable',
    };
  }
  return { available: false, onDeviceAvailable: false, engineName: 'Unavailable' };
}

export class VoiceTypingSession {
  private subResult: { remove: () => void } | null = null;
  private subRms: { remove: () => void } | null = null;
  private subState: { remove: () => void } | null = null;
  private webRec: { stop?: () => void; abort?: () => void } | null = null;

  async start(
    mode: VoiceLanguageMode,
    preferOffline: boolean,
    callbacks: VoiceSessionCallbacks,
  ): Promise<boolean> {
    this.cleanup();
    const locale = resolveAndroidSpeechLocale(mode);

    if (Platform.OS === 'android' && MySpaceSpeech) {
      const emitter = new NativeEventEmitter(NativeModules.MySpaceSpeech);
      this.subResult = emitter.addListener(
        'MySpaceSpeechResult',
        (ev: { results?: string[]; isFinal?: boolean }) => {
          const raw = ev.results?.[0] ?? '';
          if (!raw) return;
          const formatted = formatSpokenTranscript(raw, mode);
          if (ev.isFinal) {
            callbacks.onFinal?.(formatted, raw);
          } else {
            callbacks.onPartial?.(formatted, raw);
          }
        },
      );
      this.subRms = emitter.addListener(
        'MySpaceSpeechRms',
        (ev: { normalized?: number }) => {
          if (typeof ev.normalized === 'number') {
            callbacks.onRms?.(ev.normalized);
          }
        },
      );
      this.subState = emitter.addListener(
        'MySpaceSpeechState',
        (ev: {
          state?: 'listening' | 'processing' | 'stopped' | 'error';
          message?: string;
          errorCode?: number;
          needsOfflinePack?: boolean;
        }) => {
          callbacks.onState?.(ev.state ?? 'stopped', ev.message, {
            errorCode: ev.errorCode,
            needsOfflinePack: ev.needsOfflinePack,
          });
        },
      );
      try {
        await MySpaceSpeech.startListening(locale, preferOffline);
        return true;
      } catch {
        callbacks.onState?.('error', 'Could not start microphone voice typing. Please try again.');
        return false;
      }
    }

    // Desktop / Web Speech fallback
    if (typeof window !== 'undefined') {
      const w = window as unknown as {
        SpeechRecognition?: new () => unknown;
        webkitSpeechRecognition?: new () => unknown;
      };
      const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
      if (Ctor) {
        const rec = new Ctor() as {
          lang: string;
          continuous: boolean;
          interimResults: boolean;
          onresult: ((e: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
          onerror: ((e: { error?: string }) => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
          abort: () => void;
        };
        rec.lang = locale;
        rec.continuous = true;
        rec.interimResults = true;
        rec.onresult = (event) => {
          let interim = '';
          let finalText = '';
          for (let i = 0; i < event.results.length; i++) {
            const r = event.results[i];
            if (r.isFinal) finalText += `${r[0].transcript} `;
            else interim += r[0].transcript;
          }
          if (interim.trim()) {
            callbacks.onPartial?.(formatSpokenTranscript(interim, mode), interim);
          }
          if (finalText.trim()) {
            callbacks.onFinal?.(formatSpokenTranscript(finalText, mode), finalText);
          }
        };
        rec.onerror = () => {
          callbacks.onState?.('error', 'Voice typing stopped. Please try again.');
        };
        rec.onend = () => {
          callbacks.onState?.('stopped');
        };
        this.webRec = rec;
        rec.start();
        callbacks.onState?.('listening');
        return true;
      }
    }

    callbacks.onState?.('error', 'Voice recognition is not available on this device.');
    return false;
  }

  async stop(): Promise<void> {
    if (Platform.OS === 'android' && MySpaceSpeech) {
      await MySpaceSpeech.stopListening().catch(() => {});
    }
    try {
      this.webRec?.stop?.();
    } catch {
      // Ignore
    }
    this.cleanup();
  }

  async cancel(): Promise<void> {
    if (Platform.OS === 'android' && MySpaceSpeech) {
      await MySpaceSpeech.cancelListening().catch(() => {});
    }
    try {
      this.webRec?.abort?.();
    } catch {
      // Ignore
    }
    this.cleanup();
  }

  cleanup(): void {
    this.subResult?.remove();
    this.subRms?.remove();
    this.subState?.remove();
    this.subResult = null;
    this.subRms = null;
    this.subState = null;
  }
}

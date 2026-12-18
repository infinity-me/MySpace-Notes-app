import { formatSpokenTranscript, VoiceLanguageMode } from '../services/voiceToText';

export interface VoiceBenchmarkSample {
  id: string;
  language: VoiceLanguageMode;
  reference: string;
  rawHypothesis: string;
}

export interface VoiceBenchmarkResult {
  id: string;
  language: VoiceLanguageMode;
  wer: number; // 0..1
  cer: number; // 0..1
  latencyMs: number;
  memoryDeltaKb: number;
  output: string;
}

export const REPRESENTATIVE_VOICE_SAMPLES: VoiceBenchmarkSample[] = [
  {
    id: 'en_in_meeting',
    language: 'en-IN',
    reference: 'Schedule budget review tomorrow at 10 am with accounts team.',
    rawHypothesis: 'Schedule budget review tomorrow at 10 am with accounts team full stop',
  },
  {
    id: 'hi_deva_daily',
    language: 'hi-IN',
    reference: 'आज सुबह बहुत अच्छा काम हुआ।',
    rawHypothesis: 'आज सुबह बहुत अच्छा काम हुआ purna viram',
  },
  {
    id: 'hi_latn_roman',
    language: 'hi-Latn',
    reference: 'aaj subah bahut achchha kaam huaa.',
    rawHypothesis: 'आज सुबह बहुत अच्छा काम हुआ।',
  },
  {
    id: 'hinglish_mixed',
    language: 'hinglish',
    reference: 'Project deadline kal shaam 5 baje tak finalize karni hai.',
    rawHypothesis: 'Project deadline kal shaam 5 baje tak finalize karni hai full stop',
  },
];

function levenshtein<T>(a: T[], b: T[]): number {
  const m = a.length;
  const n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }
  return dp[n];
}

export function computeWordErrorRate(reference: string, hypothesis: string): number {
  const refWords = reference.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hypWords = hypothesis.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (refWords.length === 0) return hypWords.length === 0 ? 0 : 1;
  return levenshtein(refWords, hypWords) / refWords.length;
}

export function computeCharErrorRate(reference: string, hypothesis: string): number {
  const refChars = Array.from(reference.trim().toLowerCase());
  const hypChars = Array.from(hypothesis.trim().toLowerCase());
  if (refChars.length === 0) return hypChars.length === 0 ? 0 : 1;
  return levenshtein(refChars, hypChars) / refChars.length;
}

export function runVoicePostProcessBenchmark(
  samples: VoiceBenchmarkSample[] = REPRESENTATIVE_VOICE_SAMPLES,
): {
  results: VoiceBenchmarkResult[];
  avgWer: number;
  avgCer: number;
  avgLatencyMs: number;
} {
  const results: VoiceBenchmarkResult[] = samples.map((s) => {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const memBefore =
      typeof process !== 'undefined' && typeof process.memoryUsage === 'function'
        ? process.memoryUsage().heapUsed
        : 0;
    const output = formatSpokenTranscript(s.rawHypothesis, s.language);
    const memAfter =
      typeof process !== 'undefined' && typeof process.memoryUsage === 'function'
        ? process.memoryUsage().heapUsed
        : 0;
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

    return {
      id: s.id,
      language: s.language,
      wer: computeWordErrorRate(s.reference, output),
      cer: computeCharErrorRate(s.reference, output),
      latencyMs: Math.max(0.01, t1 - t0),
      memoryDeltaKb: Math.max(0, Math.round((memAfter - memBefore) / 1024)),
      output,
    };
  });

  const n = Math.max(1, results.length);
  return {
    results,
    avgWer: results.reduce((acc, r) => acc + r.wer, 0) / n,
    avgCer: results.reduce((acc, r) => acc + r.cer, 0) / n,
    avgLatencyMs: results.reduce((acc, r) => acc + r.latencyMs, 0) / n,
  };
}

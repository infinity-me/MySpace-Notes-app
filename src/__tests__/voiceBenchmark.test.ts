import { runVoicePostProcessBenchmark } from '../utils/voiceBenchmark';
import {
  convertRomanHindiHints,
  devanagariToRoman,
  formatSpokenTranscript,
} from '../services/voiceToText';

describe('Voice-to-Text Hindi, English & Hinglish engine', () => {
  it('transliterates Devanagari Hindi cleanly into readable Roman Hinglish', () => {
    const out = devanagariToRoman('आज सुबह काम अच्छा हुआ');
    expect(out.toLowerCase()).toContain('aaj');
    expect(out.toLowerCase()).toContain('subah');
    expect(out.toLowerCase()).toContain('kaam');
  });

  it('preserves pure English tokens inside Hinglish speech without translation', () => {
    const out = devanagariToRoman('आज Office में Review Meeting है');
    expect(out).toContain('Office');
    expect(out).toContain('Review Meeting');
  });

  it('applies spoken punctuation without rewriting user words', () => {
    const out = formatSpokenTranscript('Call mom tomorrow comma buy milk full stop', 'en-IN');
    expect(out).toBe('Call mom tomorrow, buy milk.');
  });

  it('converts common Roman Hindi hints in Devanagari mode while preserving English', () => {
    const out = convertRomanHindiHints('kal meeting hai', 'hi-IN');
    expect(out).toBe('कल meeting है');
  });

  it('meets WER, CER and latency benchmarks across representative Hindi/English/Hinglish samples', () => {
    const report = runVoicePostProcessBenchmark();
    expect(report.results.length).toBe(4);
    expect(report.avgWer).toBeLessThan(0.15);
    expect(report.avgCer).toBeLessThan(0.15);
    expect(report.avgLatencyMs).toBeLessThan(25);
  });
});

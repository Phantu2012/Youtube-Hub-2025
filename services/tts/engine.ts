import { ApiKeys } from '../../types';
import { CHUNK_LIMITS, Chunk, toChunks, toSentences } from './chunker';
import { SAMPLE_RATE, concatPcm, encodeMp3, frameEnergy, silence, snapToPause, trimSilence } from './audio';
import { synthesize } from './providers';
import { Cue, TimedSentence, buildCues, toSrt, toTimingJson } from './subtitles';
import { TtsLang, VoiceProfile } from './voices';

// Whole narration: chunk → synthesize (parallel, retried) → per-sentence timing → joined PCM.

export const CHUNK_GAP = 0.35;   // seconds of pause between chunks

export interface ChunkAudio { pcm: Int16Array; sentences: TimedSentence[]; model?: string; error?: string }
export interface Narration {
    lang: TtsLang;
    profile: VoiceProfile;
    chunks: Chunk[];
    audio: (ChunkAudio | null)[];
}
export interface NarrationHooks { onChunk?: (done: number, total: number, note?: string) => void; signal?: { stopped: boolean } }

const expectedSec = (text: string, speed: number) => text.length / (15 * speed);

/** Timing for the sentences of one chunk, local to the chunk (seconds). */
const timeSentences = (chunk: Chunk, pcm: Int16Array, alignment?: { chars: string[]; start: number[]; end: number[] }): TimedSentence[] => {
    const dur = pcm.length / SAMPLE_RATE;
    if (alignment && alignment.chars.length) {
        // ElevenLabs: map each sentence to its character span in the chunk text
        let pos = 0;
        const joined = alignment.chars.join('');
        return chunk.sentences.map(s => {
            const at = joined.indexOf(s.text.slice(0, 12), pos);
            const st = at >= 0 ? at : pos;
            const en = Math.min(alignment.chars.length - 1, st + s.text.length - 1);
            pos = en + 1;
            return { index: s.index, text: s.text, chunk: chunk.index, start: alignment.start[st] ?? 0, end: alignment.end[en] ?? dur };
        });
    }
    // Others: proportional to length, each boundary snapped to the nearest pause in the audio
    const w = chunk.sentences.map(s => s.text.length + 10);
    const total = w.reduce((a, b) => a + b, 0);
    const energy = frameEnergy(pcm);
    let acc = 0;
    const bounds = [0];
    for (let i = 0; i < w.length - 1; i++) { acc += w[i]; bounds.push(snapToPause(energy, (acc / total) * dur)); }
    bounds.push(dur);
    for (let i = 1; i < bounds.length; i++) if (bounds[i] < bounds[i - 1] + 0.3) bounds[i] = Math.min(dur, bounds[i - 1] + 0.3);
    return chunk.sentences.map((s, i) => ({ index: s.index, text: s.text, chunk: chunk.index, start: bounds[i], end: bounds[i + 1] }));
};

export const synthChunk = async (n: Narration, i: number, apiKeys: ApiKeys): Promise<ChunkAudio> => {
    const c = n.chunks[i];
    let lastErr: any;
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            const r = await synthesize(c.text, n.profile, n.lang, apiKeys);
            const pcm = r.alignment ? r.pcm : trimSilence(r.pcm);
            const sec = pcm.length / SAMPLE_RATE, exp = expectedSec(c.text, n.profile.speed);
            // Gemini sometimes cuts a chunk short or rambles: regenerate when the length is implausible
            if (!r.alignment && attempt < 2 && (sec < exp * 0.45 || sec > exp * 2.6)) { lastErr = new Error(`độ dài bất thường (${sec.toFixed(0)}s, dự kiến ~${exp.toFixed(0)}s)`); continue; }
            return { pcm, sentences: timeSentences(c, pcm, r.alignment), model: r.model };
        } catch (e: any) {
            lastErr = e;
            await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
        }
    }
    throw lastErr;
};

export const newNarration = (script: string, profile: VoiceProfile, lang: TtsLang): Narration => {
    const lim = CHUNK_LIMITS[profile.provider];
    const chunks = toChunks(toSentences(script), lim.chars, lim.bytes);
    return { lang, profile, chunks, audio: chunks.map(() => null) };
};

/** Synthesizes every missing chunk (parallel, provider-sized). Failed chunks keep an error and can be retried. */
export const runNarration = async (n: Narration, apiKeys: ApiKeys, hooks: NarrationHooks = {}): Promise<Narration> => {
    const todo = n.chunks.map((_, i) => i).filter(i => !n.audio[i] || n.audio[i]!.error);
    let done = n.audio.filter(a => a && !a.error).length;
    const workers = Array.from({ length: Math.min(CHUNK_LIMITS[n.profile.provider].concurrency, todo.length) }, async () => {
        while (todo.length) {
            if (hooks.signal?.stopped) return;
            const i = todo.shift()!;
            try { n.audio[i] = await synthChunk(n, i, apiKeys); done++; hooks.onChunk?.(done, n.chunks.length); }
            catch (e: any) { n.audio[i] = { pcm: new Int16Array(0), sentences: [], error: String(e?.message || e) }; hooks.onChunk?.(done, n.chunks.length, `Đoạn ${i + 1} lỗi: ${String(e?.message || e).slice(0, 140)}`); }
        }
    });
    await Promise.all(workers);
    return n;
};

export const narrationComplete = (n: Narration) => n.audio.every(a => a && !a.error);
export const failedChunks = (n: Narration) => n.audio.map((a, i) => (!a || a.error ? i : -1)).filter(i => i >= 0);

/** Joins chunk audio and shifts sentence timing onto the full timeline. */
export const assemble = (n: Narration): { pcm: Int16Array; sentences: TimedSentence[]; duration: number } => {
    const parts: Int16Array[] = [];
    const sentences: TimedSentence[] = [];
    let offset = 0;
    n.audio.forEach((a, i) => {
        if (!a || a.error) return;
        if (parts.length) { parts.push(silence(CHUNK_GAP)); offset += CHUNK_GAP; }
        parts.push(a.pcm);
        a.sentences.forEach(s => sentences.push({ ...s, start: s.start + offset, end: s.end + offset }));
        offset += a.pcm.length / SAMPLE_RATE;
    });
    return { pcm: concatPcm(parts), sentences, duration: offset };
};

export interface NarrationFiles { mp3: Blob; srt: string; timing: string; cues: Cue[]; sentences: TimedSentence[]; duration: number }

export const buildFiles = async (n: Narration, meta: Record<string, any>, onEncode?: (p: number) => void): Promise<NarrationFiles> => {
    const { pcm, sentences, duration } = assemble(n);
    const cues = buildCues(sentences);
    const mp3 = await encodeMp3(pcm, 96, onEncode);
    return {
        mp3, srt: toSrt(cues), cues, sentences, duration,
        timing: toTimingJson(sentences, { ...meta, durationSec: +duration.toFixed(2), provider: n.profile.provider, voice: n.profile.voiceLabel || n.profile.voice, createdAt: new Date().toISOString() }),
    };
};

/** Short sample (first sentences up to ~30 s) to compare voices before paying for the whole script. */
export const sampleText = (script: string, lang: TtsLang) => {
    const ss = toSentences(script);
    let out = '';
    for (const s of ss) { if ((out + s.text).length > 420) break; out += (out ? '\n' : '') + s.text; }
    return out || (lang === 'vi' ? 'Xin chào, đây là giọng đọc thử của kênh.' : 'Hello, this is a sample of the channel voice.');
};

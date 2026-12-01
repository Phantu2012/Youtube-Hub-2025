// Splits a TTS-clean script (one sentence per line) into sentences and provider-sized chunks.

export interface Sentence { index: number; text: string }
export interface Chunk { index: number; sentences: Sentence[]; text: string }

const utf8Len = (s: string) => new TextEncoder().encode(s).length;

/** Lines → sentences; very long lines are split at sentence punctuation. */
export const toSentences = (script: string): Sentence[] => {
    const out: string[] = [];
    for (const raw of script.replace(/\r/g, '').split('\n')) {
        const line = raw.trim();
        if (!line) continue;
        if (line.length <= 400) { out.push(line); continue; }
        const parts = line.match(/[^.!?…]+[.!?…]+["”’)]*\s*|[^.!?…]+$/g) || [line];
        let buf = '';
        for (const p of parts) {
            if ((buf + p).length > 400 && buf) { out.push(buf.trim()); buf = ''; }
            buf += p;
        }
        if (buf.trim()) out.push(buf.trim());
    }
    return out.map((text, index) => ({ index, text }));
};

/** Groups sentences into chunks of at most maxChars (and maxBytes UTF-8, for Google). */
export const toChunks = (sentences: Sentence[], maxChars: number, maxBytes = Infinity): Chunk[] => {
    const chunks: Chunk[] = [];
    let cur: Sentence[] = [];
    const flush = () => { if (cur.length) { chunks.push({ index: chunks.length, sentences: cur, text: cur.map(s => s.text).join('\n') }); cur = []; } };
    for (const s of sentences) {
        const next = [...cur, s].map(x => x.text).join('\n');
        if (cur.length && (next.length > maxChars || utf8Len(next) > maxBytes)) flush();
        cur.push(s);
    }
    flush();
    return chunks;
};

export const CHUNK_LIMITS: Record<string, { chars: number; bytes?: number; concurrency: number }> = {
    gemini: { chars: 1400, concurrency: 2 },
    elevenlabs: { chars: 2800, concurrency: 2 },
    google: { chars: 1800, bytes: 4600, concurrency: 3 },
};

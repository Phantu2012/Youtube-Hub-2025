// Sentence timing → subtitle cues (≤ 2 lines × 42 chars), SRT and JSON.

export interface TimedSentence { index: number; text: string; start: number; end: number; chunk: number }
export interface Cue { index: number; start: number; end: number; text: string; sentence: number }

const MAX_LINE = 42;

const wrap2 = (t: string): string => {
    if (t.length <= MAX_LINE) return t;
    const words = t.split(' ');
    let best = t, bestDiff = Infinity, a = '';
    for (let i = 0; i < words.length - 1; i++) {
        a = words.slice(0, i + 1).join(' ');
        const b = words.slice(i + 1).join(' ');
        const diff = Math.abs(a.length - b.length);
        if (a.length <= MAX_LINE + 6 && b.length <= MAX_LINE + 6 && diff < bestDiff) { bestDiff = diff; best = `${a}\n${b}`; }
    }
    return best;
};

/** Splits one sentence into pieces of ≤ 2 lines, preferring commas and clause words. */
const pieces = (text: string): string[] => {
    if (text.length <= MAX_LINE * 2) return [text];
    const out: string[] = [];
    let rest = text;
    while (rest.length > MAX_LINE * 2) {
        const window = rest.slice(0, MAX_LINE * 2);
        let cut = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '), window.lastIndexOf(': '), window.lastIndexOf(' – '));
        if (cut < MAX_LINE) cut = window.lastIndexOf(' ');
        if (cut <= 0) cut = MAX_LINE * 2;
        out.push(rest.slice(0, cut + 1).trim());
        rest = rest.slice(cut + 1).trim();
    }
    if (rest) out.push(rest);
    return out;
};

export const buildCues = (sentences: TimedSentence[]): Cue[] => {
    const cues: Cue[] = [];
    for (const s of sentences) {
        const ps = pieces(s.text);
        const total = ps.reduce((n, p) => n + p.length, 0) || 1;
        let t = s.start;
        ps.forEach((p, i) => {
            const end = i === ps.length - 1 ? s.end : t + ((s.end - s.start) * p.length) / total;
            cues.push({ index: cues.length + 1, start: t, end: Math.max(t + 0.3, end), text: wrap2(p), sentence: s.index });
            t = end;
        });
    }
    return cues;
};

const ts = (sec: number, sep = ',') => {
    const ms = Math.max(0, Math.round(sec * 1000));
    const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000), r = ms % 1000;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${sep}${String(r).padStart(3, '0')}`;
};
export const clock = (sec: number) => { const s = Math.max(0, Math.round(sec)); const h = Math.floor(s / 3600); return `${h ? `${h}:` : ''}${String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`; };

export const toSrt = (cues: Cue[]) => cues.map(c => `${c.index}\n${ts(c.start)} --> ${ts(c.end)}\n${c.text}\n`).join('\n');
export const toVtt = (cues: Cue[]) => `WEBVTT\n\n${cues.map(c => `${ts(c.start, '.')} --> ${ts(c.end, '.')}\n${c.text}\n`).join('\n')}`;
/** Sentence-level timing for the video builder (one entry per narration line). */
export const toTimingJson = (sentences: TimedSentence[], meta: Record<string, any>) =>
    JSON.stringify({ ...meta, sentences: sentences.map(s => ({ i: s.index, start: +s.start.toFixed(3), end: +s.end.toFixed(3), text: s.text })) }, null, 1);

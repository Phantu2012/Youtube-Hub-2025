// PCM helpers (16-bit mono), WAV parsing, silence detection and MP3 encoding (lamejs, loaded on demand).

export const SAMPLE_RATE = 24000;

export const b64ToBytes = (b64: string): Uint8Array => {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
};

export const bytesToInt16 = (b: Uint8Array): Int16Array => {
    const even = b.byteLength - (b.byteLength % 2);
    const copy = new Uint8Array(even);
    copy.set(b.subarray(0, even));
    return new Int16Array(copy.buffer);
};

/** Reads a RIFF/WAV (LINEAR16) buffer → samples + rate. */
export const parseWav = (b: Uint8Array): { pcm: Int16Array; rate: number } => {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (b.byteLength < 12 || String.fromCharCode(b[0], b[1], b[2], b[3]) !== 'RIFF') return { pcm: bytesToInt16(b), rate: SAMPLE_RATE };
    let off = 12, rate = SAMPLE_RATE;
    while (off + 8 <= b.byteLength) {
        const id = String.fromCharCode(b[off], b[off + 1], b[off + 2], b[off + 3]);
        const size = v.getUint32(off + 4, true);
        if (id === 'fmt ') rate = v.getUint32(off + 12, true);
        if (id === 'data') return { pcm: bytesToInt16(b.subarray(off + 8, Math.min(b.byteLength, off + 8 + size))), rate };
        off += 8 + size + (size % 2);
    }
    return { pcm: bytesToInt16(b.subarray(44)), rate };
};

/**
 * Decodes provider audio bytes to PCM. Some providers (Gemini TTS now) return a full
 * WAV file — header + data + a trailing C2PA content-credentials chunk — instead of raw
 * PCM; reading those bytes as samples plays the metadata as a loud hiss at the end.
 */
export const decodeAudio = (b: Uint8Array, fallbackRate = SAMPLE_RATE): { pcm: Int16Array; rate: number } => {
    if (b.byteLength >= 12 && String.fromCharCode(b[0], b[1], b[2], b[3]) === 'RIFF') return parseWav(b);
    return { pcm: bytesToInt16(b), rate: fallbackRate };
};

/** Linear resample to SAMPLE_RATE (only used if a provider returns another rate). */
export const resample = (pcm: Int16Array, from: number, to = SAMPLE_RATE): Int16Array => {
    if (from === to) return pcm;
    const n = Math.round((pcm.length * to) / from);
    const out = new Int16Array(n);
    for (let i = 0; i < n; i++) {
        const x = (i * from) / to, i0 = Math.floor(x), f = x - i0;
        out[i] = Math.round((pcm[i0] || 0) * (1 - f) + (pcm[i0 + 1] ?? pcm[i0] ?? 0) * f);
    }
    return out;
};

export const silence = (sec: number) => new Int16Array(Math.round(sec * SAMPLE_RATE));

export const concatPcm = (parts: Int16Array[]): Int16Array => {
    const out = new Int16Array(parts.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
};

/** Trims leading/trailing near-silence (keeps a small margin) so chunk joins sound natural. */
export const trimSilence = (pcm: Int16Array, threshold = 350, keepSec = 0.08): Int16Array => {
    let a = 0, b = pcm.length - 1;
    while (a < b && Math.abs(pcm[a]) < threshold) a++;
    while (b > a && Math.abs(pcm[b]) < threshold) b--;
    const keep = Math.round(keepSec * SAMPLE_RATE);
    return pcm.subarray(Math.max(0, a - keep), Math.min(pcm.length, b + keep));
};

/** RMS energy per 20 ms frame. */
export const frameEnergy = (pcm: Int16Array, frameSec = 0.02): Float32Array => {
    const f = Math.round(frameSec * SAMPLE_RATE);
    const out = new Float32Array(Math.ceil(pcm.length / f));
    for (let i = 0; i < out.length; i++) {
        let s = 0; const st = i * f, en = Math.min(pcm.length, st + f);
        for (let j = st; j < en; j++) s += pcm[j] * pcm[j];
        out[i] = Math.sqrt(s / Math.max(1, en - st));
    }
    return out;
};

/** Moves an estimated boundary (seconds) to the quietest point within ±win seconds. */
export const snapToPause = (energy: Float32Array, sec: number, win = 0.6, frameSec = 0.02): number => {
    const c = Math.round(sec / frameSec), w = Math.round(win / frameSec);
    let best = c, bestE = Infinity;
    for (let i = Math.max(1, c - w); i <= Math.min(energy.length - 2, c + w); i++) {
        const e = (energy[i - 1] + energy[i] + energy[i + 1]) / 3 + Math.abs(i - c) * 2;  // prefer close pauses
        if (e < bestE) { bestE = e; best = i; }
    }
    return best * frameSec;
};

export const wavBlob = (pcm: Int16Array): Blob => {
    const buf = new ArrayBuffer(44 + pcm.byteLength);
    const v = new DataView(buf);
    const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + pcm.byteLength, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, SAMPLE_RATE, true);
    v.setUint32(28, SAMPLE_RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, pcm.byteLength, true);
    new Int16Array(buf, 44).set(pcm);
    return new Blob([buf], { type: 'audio/wav' });
};

const LAME_URLS = ['https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js', 'https://unpkg.com/lamejs@1.2.1/lame.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/lamejs/1.2.1/lame.min.js'];

const WORKER_SRC = `
const urls = ${JSON.stringify(LAME_URLS)};
for (const u of urls) { try { importScripts(u); break; } catch (e) {} }
if (typeof lamejs === 'undefined') throw new Error('lamejs');
onmessage = (e) => {
  const { pcm, rate, kbps } = e.data;
  const enc = new lamejs.Mp3Encoder(1, rate, kbps);
  const block = 1152 * 20, parts = [];
  for (let i = 0; i < pcm.length; i += block) {
    const b = enc.encodeBuffer(pcm.subarray(i, i + block));
    if (b.length) parts.push(new Uint8Array(b));
    if ((i / block) % 50 === 0) postMessage({ progress: i / pcm.length });
  }
  const end = enc.flush();
  if (end.length) parts.push(new Uint8Array(end));
  postMessage({ done: parts });
};`;

/** Encodes PCM to MP3 in a background worker (falls back to the main thread). */
export const encodeMp3 = (pcm: Int16Array, kbps = 96, onProgress?: (p: number) => void): Promise<Blob> => new Promise((resolve, reject) => {
    const mainThread = async () => {
        try {
            for (const u of LAME_URLS) {
                if ((window as any).lamejs) break;
                await new Promise<void>(ok => { const s = document.createElement('script'); s.src = u; s.onload = () => ok(); s.onerror = () => ok(); document.head.appendChild(s); });
            }
            if (!(window as any).lamejs) throw new Error('Không tải được bộ mã hoá MP3 (kiểm tra kết nối mạng).');
            const enc = new (window as any).lamejs.Mp3Encoder(1, SAMPLE_RATE, kbps);
            const parts: Uint8Array[] = [];
            for (let i = 0; i < pcm.length; i += 1152 * 20) {
                const b = enc.encodeBuffer(pcm.subarray(i, i + 1152 * 20));
                if (b.length) parts.push(new Uint8Array(b));
                if (i % (1152 * 2000) === 0) { onProgress?.(i / pcm.length); await new Promise(r => setTimeout(r, 0)); }
            }
            const end = enc.flush(); if (end.length) parts.push(new Uint8Array(end));
            resolve(new Blob(parts as BlobPart[], { type: 'audio/mpeg' }));
        } catch (e) { reject(e); }
    };
    try {
        const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' }));
        const wk = new Worker(url);
        wk.onmessage = (e) => {
            if (e.data.progress != null) onProgress?.(e.data.progress);
            if (e.data.done) { wk.terminate(); URL.revokeObjectURL(url); resolve(new Blob(e.data.done, { type: 'audio/mpeg' })); }
        };
        wk.onerror = () => { wk.terminate(); URL.revokeObjectURL(url); mainThread(); };
        wk.postMessage({ pcm, rate: SAMPLE_RATE, kbps });
    } catch { mainThread(); }
});

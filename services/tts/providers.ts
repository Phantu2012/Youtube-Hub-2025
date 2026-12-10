import { GoogleGenAI } from '@google/genai';
import { ApiKeys } from '../../types';
import { classifyGeminiError, markSick, rotatedKeys, splitGeminiKeys } from '../geminiKeys';
import { SAMPLE_RATE, b64ToBytes, decodeAudio, parseWav, resample } from './audio';
import { TtsLang, VoiceProfile } from './voices';

// One synthesis call per chunk. Every provider returns 24 kHz mono 16-bit PCM.

export interface SynthResult {
    pcm: Int16Array;
    alignment?: { chars: string[]; start: number[]; end: number[] };   // ElevenLabs character timing
    model?: string;
}

const LANG_NAME: Record<TtsLang, string> = { vi: 'Vietnamese', en: 'English' };

// ---------------- Gemini TTS ----------------

export const GEMINI_TTS_FALLBACK = ['gemini-3.8-flash-tts-preview', 'gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts'];

const ver = (m: string) => Number((m.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
/** Best first: newest version, flash before pro, full before lite. */
export const sortTtsModels = (ms: string[]) => [...new Set(ms)].sort((a, b) =>
    ver(b) - ver(a) || Number(/lite/.test(a)) - Number(/lite/.test(b)) || Number(/pro/.test(a)) - Number(/pro/.test(b)));

let liveModels: string[] | null = null;
/** TTS models this Gemini key can call (live from Google), cached for the session. */
export const geminiTtsModels = async (apiKeys: ApiKeys): Promise<string[]> => {
    if (liveModels) return liveModels;
    const key = splitGeminiKeys(apiKeys.gemini)[0];
    if (!key) return GEMINI_TTS_FALLBACK;
    try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${key}`);
        const j = await r.json();
        const ids = (j.models || []).map((m: any) => String(m.name || '').replace('models/', '')).filter((id: string) => /tts/i.test(id));
        liveModels = ids.length ? sortTtsModels(ids) : GEMINI_TTS_FALLBACK;
    } catch { liveModels = GEMINI_TTS_FALLBACK; }
    return liveModels;
};

const speedWords = (s: number, lang: TtsLang) => s <= 0.9 ? (lang === 'vi' ? 'chậm rãi hơn bình thường' : 'slower than normal')
    : s < 1 ? (lang === 'vi' ? 'hơi chậm' : 'slightly slow') : s >= 1.1 ? (lang === 'vi' ? 'nhanh hơn bình thường' : 'faster than normal') : s > 1 ? (lang === 'vi' ? 'hơi nhanh' : 'slightly brisk') : '';

const geminiSynth = async (text: string, p: VoiceProfile, lang: TtsLang, apiKeys: ApiKeys): Promise<SynthResult> => {
    const models = p.model ? [p.model, ...(await geminiTtsModels(apiKeys)).filter(m => m !== p.model)] : await geminiTtsModels(apiKeys);
    const pace = speedWords(p.speed, lang);
    const prompt = `Read the following ${LANG_NAME[lang]} narration aloud, word for word, without adding, skipping or repeating anything. Delivery: ${p.style}${pace ? `; pace: ${pace}` : ''}.\n\n${text}`;
    let last: any;
    for (const m of models) {
        const keys = rotatedKeys(apiKeys.gemini, m);
        if (!keys.length) throw new Error('Chưa có API key Gemini. Vào Cài đặt để nhập.');
        let nextModel = false;
        for (const k of keys) {
            try {
                const r: any = await new GoogleGenAI({ apiKey: k }).models.generateContent({
                    model: m,
                    contents: [{ role: 'user', parts: [{ text: prompt }] }],
                    config: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: p.voice } } } } as any,
                });
                const part = r?.candidates?.[0]?.content?.parts?.find((x: any) => x.inlineData?.data);
                if (!part) throw new Error('Gemini không trả về âm thanh.');
                const rate = Number((String(part.inlineData.mimeType || '').match(/rate=(\d+)/) || [])[1] || SAMPLE_RATE);
                const w = decodeAudio(b64ToBytes(part.inlineData.data), rate);
                return { pcm: resample(w.pcm, w.rate), model: m };
            } catch (e: any) {
                last = e;
                const kind = classifyGeminiError(String(e?.message || e));
                if (kind === 'quota') { markSick(`${k}|${m}`, 30); continue; }
                if (kind === 'badkey') { markSick(k, 60); continue; }
                if (kind === 'model') { nextModel = true; break; }
                if (kind === 'overload') { nextModel = true; break; }
                throw e;
            }
        }
        if (!nextModel && last && classifyGeminiError(String(last?.message || last)) !== 'quota') throw last;
    }
    throw last || new Error('Không gọi được Gemini TTS.');
};

// ---------------- ElevenLabs ----------------

export const elevenKeys = (apiKeys: ApiKeys) => splitGeminiKeys((apiKeys as any).elevenlabs);

export interface ElevenVoice { voice_id: string; name: string; category?: string; labels?: Record<string, string>; preview_url?: string }
export const listElevenVoices = async (apiKeys: ApiKeys): Promise<ElevenVoice[]> => {
    const key = elevenKeys(apiKeys)[0];
    if (!key) throw new Error('Chưa có API key ElevenLabs. Vào Cài đặt để nhập.');
    const r = await fetch('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': key } });
    const j = await r.json();
    if (!r.ok) throw new Error(j?.detail?.message || j?.detail || `ElevenLabs ${r.status}`);
    return (j.voices || []) as ElevenVoice[];
};

const elevenSynth = async (text: string, p: VoiceProfile, lang: TtsLang, apiKeys: ApiKeys): Promise<SynthResult> => {
    const keys = rotatedKeys((apiKeys as any).elevenlabs, 'eleven');
    if (!keys.length) throw new Error('Chưa có API key ElevenLabs. Vào Cài đặt để nhập.');
    let last: any;
    let model = p.model || 'eleven_v4';
    let withLang = true;
    for (let ki = 0; ki < keys.length; ki++) {
        const k = keys[ki];
        const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(p.voice)}/with-timestamps?output_format=pcm_24000`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'xi-api-key': k },
            body: JSON.stringify({ text, model_id: model, ...(withLang ? { language_code: lang } : {}), voice_settings: { stability: 0.5, similarity_boost: 0.75, speed: Math.min(1.2, Math.max(0.7, p.speed)) } }),
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.audio_base64) {
            const a = j.alignment || j.normalized_alignment;
            return {
                pcm: (() => { const w = decodeAudio(b64ToBytes(j.audio_base64)); return resample(w.pcm, w.rate); })(),
                alignment: a ? { chars: a.characters, start: a.character_start_times_seconds, end: a.character_end_times_seconds } : undefined,
                model,
            };
        }
        const msg = String(j?.detail?.message || j?.detail?.status || (typeof j?.detail === 'string' ? j.detail : '') || r.status);
        last = new Error(`ElevenLabs: ${msg}`);
        // unknown model id or language not supported by this model: retry once on the same key
        if ((r.status === 400 || r.status === 404 || r.status === 422) && /model/i.test(msg) && model !== 'eleven_v4') { model = 'eleven_v4'; ki--; continue; }
        if ((r.status === 400 || r.status === 422) && /language/i.test(msg) && withLang) { withLang = false; ki--; continue; }
        if (/quota|credits|limit|429|too_many/i.test(msg) || r.status === 429) { markSick(`${k}|eleven`, 30); continue; }
        if (r.status === 401 || /invalid_api_key|unauthorized/i.test(msg)) { markSick(k, 60); continue; }
        throw last;
    }
    throw last;
};

// ---------------- Google Cloud TTS (Chirp 3 HD) ----------------

const googleSynth = async (text: string, p: VoiceProfile, lang: TtsLang, apiKeys: ApiKeys): Promise<SynthResult> => {
    const keys = rotatedKeys((apiKeys as any).googleTts, 'gtts');
    if (!keys.length) throw new Error('Chưa có API key Google Cloud Text-to-Speech. Vào Cài đặt để nhập.');
    const code = lang === 'vi' ? 'vi-VN' : 'en-US';
    let last: any;
    for (const k of keys) {
        const r = await fetch(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${k}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ input: { text }, voice: { languageCode: code, name: `${code}-Chirp3-HD-${p.voice}` }, audioConfig: { audioEncoding: 'LINEAR16', sampleRateHertz: SAMPLE_RATE, speakingRate: p.speed } }),
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.audioContent) { const w = parseWav(b64ToBytes(j.audioContent)); return { pcm: resample(w.pcm, w.rate), model: 'chirp3-hd' }; }
        const msg = String(j?.error?.message || r.status);
        last = new Error(`Google TTS: ${msg}`);
        if (r.status === 429 || /quota/i.test(msg)) { markSick(`${k}|gtts`, 30); continue; }
        if (r.status === 403 || r.status === 401) { markSick(k, 60); continue; }
        throw last;
    }
    throw last;
};

export const synthesize = (text: string, p: VoiceProfile, lang: TtsLang, apiKeys: ApiKeys): Promise<SynthResult> =>
    p.provider === 'elevenlabs' ? elevenSynth(text, p, lang, apiKeys) : p.provider === 'google' ? googleSynth(text, p, lang, apiKeys) : geminiSynth(text, p, lang, apiKeys);

export const providerReady = (p: VoiceProfile['provider'], apiKeys: ApiKeys) =>
    p === 'gemini' ? splitGeminiKeys(apiKeys.gemini).length > 0 : p === 'elevenlabs' ? elevenKeys(apiKeys).length > 0 : splitGeminiKeys((apiKeys as any).googleTts).length > 0;

import { GoogleGenAI } from '@google/genai';
import { AIProvider, ChannelVideo } from '../types';
import { geminiChain, normalizeModel } from './modelCatalog';
import { classifyGeminiError, markSick, rotatedKeys } from './geminiKeys';

// Shared multimodal AI call (Gemini / OpenAI / Claude) + thumbnail fetching.

export interface ThumbImage { videoId: string; label: string; mime: string; base64: string }

export const blobToBase64 = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = reject;
    r.readAsDataURL(blob);
});

export const fetchThumb = async (v: ChannelVideo): Promise<{ mime: string; base64: string } | null> => {
    const urls = [`https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, v.thumbnailUrl].filter(Boolean);
    for (const url of urls) {
        try {
            const res = await fetch(url, { mode: 'cors' });
            if (!res.ok) continue;
            const blob = await res.blob();
            if (!blob.size) continue;
            return { mime: blob.type || 'image/jpeg', base64: await blobToBase64(blob) };
        } catch { /* CORS or network — try next */ }
    }
    return null;
};


export interface CallOptions {
    json?: boolean;          // default true (structured answers)
    googleSearch?: boolean;  // Gemini only: ground the answer with Google Search
    maxTokens?: number;
    youtubeUrl?: string;     // Gemini only: let the model read a public YouTube video
    imageDetail?: 'low' | 'high';  // OpenAI image detail (default low)
}

/** Gemini models that recently failed → time until they are tried again. */
const geminiSick = new Map<string, number>();

export const callAI = async (provider: AIProvider, model: string, apiKey: string, prompt: string, thumbs: ThumbImage[], opts: CallOptions = {}): Promise<string> => {
    const json = opts.json !== false;
    if (provider === 'gemini') {
        const parts: any[] = [];
        if (opts.youtubeUrl) parts.push({ fileData: { fileUri: opts.youtubeUrl, mimeType: 'video/mp4' } });
        parts.push({ text: prompt });
        thumbs.forEach((t, i) => {
            parts.push({ text: `Ảnh ${i + 1}: ${t.label}` });
            parts.push({ inlineData: { mimeType: t.mime, data: t.base64 } });
        });
        const config: any = {};
        if (opts.googleSearch) config.tools = [{ googleSearch: {} }];
        else if (json) config.responseMimeType = 'application/json';
        if (opts.maxTokens) config.maxOutputTokens = opts.maxTokens;
        if (opts.youtubeUrl) config.mediaResolution = 'MEDIA_RESOLUTION_LOW';
        // Chosen model first, then current fallbacks; for each model every Gemini key in rotation.
        let lastErr: any = null;
        const chain = geminiChain(model);
        // Google's "high demand" (503) spells usually pass within a minute: when every model is overloaded,
        // wait and go round the whole chain again (twice) before giving up.
        for (let round = 0; round < 3; round++) {
        if (round > 0) {
            const wait = round === 1 ? 20 : 45;
            console.info(`[AI] Gemini đang quá tải, tự thử lại sau ${wait}s (lần ${round}/2)…`);
            await new Promise(r => setTimeout(r, wait * 1000));
            chain.forEach(m => geminiSick.delete(m));
        }
        const now = Date.now();
        const healthy = chain.filter(m => !(geminiSick.get(m)! > now));
        for (const m of healthy.length ? healthy : chain) {
            const keys = rotatedKeys(apiKey, m);
            if (!keys.length) throw new Error('Chưa có API key Gemini. Vào Cài đặt để nhập.');
            let nextModel = false;
            for (const k of keys) {
                for (let attempt = 0; attempt < 2; attempt++) {
                    try {
                        const res = await new GoogleGenAI({ apiKey: k }).models.generateContent({ model: m, contents: [{ role: 'user', parts }], config });
                        if (m !== normalizeModel(model, 'gemini')) console.info(`[AI] ${model} không dùng được, đã chuyển sang ${m}`);
                        return res.text || '';
                    } catch (e: any) {
                        lastErr = e;
                        const kind = classifyGeminiError(String(e?.message || e));
                        if (kind === 'quota') { markSick(`${k}|${m}`, 30); break; }          // next key, same model
                        if (kind === 'badkey') { markSick(k, 60); break; }                   // next key
                        if (kind === 'overload') {
                            if (attempt === 0 && healthy.length <= 1) { await new Promise(r => setTimeout(r, 2500)); continue; }
                            geminiSick.set(m, Date.now() + 10 * 60_000); nextModel = true; break;  // overload is per model
                        }
                        if (kind === 'model') { nextModel = true; break; }
                        throw e;
                    }
                }
                if (nextModel) break;
            }
        }
        if (classifyGeminiError(String(lastErr?.message || lastErr)) !== 'overload') break;
        }
        throw lastErr;
    }
    if (provider === 'openai') {
        const content: any[] = [{ type: 'text', text: prompt }];
        thumbs.forEach((t, i) => {
            content.push({ type: 'text', text: `Ảnh ${i + 1}: ${t.label}` });
            content.push({ type: 'image_url', image_url: { url: `data:${t.mime};base64,${t.base64}`, detail: opts.imageDetail || 'low' } });
        });
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({ model: normalizeModel(model, 'openai'), messages: [{ role: 'user', content }], ...(json ? { response_format: { type: 'json_object' } } : {}), ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}) }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(`OpenAI: ${data?.error?.message || res.status}`);
        return data.choices?.[0]?.message?.content || '';
    }
    // Claude
    const content: any[] = [];
    thumbs.forEach((t, i) => {
        content.push({ type: 'text', text: `Ảnh ${i + 1}: ${t.label}` });
        content.push({ type: 'image', source: { type: 'base64', media_type: t.mime, data: t.base64 } });
    });
    content.push({ type: 'text', text: prompt });
    const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
            'content-type': 'application/json',
        },
        body: JSON.stringify({ model: normalizeModel(model, 'claude'), max_tokens: opts.maxTokens || 8000, messages: [{ role: 'user', content }] }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`Claude: ${data?.error?.message || res.status}`);
    return data.content?.map((c: any) => c.text || '').join('') || '';
};


/** Parses a JSON object out of an AI answer (tolerates ```json fences and text around it). */
export const parseJsonLoose = (text: string): any => {
    let t = (text || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    const start = t.indexOf('{');
    const end = t.lastIndexOf('}');
    if (start >= 0 && end > start) t = t.slice(start, end + 1);
    return JSON.parse(t);
};

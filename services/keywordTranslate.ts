import { AIProvider, ApiKeys } from '../types';
import { callAI, parseJsonLoose } from './aiClient';

// Translates the user's (Vietnamese) niche keywords into the language of the chosen market,
// the way native viewers actually search on YouTube.

export const LANGUAGE_NAMES: Record<string, string> = {
    vi: 'tiếng Việt', en: 'tiếng Anh', es: 'tiếng Tây Ban Nha', de: 'tiếng Đức', ja: 'tiếng Nhật', fr: 'tiếng Pháp',
    pt: 'tiếng Bồ Đào Nha', ko: 'tiếng Hàn', zh: 'tiếng Trung', hi: 'tiếng Hindi', id: 'tiếng Indonesia', th: 'tiếng Thái', ru: 'tiếng Nga',
};

const REGION_LANG: Record<string, string> = { VN: 'vi', US: 'en', GB: 'en', IN: 'en', AU: 'en', CA: 'en', DE: 'de', JP: 'ja', FR: 'fr', ES: 'es', MX: 'es', BR: 'pt', KR: 'ko', ID: 'id', TH: 'th' };

/** Target search language: chosen language, else the region's main language, else none. */
export const targetLanguage = (relevanceLanguage?: string, regionCode?: string): string => relevanceLanguage || (regionCode ? REGION_LANG[regionCode] || '' : '');

const looksVietnamese = (s: string) => /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i.test(s);

const CACHE = 'ytbhub-kw-translate';
const readCache = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(CACHE) || '{}'); } catch { return {}; } };
const writeCache = (c: Record<string, string>) => { try { localStorage.setItem(CACHE, JSON.stringify(c)); } catch { /* ignore */ } };

/** Returns translated keywords in the same order (unchanged when no translation is needed). */
export const translateKeywords = async (
    keywords: string[], lang: string,
    ai: { apiKeys: ApiKeys; provider: AIProvider; model: string },
): Promise<{ keywords: string[]; translated: boolean }> => {
    if (!lang || lang === 'vi' || !keywords.some(looksVietnamese)) return { keywords, translated: false };
    const cache = readCache();
    const key = (k: string) => `${lang}|${k.toLowerCase()}`;
    const missing = keywords.filter(k => looksVietnamese(k) && !cache[key(k)]);
    if (missing.length) {
        const apiKey = (ai.apiKeys as any)[ai.provider];
        if (!apiKey) throw new Error(`Cần API key ${ai.provider} để tự dịch từ khóa sang ${LANGUAGE_NAMES[lang] || lang}. Hoặc anh gõ thẳng từ khóa bằng ngôn ngữ đó.`);
        const prompt = `Dịch các từ khóa tìm kiếm YouTube sau sang ${LANGUAGE_NAMES[lang] || lang}, theo đúng cách người bản xứ THỰC SỰ gõ tìm trên YouTube (cụm từ tìm kiếm phổ biến, không dịch máy móc từng chữ, 1-5 từ, viết thường trừ tên riêng). Giữ nguyên thứ tự và số lượng.
${missing.map((k, i) => `${i + 1}. ${k}`).join('\n')}
Chỉ trả về JSON: {"keywords":["..."]}`;
        const j = parseJsonLoose(await callAI(ai.provider, ai.model, apiKey, prompt, [], { maxTokens: 1000 }));
        const out: string[] = Array.isArray(j.keywords) ? j.keywords.map((x: any) => String(x || '').trim()) : [];
        missing.forEach((k, i) => { if (out[i]) cache[key(k)] = out[i]; });
        writeCache(cache);
    }
    return { keywords: keywords.map(k => (looksVietnamese(k) && cache[key(k)]) || k), translated: true };
};

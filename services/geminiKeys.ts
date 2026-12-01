// Several Gemini API keys in one setting (one per line). Calls rotate across them and skip keys that
// are out of quota or invalid, so free-tier limits are pooled.

const sick = new Map<string, number>();   // `${key}` or `${key}|${model}` → time it may be used again
let cursor = 0;

export const splitGeminiKeys = (raw?: string): string[] =>
    Array.from(new Set((raw || '').split(/[\s,;]+/).map(k => k.trim()).filter(k => k.length >= 20)));

export const countGeminiKeys = (raw?: string) => splitGeminiKeys(raw).length;

const isSick = (id: string) => (sick.get(id) || 0) > Date.now();
export const markSick = (id: string, minutes: number) => sick.set(id, Date.now() + minutes * 60_000);

/** Keys in rotation order (round-robin start), healthy ones first, for a given model. */
export const rotatedKeys = (raw?: string, model?: string): string[] => {
    const keys = splitGeminiKeys(raw);
    if (keys.length <= 1) return keys;
    const start = cursor++ % keys.length;
    const order = [...keys.slice(start), ...keys.slice(0, start)];
    const ok = (k: string) => !isSick(k) && !(model && isSick(`${k}|${model}`));
    return [...order.filter(ok), ...order.filter(k => !ok(k))];
};

/** One key for code that calls the SDK directly. */
export const nextGeminiKey = (raw?: string, model?: string) => rotatedKeys(raw, model)[0] || '';

export type KeyErrorKind = 'quota' | 'badkey' | 'overload' | 'model' | 'other';
export const classifyGeminiError = (msg: string): KeyErrorKind => {
    if (/\b429\b|quota|RESOURCE_EXHAUSTED|rate limit/i.test(msg)) return 'quota';
    if (/API key not valid|API_KEY_INVALID|\b403\b|PERMISSION_DENIED|\b401\b|unregistered callers|billing/i.test(msg)) return 'badkey';
    if (/\b503\b|\b500\b|overloaded|high demand|UNAVAILABLE|INTERNAL/i.test(msg)) return 'overload';
    if (/\b404\b|not found|no longer available|NOT_FOUND/i.test(msg)) return 'model';
    return 'other';
};

/** Runs fn with each key in turn until one works; quota / bad keys are skipped for a while. */
export const withGeminiKeys = async <T>(raw: string | undefined, fn: (key: string) => Promise<T>, model?: string): Promise<T> => {
    const keys = rotatedKeys(raw, model);
    if (!keys.length) throw new Error('Chưa có API key Gemini. Vào Cài đặt để nhập.');
    let last: any;
    for (const k of keys) {
        try { return await fn(k); }
        catch (e: any) {
            last = e;
            const kind = classifyGeminiError(String(e?.message || e));
            if (kind === 'quota') { markSick(model ? `${k}|${model}` : k, 30); continue; }
            if (kind === 'badkey') { markSick(k, 60); continue; }
            throw e;
        }
    }
    throw last;
};

export const maskKey = (k: string) => (k.length > 12 ? `${k.slice(0, 6)}…${k.slice(-4)}` : '••••');

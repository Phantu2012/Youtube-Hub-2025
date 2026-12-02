import { ApiKeys } from '../types';

// API keys are kept per account on this browser (another account signing in here doesn't see them),
// and are removed from the browser on sign-out if the user asks for that.

const EMPTY: ApiKeys = { gemini: '', openai: '', claude: '', youtube: '' };
const LEGACY = 'api-keys';
const keyFor = (uid?: string | null) => (uid ? `api-keys:${uid}` : LEGACY);

export const loadApiKeys = (uid?: string | null): ApiKeys => {
    try {
        const own = localStorage.getItem(keyFor(uid));
        if (own) return { ...EMPTY, ...JSON.parse(own) };
        const legacy = localStorage.getItem(LEGACY);
        if (uid && legacy) {           // first sign-in after the change: move the old shared keys to this account
            localStorage.setItem(keyFor(uid), legacy);
            localStorage.removeItem(LEGACY);
            return { ...EMPTY, ...JSON.parse(legacy) };
        }
    } catch { /* corrupted entry */ }
    return { ...EMPTY };
};

export const saveApiKeys = (uid: string | null | undefined, keys: ApiKeys) => {
    try { localStorage.setItem(keyFor(uid), JSON.stringify(keys)); } catch { /* storage full or blocked */ }
};

export const clearApiKeys = (uid?: string | null) => {
    try { localStorage.removeItem(keyFor(uid)); localStorage.removeItem(LEGACY); } catch { /* ignore */ }
};

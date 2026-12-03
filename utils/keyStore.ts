import { ApiKeys } from '../types';

// API keys are kept per account on this browser (another account signing in here doesn't see them).
// Two copies: localStorage (read instantly on start) and IndexedDB (survives when localStorage is full —
// script drafts and niche caches can fill the ~5 MB localStorage quota, after which every write fails silently).

const EMPTY: ApiKeys = { gemini: '', openai: '', claude: '', youtube: '' };
const LEGACY = 'api-keys';
const keyFor = (uid?: string | null) => (uid ? `api-keys:${uid}` : LEGACY);
const hasAny = (k: Partial<ApiKeys> | null | undefined) => !!k && Object.values(k).some(v => typeof v === 'string' && v.trim());

// ---------- IndexedDB (tiny key/value store) ----------
const DB = 'ytbhub-secure', STORE = 'kv';
const idb = (): Promise<IDBDatabase> => new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
});
const idbGet = async (k: string): Promise<any> => {
    try { const d = await idb(); return await new Promise((res, rej) => { const q = d.transaction(STORE).objectStore(STORE).get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
    catch { return undefined; }
};
const idbSet = async (k: string, v: any) => {
    try { const d = await idb(); await new Promise<void>((res, rej) => { const t = d.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); return true; }
    catch { return false; }
};
const idbDel = async (k: string) => {
    try { const d = await idb(); d.transaction(STORE, 'readwrite').objectStore(STORE).delete(k); } catch { /* ignore */ }
};

// ---------- localStorage with room-making ----------
/** Frees space taken by re-creatable caches (niche scan cache, old rerun data). */
const freeSpace = () => {
    try {
        Object.keys(localStorage).filter(k => k.startsWith('ytbhub-niche:') || k === 'rerun-data').forEach(k => localStorage.removeItem(k));
    } catch { /* ignore */ }
};
const lsSet = (k: string, v: string) => {
    try { localStorage.setItem(k, v); return true; } catch { /* quota */ }
    freeSpace();
    try { localStorage.setItem(k, v); return true; } catch { return false; }
};

/** Instant read from localStorage (used for the first render). */
export const loadApiKeys = (uid?: string | null): ApiKeys => {
    try {
        const own = localStorage.getItem(keyFor(uid));
        if (own) return { ...EMPTY, ...JSON.parse(own) };
        const legacy = localStorage.getItem(LEGACY);
        if (uid && legacy) {           // first sign-in after per-account keys: move the old shared keys to this account
            lsSet(keyFor(uid), legacy);
            void idbSet(keyFor(uid), JSON.parse(legacy));
            localStorage.removeItem(LEGACY);
            return { ...EMPTY, ...JSON.parse(legacy) };
        }
    } catch { /* corrupted entry */ }
    return { ...EMPTY };
};

/** Full read: localStorage, else the IndexedDB copy (and repairs whichever copy is missing). */
export const loadApiKeysAsync = async (uid?: string | null): Promise<ApiKeys> => {
    const local = loadApiKeys(uid);
    const stored = await idbGet(keyFor(uid));
    if (hasAny(local)) { if (!hasAny(stored)) void idbSet(keyFor(uid), local); return local; }
    if (hasAny(stored)) { lsSet(keyFor(uid), JSON.stringify(stored)); return { ...EMPTY, ...stored }; }
    return local;
};

/** Saves both copies. Returns false only if neither could be written. */
export const saveApiKeys = async (uid: string | null | undefined, keys: ApiKeys): Promise<boolean> => {
    const a = lsSet(keyFor(uid), JSON.stringify(keys));
    const b = await idbSet(keyFor(uid), keys);
    return a || b;
};

export const clearApiKeys = (uid?: string | null) => {
    try { localStorage.removeItem(keyFor(uid)); localStorage.removeItem(LEGACY); } catch { /* ignore */ }
    void idbDel(keyFor(uid));
};

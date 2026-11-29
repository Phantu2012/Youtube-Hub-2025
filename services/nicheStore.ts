// Small per-user store: Firestore sub-collection users/{uid}/{name}, falling back to this browser's
// localStorage when Firestore refuses (e.g. security rules not updated yet).

export type StoreMode = 'cloud' | 'local';

export interface UserStore<T extends { id: string }> {
    load: () => Promise<{ items: T[]; mode: StoreMode }>;
    save: (item: T) => Promise<StoreMode>;
    remove: (id: string) => Promise<void>;
    get: (id: string) => Promise<T | null>;
}

const stripUndefined = <T,>(o: T): T => JSON.parse(JSON.stringify(o));

export const createUserStore = <T extends { id: string }>(db: any, uid: string, name: string): UserStore<T> => {
    const localKey = `ytbhub-${name}-${uid}`;
    let mode: StoreMode = 'cloud';

    const readLocal = (): T[] => { try { return JSON.parse(localStorage.getItem(localKey) || '[]'); } catch { return []; } };
    const writeLocal = (items: T[]) => { try { localStorage.setItem(localKey, JSON.stringify(items)); } catch { /* ignore */ } };
    const col = () => db.collection('users').doc(uid).collection(name);

    return {
        load: async () => {
            try {
                const snap = await col().get();
                mode = 'cloud';
                const cloud = snap.docs.map((d: any) => ({ ...d.data(), id: d.id })) as T[];
                // migrate anything saved locally while the cloud was unavailable
                const local = readLocal().filter(l => !cloud.some(c => c.id === l.id));
                for (const l of local) { try { await col().doc(l.id).set(stripUndefined(l)); cloud.push(l); } catch { /* keep local */ } }
                if (local.length) writeLocal([]);
                return { items: cloud, mode };
            } catch (e) {
                console.warn(`[${name}] cloud unavailable, using this browser`, e);
                mode = 'local';
                return { items: readLocal(), mode };
            }
        },
        save: async (item: T) => {
            if (mode === 'cloud') {
                try { await col().doc(item.id).set(stripUndefined(item)); return 'cloud'; }
                catch (e) { console.warn(`[${name}] save to cloud failed, using this browser`, e); mode = 'local'; }
            }
            const items = readLocal().filter(i => i.id !== item.id);
            writeLocal([...items, item]);
            return 'local';
        },
        get: async (id: string) => {
            if (mode === 'cloud') {
                try { const d = await col().doc(id).get(); if (d.exists) return { ...d.data(), id: d.id } as T; }
                catch (e) { console.warn(`[${name}] get failed`, e); }
            }
            return readLocal().find(i => i.id === id) || null;
        },
        remove: async (id: string) => {
            if (mode === 'cloud') {
                try { await col().doc(id).delete(); } catch (e) { console.warn(e); }
            }
            writeLocal(readLocal().filter(i => i.id !== id));
        },
    };
};

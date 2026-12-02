import { db, firebase } from '../firebase';
import { User } from '../types';

// Teammates see each other through public_profiles/{uid} (name, email, avatar only).
// The users/{uid} documents (status, expiry, admin flag) are readable only by the person and admins.

export interface PublicProfile { uid: string; name: string; email: string; avatar?: string }

const col = () => db.collection('public_profiles');
const toProfile = (d: any): PublicProfile => ({ uid: d.id, name: d.data().name || d.data().email || d.id, email: d.data().email || '', avatar: d.data().avatar || '' });

/** Keeps my public profile in step with my account (called after sign-in). */
export const syncMyProfile = async (u: Pick<User, 'uid' | 'name' | 'email' | 'avatar'>) => {
    if (!u.uid || !u.email) return;
    try {
        await col().doc(u.uid).set({
            name: u.name || '', email: u.email, emailLower: u.email.trim().toLowerCase(), avatar: u.avatar || '',
            updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
        });
    } catch (e) { console.warn('public profile sync skipped', e); }
};

/** Admin: copy every account into public_profiles (for people who have not signed in since the change). */
export const backfillProfiles = async (users: User[]) => {
    for (let i = 0; i < users.length; i += 400) {
        const batch = db.batch();
        users.slice(i, i + 400).filter(u => u.email).forEach(u => batch.set(col().doc(u.uid), {
            name: u.name || '', email: u.email, emailLower: u.email.trim().toLowerCase(), avatar: u.avatar || '',
            updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
        }));
        await batch.commit();
    }
};

const byIdsFrom = async (collection: string, ids: string[]) => {
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 30) chunks.push(ids.slice(i, i + 30));
    const snaps = await Promise.all(chunks.map(c => db.collection(collection).where(firebase.firestore.FieldPath.documentId(), 'in', c).get()));
    return snaps.flatMap((s: any) => s.docs.map(toProfile));
};

/** Profiles of the given accounts (falls back to the old users collection while rules are being updated). */
export const getProfiles = async (ids: string[]): Promise<PublicProfile[]> => {
    const uniq = [...new Set(ids.filter(Boolean))];
    if (!uniq.length) return [];
    try { return await byIdsFrom('public_profiles', uniq); }
    catch { try { return await byIdsFrom('users', uniq); } catch { return []; } }
};

export const findProfileByEmail = async (email: string): Promise<PublicProfile | null> => {
    const e = email.trim();
    if (!e) return null;
    try {
        const q = await col().where('emailLower', '==', e.toLowerCase()).limit(1).get();
        if (!q.empty) return toProfile(q.docs[0]);
    } catch { /* fall back below */ }
    try {
        const q = await db.collection('users').where('email', '==', e).limit(1).get();
        if (!q.empty) return toProfile(q.docs[0]);
    } catch { /* not allowed for non-admins */ }
    return null;
};

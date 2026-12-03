import { useEffect, useRef, useState } from 'react';
import { db } from '../firebase';
import { Channel } from '../types';
import { ScriptEngine } from './competitorEngine';

// Script engines live in the owner's private store. For channels shared with "full access" members,
// the owner's app keeps a copy in users/{owner}/channels/{channel}/shared_engines, and members send
// prompt changes as requests in .../engine_requests that the owner approves or rejects.

export interface EngineRequest {
    id: string;
    engineId: string;
    channelId: string;
    channelName: string;
    competitorTitle: string;
    by: string;
    byName: string;
    at: string;
    status: 'pending' | 'approved' | 'rejected';
    proposed: { targetMinutes: number; prompts: ScriptEngine['prompts']; thumbStyle: ScriptEngine['thumbStyle'] | null };
    reviewedAt?: string;
    reason?: string;
}

const chRef = (ownerId: string, channelId: string) => db.collection('users').doc(ownerId).collection('channels').doc(channelId);

/** Does anyone on this channel hold a role that may use the owner's engines? */
export const channelSharesEngines = (c: Channel) =>
    Object.values(c.members || {}).some(roleId => (c.rolePermissions?.[roleId] || []).includes('use_script_engine'));

const plain = (e: ScriptEngine) => { const { sharedOwnerId, sharedOwnerName, ...rest } = e as any; return JSON.parse(JSON.stringify(rest)); };

/** Owner side: keep shared copies in step with my engines (create/update newer, delete removed). */
export const useEngineMirror = (uid: string | undefined, myChannels: Channel[], engines: ScriptEngine[]) => {
    const synced = useRef<Record<string, Record<string, string>>>({});   // channelId -> engineId -> updatedAt already mirrored
    useEffect(() => {
        if (!uid) return;
        myChannels.filter(c => c.ownerId === uid && channelSharesEngines(c)).forEach(async c => {
            const mine = engines.filter(e => e.myChannelId === c.id && !e.sharedOwnerId);
            const col = chRef(uid, c.id).collection('shared_engines');
            try {
                if (!synced.current[c.id]) {
                    const snap = await col.get();
                    synced.current[c.id] = Object.fromEntries(snap.docs.map((d: any) => [d.id, d.data().updatedAt || '']));
                }
                const known = synced.current[c.id];
                for (const e of mine) {
                    if (known[e.id] === e.updatedAt) continue;
                    await col.doc(e.id).set(plain(e));
                    known[e.id] = e.updatedAt;
                }
                for (const id of Object.keys(known)) {
                    if (!mine.some(e => e.id === id)) { await col.doc(id).delete(); delete known[id]; }
                }
            } catch (err) { console.warn('Could not share script engines', c.id, err); }
        });
    }, [uid, myChannels, engines]);
};

/** Owner side: pending change requests for each of my shared channels. */
export const useEngineRequests = (uid: string | undefined, myChannels: Channel[]) => {
    const [byChannel, setByChannel] = useState<Record<string, EngineRequest[]>>({});
    const ids = myChannels.filter(c => c.ownerId === uid && channelSharesEngines(c)).map(c => c.id).sort().join(',');
    useEffect(() => {
        if (!uid || !ids) { setByChannel({}); return; }
        const unsubs = ids.split(',').map(cid => chRef(uid, cid).collection('engine_requests').where('status', '==', 'pending')
            .onSnapshot((s: any) => setByChannel(prev => ({ ...prev, [cid]: s.docs.map((d: any) => ({ ...d.data(), id: d.id }) as EngineRequest).sort((a: EngineRequest, b: EngineRequest) => a.at.localeCompare(b.at)) })),
                (err: any) => console.warn('Engine requests unavailable', cid, err?.code || err)));
        return () => unsubs.forEach(u => u());
    }, [uid, ids]);
    return byChannel;
};

export const markRequest = (ownerId: string, r: EngineRequest, status: 'approved' | 'rejected', reason = '') =>
    chRef(ownerId, r.channelId).collection('engine_requests').doc(r.id).update({ status, reviewedAt: new Date().toISOString(), ...(reason ? { reason } : {}) });

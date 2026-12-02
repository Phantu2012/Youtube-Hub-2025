import { useEffect, useMemo, useState } from 'react';
import TurndownService from 'turndown';
// @ts-ignore — no type definitions published
import { gfm } from 'turndown-plugin-gfm';
import { db } from '../firebase';
import { findProfileByEmail, getProfiles } from './publicProfiles';
import { Channel, Guide, GuideProgress, GuideShareInfo, User } from '../types';

// SOP guides: written by an owner, shared read-only with chosen staff.
// guides/{guideId}                 — the guide (ownerId, sharedWith[], content markdown)
// guides/{guideId}/progress/{uid}  — each reader's ticks + "read" confirmation

const guidesCol = () => db.collection('guides');
const nowIso = () => new Date().toISOString();
const clean = <T,>(o: T): T => JSON.parse(JSON.stringify(o));

/** Live list of guides I own + guides shared with me, plus my own progress on each. */
export const useGuides = (user: User | null) => {
    const [owned, setOwned] = useState<Guide[]>([]);
    const [shared, setShared] = useState<Guide[]>([]);
    const [myProgress, setMyProgress] = useState<Record<string, GuideProgress>>({});
    const [error, setError] = useState('');

    useEffect(() => {
        if (!user) return;
        const onErr = (err: any) => { console.error('Guides listener failed', err); setError(String(err?.message || err)); };
        const u1 = guidesCol().where('ownerId', '==', user.uid).onSnapshot(
            (s: any) => setOwned(s.docs.map((d: any) => ({ ...d.data(), id: d.id }))), onErr);
        const u2 = guidesCol().where('sharedWith', 'array-contains', user.uid).onSnapshot(
            (s: any) => setShared(s.docs.map((d: any) => ({ ...d.data(), id: d.id })).filter((g: Guide) => g.ownerId !== user.uid)), onErr);
        return () => { u1(); u2(); };
    }, [user?.uid]);

    const allIds = useMemo(() => [...owned, ...shared].map(g => g.id).sort().join(','), [owned, shared]);
    useEffect(() => {
        if (!user || !allIds) return;
        const unsubs = allIds.split(',').map(id =>
            guidesCol().doc(id).collection('progress').doc(user.uid).onSnapshot(
                (d: any) => setMyProgress(p => ({ ...p, [id]: d.exists ? (d.data() as GuideProgress) : (undefined as any) })),
                () => { /* not shared any more */ }));
        return () => unsubs.forEach(u => u());
    }, [user?.uid, allIds]);

    const sortByUpdate = (a: Guide, b: Guide) => (b.updatedAt || '').localeCompare(a.updatedAt || '');
    const ownedSorted = useMemo(() => [...owned].sort(sortByUpdate), [owned]);
    const sharedSorted = useMemo(() => [...shared].sort(sortByUpdate), [shared]);
    // New or updated since I last confirmed reading
    const unread = sharedSorted.filter(g => !myProgress[g.id]?.readAt || myProgress[g.id]!.readAt! < g.updatedAt).length;

    return { owned: ownedSorted, shared: sharedSorted, myProgress, unread, error };
};

export const createGuide = async (user: User, title: string, content: string): Promise<string> => {
    const doc = guidesCol().doc();
    const g: Omit<Guide, 'id'> = {
        ownerId: user.uid, ownerName: user.name || user.email || 'Admin',
        title: title.trim() || 'SOP chưa đặt tên', content,
        sharedWith: [], sharedInfo: {}, createdAt: nowIso(), updatedAt: nowIso(),
    };
    await doc.set(clean(g));
    return doc.id;
};

export const updateGuide = (id: string, patch: Partial<Pick<Guide, 'title' | 'content'>>) =>
    guidesCol().doc(id).update(clean({ ...patch, updatedAt: nowIso() }));

export const setGuideSharing = (id: string, sharedInfo: Record<string, GuideShareInfo>) =>
    guidesCol().doc(id).update(clean({ sharedWith: Object.keys(sharedInfo), sharedInfo }));

export const deleteGuide = async (id: string) => {
    const prog = await guidesCol().doc(id).collection('progress').get();
    await Promise.all(prog.docs.map((d: any) => d.ref.delete().catch(() => undefined)));
    await guidesCol().doc(id).delete();
};

export const saveMyProgress = (guideId: string, user: User, patch: Partial<GuideProgress>) =>
    guidesCol().doc(guideId).collection('progress').doc(user.uid).set(
        clean({ uid: user.uid, name: user.name || user.email || '', ...patch, updatedAt: nowIso() }), { merge: true });

/** Owner only: everyone's progress on one guide. */
export const useGuideProgressAll = (guideId: string | null, enabled: boolean) => {
    const [list, setList] = useState<GuideProgress[]>([]);
    useEffect(() => {
        if (!guideId || !enabled) { setList([]); return; }
        return guidesCol().doc(guideId).collection('progress').onSnapshot(
            (s: any) => setList(s.docs.map((d: any) => d.data() as GuideProgress)),
            (err: any) => console.error('Load guide progress failed', err));
    }, [guideId, enabled]);
    return list;
};

/** People who work on my channels (members of channels I own or that are shared with me). */
export const loadStaffCandidates = async (channels: Channel[], me: User): Promise<(GuideShareInfo & { uid: string })[]> => {
    const ids = new Set<string>();
    channels.forEach(c => {
        Object.keys(c.members || {}).forEach(id => ids.add(id));
        (c.memberIds || []).forEach(id => ids.add(id));
        if (c.ownerId) ids.add(c.ownerId);
    });
    ids.delete(me.uid);
    const profiles = await getProfiles([...ids]);
    return profiles.map(p => ({ uid: p.uid, name: p.name, email: p.email })).sort((a, b) => a.name.localeCompare(b.name));
};

export const findUserByEmail = async (email: string): Promise<(GuideShareInfo & { uid: string }) | null> => {
    const p = await findProfileByEmail(email);
    return p ? { uid: p.uid, name: p.name || email, email: p.email || email } : null;
};

// ===== Paste from Gemini / ChatGPT / Docs: HTML -> Markdown (tables kept) =====
let td: TurndownService | null = null;
const turndown = () => {
    if (td) return td;
    td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced' });
    td.use(gfm);
    td.addRule('cellBreak', {
        filter: (node: any) => node.nodeName === 'BR' && !!node.closest?.('td,th'),
        replacement: () => '<br>',
    });
    td.addRule('stripButtons', { filter: ['button', 'svg', 'style', 'script'] as any, replacement: () => '' });
    return td;
};

/** Table cells in markdown must be one line: flatten paragraphs / bullet lists inside each cell. */
const flattenCells = (root: HTMLElement) => {
    root.querySelectorAll('td, th').forEach(cell => {
        const lines: string[] = [];
        const walk = (el: Element) => {
            const blocks = el.querySelectorAll(':scope > p, :scope > ul, :scope > ol, :scope > div, :scope > li');
            if (!blocks.length) { const t = (el.textContent || '').trim(); if (t) lines.push(t); return; }
            el.childNodes.forEach(n => {
                if (n.nodeType === 3) { const t = (n.textContent || '').trim(); if (t) lines.push(t); return; }
                const e = n as Element;
                if (e.tagName === 'UL' || e.tagName === 'OL') e.querySelectorAll(':scope > li').forEach(li => lines.push('• ' + (li.textContent || '').trim().replace(/^•\s*/, '')));
                else if (e.tagName === 'LI') lines.push('• ' + (e.textContent || '').trim());
                else if (e.tagName === 'DIV') walk(e);
                else { const t = (e.textContent || '').trim(); if (t) lines.push(t); }
            });
        };
        walk(cell);
        cell.innerHTML = '';
        lines.filter(Boolean).forEach((l, i) => {
            if (i) cell.appendChild(cell.ownerDocument.createElement('br'));
            cell.appendChild(cell.ownerDocument.createTextNode(l));
        });
    });
};

export const htmlToMarkdown = (html: string, _doc?: Document): string => {
    // Parse in an inert document: scripts and event handlers (e.g. <img onerror>) in pasted HTML never run.
    const doc = new DOMParser().parseFromString(`<!DOCTYPE html><body><div id="w"></div></body>`, 'text/html');
    const wrap = doc.getElementById('w')!;
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    parsed.querySelectorAll('script, style, iframe, object, embed, link, meta').forEach(n => n.remove());
    Array.from(parsed.body.childNodes).forEach(n => wrap.appendChild(doc.importNode(n, true)));
    flattenCells(wrap);
    // Tables without <thead> are not converted by the gfm plugin — promote the first row.
    wrap.querySelectorAll('table').forEach(t => {
        if (t.querySelector('thead')) return;
        const first = t.querySelector('tr');
        if (!first) return;
        const thead = doc.createElement('thead');
        first.querySelectorAll('td').forEach(c => { const th = doc.createElement('th'); th.innerHTML = c.innerHTML; c.replaceWith(th); });
        thead.appendChild(first);
        t.insertBefore(thead, t.firstChild);
    });
    return turndown().turndown(wrap)
        .replace(/\\\[( |x|X)\\\]/g, '[$1]') // keep "[ ]" tick boxes un-escaped
        .replace(/`\[( |x|X)\]`/g, '[$1]')
        .replace(/\n{3,}/g, '\n\n').trim();
};

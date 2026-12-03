import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../../firebase';
import { StoreMode, createUserStore } from '../../services/nicheStore';
import { WatchedChannel, mergeWatch, needsRefresh, refreshWatchlist, unseenAlertCount } from '../../services/watchlistService';
import { HISTORY_MAX, NicheChannel, NicheSearchRecord, NicheSearchResults } from '../../services/nicheService';
import { ChannelKit } from '../../services/channelKitService';
import { ScriptEngine, engineLanguage } from '../../services/competitorEngine';
import { ChannelLaunch } from '../../services/launchService';
import { StyleFormula } from '../../services/styleFormulaService';

/** Competitor watchlist + saved formulas for the signed-in user (auto refresh every 12 h). */
export interface SharedEngineSource { ownerId: string; ownerName: string; channelId: string }
export type EngineSaveResult = 'saved' | 'requested';

export const useNicheData = (uid: string | undefined, youtubeApiKey: string, sharedSources: SharedEngineSource[] = [], myName = '') => {
    const watchStore = useMemo(() => uid ? createUserStore<WatchedChannel>(db, uid, 'niche_watchlist') : null, [uid]);
    const formulaStore = useMemo(() => uid ? createUserStore<StyleFormula>(db, uid, 'style_formulas') : null, [uid]);
    const historyStore = useMemo(() => uid ? createUserStore<NicheSearchRecord>(db, uid, 'niche_searches') : null, [uid]);
    const resultStore = useMemo(() => uid ? createUserStore<NicheSearchResults>(db, uid, 'niche_search_results') : null, [uid]);
    const kitStore = useMemo(() => uid ? createUserStore<ChannelKit>(db, uid, 'channel_kits') : null, [uid]);
    const [history, setHistory] = useState<NicheSearchRecord[]>([]);
    const [kits, setKits] = useState<ChannelKit[]>([]);
    const engineStore = useMemo(() => uid ? createUserStore<ScriptEngine>(db, uid, 'script_engines') : null, [uid]);
    const [engines, setEngines] = useState<ScriptEngine[]>([]);
    const launchStore = useMemo(() => uid ? createUserStore<ChannelLaunch>(db, uid, 'channel_launches') : null, [uid]);
    const [launches, setLaunches] = useState<ChannelLaunch[]>([]);
    const [activeLaunchId, setActiveLaunchIdState] = useState<string>(() => { try { return localStorage.getItem('ytbhub-active-launch') || ''; } catch { return ''; } });
    const setActiveLaunchId = useCallback((id: string) => { setActiveLaunchIdState(id); try { localStorage.setItem('ytbhub-active-launch', id); } catch { /* ignore */ } }, []);
    const [watchlist, setWatchlist] = useState<WatchedChannel[]>([]);
    const [formulas, setFormulas] = useState<StyleFormula[]>([]);
    const [mode, setMode] = useState<StoreMode>('cloud');
    const [loaded, setLoaded] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [progress, setProgress] = useState('');
    const autoDone = useRef(false);

    useEffect(() => {
        if (!watchStore || !formulaStore || !historyStore || !kitStore || !engineStore || !launchStore) return;
        let cancelled = false;
        (async () => {
            const [w, f, h, k, e, l] = await Promise.all([watchStore.load(), formulaStore.load(), historyStore.load(), kitStore.load(), engineStore.load(), launchStore.load()]);
            if (cancelled) return;
            setWatchlist(w.items);
            setFormulas(f.items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
            setHistory(h.items.sort((a, b) => b.at.localeCompare(a.at)));
            setKits(k.items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
            setEngines(e.items.map(x => ({ ...x, language: engineLanguage(x) })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
            setLaunches(l.items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
            setMode([w, f, h, k, e, l].some(x => x.mode === 'local') ? 'local' : 'cloud');
            setLoaded(true);
        })();
        return () => { cancelled = true; };
    }, [watchStore, formulaStore, historyStore, kitStore, engineStore, launchStore]);

    const persist = useCallback(async (items: WatchedChannel[]) => {
        if (!watchStore) return;
        for (const i of items) { const m = await watchStore.save(i); if (m === 'local') setMode('local'); }
    }, [watchStore]);

    const refresh = useCallback(async (onlyStale = false) => {
        if (!youtubeApiKey || refreshing) return;
        const targets = onlyStale ? watchlist.filter(i => needsRefresh(i)) : watchlist;
        if (!targets.length) return;
        setRefreshing(true);
        try {
            const updated = await refreshWatchlist(targets, youtubeApiKey, setProgress);
            setWatchlist(prev => prev.map(p => updated.find(u => u.id === p.id) || p));
            await persist(updated);
        } finally { setRefreshing(false); setProgress(''); }
    }, [youtubeApiKey, refreshing, watchlist, persist]);

    // auto refresh stale channels once per session
    useEffect(() => {
        if (!loaded || autoDone.current || !youtubeApiKey) return;
        autoDone.current = true;
        refresh(true).catch(e => console.warn('watchlist auto refresh failed', e));
    }, [loaded, youtubeApiKey, refresh]);

    const add = useCallback(async (c: NicheChannel, note?: string) => {
        const item = { ...mergeWatch(watchlist.find(w => w.id === c.id), c), note };
        // don't alert on what already exists the moment we start watching
        if (!watchlist.some(w => w.id === c.id)) item.alerts = item.alerts.map(a => ({ ...a, seen: true }));
        setWatchlist(prev => [...prev.filter(p => p.id !== c.id), item]);
        await persist([item]);
    }, [watchlist, persist]);

    const remove = useCallback(async (id: string) => {
        setWatchlist(prev => prev.filter(p => p.id !== id));
        await watchStore?.remove(id);
    }, [watchStore]);

    const markSeen = useCallback(async (id?: string) => {
        const changed: WatchedChannel[] = [];
        const next = watchlist.map(w => {
            if (id && w.id !== id) return w;
            if (!w.alerts.some(a => !a.seen)) return w;
            const n = { ...w, alerts: w.alerts.map(a => ({ ...a, seen: true })) };
            changed.push(n);
            return n;
        });
        setWatchlist(next);
        await persist(changed);
    }, [watchlist, persist]);

    const saveFormula = useCallback(async (f: StyleFormula) => {
        setFormulas(prev => [f, ...prev.filter(p => p.id !== f.id)]);
        const m = await formulaStore?.save(f);
        if (m === 'local') setMode('local');
    }, [formulaStore]);

    const removeFormula = useCallback(async (id: string) => {
        setFormulas(prev => prev.filter(p => p.id !== id));
        await formulaStore?.remove(id);
    }, [formulaStore]);

    const addHistory = useCallback(async (r: NicheSearchRecord) => {
        if (!historyStore || !resultStore) return;
        const { results, ...light } = r;
        const next = [light, ...history.filter(h => h.id !== r.id)];
        const drop = next.slice(HISTORY_MAX);
        setHistory(next.slice(0, HISTORY_MAX));
        const m = await historyStore.save(light);
        if (m === 'local') setMode('local');
        if (results) await resultStore.save({ id: r.id, results });
        for (const d of drop) { await historyStore.remove(d.id); await resultStore.remove(d.id); }
    }, [historyStore, resultStore, history]);

    const loadHistoryResults = useCallback(async (id: string): Promise<NicheChannel[] | null> => {
        const r = await resultStore?.get(id);
        return r?.results || null;
    }, [resultStore]);

    const removeHistory = useCallback(async (id: string) => {
        setHistory(prev => prev.filter(p => p.id !== id));
        await historyStore?.remove(id);
        await resultStore?.remove(id);
    }, [historyStore, resultStore]);

    const saveKit = useCallback(async (k: ChannelKit) => {
        setKits(prev => [k, ...prev.filter(p => p.id !== k.id)]);
        const m = await kitStore?.save(k);
        if (m === 'local') setMode('local');
    }, [kitStore]);

    const removeKit = useCallback(async (id: string) => {
        setKits(prev => prev.filter(p => p.id !== id));
        await kitStore?.remove(id);
    }, [kitStore]);

    // Engines of channels shared with me with the "full access" role (read-only copies kept by the owner's app)
    const [sharedEngines, setSharedEngines] = useState<Record<string, ScriptEngine[]>>({});
    const sourcesKey = sharedSources.map(s => `${s.ownerId}/${s.channelId}`).sort().join(',');
    useEffect(() => {
        if (!uid) return;
        const unsubs = sharedSources.map(src => db.collection('users').doc(src.ownerId).collection('channels').doc(src.channelId).collection('shared_engines')
            .onSnapshot((snap: any) => {
                const list = snap.docs.map((d: any) => ({ ...d.data(), id: d.id, sharedOwnerId: src.ownerId, sharedOwnerName: src.ownerName }) as ScriptEngine);
                setSharedEngines(prev => ({ ...prev, [`${src.ownerId}/${src.channelId}`]: list.map(x => ({ ...x, language: engineLanguage(x) })) }));
            }, (err: any) => console.warn('Shared engines unavailable', src.channelId, err?.code || err)));
        setSharedEngines(prev => Object.fromEntries(Object.entries(prev).filter(([k]) => sourcesKey.split(',').includes(k))));
        return () => unsubs.forEach(u => u());
    }, [uid, sourcesKey]);
    const allEngines = useMemo(() => {
        const own = new Set(engines.map(e => e.id));
        return [...engines, ...Object.values(sharedEngines).flat().filter(e => !own.has(e.id))];
    }, [engines, sharedEngines]);

    /** Own engine: saved. Shared engine: the change is sent to the channel owner for approval. */
    const saveEngine = useCallback(async (e: ScriptEngine): Promise<EngineSaveResult> => {
        if (e.sharedOwnerId && e.sharedOwnerId !== uid) {
            const { sharedOwnerId, sharedOwnerName, ...plain } = e;
            const ref = db.collection('users').doc(sharedOwnerId).collection('channels').doc(e.myChannelId).collection('engine_requests').doc();
            await ref.set(JSON.parse(JSON.stringify({
                id: ref.id, engineId: e.id, channelId: e.myChannelId, channelName: e.myChannelName, competitorTitle: e.competitorTitle,
                by: uid, byName: myName, at: new Date().toISOString(), status: 'pending',
                proposed: { targetMinutes: plain.targetMinutes, prompts: plain.prompts, thumbStyle: plain.thumbStyle ?? null },
            })));
            return 'requested';
        }
        setEngines(prev => [e, ...prev.filter(p => p.id !== e.id)]);
        const m = await engineStore?.save(e);
        if (m === 'local') setMode('local');
        return 'saved';
    }, [engineStore, uid, myName]);

    const removeEngine = useCallback(async (id: string) => {
        if (!engines.some(e => e.id === id)) throw new Error('Đây là bộ máy của chủ kênh, chỉ chủ kênh mới xoá được.');
        setEngines(prev => prev.filter(p => p.id !== id));
        await engineStore?.remove(id);
    }, [engineStore, engines]);

    const saveLaunch = useCallback(async (l: ChannelLaunch) => {
        const x = { ...l, updatedAt: new Date().toISOString() };
        setLaunches(prev => [x, ...prev.filter(p => p.id !== x.id)]);
        const m = await launchStore?.save(x);
        if (m === 'local') setMode('local');
        return x;
    }, [launchStore]);

    const removeLaunch = useCallback(async (id: string) => {
        setLaunches(prev => prev.filter(p => p.id !== id));
        await launchStore?.remove(id);
    }, [launchStore]);

    const activeLaunch = launches.find(l => l.id === activeLaunchId) || null;

    return {
        launches, activeLaunch, setActiveLaunchId, saveLaunch, removeLaunch,
        engines: allEngines, ownEngines: engines, saveEngine, removeEngine,
        history, addHistory, removeHistory, loadHistoryResults, kits, saveKit, removeKit,
        watchlist, formulas, mode, loaded, refreshing, progress,
        unseen: unseenAlertCount(watchlist),
        refresh, add, remove, markSeen, saveFormula, removeFormula,
    };
};

export type NicheData = ReturnType<typeof useNicheData>;

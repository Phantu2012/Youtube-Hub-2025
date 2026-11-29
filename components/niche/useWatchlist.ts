import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../../firebase';
import { StoreMode, createUserStore } from '../../services/nicheStore';
import { WatchedChannel, mergeWatch, needsRefresh, refreshWatchlist, unseenAlertCount } from '../../services/watchlistService';
import { NicheChannel } from '../../services/nicheService';
import { StyleFormula } from '../../services/styleFormulaService';

/** Competitor watchlist + saved formulas for the signed-in user (auto refresh every 12 h). */
export const useNicheData = (uid: string | undefined, youtubeApiKey: string) => {
    const watchStore = useMemo(() => uid ? createUserStore<WatchedChannel>(db, uid, 'niche_watchlist') : null, [uid]);
    const formulaStore = useMemo(() => uid ? createUserStore<StyleFormula>(db, uid, 'style_formulas') : null, [uid]);
    const [watchlist, setWatchlist] = useState<WatchedChannel[]>([]);
    const [formulas, setFormulas] = useState<StyleFormula[]>([]);
    const [mode, setMode] = useState<StoreMode>('cloud');
    const [loaded, setLoaded] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [progress, setProgress] = useState('');
    const autoDone = useRef(false);

    useEffect(() => {
        if (!watchStore || !formulaStore) return;
        let cancelled = false;
        (async () => {
            const [w, f] = await Promise.all([watchStore.load(), formulaStore.load()]);
            if (cancelled) return;
            setWatchlist(w.items);
            setFormulas(f.items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
            setMode(w.mode === 'local' || f.mode === 'local' ? 'local' : 'cloud');
            setLoaded(true);
        })();
        return () => { cancelled = true; };
    }, [watchStore, formulaStore]);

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

    return {
        watchlist, formulas, mode, loaded, refreshing, progress,
        unseen: unseenAlertCount(watchlist),
        refresh, add, remove, markSeen, saveFormula, removeFormula,
    };
};

export type NicheData = ReturnType<typeof useNicheData>;

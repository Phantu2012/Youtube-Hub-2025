import { db } from '../firebase';
import { apiGet } from './channelAnalyticsService';
import { refreshWatchlist, WatchedChannel } from './watchlistService';

// YouTube API Services policy: data fetched from the YouTube API (titles, views, subscribers…) may be
// stored for at most 30 days, then it must be refreshed or deleted. Runs at most once a day per account.

const DAY = 86400000;
export const RETENTION_DAYS = 30;
const LIMIT = RETENTION_DAYS * DAY;
const tooOld = (iso?: string | null) => !iso || Date.now() - new Date(iso).getTime() > LIMIT;
const idTime = (id: string) => Number((id.match(/(\d{12,})/) || [])[1] || 0);

const col = (uid: string, name: string) => db.collection('users').doc(uid).collection(name);
const clean = (o: any) => JSON.parse(JSON.stringify(o));

/** Search history keeps the query and date; the channel data inside expires after 30 days. */
const expireSearchHistory = async (uid: string) => {
    const snap = await col(uid, 'niche_searches').get();
    let n = 0;
    for (const d of snap.docs) {
        const r = d.data();
        if (!tooOld(r.at) || r.expired) continue;
        await d.ref.update({ results: [], topChannels: [], similarOf: null, expired: true });
        n++;
    }
    const res = await col(uid, 'niche_search_results').get();
    for (const d of res.docs) {
        const t = idTime(d.id);
        if (t && Date.now() - t > LIMIT) { await d.ref.delete(); n++; }
    }
    return n;
};

/** Watched channels: refresh from YouTube (≈1 unit per 50 channels); without a key, drop the stale numbers. */
const refreshWatch = async (uid: string, ytKey?: string) => {
    const snap = await col(uid, 'niche_watchlist').get();
    const stale = snap.docs.map((d: any) => ({ ...d.data(), id: d.id }) as WatchedChannel).filter(i => tooOld(i.lastCheckedAt || i.addedAt));
    if (!stale.length) return 0;
    if (ytKey) {
        const fresh = await refreshWatchlist(stale, ytKey);
        const cutoff = new Date(Date.now() - LIMIT).toISOString().slice(0, 10);
        for (const f of fresh) await col(uid, 'niche_watchlist').doc(f.id).set(clean({ ...f, history: (f.history || []).filter(h => h.date >= cutoff) }));
    } else {
        for (const s of stale) await col(uid, 'niche_watchlist').doc(s.id).update({ subs: 0, totalViews: 0, videoCount: 0, medianViews: 0, history: [], latestVideos: [], alerts: [] }).catch(() => undefined);
    }
    return stale.length;
};

/** Script engines: refresh title / numbers of the analysed competitor videos (1 unit per 50 videos). Transcripts the user pasted are kept. */
const refreshEngines = async (uid: string, ytKey?: string) => {
    const snap = await col(uid, 'script_engines').get();
    let n = 0;
    for (const d of snap.docs) {
        const e = d.data();
        if (!tooOld(e.videosRefreshedAt || e.updatedAt) || !Array.isArray(e.videos) || !e.videos.length) continue;
        let videos = e.videos;
        if (ytKey) {
            const r = await apiGet('videos', { part: 'snippet,statistics', id: videos.map((v: any) => v.id).join(',') }, ytKey);
            const byId: Record<string, any> = Object.fromEntries((r.items || []).map((it: any) => [it.id, it]));
            videos = videos.filter((v: any) => byId[v.id]).map((v: any) => {
                const it = byId[v.id];
                return { ...v, title: it.snippet?.title || v.title, description: it.snippet?.description || '', views: Number(it.statistics?.viewCount || 0), likes: Number(it.statistics?.likeCount || 0), comments: Number(it.statistics?.commentCount || 0) };
            });
        } else {
            videos = videos.map((v: any) => ({ ...v, views: 0, likes: 0, comments: 0, description: '' }));
        }
        await d.ref.update({ videos: clean(videos), videosRefreshedAt: new Date().toISOString() });
        n++;
    }
    return n;
};

/** My channels' daily stats history: keep the last 30 days. */
const trimChannelHistory = async (uid: string) => {
    const snap = await col(uid, 'channels').get();
    const cutoff = new Date(Date.now() - LIMIT).toISOString().slice(0, 10);
    let n = 0;
    for (const d of snap.docs) {
        const h = d.data().statsHistory;
        if (!Array.isArray(h)) continue;
        const keep = h.filter((x: any) => String(x.date || '') >= cutoff);
        if (keep.length !== h.length) { await d.ref.update({ statsHistory: keep }); n++; }
    }
    return n;
};

/** Once a day per account and browser. Never throws: retention problems must not block the app. */
export const runYoutubeRetention = async (uid: string, ytKey?: string) => {
    const k = `ytbhub-retention:${uid}`;
    try { if (Date.now() - Number(localStorage.getItem(k) || 0) < DAY) return; } catch { /* ignore */ }
    const done: Record<string, number | string> = {};
    for (const [name, fn] of [
        ['history', () => expireSearchHistory(uid)],
        ['watchlist', () => refreshWatch(uid, ytKey)],
        ['engines', () => refreshEngines(uid, ytKey)],
        ['channels', () => trimChannelHistory(uid)],
    ] as [string, () => Promise<number>][]) {
        try { done[name] = await fn(); } catch (e: any) { done[name] = `lỗi: ${e?.message || e}`; }
    }
    try { localStorage.setItem(k, String(Date.now())); } catch { /* ignore */ }
    console.info('[retention] YouTube data older than 30 days refreshed/removed', done);
};

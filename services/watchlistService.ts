import { apiGet } from './channelAnalyticsService';
import { NicheChannel, analyseChannels } from './nicheService';

// Competitor watchlist: daily refresh + breakout-video alerts.

const DAY = 86400000;

export interface WatchAlert {
    videoId: string;
    title: string;
    thumbnailUrl: string;
    views: number;
    ratio: number;          // views / channel median
    publishedAt: string;
    detectedAt: string;
    seen: boolean;
}

export interface WatchedChannel {
    id: string;             // YouTube channel id
    title: string;
    handle?: string;
    avatarUrl?: string;
    addedAt: string;
    note?: string;
    lastCheckedAt?: string;
    subs: number;
    totalViews: number;
    videoCount: number;
    medianViews: number;
    opportunityScore?: number;
    nicheTags?: string[];
    history: { date: string; subs: number; views: number; videos: number }[];
    latestVideos: { id: string; title: string; publishedAt: string; views: number; thumbnailUrl: string }[];
    alerts: WatchAlert[];
}

const dateKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const BREAKOUT_RATIO = 3;
export const BREAKOUT_MIN_VIEWS = 5000;
export const BREAKOUT_WINDOW_DAYS = 14;

/** Merges a fresh analysis into a watched channel and detects breakout videos. */
export const mergeWatch = (prev: WatchedChannel | undefined, c: NicheChannel, now = Date.now()): WatchedChannel => {
    const today = dateKey(new Date(now));
    const history = [...(prev?.history || []).filter(h => h.date !== today), { date: today, subs: c.subs, views: c.totalViews, videos: c.videoCount }]
        .sort((a, b) => a.date.localeCompare(b.date)).slice(-30);   // YouTube policy: keep API data ≤ 30 days

    // Baseline = median of videos older than the breakout window (fallback: channel median)
    const older = c.recentVideos.filter(v => (now - new Date(v.publishedAt).getTime()) / DAY > BREAKOUT_WINDOW_DAYS).map(v => v.views).sort((a, b) => a - b);
    const baseline = older.length >= 3 ? older[Math.floor(older.length / 2)] : c.medianViews;
    const alerts = [...(prev?.alerts || [])];
    c.recentVideos
        .filter(v => (now - new Date(v.publishedAt).getTime()) / DAY <= BREAKOUT_WINDOW_DAYS)
        .forEach(v => {
            const ratio = baseline > 0 ? v.views / baseline : 0;
            if (v.views >= BREAKOUT_MIN_VIEWS && ratio >= BREAKOUT_RATIO) {
                const existing = alerts.find(a => a.videoId === v.id);
                if (existing) { existing.views = v.views; existing.ratio = ratio; }
                else alerts.push({ videoId: v.id, title: v.title, thumbnailUrl: v.thumbnailUrl, views: v.views, ratio, publishedAt: v.publishedAt, detectedAt: new Date(now).toISOString(), seen: false });
            }
        });

    return {
        id: c.id,
        title: c.title,
        handle: c.handle,
        avatarUrl: c.avatarUrl,
        addedAt: prev?.addedAt || new Date(now).toISOString(),
        note: prev?.note,
        lastCheckedAt: new Date(now).toISOString(),
        subs: c.subs,
        totalViews: c.totalViews,
        videoCount: c.videoCount,
        medianViews: c.medianViews,
        opportunityScore: c.opportunityScore,
        nicheTags: c.nicheTags,
        history,
        latestVideos: c.recentVideos.slice(0, 8).map(v => ({ id: v.id, title: v.title, publishedAt: v.publishedAt, views: v.views, thumbnailUrl: v.thumbnailUrl })),
        alerts: alerts.sort((a, b) => b.detectedAt.localeCompare(a.detectedAt)).slice(0, 30),
    };
};

/** Refreshes the given watched channels (≈2 quota units each). */
export const refreshWatchlist = async (items: WatchedChannel[], apiKey: string, onProgress?: (msg: string) => void): Promise<WatchedChannel[]> => {
    if (!items.length) return [];
    const fresh = await analyseChannels(items.map(i => i.id), apiKey, {}, onProgress);
    return items.map(prev => {
        const c = fresh.find(f => f.id === prev.id);
        return c ? mergeWatch(prev, c) : prev;
    });
};

/** Resolve a YouTube channel URL / @handle / UC id to a channel id (1 unit). */
export const resolveChannelInput = async (input: string, apiKey: string): Promise<string> => {
    const s = input.trim();
    const idm = s.match(/(UC[a-zA-Z0-9_-]{22})/);
    if (idm) return idm[1];
    const hm = s.match(/@([^/?#\s]+)/) || (s.match(/^[a-zA-Z0-9._-]+$/) ? [s, s] : null);
    if (hm) {
        const r = await apiGet('channels', { part: 'id', forHandle: `@${decodeURIComponent(hm[1])}` }, apiKey);
        if (r.items?.[0]?.id) return r.items[0].id;
    }
    // link of a video (watch?v=, youtu.be/, shorts/, live/) → its channel (1 unit)
    const vm = s.match(/(?:[?&]v=|youtu\.be\/|\/shorts\/|\/live\/|\/embed\/)([a-zA-Z0-9_-]{11})/);
    if (vm) {
        const r = await apiGet('videos', { part: 'snippet', id: vm[1] }, apiKey);
        if (r.items?.[0]?.snippet?.channelId) return r.items[0].snippet.channelId;
    }
    // legacy /user/name links (1 unit)
    const um = s.match(/\/user\/([^/?#\s]+)/);
    if (um) {
        const r = await apiGet('channels', { part: 'id', forUsername: decodeURIComponent(um[1]) }, apiKey);
        if (r.items?.[0]?.id) return r.items[0].id;
    }
    // legacy /c/custom-name links: no direct lookup, search by that name (100 units)
    const cm = s.match(/\/c\/([^/?#\s]+)/);
    if (cm) {
        const r = await apiGet('search', { part: 'snippet', type: 'channel', q: decodeURIComponent(cm[1]), maxResults: '1' }, apiKey);
        if (r.items?.[0]?.snippet?.channelId) return r.items[0].snippet.channelId;
    }
    throw new Error('Không tìm thấy kênh. Dán link dạng youtube.com/@ten-kenh, /channel/UC… hoặc link một video của kênh.');
};

export const unseenAlertCount = (items: WatchedChannel[]) => items.reduce((n, i) => n + (i.alerts || []).filter(a => !a.seen).length, 0);

export const needsRefresh = (i: WatchedChannel, maxAgeHours = 12) => !i.lastCheckedAt || Date.now() - new Date(i.lastCheckedAt).getTime() > maxAgeHours * 3600 * 1000;

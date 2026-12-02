import { AIProvider, ApiKeys } from '../types';
import { apiGet, bestThumb, parseDuration } from './channelAnalyticsService';
import { ThumbImage, blobToBase64, callAI, parseJsonLoose } from './aiClient';
import { targetLanguage } from './keywordTranslate';

// "Săn ngách" – find fast-growing channels in a niche with the official YouTube Data API.
// Quota (default settings): ~100 units per keyword page + ~2 units per channel analysed.

const DAY = 86400000;

export type DurationFilter = 'any' | 'long' | 'medium' | 'short';

export interface NicheQuery {
    keywords: string;               // comma separated (as typed by the user), max 10 used
    searchKeywords?: string;        // translated keywords actually sent to YouTube
    translate?: boolean;            // auto-translate keywords to the target language (default on)
    prefilter?: Pick<NicheFilters, 'maxChannelAgeDays' | 'minSubs' | 'maxSubs' | 'maxVideos' | 'minBestViews'> & { format?: NicheFilters['format'] }; // channel filters applied before deep analysis
    videoPublishedWithinDays: number;
    regionCode?: string;            // e.g. VN, US
    relevanceLanguage?: string;     // e.g. vi, en
    videoDuration: DurationFilter;
    pagesPerKeyword: 1 | 2;
    maxChannels: number;            // analyse at most N channels (2 units each)
}

export interface NicheVideo {
    id: string;
    title: string;
    thumbnailUrl: string;
    publishedAt: string;
    durationSec: number;
    views: number;
    likes: number;
    comments: number;
}

export type MonetizationSignal = 'likely' | 'possible' | 'unlikely' | 'unknown';
export type FacelessGuess = 'yes' | 'no' | 'unknown';

export interface NicheChannel {
    id: string;
    title: string;
    handle?: string;
    avatarUrl?: string;
    country?: string;
    publishedAt: string;
    ageDays: number;
    subs: number;
    hiddenSubs: boolean;
    totalViews: number;
    videoCount: number;
    uploadsPlaylistId?: string;
    recentVideos: NicheVideo[];
    medianViews: number;
    bestViews: number;
    viewsPerSub: number;
    uploadsPerWeek: number;
    shortsShare: number;            // 0..1 among recent videos
    avgDurationSec: number;
    monetization: MonetizationSignal;
    opportunityScore: number;       // 0..100
    nicheTags: string[];
    matchedVideoIds: string[];
    topMatchedViews?: number;       // most viewed video found by the search (within the date window)
    topMatchedTitle?: string;
    topMatchedVideoId?: string;
    outlierRatio?: number;          // topMatchedViews / subscribers
    faceless?: FacelessGuess;
    fetchedAt: string;
}

export interface NicheFilters {
    maxChannelAgeDays: number;      // 0 = any
    minMedianViews: number;
    minBestViews: number;           // standout video (found in the window) ≥
    minViewsPerSub: number;
    minSubs: number;
    maxSubs: number;                // 0 = any
    maxVideos: number;              // 0 = any
    format: 'any' | 'long' | 'shorts';
    monetization: 'any' | 'likely' | 'possible+';
    facelessOnly: boolean;
}

export const DEFAULT_FILTERS: NicheFilters = {
    maxChannelAgeDays: 90, minMedianViews: 0, minBestViews: 10000, minViewsPerSub: 0, minSubs: 0, maxSubs: 0,
    maxVideos: 0, format: 'long', monetization: 'any', facelessOnly: false,
};

export const MAX_KEYWORDS = 10;

export const estimateQuota = (q: NicheQuery) =>
    Math.min(MAX_KEYWORDS, splitKeywords(q.keywords).length || 1) * (q.pagesPerKeyword + 1) * 100 + 10 + q.maxChannels * 2;

export const splitKeywords = (s: string) => Array.from(new Set(s.split(/[,;\n]/).map(x => x.trim()).filter(Boolean))).slice(0, MAX_KEYWORDS);

const median = (arr: number[]) => {
    if (!arr.length) return 0;
    const s = [...arr].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const STOP = new Set(('the a an and or of to in on for with from by at is are was were be this that these those how why what who when '
    + 'video videos full new best top vs part episode ep official live shorts short '
    + 'và của là có cho với những các một được trong khi không người này đã sẽ đến từ về như thế nào tại vì sao ai gì').split(' '));

const tokenize = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);

/** Most frequent phrases in titles. Uses 2-word phrases first (Vietnamese words are usually 2 syllables). */
export const keywordsFromTitles = (titles: string[], take = 5): string[] => {
    const bi: Record<string, number> = {};
    const uni: Record<string, number> = {};
    titles.forEach(t => {
        const w = tokenize(t);
        const seenB = new Set<string>(), seenU = new Set<string>();
        w.forEach((x, i) => {
            const ok = (y: string) => y && y.length >= 2 && !STOP.has(y) && !/^\d+$/.test(y);
            if (ok(x) && x.length >= 4 && !seenU.has(x)) { seenU.add(x); uni[x] = (uni[x] || 0) + 1; }
            const y = w[i + 1];
            if (ok(x) && y && ok(y)) { const k = `${x} ${y}`; if (!seenB.has(k)) { seenB.add(k); bi[k] = (bi[k] || 0) + 1; } }
        });
    });
    const out: string[] = [];
    const used = new Set<string>();
    const push = (k: string) => {
        const parts = k.split(' ');
        if (out.length >= take || parts.some(p => used.has(p))) return;
        out.push(k); parts.forEach(p => used.add(p));
    };
    Object.entries(bi).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).forEach(([k]) => push(k));
    Object.entries(uni).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).forEach(([k]) => push(k));
    return out;
};

const topicName = (url: string) => decodeURIComponent(url.split('/').pop() || '').replace(/_/g, ' ').replace(/\s*\(.*\)$/, '');

// ---------- metrics ----------

export const computeChannelMetrics = (base: Omit<NicheChannel, 'medianViews' | 'bestViews' | 'viewsPerSub' | 'uploadsPerWeek' | 'shortsShare' | 'avgDurationSec' | 'monetization' | 'opportunityScore' | 'ageDays'>, now = Date.now()): NicheChannel => {
    const ageDays = Math.max(1, Math.floor((now - new Date(base.publishedAt).getTime()) / DAY));
    const vids = base.recentVideos;
    const matured = vids.filter(v => (now - new Date(v.publishedAt).getTime()) / DAY >= 2);
    const medianViews = median((matured.length ? matured : vids).slice(0, 10).map(v => v.views));
    const bestViews = vids.reduce((m, v) => Math.max(m, v.views), 0);
    const viewsPerSub = base.subs > 0 ? medianViews / base.subs : (medianViews > 0 ? 99 : 0);
    let uploadsPerWeek = 0;
    if (vids.length >= 2) {
        const newest = new Date(vids[0].publishedAt).getTime();
        const oldest = new Date(vids[vids.length - 1].publishedAt).getTime();
        const weeks = Math.max(1, (newest - oldest) / (7 * DAY));
        uploadsPerWeek = (vids.length - 1) / weeks;
    }
    const shorts = vids.filter(v => v.durationSec > 0 && v.durationSec <= 180).length;
    const shortsShare = vids.length ? shorts / vids.length : 0;
    const longVids = vids.filter(v => v.durationSec > 180);
    const avgDurationSec = longVids.length ? longVids.reduce((s, v) => s + v.durationSec, 0) / longVids.length : 0;

    // Monetization signal (YouTube does not publish this; rough estimate of the YPP thresholds)
    let monetization: MonetizationSignal = 'unknown';
    if (!base.hiddenSubs) {
        const yearViews = ageDays <= 365 ? base.totalViews : base.totalViews * (365 / ageDays);
        const estWatchHours = yearViews * (1 - shortsShare) * (avgDurationSec || 600) * 0.3 / 3600; // ~30% average view duration
        const estShortsViews90d = yearViews * shortsShare * Math.min(1, 90 / Math.min(ageDays, 365));
        const meets = base.subs >= 1000 && (estWatchHours >= 4000 || estShortsViews90d >= 10_000_000);
        const close = base.subs >= 700 && (estWatchHours >= 2500 || estShortsViews90d >= 6_000_000);
        monetization = meets && base.subs >= 1500 && estWatchHours >= 6000 ? 'likely' : meets ? 'possible' : close ? 'possible' : 'unlikely';
    }

    const age = ageDays <= 90 ? 1 : ageDays <= 180 ? 0.7 : ageDays <= 365 ? 0.4 : 0.15;
    const standout = Math.max(bestViews, base.topMatchedViews || 0);
    const perf = Math.min(1, Math.log10(Math.max(1, Math.max(medianViews, standout * 0.5))) / 6);
    const outlier = standout / Math.max(100, base.subs || 0);
    const eff = Math.min(1, Math.max(viewsPerSub / 5, outlier / 20));
    const few = base.videoCount <= 30 ? 1 : base.videoCount <= 100 ? 0.6 : 0.3;
    const opportunityScore = Math.round(100 * (0.3 * age + 0.35 * perf + 0.2 * eff + 0.15 * few));

    return { ...base, ageDays, medianViews, bestViews, viewsPerSub, uploadsPerWeek, shortsShare, avgDurationSec, monetization, opportunityScore };
};

export type FilterKey = 'maxChannelAgeDays' | 'minMedianViews' | 'minBestViews' | 'minViewsPerSub' | 'minSubs' | 'maxSubs' | 'maxVideos' | 'format' | 'monetization' | 'facelessOnly';

/** One check per filter; faceless is only applied once channels have been classified. */
const CHECKS: { key: FilterKey; label: (f: NicheFilters) => string; pass: (c: NicheChannel, f: NicheFilters, classified: boolean) => boolean; reset: Partial<NicheFilters> }[] = [
    { key: 'maxChannelAgeDays', label: f => `kênh già hơn ${f.maxChannelAgeDays} ngày`, pass: (c, f) => !f.maxChannelAgeDays || c.ageDays <= f.maxChannelAgeDays, reset: { maxChannelAgeDays: 0 } },
    { key: 'minMedianViews', label: f => `view trung bình dưới ${f.minMedianViews.toLocaleString('vi-VN')}`, pass: (c, f) => c.medianViews >= (f.minMedianViews || 0), reset: { minMedianViews: 0 } },
    { key: 'minBestViews', label: f => `không có video nào đạt ${(f.minBestViews || 0).toLocaleString('vi-VN')} view`, pass: (c, f) => Math.max(c.bestViews, c.topMatchedViews || 0) >= (f.minBestViews || 0), reset: { minBestViews: 0 } },
    { key: 'minViewsPerSub', label: f => `view/sub dưới ${f.minViewsPerSub}`, pass: (c, f) => c.viewsPerSub >= (f.minViewsPerSub || 0), reset: { minViewsPerSub: 0 } },
    { key: 'minSubs', label: f => `ít hơn ${f.minSubs.toLocaleString('vi-VN')} sub`, pass: (c, f) => c.subs >= (f.minSubs || 0), reset: { minSubs: 0 } },
    { key: 'maxSubs', label: f => `nhiều hơn ${f.maxSubs.toLocaleString('vi-VN')} sub`, pass: (c, f) => !f.maxSubs || c.subs <= f.maxSubs, reset: { maxSubs: 0 } },
    { key: 'maxVideos', label: f => `nhiều hơn ${f.maxVideos} video`, pass: (c, f) => !f.maxVideos || c.videoCount <= f.maxVideos, reset: { maxVideos: 0 } },
    { key: 'format', label: f => f.format === 'shorts' ? 'không phải kênh Shorts' : 'không phải kênh video dài', pass: (c, f) => f.format === 'any' || (f.format === 'shorts' ? c.shortsShare >= 0.5 : c.shortsShare < 0.5), reset: { format: 'any' } },
    { key: 'monetization', label: () => 'chưa đủ điều kiện kiếm tiền', pass: (c, f) => f.monetization === 'any' || (f.monetization === 'likely' ? c.monetization === 'likely' : c.monetization === 'likely' || c.monetization === 'possible'), reset: { monetization: 'any' } },
    { key: 'facelessOnly', label: () => 'không phải kênh ẩn mặt', pass: (c, f, classified) => !f.facelessOnly || !classified || c.faceless === 'yes', reset: { facelessOnly: false } },
];

export const isClassified = (list: NicheChannel[]) => list.some(c => c.faceless);

export const applyFilters = (list: NicheChannel[], f: NicheFilters): NicheChannel[] => {
    const classified = isClassified(list);
    return list.filter(c => CHECKS.every(k => k.pass(c, f, classified)));
};

/** How many channels each active filter removes (counted independently). */
export const filterBreakdown = (list: NicheChannel[], f: NicheFilters) => {
    const classified = isClassified(list);
    return CHECKS.map(k => ({ key: k.key, label: k.label(f), removed: list.filter(c => !k.pass(c, f, classified)).length, reset: k.reset }))
        .filter(x => x.removed > 0)
        .sort((a, b) => b.removed - a.removed);
};

// ---------- YouTube API ----------

const fetchRecentUploads = async (playlistId: string | undefined, apiKey: string, max = 15): Promise<NicheVideo[]> => {
    if (!playlistId) return [];
    const pl = await apiGet('playlistItems', { part: 'contentDetails', playlistId, maxResults: String(max) }, apiKey).catch(() => ({ items: [] }));
    const ids: string[] = (pl.items || []).map((i: any) => i.contentDetails?.videoId).filter(Boolean);
    if (!ids.length) return [];
    const vids = await apiGet('videos', { part: 'snippet,statistics,contentDetails', id: ids.join(',') }, apiKey);
    return (vids.items || []).map((v: any): NicheVideo => ({
        id: v.id,
        title: v.snippet?.title || '',
        thumbnailUrl: v.snippet?.thumbnails?.medium?.url || bestThumb(v.snippet?.thumbnails),
        publishedAt: v.snippet?.publishedAt || '',
        durationSec: parseDuration(v.contentDetails?.duration || ''),
        views: parseInt(v.statistics?.viewCount || '0', 10),
        likes: parseInt(v.statistics?.likeCount || '0', 10),
        comments: parseInt(v.statistics?.commentCount || '0', 10),
    })).sort((a: NicheVideo, b: NicheVideo) => b.publishedAt.localeCompare(a.publishedAt));
};

/** Loads channel details + recent uploads and computes metrics. */
export const analyseChannels = async (channelIds: string[], apiKey: string, matched: Record<string, string[]> = {}, onProgress?: (msg: string) => void): Promise<NicheChannel[]> => {
    const out: NicheChannel[] = [];
    for (let i = 0; i < channelIds.length; i += 50) {
        const batch = channelIds.slice(i, i + 50);
        const data = await apiGet('channels', { part: 'snippet,statistics,contentDetails,topicDetails', id: batch.join(','), maxResults: '50' }, apiKey);
        const items: any[] = data.items || [];
        let n = 0;
        for (const it of items) {
            n++;
            onProgress?.(`Đang phân tích kênh ${i + n}/${channelIds.length}…`);
            const recentVideos = await fetchRecentUploads(it.contentDetails?.relatedPlaylists?.uploads, apiKey);
            const topics = (it.topicDetails?.topicCategories || []).map(topicName).filter((x: string) => x && x !== 'Society' && x !== 'Lifestyle (sociology)');
            const base = {
                id: it.id,
                title: it.snippet?.title || '',
                handle: it.snippet?.customUrl,
                avatarUrl: it.snippet?.thumbnails?.default?.url || bestThumb(it.snippet?.thumbnails),
                country: it.snippet?.country,
                publishedAt: it.snippet?.publishedAt || new Date().toISOString(),
                subs: parseInt(it.statistics?.subscriberCount || '0', 10),
                hiddenSubs: !!it.statistics?.hiddenSubscriberCount,
                totalViews: parseInt(it.statistics?.viewCount || '0', 10),
                videoCount: parseInt(it.statistics?.videoCount || '0', 10),
                uploadsPlaylistId: it.contentDetails?.relatedPlaylists?.uploads,
                recentVideos,
                nicheTags: Array.from(new Set([...topics.slice(0, 3), ...keywordsFromTitles(recentVideos.map(v => v.title), 3)])).slice(0, 6),
                matchedVideoIds: matched[it.id] || [],
                fetchedAt: new Date().toISOString(),
            };
            out.push(computeChannelMetrics(base));
        }
    }
    return out;
};

const NON_LATIN = /[\u0400-\u04FF\u0590-\u05FF\u0600-\u06FF\u0900-\u0DFF\u0E00-\u0E7F\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/;
const LATIN_LANGS = new Set(['en', 'es', 'pt', 'fr', 'de', 'vi', 'id', 'it', 'nl', 'pl', 'tr']);
/** True when a title is clearly written in another script than the target language (e.g. Hindi when searching English). */
export const wrongScript = (title: string, lang: string) => {
    if (!lang || !LATIN_LANGS.has(lang)) return false;
    const chars = (title.match(NON_LATIN) ? title.match(new RegExp(NON_LATIN.source, 'g'))!.length : 0);
    return chars >= 3;
};

/**
 * 1) search videos (most viewed + most relevant) for every keyword
 * 2) read view counts of all found videos and the age/size of all their channels (cheap)
 * 3) keep channels that match the channel filters and rank them by "standout video vs channel size"
 * 4) analyse only the best ones in depth
 */
export const searchNiche = async (q: NicheQuery, apiKey: string, onProgress?: (msg: string) => void, excludeIds: string[] = []): Promise<NicheChannel[]> => {
    const filters = q.prefilter;
    if (!apiKey) throw new Error('Chưa có YouTube API key. Vào Cài đặt để nhập.');
    const keywords = splitKeywords(q.searchKeywords || q.keywords);
    if (!keywords.length) throw new Error('Nhập ít nhất 1 từ khóa ngách.');
    const publishedAfter = new Date(Date.now() - q.videoPublishedWithinDays * DAY).toISOString();
    const lang = targetLanguage(q.relevanceLanguage, q.regionCode);
    const matched: Record<string, string[]> = {};
    // When the user wants long-form (or Shorts) channels but left "Độ dài video" on any, search that format directly:
    // otherwise Shorts dominate the results and long-form channels never reach the analysis.
    const fmt = filters?.format;
    const durFor = (order: string) => q.videoDuration !== 'any' ? q.videoDuration
        : fmt === 'long' ? (order === 'viewCount' ? 'long' : 'medium')
        : fmt === 'shorts' ? 'short' : 'any';
    const passes: { order: string; pages: number }[] = [{ order: 'viewCount', pages: q.pagesPerKeyword }, { order: 'relevance', pages: 1 }];

    for (const kw of keywords) {
        for (const pass of passes) {
            let pageToken = '';
            for (let page = 0; page < pass.pages; page++) {
                onProgress?.(`Đang tìm video "${kw}" (${pass.order === 'viewCount' ? 'nhiều view nhất' : 'liên quan nhất'}${pass.pages > 1 ? `, trang ${page + 1}` : ''})…`);
                const params: Record<string, string> = { part: 'snippet', type: 'video', q: kw, order: pass.order, maxResults: '50', publishedAfter };
                const dur = durFor(pass.order);
                if (dur !== 'any') params.videoDuration = dur;
                if (q.regionCode) params.regionCode = q.regionCode;
                if (lang) params.relevanceLanguage = lang;
                if (pageToken) params.pageToken = pageToken;
                const res = await apiGet('search', params, apiKey);
                (res.items || []).forEach((it: any) => {
                    const cid = it.snippet?.channelId, vid = it.id?.videoId;
                    if (!cid || !vid || excludeIds.includes(cid)) return;
                    (matched[cid] = matched[cid] || []);
                    if (!matched[cid].includes(vid)) matched[cid].push(vid);
                });
                pageToken = res.nextPageToken;
                if (!pageToken) break;
            }
        }
    }
    const channelIds = Object.keys(matched);
    if (!channelIds.length) return [];

    // views of every matched video (1 unit per 50)
    onProgress?.(`Đang đọc lượt xem của ${Object.values(matched).flat().length} video…`);
    const allVideos = Array.from(new Set(Object.values(matched).flat()));
    const vinfo: Record<string, { views: number; title: string; channelId: string }> = {};
    for (let i = 0; i < allVideos.length; i += 50) {
        const r = await apiGet('videos', { part: 'snippet,statistics', id: allVideos.slice(i, i + 50).join(',') }, apiKey);
        (r.items || []).forEach((v: any) => { vinfo[v.id] = { views: parseInt(v.statistics?.viewCount || '0', 10), title: v.snippet?.title || '', channelId: v.snippet?.channelId }; });
    }
    // channel age & size (1 unit per 50)
    onProgress?.(`Đang xem tuổi và quy mô ${channelIds.length} kênh…`);
    const cinfo: Record<string, { ageDays: number; subs: number; videos: number }> = {};
    for (let i = 0; i < channelIds.length; i += 50) {
        const r = await apiGet('channels', { part: 'snippet,statistics', id: channelIds.slice(i, i + 50).join(','), maxResults: '50' }, apiKey);
        (r.items || []).forEach((c: any) => {
            cinfo[c.id] = { ageDays: Math.max(1, Math.floor((Date.now() - new Date(c.snippet?.publishedAt).getTime()) / DAY)), subs: parseInt(c.statistics?.subscriberCount || '0', 10), videos: parseInt(c.statistics?.videoCount || '0', 10) };
        });
    }

    const pre = channelIds.map(id => {
        const vids = (matched[id] || []).map(v => ({ id: v, ...vinfo[v] })).filter(v => v.title);
        const top = vids.sort((a, b) => b.views - a.views)[0];
        const ci = cinfo[id];
        return { id, top, ci };
    }).filter(x => x.top && x.ci)
        .filter(x => !wrongScript(x.top.title, lang))
        .filter(x => !filters || (
            (!filters.maxChannelAgeDays || x.ci.ageDays <= filters.maxChannelAgeDays) &&
            x.ci.subs >= (filters.minSubs || 0) && (!filters.maxSubs || x.ci.subs <= filters.maxSubs) &&
            (!filters.maxVideos || x.ci.videos <= filters.maxVideos) &&
            x.top.views >= (filters.minBestViews || 0)))
        .map(x => ({ ...x, score: Math.log10(Math.max(10, x.top.views)) * 2 + Math.log10(Math.max(1, x.top.views / Math.max(100, x.ci.subs))) * 3 + (x.ci.ageDays <= 90 ? 2 : x.ci.ageDays <= 365 ? 1 : 0) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, q.maxChannels);
    if (!pre.length) return [];

    const channels = await analyseChannels(pre.map(p => p.id), apiKey, matched, onProgress);
    const topBy = Object.fromEntries(pre.map(p => [p.id, p.top]));
    return channels.map(c => {
        const t = topBy[c.id];
        if (!t) return c;
        const withTop = { ...c, topMatchedViews: t.views, topMatchedTitle: t.title, topMatchedVideoId: t.id, outlierRatio: t.views / Math.max(1, c.subs) };
        return computeChannelMetrics(withTop as any);
    }).sort((a, b) => b.opportunityScore - a.opportunityScore);
};

/** Builds a search for channels similar to the given one (from its niche tags + title keywords). */
export const similarQueryFor = (c: NicheChannel, base: NicheQuery): NicheQuery => {
    const phrases = keywordsFromTitles(c.recentVideos.map(v => v.title), 3);
    const topic = c.nicheTags.find(t => !phrases.includes(t) && /[A-Z]/.test(t[0] || ''));
    const kw1 = phrases.slice(0, 2).join(' ') || c.title;
    const kw2 = [phrases[2] || phrases[0], topic].filter(Boolean).join(' ');
    return { ...base, keywords: Array.from(new Set([kw1, kw2].filter(Boolean))).join(', '), pagesPerKeyword: 1 };
};

// ---------- cache (24 h, per browser) ----------

const CACHE_PREFIX = 'ytbhub-niche:';
const cacheKey = (q: NicheQuery) => CACHE_PREFIX + JSON.stringify(q);

export const readCache = (q: NicheQuery): NicheChannel[] | null => {
    try {
        const raw = localStorage.getItem(cacheKey(q));
        if (!raw) return null;
        const { at, data } = JSON.parse(raw);
        if (Date.now() - at > DAY) return null;
        return data;
    } catch { return null; }
};

export const writeCache = (q: NicheQuery, data: NicheChannel[]) => {
    try {
        // keep at most 15 cached searches
        const keys = Object.keys(localStorage).filter(k => k.startsWith(CACHE_PREFIX));
        if (keys.length > 15) keys.slice(0, keys.length - 15).forEach(k => localStorage.removeItem(k));
        localStorage.setItem(cacheKey(q), JSON.stringify({ at: Date.now(), data }));
    } catch { /* quota exceeded – ignore */ }
};

// ---------- AI: faceless guess ----------

const fetchImage = async (url: string): Promise<{ mime: string; base64: string } | null> => {
    if (!url) return null;
    try {
        const res = await fetch(url, { mode: 'cors' });
        if (!res.ok) return null;
        const blob = await res.blob();
        return { mime: blob.type || 'image/jpeg', base64: await blobToBase64(blob) };
    } catch { return null; }
};

/** Asks the AI whether each channel is "faceless" (no presenter on camera). Returns channelId -> guess. */
export const guessFaceless = async (
    channels: NicheChannel[],
    ai: { apiKeys: ApiKeys; provider: AIProvider; model: string },
    onProgress?: (msg: string) => void,
): Promise<Record<string, FacelessGuess>> => {
    const apiKey = (ai.apiKeys as any)[ai.provider];
    if (!apiKey) throw new Error(`Chưa có API key cho ${ai.provider}.`);
    const result: Record<string, FacelessGuess> = {};
    for (let i = 0; i < channels.length; i += 6) {
        const batch = channels.slice(i, i + 6);
        onProgress?.(`AI đang xem ảnh kênh ${i + 1}–${i + batch.length}/${channels.length}…`);
        const images: ThumbImage[] = [];
        for (const c of batch) {
            const urls = [c.avatarUrl || '', ...[...c.recentVideos].sort((a, b) => b.views - a.views).slice(0, 2).map(v => v.thumbnailUrl)];
            for (const [k, u] of urls.entries()) {
                const img = await fetchImage(u);
                if (img) images.push({ videoId: c.id, label: `Kênh ${c.id} — ${k === 0 ? 'avatar' : 'thumbnail ' + k}`, ...img });
            }
        }
        const prompt = `Bạn phân loại kênh YouTube "ẩn mặt" (faceless: không có người dẫn lộ mặt thật trên video; dùng hình minh họa, footage, AI, chữ, bản đồ…).
Danh sách kênh:
${batch.map(c => `- ${c.id}: "${c.title}" | tiêu đề gần đây: ${c.recentVideos.slice(0, 4).map(v => v.title).join(' / ')}`).join('\n')}
Mỗi ảnh đính kèm có nhãn cho biết thuộc kênh nào. Một khuôn mặt người nổi tiếng/chính trị gia trong thumbnail KHÔNG có nghĩa là kênh có người dẫn.
Chỉ trả về JSON: {"results":[{"id":"<channelId>","faceless":"yes"|"no"|"unknown"}]}`;
        try {
            const text = await callAI(ai.provider, ai.model, apiKey, prompt, images);
            const parsed = parseJsonLoose(text);
            (parsed.results || []).forEach((r: any) => {
                if (r?.id && ['yes', 'no', 'unknown'].includes(r.faceless)) result[r.id] = r.faceless;
            });
        } catch (e) {
            console.error('faceless guess failed', e);
            batch.forEach(c => { if (!result[c.id]) result[c.id] = 'unknown'; });
        }
    }
    return result;
};

// ---------- search history (kept per user, cloud) ----------

export interface NicheSearchRecord {
    id: string;
    at: string;
    query: NicheQuery;
    similarOf?: { id: string; title: string } | null;
    resultCount: number;
    topChannels: string[];          // titles, for the list
    results?: NicheChannel[];       // trimmed copy (stored separately in niche_search_results)
    expired?: boolean;              // > 30 days: YouTube data removed, query kept
}

export interface NicheSearchResults { id: string; results: NicheChannel[] }

export const HISTORY_MAX = 60;

/** Keeps history documents small (Firestore 1 MB limit). */
export const trimForHistory = (list: NicheChannel[]): NicheChannel[] => list.slice(0, 80).map(c => ({
    ...c,
    recentVideos: c.recentVideos.slice(0, 10).map(v => ({ ...v, title: v.title.slice(0, 160), thumbnailUrl: v.thumbnailUrl.includes(`/vi/${v.id}/`) ? '' : v.thumbnailUrl })),
    matchedVideoIds: c.matchedVideoIds.slice(0, 5),
}));

export interface ChannelAssessment { verdict: 'good' | 'ok' | 'hard'; headline: string; points: string[]; breakouts: NicheVideo[] }

/** Plain-language read of one channel the user wants to follow (no AI, no quota). */
export const assessChannel = (c: NicheChannel): ChannelAssessment => {
    const vids = c.recentVideos.filter(v => Date.now() - new Date(v.publishedAt).getTime() > 7 * DAY);
    const med = c.medianViews || 1;
    const breakouts = vids.filter(v => v.views >= Math.max(3 * med, 10000)).sort((a, b) => b.views - a.views);
    const n = (x: number) => x.toLocaleString('vi-VN');
    const points: string[] = [];
    let plus = 0, minus = 0;
    const years = c.ageDays / 365;
    if (c.ageDays <= 180) { points.push(`Kênh mới ${c.ageDays} ngày tuổi.`); plus++; }
    else points.push(`Kênh ${years >= 1 ? `${years.toFixed(1)} năm` : `${Math.round(c.ageDays / 30)} tháng`} tuổi, ${n(c.videoCount)} video.`);
    if (c.bestViews >= 100000 && c.ageDays <= 365) { points.push(`Kênh còn trẻ mà đã có video ${n(c.bestViews)} view: ngách đang có nhu cầu, kênh mới vẫn có cửa.`); plus += 2; }
    if (breakouts.length) { points.push(`${breakouts.length}/${vids.length} video gần đây bùng nổ (≥ 3 lần mức thường), mạnh nhất ${n(breakouts[0].views)} view.`); plus++; }
    else points.push('Gần đây chưa có video nào bùng nổ: lượt xem khá đều, khó tìm "công thức" nổi bật.');
    if (c.viewsPerSub >= 1) { points.push(`View/sub ${c.viewsPerSub.toFixed(1)}: video được YouTube đề xuất rộng ra ngoài người đăng ký.`); plus++; }
    else if (c.viewsPerSub < 0.1) { points.push(`View/sub chỉ ${c.viewsPerSub.toFixed(2)}: lượt xem đang phụ thuộc người đăng ký cũ.`); minus++; }
    if (c.medianViews < 1000) { points.push(`View trung vị chỉ ${n(c.medianViews)}: nhu cầu ngách còn yếu.`); minus++; }
    else points.push(`View trung vị ${n(c.medianViews)} mỗi video.`);
    if (c.subs >= 1000000 && years >= 3) { points.push('Kênh lớn, lâu năm: nên học công thức và chọn góc kể riêng, đừng đối đầu trực diện cùng chủ đề.'); minus++; }
    if (c.uploadsPerWeek) points.push(`Đăng khoảng ${c.uploadsPerWeek.toFixed(1)} video/tuần, trung bình ${Math.round(c.avgDurationSec / 60)} phút/video${c.shortsShare >= 0.5 ? ' (chủ yếu Shorts)' : ''}.`);
    if (c.monetization === 'likely') points.push('Nhiều khả năng đã bật kiếm tiền.');
    const verdict = plus - minus >= 2 || c.opportunityScore >= 65 ? 'good' : plus - minus <= -1 || c.opportunityScore < 35 ? 'hard' : 'ok';
    const headline = verdict === 'good' ? 'Ngách đáng làm theo: kênh mới có cơ hội.' : verdict === 'ok' ? 'Làm theo được, nhưng cần góc kể và chất lượng nổi bật hơn.' : 'Khó vào: nhu cầu yếu hoặc đối thủ đã quá mạnh.';
    return { verdict, headline, points, breakouts: breakouts.slice(0, 3) };
};

export const makeHistoryRecord = (q: NicheQuery, results: NicheChannel[], similarOf?: NicheChannel | null): NicheSearchRecord => ({
    id: `s-${Date.now()}`,
    at: new Date().toISOString(),
    query: q,
    similarOf: similarOf ? { id: similarOf.id, title: similarOf.title } : undefined,
    resultCount: results.length,
    topChannels: results.slice(0, 5).map(r => r.title),
    results: trimForHistory(results),
});

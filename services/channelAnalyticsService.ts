import { ChannelStats, ChannelStatsSnapshot, ChannelVideo, YtChannelProfile } from '../types';

// Live channel data from the YouTube Data API v3 (public data, API key only).
// Quota per channel refresh: ~1 (resolve, first time only) + 1 (channel) + 1 (playlist) + 1 (videos) = 3-4 units.

const API = 'https://www.googleapis.com/youtube/v3';

export interface ChannelRefreshResult {
    profile: YtChannelProfile;
    stats: ChannelStats;
    videos: ChannelVideo[];
    fetchedAt: string;
}

export const apiGet = async (path: string, params: Record<string, string>, apiKey: string) => {
    const qs = new URLSearchParams({ ...params, key: apiKey }).toString();
    const res = await fetch(`${API}/${path}?${qs}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        const reason = data?.error?.errors?.[0]?.reason;
        const msg: string = data?.error?.message || '';
        const detailReason: string = data?.error?.details?.find((d: any) => d?.reason)?.reason || '';
        if (reason === 'quotaExceeded') throw new Error('Đã hết hạn mức YouTube API hôm nay (quota). Thử lại sau 14h chiều giờ VN.');
        if (reason === 'accessNotConfigured' || /has not been used|is disabled/i.test(msg)) {
            throw new Error('YouTube Data API v3 chưa được bật trong project Google Cloud của key này. Vào Google Cloud → APIs & Services → Library → bật "YouTube Data API v3".');
        }
        if (detailReason === 'API_KEY_SERVICE_BLOCKED' || /permission denied|blocked/i.test(msg)) {
            throw new Error('API key chưa được phép dùng YouTube Data API v3. Vào Google Cloud → Credentials → sửa key → API restrictions: chọn "YouTube Data API v3" → Save.');
        }
        if (reason === 'keyInvalid' || /API key not valid/i.test(msg)) {
            throw new Error('YouTube API key không đúng. Kiểm tra lại key trong Cài đặt.');
        }
        if (res.status === 400 || res.status === 403) throw new Error(data?.error?.message || 'YouTube API key không hợp lệ hoặc bị giới hạn.');
        throw new Error(data?.error?.message || `YouTube API lỗi ${res.status}`);
    }
    return data;
};

type Identifier =
    | { type: 'id'; value: string }
    | { type: 'handle'; value: string }
    | { type: 'username'; value: string }
    | { type: 'custom'; value: string };

export const parseChannelUrl = (raw: string): Identifier | null => {
    if (!raw) return null;
    const url = raw.trim();
    let m = url.match(/(UC[a-zA-Z0-9_-]{22})/);
    if (m) return { type: 'id', value: m[1] };
    m = url.match(/@([^/?#\s]+)/);
    if (m) return { type: 'handle', value: decodeURIComponent(m[1]) };
    m = url.match(/youtube\.com\/user\/([^/?#\s]+)/i);
    if (m) return { type: 'username', value: decodeURIComponent(m[1]) };
    m = url.match(/youtube\.com\/c\/([^/?#\s]+)/i);
    if (m) return { type: 'custom', value: decodeURIComponent(m[1]) };
    return null;
};

export const parseDuration = (iso: string): number => {
    const m = iso?.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    if (!m) return 0;
    const [, d, h, mi, s] = m.map(x => parseInt(x || '0', 10));
    return d * 86400 + h * 3600 + mi * 60 + s;
};

export const bestThumb = (t: any): string =>
    t?.maxres?.url || t?.high?.url || t?.medium?.url || t?.default?.url || '';

const channelPart = 'snippet,statistics,contentDetails,brandingSettings';

const fetchChannelItem = async (id: Identifier, apiKey: string): Promise<any> => {
    let data: any;
    if (id.type === 'id') data = await apiGet('channels', { part: channelPart, id: id.value }, apiKey);
    else if (id.type === 'handle') data = await apiGet('channels', { part: channelPart, forHandle: `@${id.value}` }, apiKey);
    else if (id.type === 'username') data = await apiGet('channels', { part: channelPart, forUsername: id.value }, apiKey);

    if (data?.items?.length) return data.items[0];

    // Last resort for legacy /c/ URLs (costs 100 units, only used once — the ID is cached afterwards).
    if (id.type === 'custom' || id.type === 'username') {
        const search = await apiGet('search', { part: 'id', q: id.value, type: 'channel', maxResults: '1' }, apiKey);
        const cid = search?.items?.[0]?.id?.channelId;
        if (cid) {
            const byId = await apiGet('channels', { part: channelPart, id: cid }, apiKey);
            if (byId?.items?.length) return byId.items[0];
        }
    }
    throw new Error('Không tìm thấy kênh từ link đã nhập. Kiểm tra lại link kênh trong Cài đặt.');
};

const fetchRecentVideos = async (uploadsPlaylistId: string, apiKey: string, max = 50): Promise<ChannelVideo[]> => {
    if (!uploadsPlaylistId) return [];
    const pl = await apiGet('playlistItems', { part: 'contentDetails', playlistId: uploadsPlaylistId, maxResults: String(Math.min(max, 50)) }, apiKey)
        .catch(() => ({ items: [] }));
    const ids: string[] = (pl.items || []).map((it: any) => it.contentDetails?.videoId).filter(Boolean);
    if (!ids.length) return [];
    const vids = await apiGet('videos', { part: 'snippet,statistics,contentDetails', id: ids.join(',') }, apiKey);
    return (vids.items || [])
        .map((v: any): ChannelVideo => ({
            id: v.id,
            title: v.snippet?.title || '',
            thumbnailUrl: bestThumb(v.snippet?.thumbnails),
            publishedAt: v.snippet?.publishedAt || '',
            durationSec: parseDuration(v.contentDetails?.duration || ''),
            views: parseInt(v.statistics?.viewCount || '0', 10),
            likes: parseInt(v.statistics?.likeCount || '0', 10),
            comments: parseInt(v.statistics?.commentCount || '0', 10),
        }))
        .sort((a: ChannelVideo, b: ChannelVideo) => b.publishedAt.localeCompare(a.publishedAt));
};

/** Fetches fresh profile + stats + latest videos for a channel. */
export const refreshChannelData = async (
    channelUrl: string | undefined,
    cachedProfile: YtChannelProfile | undefined,
    apiKey: string,
): Promise<ChannelRefreshResult> => {
    if (!apiKey) throw new Error('Chưa có YouTube API key. Vào Cài đặt để nhập.');
    if (!channelUrl) throw new Error('Kênh chưa có link YouTube. Vào Cài đặt → kênh để thêm link.');

    // Reuse the resolved channel ID if the URL hasn't changed.
    const id: Identifier | null =
        cachedProfile?.youtubeChannelId && cachedProfile.sourceUrl === channelUrl
            ? { type: 'id', value: cachedProfile.youtubeChannelId }
            : parseChannelUrl(channelUrl);
    if (!id) throw new Error('Link kênh không đúng định dạng (cần dạng youtube.com/@ten-kenh hoặc /channel/UC...).');

    const item = await fetchChannelItem(id, apiKey);
    const sn = item.snippet || {};
    const st = item.statistics || {};
    const banner = item.brandingSettings?.image?.bannerExternalUrl;

    const profile: YtChannelProfile = {
        youtubeChannelId: item.id,
        title: sn.title || '',
        handle: sn.customUrl || undefined,
        avatarUrl: bestThumb(sn.thumbnails) || undefined,
        bannerUrl: banner ? `${banner}=w1707-fcrop64=1,00005a57ffffa5a8-k-c0xffffffff-no-nd-rj` : undefined,
        country: sn.country || undefined,
        publishedAt: sn.publishedAt || undefined,
        uploadsPlaylistId: item.contentDetails?.relatedPlaylists?.uploads || undefined,
        hiddenSubscriberCount: !!st.hiddenSubscriberCount,
        sourceUrl: channelUrl,
    };
    const stats: ChannelStats = {
        subscriberCount: parseInt(st.subscriberCount || '0', 10),
        viewCount: parseInt(st.viewCount || '0', 10),
        videoCount: parseInt(st.videoCount || '0', 10),
    };
    const videos = await fetchRecentVideos(profile.uploadsPlaylistId || '', apiKey);
    return { profile, stats, videos, fetchedAt: new Date().toISOString() };
};

export const localDateKey = (d = new Date()): string => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
};

/** Adds/replaces today's snapshot, keeping at most `keep` days. */
export const mergeSnapshot = (history: ChannelStatsSnapshot[] | undefined, stats: ChannelStats, keep = 30): ChannelStatsSnapshot[] => {
    // YouTube API policy: statistics are kept for at most 30 days
    const today = localDateKey();
    const cutoff = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const rest = (history || []).filter(h => h.date !== today && h.date >= cutoff);
    return [...rest, { date: today, ...stats }]
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-keep);
};

/** Removes undefined values so Firestore accepts the object. */
export const stripUndefined = <T,>(obj: T): T => JSON.parse(JSON.stringify(obj));

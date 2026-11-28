import { Channel, ChannelStatsSnapshot, ChannelVideo } from '../types';

// Rule-based channel evaluation using public YouTube data only.

export type HealthLevel = 'good' | 'warn' | 'bad' | 'unknown';
type Lang = 'vi' | 'en';

export interface ChannelMetrics {
    daysSinceLastUpload: number | null;
    uploads28d: number;
    views28dNewVideos: number; // total views of videos published in the last 28 days
    shorts28d: number;
    recentMedianViews: number | null; // last 10 matured videos
    baselineMedianViews: number | null; // the 40 videos before them
    performanceRatio: number | null; // recent / baseline
    engagementRate: number | null; // (likes+comments)/views, last 10 matured
    subsDelta7d: number | null;
    subsDelta28d: number | null;
    viewsDelta7d: number | null;
    viewsDelta28d: number | null;
    historyDays: number;
    bestWeekday: number | null; // 0=Sunday
    avgTitleLength: number | null;
}

export interface ChannelHealth {
    score: number | null; // 0-100
    level: HealthLevel;
    metrics: ChannelMetrics;
    strengths: string[];
    improvements: string[];
    warnings: string[];
}

const DAY = 86400000;
const MATURE_DAYS = 3;

export const isShort = (v: ChannelVideo) => v.durationSec > 0 && v.durationSec <= 180;

const median = (arr: number[]): number | null => {
    if (!arr.length) return null;
    const s = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

const snapshotAtLeast = (history: ChannelStatsSnapshot[], daysAgo: number): ChannelStatsSnapshot | null => {
    if (!history.length) return null;
    const target = Date.now() - daysAgo * DAY;
    // newest snapshot that is at least `daysAgo` old
    for (let i = history.length - 1; i >= 0; i--) {
        if (new Date(history[i].date + 'T00:00:00').getTime() <= target) return history[i];
    }
    return null;
};

const WEEKDAYS: Record<Lang, string[]> = {
    vi: ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'],
    en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
};
export const weekdayName = (d: number, lang: Lang) => WEEKDAYS[lang][d];

const fmt = (n: number, lang: Lang) => Math.round(n).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US');

export const computeMetrics = (channel: Channel): ChannelMetrics => {
    const videos = channel.recentVideos || [];
    const history = channel.statsHistory || [];
    const now = Date.now();
    const age = (v: ChannelVideo) => (now - new Date(v.publishedAt).getTime()) / DAY;

    const last = videos[0];
    const in28 = videos.filter(v => age(v) <= 28);
    const matured = videos.filter(v => age(v) >= MATURE_DAYS);
    const recent = matured.slice(0, 10);
    const baseline = matured.slice(10, 50);

    const recentMedian = median(recent.map(v => v.views));
    const baselineMedian = baseline.length >= 5 ? median(baseline.map(v => v.views)) : null;
    const views = recent.reduce((s, v) => s + v.views, 0);
    const eng = recent.reduce((s, v) => s + v.likes + v.comments, 0);

    // Best weekday by median views (needs enough samples)
    let bestWeekday: number | null = null;
    if (matured.length >= 8) {
        const byDay: Record<number, number[]> = {};
        matured.forEach(v => {
            const d = new Date(v.publishedAt).getDay();
            (byDay[d] = byDay[d] || []).push(v.views);
        });
        let best = -1;
        Object.entries(byDay).forEach(([d, arr]) => {
            if (arr.length < 2) return;
            const m = median(arr) || 0;
            if (m > best) { best = m; bestWeekday = Number(d); }
        });
    }

    const cur = channel.stats;
    const s7 = snapshotAtLeast(history, 7);
    const s28 = snapshotAtLeast(history, 28);

    return {
        daysSinceLastUpload: last ? Math.floor(age(last)) : null,
        uploads28d: in28.length,
        views28dNewVideos: in28.reduce((s, v) => s + v.views, 0),
        shorts28d: in28.filter(isShort).length,
        recentMedianViews: recentMedian,
        baselineMedianViews: baselineMedian,
        performanceRatio: recentMedian !== null && baselineMedian ? recentMedian / baselineMedian : null,
        engagementRate: views > 0 ? eng / views : null,
        subsDelta7d: cur && s7 ? cur.subscriberCount - s7.subscriberCount : null,
        subsDelta28d: cur && s28 ? cur.subscriberCount - s28.subscriberCount : null,
        viewsDelta7d: cur && s7 ? cur.viewCount - s7.viewCount : null,
        viewsDelta28d: cur && s28 ? cur.viewCount - s28.viewCount : null,
        historyDays: history.length,
        bestWeekday,
        avgTitleLength: recent.length ? recent.reduce((s, v) => s + v.title.length, 0) / recent.length : null,
    };
};

export const evaluateChannel = (channel: Channel, lang: Lang = 'vi'): ChannelHealth => {
    const tr = (vi: string, en: string) => (lang === 'vi' ? vi : en);
    const m = computeMetrics(channel);
    const strengths: string[] = [];
    const improvements: string[] = [];
    const warnings: string[] = [];

    if (!channel.stats || !channel.recentVideos) {
        return { score: null, level: 'unknown', metrics: m, strengths, improvements, warnings };
    }

    // --- Upload consistency (30) ---
    let sUpload = 0;
    const d = m.daysSinceLastUpload;
    if (d === null) {
        sUpload = 0;
        warnings.push(tr('Kênh chưa có video công khai nào.', 'The channel has no public videos yet.'));
    } else if (d <= 7) sUpload = 30;
    else if (d <= 14) sUpload = 20;
    else if (d <= 30) sUpload = 10;
    if (d !== null && d > 14) {
        warnings.push(tr(
            `Đã ${d} ngày chưa đăng video mới — thuật toán sẽ giảm đề xuất nếu kênh im lặng lâu.`,
            `${d} days since the last upload — long gaps reduce recommendations.`));
    }
    if (m.uploads28d >= 8) strengths.push(tr(`Đăng đều: ${m.uploads28d} video trong 28 ngày qua.`, `Consistent: ${m.uploads28d} uploads in the last 28 days.`));
    else if (d !== null && d <= 30 && m.uploads28d <= 2) {
        improvements.push(tr(
            `Chỉ ${m.uploads28d} video trong 28 ngày. Đặt lịch cố định (ví dụ 2 video/tuần) để giữ nhịp.`,
            `Only ${m.uploads28d} uploads in 28 days. Set a fixed schedule (e.g. 2/week).`));
    }

    // --- Recent performance vs baseline (30) ---
    let sPerf = 15;
    const r = m.performanceRatio;
    if (r !== null) {
        sPerf = r >= 1.2 ? 30 : r >= 0.9 ? 22 : r >= 0.6 ? 12 : 4;
        if (r >= 1.2) strengths.push(tr(
            `10 video gần nhất đạt view trung vị cao hơn ${Math.round((r - 1) * 100)}% so với trước — hướng nội dung hiện tại đang đúng.`,
            `Last 10 videos' median views are ${Math.round((r - 1) * 100)}% above the previous baseline.`));
        if (r < 0.7) improvements.push(tr(
            `View trung vị 10 video gần nhất (${fmt(m.recentMedianViews || 0, lang)}) giảm ${Math.round((1 - r) * 100)}% so với trước (${fmt(m.baselineMedianViews || 0, lang)}). Xem lại tiêu đề, thumbnail và độ hấp dẫn của chủ đề.`,
            `Recent median views (${fmt(m.recentMedianViews || 0, lang)}) are down ${Math.round((1 - r) * 100)}% vs. before (${fmt(m.baselineMedianViews || 0, lang)}). Review titles, thumbnails and topics.`));
    }

    // Last 3 matured videos all below baseline median
    const matured = (channel.recentVideos || []).filter(v => (Date.now() - new Date(v.publishedAt).getTime()) / DAY >= MATURE_DAYS);
    if (m.baselineMedianViews && matured.length >= 3 && matured.slice(0, 3).every(v => v.views < (m.baselineMedianViews as number))) {
        warnings.push(tr('3 video gần nhất đều dưới mức view trung bình của kênh.', 'The last 3 videos are all below the channel\'s usual views.'));
    }

    // Breakout video in last 28 days
    const ref = m.baselineMedianViews || m.recentMedianViews;
    if (ref) {
        const breakout = (channel.recentVideos || [])
            .filter(v => (Date.now() - new Date(v.publishedAt).getTime()) / DAY <= 28 && v.views >= ref * 2)
            .sort((a, b) => b.views - a.views)[0];
        if (breakout) strengths.push(tr(
            `Video nổi bật: "${breakout.title}" (${fmt(breakout.views, lang)} view, gấp ${(breakout.views / ref).toFixed(1)} lần mức thường) — nên làm tiếp chủ đề/format này.`,
            `Breakout: "${breakout.title}" (${fmt(breakout.views, lang)} views, ${(breakout.views / ref).toFixed(1)}× usual) — make more like it.`));
    }

    // --- Engagement (20) ---
    let sEng = 10;
    const e = m.engagementRate;
    if (e !== null) {
        sEng = e >= 0.05 ? 20 : e >= 0.03 ? 15 : e >= 0.015 ? 9 : 4;
        const pct = (e * 100).toFixed(1);
        if (e >= 0.05) strengths.push(tr(`Tương tác tốt: ${pct}% (like + bình luận / view).`, `Strong engagement: ${pct}% (likes + comments / views).`));
        else if (e < 0.015) improvements.push(tr(
            `Tương tác thấp (${pct}%). Thêm lời kêu gọi like/bình luận, đặt câu hỏi cuối video và ghim bình luận.`,
            `Low engagement (${pct}%). Add calls to action, ask a question and pin a comment.`));
    }

    // --- Growth from daily history (20) ---
    let sGrowth = 10;
    if (m.subsDelta7d !== null && channel.stats.subscriberCount > 0) {
        const g = m.subsDelta7d / channel.stats.subscriberCount;
        sGrowth = g >= 0.01 ? 20 : m.subsDelta7d > 0 ? 14 : m.subsDelta7d === 0 ? 8 : 2;
        if (m.subsDelta7d < 0) warnings.push(tr(`Mất ${fmt(-m.subsDelta7d, lang)} sub trong 7 ngày qua.`, `Lost ${fmt(-m.subsDelta7d, lang)} subscribers in the last 7 days.`));
        if (g >= 0.01) strengths.push(tr(`Tăng ${fmt(m.subsDelta7d, lang)} sub trong 7 ngày.`, `+${fmt(m.subsDelta7d, lang)} subscribers in 7 days.`));
    }

    // --- Extra tips ---
    if (m.avgTitleLength !== null && m.avgTitleLength > 75) improvements.push(tr(
        `Tiêu đề trung bình ${Math.round(m.avgTitleLength)} ký tự — dễ bị cắt trên điện thoại. Đưa từ khóa chính lên đầu, gọn dưới ~60 ký tự.`,
        `Titles average ${Math.round(m.avgTitleLength)} characters and get truncated on mobile. Keep under ~60.`));
    if (m.bestWeekday !== null) improvements.push(tr(
        `Video đăng vào ${weekdayName(m.bestWeekday, lang)} thường có view cao nhất — ưu tiên lịch đăng ngày này.`,
        `Videos published on ${weekdayName(m.bestWeekday, lang)} perform best — prioritise that day.`));
    if (channel.ytProfile?.hiddenSubscriberCount) warnings.push(tr('Kênh đang ẩn số người đăng ký nên không theo dõi được tăng trưởng sub.', 'Subscriber count is hidden, so growth can\'t be tracked.'));
    if (m.historyDays < 8) warnings.push(tr(
        `Mới có ${m.historyDays} ngày dữ liệu lịch sử. Cập nhật mỗi ngày để có biểu đồ tăng trưởng chính xác.`,
        `Only ${m.historyDays} day(s) of history so far. Refresh daily for accurate growth charts.`));

    const score = Math.max(0, Math.min(100, Math.round(sUpload + sPerf + sEng + sGrowth)));
    const level: HealthLevel = score >= 70 ? 'good' : score >= 45 ? 'warn' : 'bad';
    return { score, level, metrics: m, strengths, improvements, warnings };
};

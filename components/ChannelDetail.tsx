import React, { useMemo, useState } from 'react';
import { ArrowLeft, RefreshCw, ExternalLink, Users, Eye, Video, TrendingUp, CheckCircle2, Wrench, AlertTriangle, ArrowUpDown, Settings } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { Channel, ChannelVideo } from '../types';
import { ChannelHealth, isShort, weekdayName } from '../services/channelHealth';
import { useTranslation } from '../hooks/useTranslation';
import { ExpertReviewPanel } from './ExpertReviewPanel';
import { ChannelAvatar, HealthBadge, formatCompact, formatDelta, formatDuration, formatFull, levelStyles, timeAgo, useTr } from './channelDashboardUtils';

interface ChannelDetailProps {
    channel: Channel;
    health: ChannelHealth;
    isRefreshing: boolean;
    error?: string;
    onRefresh: () => void;
    onBack: () => void;
    onOpenSettings: () => void;
    isReviewing: boolean;
    reviewError?: string;
    canReview: boolean;
    isReviewAllowed: boolean;
    historyTick: number;
    onRunReview: () => void;
}

type Tab = 'overview' | 'videos' | 'schedule' | 'evaluation';
type VideoSort = 'publishedAt' | 'views' | 'likes' | 'comments' | 'engagement' | 'viewsPerDay';

const DAY = 86400000;
const tooltipStyle = { backgroundColor: '#1F2937', border: 'none', borderRadius: '0.5rem', color: '#F9FAFB' };

const median = (arr: number[]) => {
    if (!arr.length) return 0;
    const s = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

export const ChannelDetail: React.FC<ChannelDetailProps> = ({ channel, health, isRefreshing, error, onRefresh, onBack, onOpenSettings, isReviewing, reviewError, canReview, isReviewAllowed, historyTick, onRunReview }) => {
    const { language } = useTranslation();
    const tr = useTr(language);
    const [tab, setTab] = useState<Tab>('overview');
    const [vSort, setVSort] = useState<{ key: VideoSort; desc: boolean }>({ key: 'publishedAt', desc: true });
    const [typeFilter, setTypeFilter] = useState<'all' | 'long' | 'short'>('all');

    const p = channel.ytProfile;
    const m = health.metrics;
    const videos = channel.recentVideos || [];
    const ytUrl = p?.youtubeChannelId ? `https://www.youtube.com/channel/${p.youtubeChannelId}` : channel.channelUrl;
    const locale = language === 'vi' ? 'vi-VN' : 'en-US';

    const videoRows = useMemo(() => {
        const med = median(videos.map(v => v.views));
        const rows = videos
            .filter(v => typeFilter === 'all' || (typeFilter === 'short' ? isShort(v) : !isShort(v)))
            .map(v => {
                const ageDays = Math.max(1, (Date.now() - new Date(v.publishedAt).getTime()) / DAY);
                return {
                    ...v,
                    engagement: v.views ? (v.likes + v.comments) / v.views : 0,
                    viewsPerDay: v.views / ageDays,
                    tag: med && ageDays >= 3 ? (v.views >= med * 2 ? 'top' : v.views < med * 0.5 ? 'low' : null) : null,
                };
            });
        const dir = vSort.desc ? -1 : 1;
        return rows.sort((a, b) => {
            const av = vSort.key === 'publishedAt' ? new Date(a.publishedAt).getTime() : (a as any)[vSort.key];
            const bv = vSort.key === 'publishedAt' ? new Date(b.publishedAt).getTime() : (b as any)[vSort.key];
            return (av - bv) * dir;
        });
    }, [videos, vSort, typeFilter]);

    const historyData = useMemo(() => (channel.statsHistory || []).map(h => ({
        date: h.date.slice(5).split('-').reverse().join('/'),
        subs: h.subscriberCount,
        views: h.viewCount,
    })), [channel.statsHistory]);

    const recentBars = useMemo(() => [...videos].slice(0, 20).reverse().map(v => ({
        name: new Date(v.publishedAt).toLocaleDateString(locale, { day: '2-digit', month: '2-digit' }),
        views: v.views,
        title: v.title,
    })), [videos, locale]);

    const weeklyUploads = useMemo(() => {
        const weeks: { label: string; count: number; views: number }[] = [];
        const now = new Date();
        const startOfWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
        for (let i = 11; i >= 0; i--) {
            const start = new Date(startOfWeek.getTime() - i * 7 * DAY);
            const end = new Date(start.getTime() + 7 * DAY);
            const inWeek = videos.filter(v => { const t = new Date(v.publishedAt).getTime(); return t >= start.getTime() && t < end.getTime(); });
            weeks.push({ label: start.toLocaleDateString(locale, { day: '2-digit', month: '2-digit' }), count: inWeek.length, views: inWeek.reduce((s, v) => s + v.views, 0) });
        }
        return weeks;
    }, [videos, locale]);

    const weekdayStats = useMemo(() => {
        const rows = [1, 2, 3, 4, 5, 6, 0].map(d => {
            const vs = videos.filter(v => new Date(v.publishedAt).getDay() === d && (Date.now() - new Date(v.publishedAt).getTime()) / DAY >= 3);
            return { day: d, count: vs.length, median: median(vs.map(v => v.views)) };
        });
        const max = Math.max(1, ...rows.map(r => r.median));
        return rows.map(r => ({ ...r, pct: r.median / max }));
    }, [videos]);

    const sortBtn = (key: VideoSort, label: string) => (
        <button className="inline-flex items-center gap-1 hover:text-primary" onClick={() => setVSort(s => ({ key, desc: s.key === key ? !s.desc : true }))}>
            {label}<ArrowUpDown size={12} className={vSort.key === key ? 'text-primary' : 'opacity-40'} />
        </button>
    );

    const kpis = [
        { icon: <Users size={16} />, label: tr('Người đăng ký', 'Subscribers'), value: p?.hiddenSubscriberCount ? tr('Ẩn', 'Hidden') : formatFull(channel.stats?.subscriberCount, language) },
        { icon: <Eye size={16} />, label: tr('Tổng lượt xem', 'Total views'), value: formatFull(channel.stats?.viewCount, language) },
        { icon: <Video size={16} />, label: tr('Số video', 'Videos'), value: formatFull(channel.stats?.videoCount, language) },
        { icon: <TrendingUp size={16} />, label: tr('Sub 7 / 28 ngày', 'Subs 7 / 28 days'), value: `${formatDelta(m.subsDelta7d, language)} / ${formatDelta(m.subsDelta28d, language)}` },
        { icon: <TrendingUp size={16} />, label: tr('View kênh 7 / 28 ngày', 'Channel views 7 / 28 days'), value: `${formatDelta(m.viewsDelta7d, language)} / ${formatDelta(m.viewsDelta28d, language)}` },
        { icon: <Video size={16} />, label: tr('Video mới 28 ngày', 'New videos, 28 days'), value: `${m.uploads28d}${m.shorts28d ? tr(` (${m.shorts28d} Short)`, ` (${m.shorts28d} Shorts)`) : ''}` },
        { icon: <Eye size={16} />, label: tr('View của video mới 28 ngày', 'Views on new videos (28d)'), value: formatFull(m.views28dNewVideos, language) },
        { icon: <Eye size={16} />, label: tr('View trung vị 10 video gần nhất', 'Median views, last 10'), value: formatFull(m.recentMedianViews, language) },
    ];

    const tabs: { id: Tab; label: string }[] = [
        { id: 'overview', label: tr('Tổng quan', 'Overview') },
        { id: 'videos', label: tr(`Video (${videos.length})`, `Videos (${videos.length})`) },
        { id: 'schedule', label: tr('Lịch đăng', 'Upload schedule') },
        { id: 'evaluation', label: tr('Đánh giá', 'Evaluation') + (channel.expertReview ? ' ✨' : '') },
    ];

    return (
        <div className="max-w-7xl mx-auto space-y-4">
            <button onClick={onBack} className="flex items-center gap-2 text-sm font-semibold text-gray-500 hover:text-primary">
                <ArrowLeft size={18} /> {tr('Tất cả kênh', 'All channels')}
            </button>

            {/* Channel header, YouTube-style */}
            <div className="rounded-xl overflow-hidden bg-light-card dark:bg-dark-card shadow-sm">
                <div className="h-32 md:h-44 bg-gradient-to-r from-gray-300 to-gray-200 dark:from-gray-700 dark:to-gray-800 bg-cover bg-center"
                     style={p?.bannerUrl ? { backgroundImage: `url(${p.bannerUrl})` } : undefined} />
                <div className="p-4 md:p-6 flex flex-col md:flex-row md:items-center gap-4">
                    <ChannelAvatar url={p?.avatarUrl} name={channel.name} size={96} />
                    <div className="flex-1 min-w-0">
                        <h2 className="text-2xl md:text-3xl font-bold truncate">{p?.title || channel.name}</h2>
                        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                            {[p?.handle, p?.hiddenSubscriberCount ? null : `${formatCompact(channel.stats?.subscriberCount, language)} ${tr('người đăng ký', 'subscribers')}`, `${formatCompact(channel.stats?.videoCount, language)} video`]
                                .filter(Boolean).join(' • ')}
                        </p>
                        <p className="text-xs text-gray-400 mt-1">
                            {p?.country ? `${tr('Quốc gia', 'Country')}: ${p.country} • ` : ''}
                            {p?.publishedAt ? `${tr('Tạo ngày', 'Created')} ${new Date(p.publishedAt).toLocaleDateString(locale)} • ` : ''}
                            {tr('Cập nhật', 'Updated')}: {isRefreshing ? tr('đang cập nhật…', 'updating…') : timeAgo(channel.statsUpdatedAt, language)}
                        </p>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                        <HealthBadge score={health.score} level={health.level} lang={language} large />
                        <button onClick={onRefresh} disabled={isRefreshing}
                                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white font-semibold hover:bg-primary-dark disabled:opacity-60">
                            <RefreshCw size={16} className={isRefreshing ? 'animate-spin' : ''} /> {tr('Cập nhật', 'Refresh')}
                        </button>
                        {ytUrl && (
                            <a href={ytUrl} target="_blank" rel="noopener noreferrer"
                               className="flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 font-semibold hover:bg-gray-100 dark:hover:bg-gray-700">
                                <ExternalLink size={16} /> YouTube
                            </a>
                        )}
                    </div>
                </div>
                {error && (
                    <div className="mx-4 md:mx-6 mb-4 p-3 rounded-lg bg-red-500/10 text-red-600 dark:text-red-300 text-sm flex items-center justify-between gap-3">
                        <span>⚠ {error}</span>
                        <button onClick={onOpenSettings} className="flex items-center gap-1 font-semibold underline whitespace-nowrap"><Settings size={14} /> {tr('Cài đặt', 'Settings')}</button>
                    </div>
                )}
                <div className="px-4 md:px-6 flex gap-1 border-t border-gray-200 dark:border-gray-700 overflow-x-auto">
                    {tabs.map(t => (
                        <button key={t.id} onClick={() => setTab(t.id)}
                                className={`px-4 py-3 text-sm font-semibold border-b-2 whitespace-nowrap ${tab === t.id ? 'border-primary text-primary' : 'border-transparent text-gray-500 hover:text-light-text dark:hover:text-dark-text'}`}>
                            {t.label}
                        </button>
                    ))}
                </div>
            </div>

            {!channel.recentVideos && !isRefreshing && (
                <div className="p-6 rounded-xl bg-light-card dark:bg-dark-card text-center text-gray-500">
                    {tr('Chưa có số liệu cho kênh này. Bấm "Cập nhật" để lấy dữ liệu từ YouTube.', 'No data yet. Click "Refresh" to load from YouTube.')}
                </div>
            )}

            {/* OVERVIEW */}
            {tab === 'overview' && channel.recentVideos && (
                <div className="space-y-4">
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        {kpis.map((k, i) => (
                            <div key={i} className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm">
                                <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">{k.icon}{k.label}</div>
                                <div className="text-lg md:text-xl font-bold mt-1 break-words">{k.value}</div>
                            </div>
                        ))}
                    </div>

                    <div className="grid lg:grid-cols-2 gap-4">
                        <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm">
                            <h3 className="font-semibold mb-2">{tr('Người đăng ký theo ngày', 'Subscribers by day')}</h3>
                            {historyData.length >= 2 ? (
                                <div className="h-64"><ResponsiveContainer width="100%" height="100%">
                                    <LineChart data={historyData}>
                                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(128,128,128,0.2)" />
                                        <XAxis dataKey="date" stroke="rgb(156 163 175)" fontSize={12} />
                                        <YAxis stroke="rgb(156 163 175)" fontSize={12} tickFormatter={v => formatCompact(v, language)} domain={['auto', 'auto']} width={60} />
                                        <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [formatFull(v, language), tr('Sub', 'Subs')]} />
                                        <Line type="monotone" dataKey="subs" stroke="#FF0000" strokeWidth={2} dot={historyData.length < 20} />
                                    </LineChart>
                                </ResponsiveContainer></div>
                            ) : (
                                <p className="text-sm text-gray-500 py-16 text-center">
                                    {tr('App bắt đầu ghi số liệu từ hôm nay. Biểu đồ sẽ hiện từ ngày thứ 2 trở đi (mỗi ngày mở dashboard hoặc bấm Cập nhật).',
                                        'Tracking starts today. The chart appears from day 2 (open the dashboard or refresh daily).')}
                                </p>
                            )}
                        </div>
                        <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm">
                            <h3 className="font-semibold mb-2">{tr('Lượt xem 20 video gần nhất', 'Views of the last 20 videos')}</h3>
                            <div className="h-64"><ResponsiveContainer width="100%" height="100%">
                                <BarChart data={recentBars}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(128,128,128,0.2)" vertical={false} />
                                    <XAxis dataKey="name" stroke="rgb(156 163 175)" fontSize={11} />
                                    <YAxis stroke="rgb(156 163 175)" fontSize={12} tickFormatter={v => formatCompact(v, language)} width={60} />
                                    <Tooltip contentStyle={tooltipStyle} labelFormatter={(_, payload: any) => payload?.[0]?.payload?.title || ''}
                                             formatter={(v: number) => [formatFull(v, language), tr('Lượt xem', 'Views')]} />
                                    <Bar dataKey="views" fill="#FF0000" radius={[4, 4, 0, 0]} />
                                </BarChart>
                            </ResponsiveContainer></div>
                        </div>
                    </div>

                    {historyData.length >= 2 && (
                        <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm">
                            <h3 className="font-semibold mb-2">{tr('Tổng lượt xem kênh theo ngày', 'Total channel views by day')}</h3>
                            <div className="h-56"><ResponsiveContainer width="100%" height="100%">
                                <LineChart data={historyData}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(128,128,128,0.2)" />
                                    <XAxis dataKey="date" stroke="rgb(156 163 175)" fontSize={12} />
                                    <YAxis stroke="rgb(156 163 175)" fontSize={12} tickFormatter={v => formatCompact(v, language)} domain={['auto', 'auto']} width={60} />
                                    <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [formatFull(v, language), tr('Lượt xem', 'Views')]} />
                                    <Line type="monotone" dataKey="views" stroke="#3B82F6" strokeWidth={2} dot={historyData.length < 20} />
                                </LineChart>
                            </ResponsiveContainer></div>
                        </div>
                    )}
                </div>
            )}

            {/* VIDEOS */}
            {tab === 'videos' && channel.recentVideos && (
                <div className="rounded-xl bg-light-card dark:bg-dark-card shadow-sm overflow-hidden">
                    <div className="p-3 flex items-center justify-between gap-2 border-b border-gray-200 dark:border-gray-700">
                        <span className="text-sm text-gray-500">{tr(`${videoRows.length} video gần nhất (tối đa 50)`, `${videoRows.length} latest videos (max 50)`)}</span>
                        <div className="flex gap-1 text-sm">
                            {(['all', 'long', 'short'] as const).map(f => (
                                <button key={f} onClick={() => setTypeFilter(f)}
                                        className={`px-3 py-1 rounded-full ${typeFilter === f ? 'bg-primary text-white' : 'bg-light-bg dark:bg-dark-bg'}`}>
                                    {f === 'all' ? tr('Tất cả', 'All') : f === 'long' ? tr('Video dài', 'Long') : 'Shorts'}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="text-xs uppercase text-gray-500 bg-light-bg dark:bg-dark-bg">
                                <tr>
                                    <th className="text-left px-3 py-2">{tr('Video', 'Video')}</th>
                                    <th className="text-left px-3 py-2 whitespace-nowrap">{sortBtn('publishedAt', tr('Ngày đăng', 'Published'))}</th>
                                    <th className="text-right px-3 py-2">{sortBtn('views', tr('Lượt xem', 'Views'))}</th>
                                    <th className="text-right px-3 py-2 whitespace-nowrap">{sortBtn('viewsPerDay', tr('View/ngày', 'Views/day'))}</th>
                                    <th className="text-right px-3 py-2">{sortBtn('likes', 'Like')}</th>
                                    <th className="text-right px-3 py-2">{sortBtn('comments', tr('Bình luận', 'Comments'))}</th>
                                    <th className="text-right px-3 py-2 whitespace-nowrap">{sortBtn('engagement', tr('Tương tác', 'Engagement'))}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {videoRows.map(v => (
                                    <tr key={v.id} className="border-t border-gray-100 dark:border-gray-700/60 hover:bg-light-bg dark:hover:bg-dark-bg">
                                        <td className="px-3 py-2">
                                            <a href={`https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 min-w-[280px] group">
                                                <div className="relative flex-shrink-0">
                                                    <img src={v.thumbnailUrl} alt="" referrerPolicy="no-referrer" className="w-28 h-16 object-cover rounded-md bg-gray-200 dark:bg-gray-700" />
                                                    <span className="absolute bottom-1 right-1 text-[10px] font-semibold bg-black/80 text-white px-1 rounded">{isShort(v) ? 'Short' : formatDuration(v.durationSec)}</span>
                                                </div>
                                                <div className="min-w-0">
                                                    <div className="font-medium line-clamp-2 group-hover:text-primary">{v.title}</div>
                                                    {v.tag === 'top' && <span className="inline-block mt-1 text-[11px] font-semibold px-1.5 rounded bg-green-500/15 text-green-700 dark:text-green-300">{tr('Nổi bật', 'Top')}</span>}
                                                    {v.tag === 'low' && <span className="inline-block mt-1 text-[11px] font-semibold px-1.5 rounded bg-red-500/15 text-red-600 dark:text-red-300">{tr('Dưới mức', 'Below par')}</span>}
                                                </div>
                                            </a>
                                        </td>
                                        <td className="px-3 py-2 whitespace-nowrap text-gray-500">{new Date(v.publishedAt).toLocaleDateString(locale)}</td>
                                        <td className="px-3 py-2 text-right font-semibold">{formatFull(v.views, language)}</td>
                                        <td className="px-3 py-2 text-right">{formatCompact(v.viewsPerDay, language)}</td>
                                        <td className="px-3 py-2 text-right">{formatFull(v.likes, language)}</td>
                                        <td className="px-3 py-2 text-right">{formatFull(v.comments, language)}</td>
                                        <td className="px-3 py-2 text-right">{(v.engagement * 100).toFixed(1)}%</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* SCHEDULE */}
            {tab === 'schedule' && channel.recentVideos && (
                <div className="grid lg:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm">
                        <h3 className="font-semibold mb-2">{tr('Số video mỗi tuần (12 tuần gần nhất)', 'Uploads per week (last 12 weeks)')}</h3>
                        <div className="h-64"><ResponsiveContainer width="100%" height="100%">
                            <BarChart data={weeklyUploads}>
                                <CartesianGrid strokeDasharray="3 3" stroke="rgba(128,128,128,0.2)" vertical={false} />
                                <XAxis dataKey="label" stroke="rgb(156 163 175)" fontSize={11} />
                                <YAxis allowDecimals={false} stroke="rgb(156 163 175)" fontSize={12} width={30} />
                                <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [v, tr('Video', 'Videos')]} labelFormatter={l => tr(`Tuần từ ${l}`, `Week of ${l}`)} />
                                <Bar dataKey="count" fill="#FF0000" radius={[4, 4, 0, 0]} />
                            </BarChart>
                        </ResponsiveContainer></div>
                        {channel.log?.postingSchedule && (
                            <p className="text-sm text-gray-500 mt-2">{tr('Lịch đăng đã khai báo', 'Declared schedule')}: <b>{channel.log.postingSchedule}</b></p>
                        )}
                    </div>
                    <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm">
                        <h3 className="font-semibold mb-3">{tr('Hiệu quả theo ngày đăng', 'Performance by publish day')}</h3>
                        <div className="space-y-2">
                            {weekdayStats.map(r => (
                                <div key={r.day} className="flex items-center gap-3 text-sm">
                                    <span className="w-20 flex-shrink-0">{weekdayName(r.day, language as 'vi' | 'en')}</span>
                                    <div className="flex-1 h-5 rounded bg-light-bg dark:bg-dark-bg overflow-hidden">
                                        <div className={`h-full ${m.bestWeekday === r.day ? 'bg-green-500' : 'bg-primary/70'}`} style={{ width: `${r.pct * 100}%` }} />
                                    </div>
                                    <span className="w-28 text-right text-gray-500">{r.count ? `${formatCompact(r.median, language)} · ${r.count} video` : '—'}</span>
                                </div>
                            ))}
                        </div>
                        <p className="text-xs text-gray-400 mt-3">{tr('Thanh = lượt xem trung vị của video đăng vào ngày đó (đã đăng ≥ 3 ngày).', 'Bar = median views of videos published that day (≥ 3 days old).')}</p>
                    </div>
                </div>
            )}

            {/* EVALUATION */}
            {tab === 'evaluation' && channel.recentVideos && (
                <div className="space-y-4">
                    <ExpertReviewPanel
                        channel={channel}
                        review={channel.expertReview}
                        isRunning={isReviewing}
                        error={reviewError}
                        canRun={canReview}
                        isAllowed={isReviewAllowed}
                        historyTick={historyTick}
                        onRun={onRunReview}
                        language={language}
                    />
                    <h3 className="text-lg font-bold pt-2">{tr('Chấm điểm tự động theo số liệu', 'Automatic data-based scoring')}</h3>
                    <div className={`p-5 rounded-xl bg-light-card dark:bg-dark-card shadow-sm ring-1 ${levelStyles[health.level].ring} flex flex-col sm:flex-row sm:items-center gap-4`}>
                        <div className="text-5xl font-black">{health.score ?? '—'}<span className="text-lg font-semibold text-gray-400">/100</span></div>
                        <div className="text-sm text-gray-600 dark:text-gray-300">
                            {tr('Điểm sức khỏe tính từ: độ đều đặn đăng video (30), hiệu suất video gần đây so với trước (30), tỷ lệ tương tác (20) và tăng trưởng sub 7 ngày (20).',
                                'Health score = upload consistency (30) + recent vs. past performance (30) + engagement (20) + 7-day subscriber growth (20).')}
                        </div>
                    </div>
                    <div className="grid lg:grid-cols-3 gap-4">
                        {[
                            { title: tr('Điểm mạnh', 'Strengths'), icon: <CheckCircle2 size={18} className="text-green-500" />, items: health.strengths, empty: tr('Chưa thấy điểm nổi bật.', 'Nothing stands out yet.') },
                            { title: tr('Cần cải thiện', 'To improve'), icon: <Wrench size={18} className="text-yellow-500" />, items: health.improvements, empty: tr('Không có đề xuất.', 'No suggestions.') },
                            { title: tr('Cần lưu ý', 'Watch out'), icon: <AlertTriangle size={18} className="text-red-500" />, items: health.warnings, empty: tr('Không có cảnh báo.', 'No warnings.') },
                        ].map((col, i) => (
                            <div key={i} className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm">
                                <h3 className="font-semibold flex items-center gap-2 mb-3">{col.icon}{col.title}</h3>
                                {col.items.length ? (
                                    <ul className="space-y-2 text-sm">
                                        {col.items.map((it, j) => <li key={j} className="pl-3 border-l-2 border-gray-200 dark:border-gray-600">{it}</li>)}
                                    </ul>
                                ) : <p className="text-sm text-gray-500">{col.empty}</p>}
                            </div>
                        ))}
                    </div>
                    <p className="text-xs text-gray-400">
                        {tr('Đánh giá dựa trên số liệu công khai. Các chỉ số như CTR, thời gian xem, giữ chân khán giả cần kết nối YouTube Analytics (giai đoạn 2).',
                            'Based on public data. CTR, watch time and retention need YouTube Analytics (phase 2).')}
                    </p>
                </div>
            )}
        </div>
    );
};

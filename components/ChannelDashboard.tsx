import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Users, Eye, Video, AlertTriangle, Settings, Clock, TrendingUp, Search, Sparkles } from 'lucide-react';
import { db } from '../firebase';
import { AIModel, AIProvider, ApiKeys, Channel, User } from '../types';
import { runExpertReview } from '../services/channelExpertReview';
import { canRunExpertReview, saveExpertReview } from '../services/expertReviewStore';
import { useTranslation } from '../hooks/useTranslation';
import { refreshChannelData, mergeSnapshot, stripUndefined } from '../services/channelAnalyticsService';
import { evaluateChannel } from '../services/channelHealth';
import { ChannelDetail } from './ChannelDetail';
import { ChannelAvatar, HealthBadge, formatCompact, formatDelta, formatFull, levelStyles, timeAgo, useTr } from './channelDashboardUtils';

interface ChannelDashboardProps {
    channels: Channel[];
    user: User;
    youtubeApiKey: string;
    apiKeys: ApiKeys;
    selectedProvider: AIProvider;
    selectedModel: AIModel;
    onOpenSettings: () => void;
    showToast: (message: string, type: 'success' | 'error' | 'info') => void;
}

type SortKey = 'attention' | 'subs' | 'growth' | 'name';

const AUTO_REFRESH_AFTER_MS = 6 * 3600 * 1000; // refresh on open if older than 6 hours

export const ChannelDashboard: React.FC<ChannelDashboardProps> = ({ channels, user, youtubeApiKey, apiKeys, selectedProvider, selectedModel, onOpenSettings, showToast }) => {
    const { language } = useTranslation();
    const tr = useTr(language);

    // Local copies of refreshed data (used immediately, and kept for channels we can't write to, e.g. shared ones)
    const [overrides, setOverrides] = useState<Record<string, Partial<Channel>>>({});
    const [refreshing, setRefreshing] = useState<Record<string, boolean>>({});
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [sortKey, setSortKey] = useState<SortKey>('attention');
    const [query, setQuery] = useState('');
    const autoRan = useRef(false);
    const [reviewing, setReviewing] = useState<Record<string, boolean>>({});
    const [reviewErrors, setReviewErrors] = useState<Record<string, string>>({});
    const [bulkReview, setBulkReview] = useState<{ done: number; total: number } | null>(null);
    const [historyTick, setHistoryTick] = useState(0);
    const aiKey = (apiKeys as any)?.[selectedProvider] || '';

    const merged = useMemo(() => channels.map(c => ({ ...c, ...(overrides[c.id] || {}) }) as Channel), [channels, overrides]);

    const refreshOne = useCallback(async (channel: Channel): Promise<boolean> => {
        setRefreshing(r => ({ ...r, [channel.id]: true }));
        setErrors(e => { const n = { ...e }; delete n[channel.id]; return n; });
        try {
            const current = { ...channel, ...(overrides[channel.id] || {}) } as Channel;
            const res = await refreshChannelData(current.channelUrl, current.ytProfile, youtubeApiKey);
            const update: Partial<Channel> = {
                stats: res.stats,
                ytProfile: res.profile,
                statsUpdatedAt: res.fetchedAt,
                statsHistory: mergeSnapshot(current.statsHistory, res.stats),
                recentVideos: res.videos,
            };
            setOverrides(o => ({ ...o, [channel.id]: update }));
            // Persist (only the channel owner is allowed to write the channel document)
            if (channel.ownerId === user.uid) {
                try {
                    await db.collection('users').doc(channel.ownerId).collection('channels').doc(channel.id).update(stripUndefined(update));
                } catch (err) {
                    console.error('Save channel stats failed', err);
                    setErrors(e => ({ ...e, [channel.id]: tr('Đã lấy số liệu nhưng không lưu được vào cơ sở dữ liệu.', 'Fetched, but could not save to the database.') }));
                }
            }
            return true;
        } catch (err: any) {
            setErrors(e => ({ ...e, [channel.id]: err?.message || String(err) }));
            return false;
        } finally {
            setRefreshing(r => ({ ...r, [channel.id]: false }));
        }
    }, [overrides, youtubeApiKey, user.uid, tr]);

    const refreshMany = useCallback(async (list: Channel[], silent = false) => {
        const targets = list.filter(c => c.channelUrl);
        if (!targets.length) return;
        setBulk({ done: 0, total: targets.length });
        let ok = 0;
        let i = 0;
        const worker = async () => {
            while (i < targets.length) {
                const c = targets[i++];
                if (await refreshOne(c)) ok++;
                setBulk(b => (b ? { ...b, done: b.done + 1 } : b));
            }
        };
        await Promise.all([worker(), worker(), worker()]);
        setBulk(null);
        if (!silent) {
            showToast(tr(`Đã cập nhật ${ok}/${targets.length} kênh.`, `Updated ${ok}/${targets.length} channels.`), ok === targets.length ? 'success' : 'info');
        }
    }, [refreshOne, showToast, tr]);

    const reviewOne = useCallback(async (channel: Channel): Promise<boolean> => {
        setReviewing(r => ({ ...r, [channel.id]: true }));
        setReviewErrors(e => { const n = { ...e }; delete n[channel.id]; return n; });
        try {
            const current = { ...channel, ...(overrides[channel.id] || {}) } as Channel;
            if (!canRunExpertReview(channel, user)) throw new Error(tr('Chỉ chủ kênh hoặc admin mới được chạy đánh giá.', 'Only the channel owner or an admin can run a review.'));
            const review = await runExpertReview(current, { apiKeys, provider: selectedProvider, model: selectedModel, language });
            let saved = review;
            try {
                saved = await saveExpertReview(channel, user, review);
            } catch (err) {
                console.error('Save expert review failed', err);
                setReviewErrors(e => ({ ...e, [channel.id]: tr('Đã phân tích nhưng không lưu được (kiểm tra Firestore Rules mới trong trang Admin).', 'Analysed, but could not save (check the new Firestore rules in Admin).') }));
            }
            setOverrides(o => ({ ...o, [channel.id]: { ...(o[channel.id] || {}), expertReview: saved } }));
            setHistoryTick(t => t + 1);
            return true;
        } catch (err: any) {
            setReviewErrors(e => ({ ...e, [channel.id]: err?.message || String(err) }));
            return false;
        } finally {
            setReviewing(r => ({ ...r, [channel.id]: false }));
        }
    }, [overrides, apiKeys, selectedProvider, selectedModel, language, user, tr]);

    const reviewAll = useCallback(async () => {
        const targets = merged.filter(c => canRunExpertReview(c, user) && (c.recentVideos?.length || 0) >= 3);
        if (!targets.length) {
            showToast(tr('Chưa có kênh nào đủ dữ liệu. Bấm "Cập nhật tất cả" trước.', 'No channel has enough data. Refresh first.'), 'info');
            return;
        }
        setBulkReview({ done: 0, total: targets.length });
        let ok = 0;
        for (const c of targets) { // one at a time to stay within AI rate limits
            if (await reviewOne(c)) ok++;
            setBulkReview(b => (b ? { ...b, done: b.done + 1 } : b));
        }
        setBulkReview(null);
        showToast(tr(`AI đã đánh giá ${ok}/${targets.length} kênh.`, `AI reviewed ${ok}/${targets.length} channels.`), ok === targets.length ? 'success' : 'info');
    }, [merged, reviewOne, showToast, tr, user]);

    // Auto-refresh stale channels once when the dashboard opens
    useEffect(() => {
        if (autoRan.current || !youtubeApiKey || channels.length === 0) return;
        autoRan.current = true;
        const stale = channels.filter(c => c.channelUrl && (!c.statsUpdatedAt || Date.now() - new Date(c.statsUpdatedAt).getTime() > AUTO_REFRESH_AFTER_MS));
        if (stale.length) refreshMany(stale, true);
    }, [channels, youtubeApiKey, refreshMany]);

    const evaluated = useMemo(() => merged.map(c => ({ channel: c, health: evaluateChannel(c, language as 'vi' | 'en') })), [merged, language]);

    const sorted = useMemo(() => {
        const q = query.trim().toLowerCase();
        const list = evaluated.filter(({ channel }) => !q || channel.name.toLowerCase().includes(q) || channel.ytProfile?.title?.toLowerCase().includes(q));
        return [...list].sort((a, b) => {
            switch (sortKey) {
                case 'subs': return (b.channel.stats?.subscriberCount || 0) - (a.channel.stats?.subscriberCount || 0);
                case 'growth': return (b.health.metrics.subsDelta7d ?? -Infinity) - (a.health.metrics.subsDelta7d ?? -Infinity);
                case 'name': return a.channel.name.localeCompare(b.channel.name);
                default: return (a.health.score ?? 101) - (b.health.score ?? 101);
            }
        });
    }, [evaluated, sortKey, query]);

    const totals = useMemo(() => {
        const withStats = evaluated.filter(e => e.channel.stats);
        return {
            subs: withStats.reduce((s, e) => s + (e.channel.stats?.subscriberCount || 0), 0),
            views: withStats.reduce((s, e) => s + (e.channel.stats?.viewCount || 0), 0),
            uploads28: withStats.reduce((s, e) => s + e.health.metrics.uploads28d, 0),
            attention: evaluated.filter(e => e.health.level === 'bad' || e.health.level === 'warn').length,
        };
    }, [evaluated]);

    const selected = selectedId ? evaluated.find(e => e.channel.id === selectedId) : null;
    if (selected) {
        return (
            <ChannelDetail
                channel={selected.channel}
                health={selected.health}
                isRefreshing={!!refreshing[selected.channel.id]}
                error={errors[selected.channel.id]}
                onRefresh={() => refreshOne(selected.channel)}
                onBack={() => setSelectedId(null)}
                onOpenSettings={onOpenSettings}
                isReviewing={!!reviewing[selected.channel.id]}
                reviewError={reviewErrors[selected.channel.id]}
                canReview={!!aiKey && (selected.channel.recentVideos?.length || 0) >= 3}
                isReviewAllowed={canRunExpertReview(selected.channel, user)}
                historyTick={historyTick}
                onRunReview={() => reviewOne(selected.channel)}
            />
        );
    }

    const anyRefreshing = !!bulk || Object.values(refreshing).some(Boolean);

    return (
        <div className="max-w-7xl mx-auto space-y-6">
            {/* Title + actions */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h2 className="text-2xl font-bold">{tr('Dashboard kênh', 'Channel dashboard')}</h2>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                        {tr('Số liệu công khai từ YouTube. Bấm vào kênh để xem chi tiết và đánh giá.', 'Public YouTube data. Click a channel for details and evaluation.')}
                    </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    {merged.some(c => canRunExpertReview(c, user)) && <button
                        onClick={reviewAll}
                        disabled={!!bulkReview || !aiKey}
                        title={!aiKey ? tr('Chưa có API key AI trong Cài đặt', 'No AI API key in Settings') : ''}
                        className="flex items-center gap-2 px-4 py-2 rounded-lg border border-primary text-primary font-semibold hover:bg-primary/10 disabled:opacity-60"
                    >
                        <Sparkles size={18} className={bulkReview ? 'animate-pulse' : ''} />
                        {bulkReview
                            ? tr(`AI đang đánh giá ${bulkReview.done}/${bulkReview.total}`, `AI reviewing ${bulkReview.done}/${bulkReview.total}`)
                            : tr('AI đánh giá tất cả kênh', 'AI review all channels')}
                    </button>}
                    <button
                        onClick={() => refreshMany(merged)}
                        disabled={anyRefreshing || !youtubeApiKey}
                        className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white font-semibold hover:bg-primary-dark disabled:opacity-60"
                    >
                        <RefreshCw size={18} className={anyRefreshing ? 'animate-spin' : ''} />
                        {bulk
                            ? tr(`Đang cập nhật ${bulk.done}/${bulk.total}`, `Updating ${bulk.done}/${bulk.total}`)
                            : tr('Cập nhật tất cả', 'Refresh all')}
                    </button>
                </div>
            </div>

            {!youtubeApiKey && (
                <div className="flex items-center justify-between gap-4 p-4 rounded-lg bg-yellow-500/10 border border-yellow-500/30 text-yellow-800 dark:text-yellow-200">
                    <span className="flex items-center gap-2"><AlertTriangle size={18} /> {tr('Chưa có YouTube API key nên không lấy được số liệu.', 'No YouTube API key, so data can\'t be fetched.')}</span>
                    <button onClick={onOpenSettings} className="flex items-center gap-1 font-semibold underline"><Settings size={16} /> {tr('Mở Cài đặt', 'Open settings')}</button>
                </div>
            )}

            {/* Totals */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                    { icon: <Users size={18} />, label: tr('Tổng người đăng ký', 'Total subscribers'), value: formatCompact(totals.subs, language), full: formatFull(totals.subs, language) },
                    { icon: <Eye size={18} />, label: tr('Tổng lượt xem', 'Total views'), value: formatCompact(totals.views, language), full: formatFull(totals.views, language) },
                    { icon: <Video size={18} />, label: tr('Video đăng 28 ngày qua', 'Uploads, last 28 days'), value: formatFull(totals.uploads28, language), full: '' },
                    { icon: <AlertTriangle size={18} />, label: tr('Kênh cần chú ý', 'Channels needing attention'), value: `${totals.attention}/${channels.length}`, full: '' },
                ].map((k, i) => (
                    <div key={i} className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm" title={k.full}>
                        <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">{k.icon}{k.label}</div>
                        <div className="text-2xl font-bold mt-1">{k.value}</div>
                    </div>
                ))}
            </div>

            {/* Filters */}
            <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
                <div className="relative w-full sm:w-72">
                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                        value={query}
                        onChange={e => setQuery(e.target.value)}
                        placeholder={tr('Tìm kênh…', 'Search channels…')}
                        className="w-full pl-9 pr-3 py-2 rounded-lg bg-light-card dark:bg-dark-card border border-gray-200 dark:border-gray-700 text-sm"
                    />
                </div>
                <select
                    value={sortKey}
                    onChange={e => setSortKey(e.target.value as SortKey)}
                    className="px-3 py-2 rounded-lg bg-light-card dark:bg-dark-card border border-gray-200 dark:border-gray-700 text-sm"
                >
                    <option value="attention">{tr('Sắp xếp: cần chú ý trước', 'Sort: needs attention first')}</option>
                    <option value="subs">{tr('Sắp xếp: nhiều sub nhất', 'Sort: most subscribers')}</option>
                    <option value="growth">{tr('Sắp xếp: tăng sub 7 ngày', 'Sort: 7-day sub growth')}</option>
                    <option value="name">{tr('Sắp xếp: tên kênh', 'Sort: name')}</option>
                </select>
            </div>

            {channels.length === 0 && (
                <div className="text-center py-16 text-gray-500">
                    {tr('Chưa có kênh nào. Thêm kênh trong Cài đặt.', 'No channels yet. Add one in Settings.')}
                </div>
            )}

            {/* Channel cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {sorted.map(({ channel, health }) => {
                    const m = health.metrics;
                    const isBusy = !!refreshing[channel.id];
                    return (
                        <div
                            key={channel.id}
                            onClick={() => setSelectedId(channel.id)}
                            className={`group cursor-pointer rounded-xl bg-light-card dark:bg-dark-card shadow-sm hover:shadow-md ring-1 ${levelStyles[health.level].ring} transition overflow-hidden`}
                        >
                            <div className="h-14 bg-gradient-to-r from-gray-200 to-gray-100 dark:from-gray-700 dark:to-gray-800 bg-cover bg-center"
                                 style={channel.ytProfile?.bannerUrl ? { backgroundImage: `url(${channel.ytProfile.bannerUrl})` } : undefined} />
                            <div className="p-4 -mt-8">
                                <div className="flex items-end justify-between">
                                    <div className="ring-4 ring-light-card dark:ring-dark-card rounded-full">
                                        <ChannelAvatar url={channel.ytProfile?.avatarUrl} name={channel.name} size={56} />
                                    </div>
                                    <HealthBadge score={health.score} level={health.level} lang={language} />
                                </div>
                                <div className="mt-2">
                                    <h3 className="font-bold text-lg leading-tight truncate group-hover:text-primary">{channel.name}</h3>
                                    <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                                        {channel.ytProfile?.handle || channel.ytProfile?.title || channel.channelUrl || tr('Chưa có link kênh', 'No channel link')}
                                    </p>
                                </div>

                                <div className="grid grid-cols-3 gap-2 mt-3 text-center">
                                    <div className="rounded-lg bg-light-bg dark:bg-dark-bg py-2" title={formatFull(channel.stats?.subscriberCount, language)}>
                                        <div className="text-xs text-gray-500">{tr('Sub', 'Subs')}</div>
                                        <div className="font-bold">{formatCompact(channel.stats?.subscriberCount, language)}</div>
                                    </div>
                                    <div className="rounded-lg bg-light-bg dark:bg-dark-bg py-2" title={formatFull(channel.stats?.viewCount, language)}>
                                        <div className="text-xs text-gray-500">{tr('Lượt xem', 'Views')}</div>
                                        <div className="font-bold">{formatCompact(channel.stats?.viewCount, language)}</div>
                                    </div>
                                    <div className="rounded-lg bg-light-bg dark:bg-dark-bg py-2">
                                        <div className="text-xs text-gray-500">{tr('Video', 'Videos')}</div>
                                        <div className="font-bold">{formatCompact(channel.stats?.videoCount, language)}</div>
                                    </div>
                                </div>

                                <div className="mt-3 space-y-1 text-sm text-gray-600 dark:text-gray-300">
                                    <div className="flex justify-between"><span className="flex items-center gap-1.5"><TrendingUp size={14} />{tr('Sub 7 ngày', 'Subs, 7 days')}</span>
                                        <span className={`font-semibold ${m.subsDelta7d !== null && m.subsDelta7d < 0 ? 'text-red-500' : m.subsDelta7d ? 'text-green-600 dark:text-green-400' : ''}`}>
                                            {m.subsDelta7d !== null ? formatDelta(m.subsDelta7d, language) : tr('đang thu thập', 'collecting')}
                                        </span></div>
                                    <div className="flex justify-between"><span className="flex items-center gap-1.5"><Video size={14} />{tr('Video 28 ngày', 'Uploads, 28 days')}</span>
                                        <span className="font-semibold">{channel.recentVideos ? m.uploads28d : '—'}</span></div>
                                    <div className="flex justify-between"><span className="flex items-center gap-1.5"><Clock size={14} />{tr('Video mới nhất', 'Latest upload')}</span>
                                        <span className={`font-semibold ${m.daysSinceLastUpload !== null && m.daysSinceLastUpload > 14 ? 'text-red-500' : ''}`}>
                                            {m.daysSinceLastUpload === null ? '—' : m.daysSinceLastUpload === 0 ? tr('hôm nay', 'today') : tr(`${m.daysSinceLastUpload} ngày trước`, `${m.daysSinceLastUpload} days ago`)}
                                        </span></div>
                                </div>

                                <div className="mt-3 flex items-center gap-1.5 text-xs">
                                    <Sparkles size={13} className={channel.expertReview ? 'text-primary' : 'text-gray-400'} />
                                    {reviewing[channel.id]
                                        ? <span className="text-primary">{tr('AI đang đánh giá…', 'AI reviewing…')}</span>
                                        : channel.expertReview
                                            ? <span className="text-gray-600 dark:text-gray-300 line-clamp-2" title={channel.expertReview.report.summary}>
                                                <b>{tr('AI', 'AI')} {((['titles', 'thumbnails', 'topics', 'consistency'] as const).map(k => channel.expertReview!.report.scores[k]).reduce((a, b) => a + b, 0) / 4).toFixed(1)}/10:</b> {channel.expertReview.report.summary}
                                              </span>
                                            : <span className="text-gray-400">{tr('Chưa có đánh giá chuyên gia AI', 'No AI expert review yet')}</span>}
                                </div>
                                {reviewErrors[channel.id] && !reviewing[channel.id] && (
                                    <p className="mt-1 text-xs text-red-500 line-clamp-2" title={reviewErrors[channel.id]}>⚠ AI: {reviewErrors[channel.id]}</p>
                                )}

                                {errors[channel.id] && (
                                    <p className="mt-2 text-xs text-red-500 line-clamp-2" title={errors[channel.id]}>⚠ {errors[channel.id]}</p>
                                )}

                                <div className="mt-3 pt-3 border-t border-gray-200 dark:border-gray-700 flex items-center justify-between text-xs text-gray-500">
                                    <span>{tr('Cập nhật', 'Updated')}: {isBusy ? tr('đang cập nhật…', 'updating…') : timeAgo(channel.statsUpdatedAt, language)}</span>
                                    <button
                                        onClick={e => { e.stopPropagation(); refreshOne(channel); }}
                                        disabled={isBusy || !youtubeApiKey || !channel.channelUrl}
                                        className="flex items-center gap-1 px-2 py-1 rounded-md hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-50"
                                        title={tr('Cập nhật số liệu kênh này', 'Refresh this channel')}
                                    >
                                        <RefreshCw size={14} className={isBusy ? 'animate-spin' : ''} /> {tr('Cập nhật', 'Refresh')}
                                    </button>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

import React, { useState } from 'react';
import { Eye, Users, Video, Calendar, DollarSign, EyeOff, Bookmark, BookmarkCheck, Layers, FlaskConical, Star, ExternalLink, Loader, Rocket, Cpu } from 'lucide-react';
import { Channel } from '../../types';
import { NicheChannel } from '../../services/nicheService';
import { ChannelAvatar, formatCompact } from '../channelDashboardUtils';

export const ageLabel = (days: number) => days < 60 ? `${days} ngày` : days < 730 ? `${Math.round(days / 30)} tháng` : `${(days / 365).toFixed(1)} năm`;

const monetLabel: Record<string, { text: string; cls: string }> = {
    likely: { text: 'Có thể đã bật kiếm tiền', cls: 'bg-green-500/15 text-green-700 dark:text-green-300' },
    possible: { text: 'Gần đủ điều kiện kiếm tiền', cls: 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-300' },
    unlikely: { text: 'Chưa đủ điều kiện', cls: 'bg-gray-500/15 text-gray-600 dark:text-gray-300' },
    unknown: { text: 'Ẩn số sub', cls: 'bg-gray-500/15 text-gray-600 dark:text-gray-300' },
};

export const scoreCls = (s: number) => s >= 70 ? 'bg-green-500 text-white' : s >= 50 ? 'bg-yellow-500 text-white' : 'bg-gray-400 text-white';

interface CardProps {
    c: NicheChannel;
    watched: boolean;
    busy?: string;
    onWatch: () => void;
    onSimilar: () => void;
    onFormula: () => void;
    onDream100: () => void;
    onKit: () => void;
    competitor?: boolean;
    onCompetitor?: () => void;
}

export const NicheChannelCard: React.FC<CardProps> = ({ c, watched, busy, onWatch, onSimilar, onFormula, onDream100, onKit, competitor, onCompetitor }) => {
    const top = [...c.recentVideos].sort((a, b) => b.views - a.views).slice(0, 3);
    const m = monetLabel[c.monetization];
    const url = c.handle ? `https://www.youtube.com/${c.handle}` : `https://www.youtube.com/channel/${c.id}`;
    return (
        <div className="rounded-xl bg-light-card dark:bg-dark-card shadow-sm border border-gray-200 dark:border-gray-700 flex flex-col overflow-hidden">
            <div className="p-4 flex items-start gap-3">
                <ChannelAvatar url={c.avatarUrl} name={c.title} size={48} />
                <div className="flex-1 min-w-0">
                    <a href={url} target="_blank" rel="noreferrer" className="font-bold hover:text-primary flex items-center gap-1 truncate" title={c.title}>
                        <span className="truncate">{c.title}</span> <ExternalLink size={12} className="shrink-0 opacity-60" />
                    </a>
                    <div className="text-xs text-gray-500 dark:text-gray-400 truncate">{c.handle || c.id}{c.country ? ` · ${c.country}` : ''}</div>
                    <div className="flex flex-wrap gap-1 mt-1">
                        <span className={`text-[11px] px-2 py-0.5 rounded-full ${m.cls}`}><DollarSign size={10} className="inline -mt-0.5" /> {m.text}</span>
                        {c.faceless === 'yes' && <span className="text-[11px] px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-700 dark:text-purple-300"><EyeOff size={10} className="inline -mt-0.5" /> Ẩn mặt</span>}
                        {c.faceless === 'no' && <span className="text-[11px] px-2 py-0.5 rounded-full bg-gray-500/15">Có người dẫn</span>}
                    </div>
                </div>
                {onCompetitor && (
                    <button onClick={onCompetitor} title="Chọn làm đối thủ cho dự án mở kênh"
                        className={`shrink-0 px-2 py-1 rounded-lg text-[11px] font-semibold border ${competitor ? 'bg-orange-500 text-white border-orange-500' : 'border-orange-400 text-orange-600 hover:bg-orange-500/10'}`}>
                        {competitor ? '✓ Đối thủ' : '+ Đối thủ'}
                    </button>
                )}
                <div className={`shrink-0 w-12 h-12 rounded-lg flex flex-col items-center justify-center ${scoreCls(c.opportunityScore)}`} title="Điểm cơ hội: kênh trẻ + view cao + ít video">
                    <span className="text-lg font-bold leading-none">{c.opportunityScore}</span>
                    <span className="text-[9px] uppercase">điểm</span>
                </div>
            </div>

            <div className="grid grid-cols-4 gap-2 px-4 text-center">
                {[
                    { i: <Users size={13} />, v: c.hiddenSubs ? 'ẩn' : formatCompact(c.subs, 'vi'), l: 'Sub' },
                    { i: <Eye size={13} />, v: formatCompact(c.medianViews, 'vi'), l: 'View TB' },
                    { i: <Video size={13} />, v: String(c.videoCount), l: 'Video' },
                    { i: <Calendar size={13} />, v: ageLabel(c.ageDays), l: 'Tuổi kênh' },
                ].map((k, i) => (
                    <div key={i} className="rounded-lg bg-gray-100 dark:bg-gray-800 py-1.5">
                        <div className="text-sm font-bold">{k.v}</div>
                        <div className="text-[10px] text-gray-500 flex items-center justify-center gap-1">{k.i}{k.l}</div>
                    </div>
                ))}
            </div>
            <div className="px-4 pt-2 text-xs text-gray-500 dark:text-gray-400">
                {c.viewsPerSub.toFixed(1)} view/sub · {c.uploadsPerWeek.toFixed(1)} video/tuần · Shorts {Math.round(c.shortsShare * 100)}% · cao nhất {formatCompact(c.bestViews, 'vi')}
            </div>
            {c.topMatchedVideoId && (
                <a href={`https://www.youtube.com/watch?v=${c.topMatchedVideoId}`} target="_blank" rel="noreferrer" className="mx-4 mt-2 block text-xs p-2 rounded-lg bg-orange-500/10 hover:bg-orange-500/20">
                    <span className="font-semibold text-orange-700 dark:text-orange-300">🔥 Video nổi bật: {formatCompact(c.topMatchedViews || 0, 'vi')} view{c.subs > 0 ? ` (gấp ${Math.round((c.topMatchedViews || 0) / Math.max(1, c.subs))} lần số sub)` : ''}</span>
                    <span className="block truncate text-gray-600 dark:text-gray-300">{c.topMatchedTitle}</span>
                </a>
            )}
            {c.nicheTags.length > 0 && (
                <div className="px-4 pt-2 flex flex-wrap gap-1">
                    {c.nicheTags.map(t => <span key={t} className="text-[11px] px-2 py-0.5 rounded bg-primary/10 text-primary">{t}</span>)}
                </div>
            )}

            <div className="grid grid-cols-3 gap-1 p-4 pt-3">
                {top.map(v => (
                    <a key={v.id} href={`https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noreferrer" title={v.title} className="group">
                        <img src={v.thumbnailUrl} alt="" loading="lazy" className="w-full aspect-video object-cover rounded" />
                        <div className="text-[10px] mt-0.5 line-clamp-2 group-hover:text-primary">{v.title}</div>
                        <div className="text-[10px] text-gray-500">{formatCompact(v.views, 'vi')} view</div>
                    </a>
                ))}
            </div>

            <div className="mt-auto grid grid-cols-5 border-t border-gray-200 dark:border-gray-700 text-xs">
                <button onClick={onWatch} className={`py-2 flex flex-col items-center gap-0.5 hover:bg-gray-100 dark:hover:bg-gray-800 ${watched ? 'text-primary' : ''}`}>
                    {watched ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}{watched ? 'Đang theo dõi' : 'Theo dõi'}
                </button>
                <button onClick={onSimilar} disabled={!!busy} className="py-2 flex flex-col items-center gap-0.5 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50">
                    {busy === 'similar' ? <Loader size={16} className="animate-spin" /> : <Layers size={16} />}Kênh tương tự
                </button>
                <button onClick={onFormula} disabled={!!busy} className="py-2 flex flex-col items-center gap-0.5 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50">
                    {busy === 'formula' ? <Loader size={16} className="animate-spin" /> : <Cpu size={16} />}Bộ máy KB
                </button>
                <button onClick={onDream100} className="py-2 flex flex-col items-center gap-0.5 hover:bg-gray-100 dark:hover:bg-gray-800">
                    <Star size={16} />Dream 100
                </button>
                <button onClick={onKit} className="py-2 flex flex-col items-center gap-0.5 hover:bg-gray-100 dark:hover:bg-gray-800 text-primary font-semibold">
                    <Rocket size={16} />Lập kênh mới
                </button>
            </div>
        </div>
    );
};

/** Small modal: choose which of my channels receives something. */
export const ChannelPicker: React.FC<{
    title: string;
    description?: string;
    channels: Channel[];
    canUse: (c: Channel) => boolean;
    confirmLabel: string;
    onCancel: () => void;
    onConfirm: (c: Channel) => Promise<void> | void;
}> = ({ title, description, channels, canUse, confirmLabel, onCancel, onConfirm }) => {
    const usable = channels.filter(canUse);
    const [id, setId] = useState(usable[0]?.id || '');
    const [saving, setSaving] = useState(false);
    return (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onCancel}>
            <div className="w-full max-w-md rounded-xl bg-light-card dark:bg-dark-card p-5 space-y-4" onClick={e => e.stopPropagation()}>
                <h3 className="text-lg font-bold">{title}</h3>
                {description && <p className="text-sm text-gray-500 dark:text-gray-400">{description}</p>}
                {usable.length === 0 ? (
                    <p className="text-sm text-red-500">Bạn chưa có kênh nào được phép chỉnh (cần quyền quản lý cài đặt kênh).</p>
                ) : (
                    <select value={id} onChange={e => setId(e.target.value)} className="w-full p-2 rounded-lg bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700">
                        {usable.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                )}
                <div className="flex justify-end gap-2">
                    <button onClick={onCancel} className="px-4 py-2 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700">Hủy</button>
                    <button
                        disabled={!id || saving}
                        onClick={async () => { const c = usable.find(x => x.id === id); if (!c) return; setSaving(true); try { await onConfirm(c); } finally { setSaving(false); } }}
                        className="px-4 py-2 rounded-lg bg-primary text-white font-semibold disabled:opacity-60 flex items-center gap-2"
                    >
                        {saving && <Loader size={16} className="animate-spin" />}{confirmLabel}
                    </button>
                </div>
            </div>
        </div>
    );
};

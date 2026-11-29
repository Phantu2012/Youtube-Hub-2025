import React, { useState } from 'react';
import { RefreshCw, Loader, Trash2, Flame, Plus, CheckCheck, FlaskConical, ExternalLink, Rocket, Cpu } from 'lucide-react';
import { NicheData } from './useWatchlist';
import { BREAKOUT_RATIO, BREAKOUT_WINDOW_DAYS, WatchedChannel, resolveChannelInput } from '../../services/watchlistService';
import { analyseChannels } from '../../services/nicheService';
import { ChannelAvatar, formatCompact, formatDelta, timeAgo } from '../channelDashboardUtils';

interface Props {
    data: NicheData;
    ytKey: string;
    showToast: (message: string, type: 'success' | 'error' | 'info') => void;
    onFormula: (channelId: string) => void;
    onOldFormula?: (channelId: string) => void;
    busyIds: Record<string, string>;
    onKit: (channelId: string) => void;
}

const growth = (w: WatchedChannel, days: number) => {
    const h = w.history;
    if (h.length < 2) return null;
    const last = h[h.length - 1];
    const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    const base = [...h].reverse().find(x => x.date <= cutoff) || h[0];
    if (base.date === last.date) return null;
    return { subs: last.subs - base.subs, views: last.views - base.views, videos: last.videos - base.videos };
};

export const WatchlistTab: React.FC<Props> = ({ data, ytKey, showToast, onFormula, busyIds, onKit }) => {
    const [input, setInput] = useState('');
    const [adding, setAdding] = useState(false);
    const alerts = data.watchlist.flatMap(w => w.alerts.map(a => ({ ...a, channel: w }))).sort((a, b) => b.detectedAt.localeCompare(a.detectedAt));

    const addByUrl = async () => {
        if (!input.trim() || !ytKey) return;
        setAdding(true);
        try {
            const id = await resolveChannelInput(input, ytKey);
            const [c] = await analyseChannels([id], ytKey);
            if (!c) throw new Error('Không đọc được dữ liệu kênh.');
            await data.add(c);
            setInput('');
            showToast(`Đã theo dõi "${c.title}".`, 'success');
        } catch (e: any) {
            showToast(e?.message || String(e), 'error');
        } finally { setAdding(false); }
    };

    return (
        <div className="space-y-5">
            <div className="flex flex-col md:flex-row gap-2">
                <input value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => e.key === 'Enter' && addByUrl()}
                    placeholder="Dán link kênh đối thủ (youtube.com/@ten-kenh) để theo dõi"
                    className="flex-1 p-2 rounded-lg bg-light-card dark:bg-dark-card border border-gray-200 dark:border-gray-700 text-sm" />
                <button onClick={addByUrl} disabled={adding || !ytKey || !input.trim()} className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-primary text-white font-semibold disabled:opacity-60">
                    {adding ? <Loader size={16} className="animate-spin" /> : <Plus size={16} />} Theo dõi
                </button>
                <button onClick={() => data.refresh(false).catch(e => showToast(e?.message || String(e), 'error'))} disabled={data.refreshing || !ytKey || !data.watchlist.length}
                    className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-primary text-primary font-semibold disabled:opacity-60">
                    <RefreshCw size={16} className={data.refreshing ? 'animate-spin' : ''} /> {data.refreshing ? (data.progress || 'Đang cập nhật…') : 'Cập nhật tất cả'}
                </button>
            </div>
            <p className="text-xs text-gray-500">Danh sách tự cập nhật khi mở app nếu đã quá 12 giờ (khoảng 2 quota/kênh). Video được báo "bùng nổ" khi đăng trong {BREAKOUT_WINDOW_DAYS} ngày và đạt từ {BREAKOUT_RATIO} lần lượt xem thường lệ của kênh.</p>

            {alerts.length > 0 && (
                <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm space-y-3">
                    <div className="flex items-center justify-between">
                        <h3 className="font-bold flex items-center gap-2"><Flame size={18} className="text-orange-500" /> Video bùng nổ của đối thủ</h3>
                        {data.unseen > 0 && <button onClick={() => data.markSeen()} className="text-sm flex items-center gap-1 text-primary"><CheckCheck size={16} /> Đánh dấu đã xem</button>}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {alerts.slice(0, 12).map(a => (
                            <a key={a.channel.id + a.videoId} href={`https://www.youtube.com/watch?v=${a.videoId}`} target="_blank" rel="noreferrer"
                                className={`flex gap-3 p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 ${a.seen ? '' : 'ring-2 ring-orange-400/60'}`}>
                                <img src={a.thumbnailUrl} alt="" className="w-32 aspect-video object-cover rounded shrink-0" />
                                <div className="min-w-0 text-sm">
                                    <div className="font-semibold line-clamp-2">{a.title}</div>
                                    <div className="text-xs text-gray-500">{a.channel.title} · {timeAgo(a.publishedAt, 'vi')}</div>
                                    <div className="text-xs mt-1"><span className="font-bold text-orange-600">x{a.ratio.toFixed(1)}</span> so với thường lệ · {formatCompact(a.views, 'vi')} view {!a.seen && <span className="ml-1 px-1.5 rounded bg-orange-500 text-white text-[10px]">MỚI</span>}</div>
                                </div>
                            </a>
                        ))}
                    </div>
                </div>
            )}

            {data.watchlist.length === 0 ? (
                <div className="text-center text-sm text-gray-500 py-10">Chưa theo dõi kênh nào. Bấm "Theo dõi" trên thẻ kênh ở tab Tìm ngách, hoặc dán link kênh ở trên.</div>
            ) : (
                <div className="overflow-x-auto rounded-xl bg-light-card dark:bg-dark-card shadow-sm">
                    <table className="w-full text-sm">
                        <thead className="text-xs text-gray-500 border-b border-gray-200 dark:border-gray-700">
                            <tr>
                                <th className="text-left p-3">Kênh</th><th className="text-right p-3">Sub</th><th className="text-right p-3">+Sub 7 ngày</th>
                                <th className="text-right p-3">+View 7 ngày</th><th className="text-right p-3">View TB</th><th className="text-left p-3">Video mới nhất</th><th className="p-3"></th>
                            </tr>
                        </thead>
                        <tbody>
                            {[...data.watchlist].sort((a, b) => b.alerts.filter(x => !x.seen).length - a.alerts.filter(x => !x.seen).length || a.title.localeCompare(b.title)).map(w => {
                                const g = growth(w, 7);
                                const latest = w.latestVideos[0];
                                const unseen = w.alerts.filter(a => !a.seen).length;
                                return (
                                    <tr key={w.id} className="border-b border-gray-100 dark:border-gray-800 last:border-0">
                                        <td className="p-3">
                                            <div className="flex items-center gap-2">
                                                <ChannelAvatar url={w.avatarUrl} name={w.title} size={32} />
                                                <div className="min-w-0">
                                                    <a href={w.handle ? `https://www.youtube.com/${w.handle}` : `https://www.youtube.com/channel/${w.id}`} target="_blank" rel="noreferrer" className="font-semibold hover:text-primary flex items-center gap-1">
                                                        {w.title} <ExternalLink size={11} className="opacity-60" />
                                                    </a>
                                                    <div className="text-xs text-gray-500">{w.lastCheckedAt ? `cập nhật ${timeAgo(w.lastCheckedAt, 'vi')}` : 'chưa cập nhật'}{unseen ? <span className="ml-1 text-orange-600 font-semibold">· {unseen} video bùng nổ</span> : null}</div>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="p-3 text-right">{formatCompact(w.subs, 'vi')}</td>
                                        <td className="p-3 text-right">{g ? formatDelta(g.subs, 'vi') : '—'}</td>
                                        <td className="p-3 text-right">{g ? formatDelta(g.views, 'vi') : '—'}</td>
                                        <td className="p-3 text-right">{formatCompact(w.medianViews, 'vi')}</td>
                                        <td className="p-3 max-w-[260px]">
                                            {latest ? (
                                                <a href={`https://www.youtube.com/watch?v=${latest.id}`} target="_blank" rel="noreferrer" className="hover:text-primary">
                                                    <div className="truncate">{latest.title}</div>
                                                    <div className="text-xs text-gray-500">{timeAgo(latest.publishedAt, 'vi')} · {formatCompact(latest.views, 'vi')} view</div>
                                                </a>
                                            ) : '—'}
                                        </td>
                                        <td className="p-3 whitespace-nowrap text-right">
                                            <button onClick={() => onFormula(w.id)} disabled={!!busyIds[w.id]} title="Tạo bộ máy kịch bản từ kênh này" className="p-2 rounded hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-50 text-primary">
                                                {busyIds[w.id] ? <Loader size={16} className="animate-spin" /> : <Cpu size={16} />}
                                            </button>
                                            <button onClick={() => onKit(w.id)} title="Lập kênh mới từ ngách này" className="p-2 rounded hover:bg-gray-200 dark:hover:bg-gray-700 text-primary">
                                                <Rocket size={16} />
                                            </button>
                                            <button onClick={() => { if (window.confirm(`Bỏ theo dõi "${w.title}"?`)) data.remove(w.id); }} title="Bỏ theo dõi" className="p-2 rounded hover:bg-red-500/10 text-red-500">
                                                <Trash2 size={16} />
                                            </button>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
};

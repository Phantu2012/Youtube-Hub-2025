import React, { useMemo, useState } from 'react';
import { Search, Loader, SlidersHorizontal, AlertTriangle, Settings, EyeOff, Radar, FlaskConical, Bell, X, ArrowLeft } from 'lucide-react';
import { AIModel, AIProvider, ApiKeys, Channel, User } from '../../types';
import {
    DEFAULT_FILTERS, NicheChannel, analyseChannels, NicheFilters, NicheQuery, applyFilters, estimateQuota, guessFaceless,
    readCache, searchNiche, similarQueryFor, writeCache,
} from '../../services/nicheService';
import { analyseFormula } from '../../services/styleFormulaService';
import { friendlyAIError } from '../../services/channelExpertReview';
import { NicheData } from './useWatchlist';
import { ChannelPicker, NicheChannelCard } from './NicheCards';
import { WatchlistTab } from './WatchlistTab';
import { FormulaTab } from './FormulaTab';

interface Props {
    user: User;
    channels: Channel[];
    data: NicheData;
    apiKeys: ApiKeys;
    selectedProvider: AIProvider;
    selectedModel: AIModel;
    onOpenSettings: () => void;
    showToast: (message: string, type: 'success' | 'error' | 'info') => void;
    canManageChannel: (channelId: string) => boolean;
    onAddToDream100: (channel: Channel, videoUrl: string) => Promise<void>;
    onAddIdeas: (channel: Channel, ideas: { title: string; content: string }[]) => Promise<void>;
    onAppendDna: (channel: Channel, text: string) => Promise<void>;
}

const DEFAULT_QUERY: NicheQuery = {
    keywords: '', videoPublishedWithinDays: 30, regionCode: '', relevanceLanguage: '',
    videoDuration: 'any', pagesPerKeyword: 1, maxChannels: 40,
};

const QUERY_KEY = 'ytbhub-niche-query';
const FILTER_KEY = 'ytbhub-niche-filters';
const load = <T,>(k: string, d: T): T => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return d; } };

type Tab = 'find' | 'watch' | 'formula';

const inputCls = 'w-full p-2 rounded-lg bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm';

export const NicheHunter: React.FC<Props> = (props) => {
    const { channels, data, apiKeys, selectedProvider, selectedModel, onOpenSettings, showToast, canManageChannel, onAddToDream100 } = props;
    const ytKey = apiKeys.youtube || '';
    const aiKey = (apiKeys as any)[selectedProvider];
    const ai = { apiKeys, provider: selectedProvider, model: selectedModel };

    const [tab, setTab] = useState<Tab>('find');
    const [query, setQuery] = useState<NicheQuery>(() => load(QUERY_KEY, DEFAULT_QUERY));
    const [filters, setFilters] = useState<NicheFilters>(() => load(FILTER_KEY, DEFAULT_FILTERS));
    const [showFilters, setShowFilters] = useState(true);
    const [results, setResults] = useState<NicheChannel[]>([]);
    const [similarOf, setSimilarOf] = useState<NicheChannel | null>(null);
    const [prevResults, setPrevResults] = useState<NicheChannel[] | null>(null);
    const [loading, setLoading] = useState(false);
    const [progress, setProgress] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState<Record<string, string>>({});
    const [faceBusy, setFaceBusy] = useState(false);
    const [dreamFor, setDreamFor] = useState<NicheChannel | null>(null);
    const [openFormulaId, setOpenFormulaId] = useState<string | null>(null);

    const ownChannels = useMemo(() => channels, [channels]);
    const ownYtIds = useMemo(() => channels.map(c => c.ytProfile?.id).filter(Boolean) as string[], [channels]);
    const visible = useMemo(() => applyFilters(results, filters), [results, filters]);
    const watchedIds = useMemo(() => new Set(data.watchlist.map(w => w.id)), [data.watchlist]);

    const setQ = (patch: Partial<NicheQuery>) => setQuery(q => { const n = { ...q, ...patch }; localStorage.setItem(QUERY_KEY, JSON.stringify(n)); return n; });
    const setF = (patch: Partial<NicheFilters>) => setFilters(f => { const n = { ...f, ...patch }; localStorage.setItem(FILTER_KEY, JSON.stringify(n)); return n; });

    const run = async (q: NicheQuery, force = false) => {
        setError('');
        const cached = !force && readCache(q);
        if (cached) { setResults(cached); showToast('Dùng kết quả đã tìm trong 24 giờ qua (không tốn quota).', 'info'); return cached; }
        setLoading(true);
        try {
            const r = await searchNiche(q, ytKey, setProgress, ownYtIds);
            writeCache(q, r);
            setResults(r);
            if (!r.length) setError('Không tìm thấy kênh nào. Thử từ khóa khác hoặc nới khoảng thời gian.');
            return r;
        } catch (e: any) {
            setError(e?.message || String(e));
            return null;
        } finally { setLoading(false); setProgress(''); }
    };

    const findSimilar = async (c: NicheChannel) => {
        setBusy(b => ({ ...b, [c.id]: 'similar' }));
        const q = similarQueryFor(c, query);
        if (!similarOf) setPrevResults(results);
        setSimilarOf(c);
        const r = await run(q);
        if (r) setResults(r.filter(x => x.id !== c.id));
        setBusy(b => { const n = { ...b }; delete n[c.id]; return n; });
    };

    const backFromSimilar = () => { if (prevResults) setResults(prevResults); setPrevResults(null); setSimilarOf(null); };

    const doFormula = async (c: NicheChannel) => {
        if (!aiKey) { showToast(`Chưa có API key ${selectedProvider} trong Cài đặt.`, 'error'); return; }
        setBusy(b => ({ ...b, [c.id]: 'formula' }));
        try {
            const f = await analyseFormula(c, ai, 'vi');
            await data.saveFormula(f);
            setOpenFormulaId(f.id);
            setTab('formula');
            showToast(`Đã phân tích công thức kênh "${c.title}".`, 'success');
        } catch (e: any) {
            showToast(friendlyAIError(selectedProvider, selectedModel, e), 'error');
        } finally { setBusy(b => { const n = { ...b }; delete n[c.id]; return n; }); }
    };

    const doFaceless = async () => {
        if (!aiKey) { showToast(`Chưa có API key ${selectedProvider} trong Cài đặt.`, 'error'); return; }
        const targets = visible.filter(c => !c.faceless).slice(0, 30);
        if (!targets.length) { showToast('Các kênh đang hiển thị đã được phân loại.', 'info'); return; }
        setFaceBusy(true);
        try {
            const g = await guessFaceless(targets, ai, setProgress);
            setResults(rs => { const n = rs.map(c => g[c.id] ? { ...c, faceless: g[c.id] } : c); writeCache(similarOf ? similarQueryFor(similarOf, query) : query, n); return n; });
        } catch (e: any) {
            showToast(friendlyAIError(selectedProvider, selectedModel, e), 'error');
        } finally { setFaceBusy(false); setProgress(''); }
    };

    const toggleWatch = async (c: NicheChannel) => {
        if (watchedIds.has(c.id)) { await data.remove(c.id); showToast(`Đã bỏ theo dõi "${c.title}".`, 'info'); }
        else { await data.add(c); showToast(`Đã thêm "${c.title}" vào danh sách theo dõi.`, 'success'); }
    };

    const tabs: { id: Tab; label: string; icon: React.ReactNode; badge?: number }[] = [
        { id: 'find', label: 'Tìm ngách', icon: <Radar size={16} /> },
        { id: 'watch', label: `Theo dõi đối thủ (${data.watchlist.length})`, icon: <Bell size={16} />, badge: data.unseen },
        { id: 'formula', label: `Công thức & ý tưởng (${data.formulas.length})`, icon: <FlaskConical size={16} /> },
    ];

    return (
        <div className="max-w-7xl mx-auto space-y-5">
            <div>
                <h2 className="text-2xl font-bold">Săn ngách</h2>
                <p className="text-sm text-gray-500 dark:text-gray-400">Tìm kênh mới nổi trong ngách, học công thức thành công rồi tạo ý tưởng gốc cho kênh của bạn. Không sao chép nội dung của người khác.</p>
            </div>

            <div className="flex gap-1 border-b border-gray-200 dark:border-gray-700 overflow-x-auto">
                {tabs.map(t => (
                    <button key={t.id} onClick={() => setTab(t.id)}
                        className={`relative flex items-center gap-2 px-4 py-2 text-sm font-semibold whitespace-nowrap border-b-2 -mb-px ${tab === t.id ? 'border-primary text-primary' : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'}`}>
                        {t.icon}{t.label}
                        {!!t.badge && <span className="ml-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] flex items-center justify-center">{t.badge}</span>}
                    </button>
                ))}
            </div>

            {data.mode === 'local' && (
                <div className="p-3 rounded-lg bg-yellow-500/10 border border-yellow-500/30 text-sm text-yellow-800 dark:text-yellow-200 flex items-center gap-2">
                    <AlertTriangle size={16} /> Danh sách theo dõi và công thức đang lưu tạm trên trình duyệt này vì máy chủ chưa cho phép. Sau khi cập nhật Firestore Rules, dữ liệu sẽ tự chuyển lên đám mây.
                </div>
            )}

            {!ytKey && (
                <div className="flex items-center justify-between gap-4 p-4 rounded-lg bg-yellow-500/10 border border-yellow-500/30 text-yellow-800 dark:text-yellow-200">
                    <span className="flex items-center gap-2"><AlertTriangle size={18} /> Cần YouTube API key để tìm kênh.</span>
                    <button onClick={onOpenSettings} className="flex items-center gap-1 font-semibold underline"><Settings size={16} /> Mở Cài đặt</button>
                </div>
            )}

            {tab === 'find' && (
                <>
                    <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm space-y-3">
                        <div className="flex flex-col md:flex-row gap-2">
                            <div className="relative flex-1">
                                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                                <input
                                    value={query.keywords}
                                    onChange={e => setQ({ keywords: e.target.value })}
                                    onKeyDown={e => { if (e.key === 'Enter' && !loading) { setSimilarOf(null); setPrevResults(null); run(query); } }}
                                    placeholder="Từ khóa ngách, tối đa 3, cách nhau dấu phẩy. VD: lịch sử chiến tranh, bí ẩn khảo cổ"
                                    className={`${inputCls} pl-9`}
                                />
                            </div>
                            <button
                                onClick={() => { setSimilarOf(null); setPrevResults(null); run(query); }}
                                disabled={loading || !ytKey}
                                className="flex items-center justify-center gap-2 px-5 py-2 rounded-lg bg-primary text-white font-semibold hover:bg-primary-dark disabled:opacity-60"
                            >
                                {loading ? <Loader size={18} className="animate-spin" /> : <Radar size={18} />} Tìm kênh
                            </button>
                            {results.length > 0 && !loading && (
                                <button onClick={() => run(similarOf ? similarQueryFor(similarOf, query) : query, true)} className="px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm">Tìm lại (bỏ cache)</button>
                            )}
                        </div>

                        <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-sm">
                            <label className="space-y-1"><span className="text-xs text-gray-500">Video đăng trong</span>
                                <select value={query.videoPublishedWithinDays} onChange={e => setQ({ videoPublishedWithinDays: +e.target.value })} className={inputCls}>
                                    {[7, 14, 30, 60, 90, 180].map(d => <option key={d} value={d}>{d} ngày</option>)}
                                </select></label>
                            <label className="space-y-1"><span className="text-xs text-gray-500">Độ dài video</span>
                                <select value={query.videoDuration} onChange={e => setQ({ videoDuration: e.target.value as any })} className={inputCls}>
                                    <option value="any">Mọi độ dài</option><option value="long">Dài (&gt;20 phút)</option><option value="medium">4–20 phút</option><option value="short">Ngắn (&lt;4 phút)</option>
                                </select></label>
                            <label className="space-y-1"><span className="text-xs text-gray-500">Khu vực</span>
                                <select value={query.regionCode || ''} onChange={e => setQ({ regionCode: e.target.value })} className={inputCls}>
                                    <option value="">Toàn cầu</option><option value="VN">Việt Nam</option><option value="US">Mỹ</option><option value="GB">Anh</option><option value="IN">Ấn Độ</option><option value="DE">Đức</option><option value="JP">Nhật</option>
                                </select></label>
                            <label className="space-y-1"><span className="text-xs text-gray-500">Ngôn ngữ</span>
                                <select value={query.relevanceLanguage || ''} onChange={e => setQ({ relevanceLanguage: e.target.value })} className={inputCls}>
                                    <option value="">Bất kỳ</option><option value="vi">Tiếng Việt</option><option value="en">Tiếng Anh</option><option value="es">Tây Ban Nha</option><option value="de">Đức</option><option value="ja">Nhật</option>
                                </select></label>
                            <label className="space-y-1"><span className="text-xs text-gray-500">Độ sâu</span>
                                <select value={`${query.pagesPerKeyword}-${query.maxChannels}`} onChange={e => { const [p, m] = e.target.value.split('-').map(Number); setQ({ pagesPerKeyword: p as 1 | 2, maxChannels: m }); }} className={inputCls}>
                                    <option value="1-25">Nhanh (25 kênh)</option><option value="1-40">Vừa (40 kênh)</option><option value="2-80">Sâu (80 kênh)</option>
                                </select></label>
                        </div>
                        <div className="text-xs text-gray-500">Ước tính tốn khoảng {estimateQuota(query)} / 10.000 quota YouTube mỗi ngày. Kết quả được giữ 24 giờ để tìm lại không tốn quota.</div>
                    </div>

                    <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm">
                        <button onClick={() => setShowFilters(s => !s)} className="flex items-center gap-2 font-semibold text-sm"><SlidersHorizontal size={16} /> Bộ lọc kênh {showFilters ? '▲' : '▼'}</button>
                        {showFilters && (
                            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-2 mt-3 text-sm">
                                <label className="space-y-1"><span className="text-xs text-gray-500">Tuổi kênh tối đa</span>
                                    <select value={filters.maxChannelAgeDays} onChange={e => setF({ maxChannelAgeDays: +e.target.value })} className={inputCls}>
                                        <option value={30}>30 ngày</option><option value={90}>3 tháng</option><option value={180}>6 tháng</option><option value={365}>1 năm</option><option value={0}>Không giới hạn</option>
                                    </select></label>
                                <label className="space-y-1"><span className="text-xs text-gray-500">View trung bình ≥</span>
                                    <input type="number" min={0} step={1000} value={filters.minMedianViews} onChange={e => setF({ minMedianViews: +e.target.value })} className={inputCls} /></label>
                                <label className="space-y-1"><span className="text-xs text-gray-500">Sub tối thiểu</span>
                                    <input type="number" min={0} value={filters.minSubs} onChange={e => setF({ minSubs: +e.target.value })} className={inputCls} /></label>
                                <label className="space-y-1"><span className="text-xs text-gray-500">Sub tối đa (0 = bỏ qua)</span>
                                    <input type="number" min={0} value={filters.maxSubs} onChange={e => setF({ maxSubs: +e.target.value })} className={inputCls} /></label>
                                <label className="space-y-1"><span className="text-xs text-gray-500">Số video tối đa</span>
                                    <input type="number" min={0} value={filters.maxVideos} onChange={e => setF({ maxVideos: +e.target.value })} className={inputCls} /></label>
                                <label className="space-y-1"><span className="text-xs text-gray-500">View / sub ≥</span>
                                    <input type="number" min={0} step={0.5} value={filters.minViewsPerSub} onChange={e => setF({ minViewsPerSub: +e.target.value })} className={inputCls} /></label>
                                <label className="space-y-1"><span className="text-xs text-gray-500">Định dạng</span>
                                    <select value={filters.format} onChange={e => setF({ format: e.target.value as any })} className={inputCls}>
                                        <option value="any">Tất cả</option><option value="long">Video dài</option><option value="shorts">Shorts</option>
                                    </select></label>
                                <label className="space-y-1"><span className="text-xs text-gray-500">Kiếm tiền</span>
                                    <select value={filters.monetization} onChange={e => setF({ monetization: e.target.value as any })} className={inputCls}>
                                        <option value="any">Tất cả</option><option value="possible+">Gần đủ trở lên</option><option value="likely">Có thể đã bật</option>
                                    </select></label>
                                <label className="flex items-center gap-2 col-span-2 md:col-span-4 lg:col-span-8 text-sm">
                                    <input type="checkbox" checked={filters.facelessOnly} onChange={e => setF({ facelessOnly: e.target.checked })} />
                                    Chỉ kênh ẩn mặt (cần bấm "AI phân loại ẩn mặt" bên dưới)
                                    <button onClick={() => setFilters(() => { localStorage.setItem(FILTER_KEY, JSON.stringify(DEFAULT_FILTERS)); return DEFAULT_FILTERS; })} className="ml-auto text-xs underline text-gray-500">Đặt lại bộ lọc</button>
                                </label>
                            </div>
                        )}
                    </div>

                    {(loading || faceBusy) && progress && <div className="flex items-center gap-2 text-sm text-gray-500"><Loader size={16} className="animate-spin" /> {progress}</div>}
                    {error && <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-sm text-red-700 dark:text-red-300">{error}</div>}

                    {results.length > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-3 text-sm">
                                {similarOf && (
                                    <button onClick={backFromSimilar} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary/10 text-primary font-semibold">
                                        <ArrowLeft size={14} /> Kênh tương tự "{similarOf.title}" <X size={14} />
                                    </button>
                                )}
                                <span className="text-gray-500">Hiển thị {visible.length}/{results.length} kênh sau bộ lọc</span>
                            </div>
                            <button onClick={doFaceless} disabled={faceBusy || !aiKey} className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-primary text-primary text-sm font-semibold disabled:opacity-60">
                                {faceBusy ? <Loader size={14} className="animate-spin" /> : <EyeOff size={14} />} AI phân loại ẩn mặt
                            </button>
                        </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                        {visible.map(c => (
                            <NicheChannelCard key={c.id} c={c} watched={watchedIds.has(c.id)} busy={busy[c.id]}
                                onWatch={() => toggleWatch(c)} onSimilar={() => findSimilar(c)} onFormula={() => doFormula(c)} onDream100={() => setDreamFor(c)} />
                        ))}
                    </div>
                    {results.length > 0 && visible.length === 0 && !loading && (
                        <div className="text-center text-sm text-gray-500 py-8">Không kênh nào qua bộ lọc. Thử nới "Tuổi kênh tối đa" hoặc "View trung bình".</div>
                    )}
                </>
            )}

            {tab === 'watch' && (
                <WatchlistTab data={data} ytKey={ytKey} showToast={showToast}
                    onFormula={async (id) => {
                        const r = results.find(x => x.id === id);
                        if (r) return doFormula(r);
                        setBusy(b => ({ ...b, [id]: 'formula' }));
                        try { const [c] = await analyseChannels([id], ytKey); if (c) await doFormula(c); }
                        catch (e: any) { showToast(e?.message || String(e), 'error'); }
                        finally { setBusy(b => { const n = { ...b }; delete n[id]; return n; }); }
                    }}
                    busyIds={busy} />
            )}

            {tab === 'formula' && (
                <FormulaTab {...props} openId={openFormulaId} setOpenId={setOpenFormulaId} />
            )}

            {dreamFor && (
                <ChannelPicker
                    title="Thêm vào Dream 100"
                    description={`Thêm ${Math.min(3, dreamFor.recentVideos.length)} video nhiều view nhất của "${dreamFor.title}" vào Dream 100 của kênh bạn chọn, để nghiên cứu.`}
                    channels={ownChannels}
                    canUse={c => canManageChannel(c.id)}
                    confirmLabel="Thêm"
                    onCancel={() => setDreamFor(null)}
                    onConfirm={async (target) => {
                        const vids = [...dreamFor.recentVideos].sort((a, b) => b.views - a.views).slice(0, 3);
                        let ok = 0;
                        for (const v of vids) {
                            try { await onAddToDream100(target, `https://www.youtube.com/watch?v=${v.id}`); ok++; }
                            catch (e: any) { showToast(e?.message || String(e), 'error'); }
                        }
                        if (ok) showToast(`Đã thêm ${ok} video vào Dream 100 của "${target.name}".`, 'success');
                        setDreamFor(null);
                    }}
                />
            )}
        </div>
    );
};

import React, { useMemo, useState } from 'react';
import { Search, Loader, SlidersHorizontal, AlertTriangle, Settings, EyeOff, Radar, FlaskConical, Bell, X, ArrowLeft, Rocket, History, Trash2, FolderOpen, Cpu, Lightbulb, Bot, Link2, CheckCircle2 } from 'lucide-react';
import { AIModel, AIProvider, ApiKeys, Channel, User } from '../../types';
import {
    DEFAULT_FILTERS, NicheChannel, analyseChannels, NicheFilters, NicheQuery, applyFilters, estimateQuota, guessFaceless,
    splitKeywords, readCache, searchNiche, filterBreakdown, isClassified, similarQueryFor, writeCache, makeHistoryRecord, NicheSearchRecord,
} from '../../services/nicheService';
import { ChannelKit, checkHandles, generateChannelKit } from '../../services/channelKitService';
import { KitOptionsModal, KitTab } from './KitTab';
import { EngineTab, ScriptRequest } from './EngineTab';
import { IdeasTab } from './IdeasTab';
import { AutoRunTab } from './AutoRunTab';
import { LaunchBar } from './LaunchBar';
import { KeywordInput } from './KeywordInput';
import { LANGUAGE_NAMES, targetLanguage, translateKeywords } from '../../services/keywordTranslate';
import { newLaunch } from '../../services/launchService';
import { Project } from '../../types';
import { analyseFormula } from '../../services/styleFormulaService';
import { friendlyAIError } from '../../services/channelExpertReview';
import { NicheData } from './useWatchlist';
import { ChannelPicker, NicheChannelCard } from './NicheCards';
import { WatchlistTab } from './WatchlistTab';
import { resolveChannelInput } from '../../services/watchlistService';
import { ChannelAssessment, assessChannel } from '../../services/nicheService';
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
    onCreateChannelFromKit: (kit: ChannelKit, nameIndex: number) => Promise<string | null>;
    onUpdateChannelFromKit?: (kit: ChannelKit, nameIndex: number, targetChannelId?: string) => Promise<void>;
    onGoAutomation: (channelId?: string) => void;
    onOpenProject: (p: Project) => void;
    onIdeaDone: (channelId: string, ideaId: string) => Promise<void> | void;
    onSaveProjectDirect: (p: Project) => Promise<string | null>;
}

const DEFAULT_QUERY: NicheQuery = {
    keywords: '', videoPublishedWithinDays: 30, regionCode: '', relevanceLanguage: '',
    videoDuration: 'any', pagesPerKeyword: 1, maxChannels: 40,
};

const QUERY_KEY = 'ytbhub-niche-query';
const FILTER_KEY = 'ytbhub-niche-filters';
const load = <T,>(k: string, d: T): T => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return d; } };

type Tab = 'find' | 'watch' | 'kit' | 'engine' | 'ideas' | 'formula';

const inputCls = 'w-full p-2 rounded-lg bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm';

export const NicheHunter: React.FC<Props> = (props) => {
    const { channels, data, apiKeys, selectedProvider, selectedModel, onOpenSettings, showToast, canManageChannel, onAddToDream100 } = props;
    const ytKey = apiKeys.youtube || '';
    const aiKey = (apiKeys as any)[selectedProvider];
    const ai = { apiKeys, provider: selectedProvider, model: selectedModel };

    const [tab, setTab] = useState<Tab>('find');
    const [query, setQuery] = useState<NicheQuery>(() => load(QUERY_KEY, DEFAULT_QUERY));
    const [filters, setFilters] = useState<NicheFilters>(() => {
        const f: any = load(FILTER_KEY, DEFAULT_FILTERS);
        // migrate: the old "median views" threshold hid young channels with one viral video
        try { const raw = JSON.parse(localStorage.getItem(FILTER_KEY) || '{}'); if (raw.minBestViews === undefined) { f.minBestViews = raw.minMedianViews || DEFAULT_FILTERS.minBestViews; f.minMedianViews = 0; } } catch { /* ignore */ }
        return f;
    });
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
    const [openKitId, setOpenKitId] = useState<string | null>(null);
    const [kitFor, setKitFor] = useState<NicheChannel | null>(null);
    const [kitBusy, setKitBusy] = useState(false);
    const [kitProgress, setKitProgress] = useState('');
    const [showHistory, setShowHistory] = useState(false);
    const [engineCompetitor, setEngineCompetitor] = useState<string | null>(null);
    const openEngineBuilder = (id: string) => { setEngineCompetitor(null); setTimeout(() => setEngineCompetitor(id), 0); setTab('engine'); };


    const ownChannels = useMemo(() => channels, [channels]);
    const ownYtIds = useMemo(() => channels.map(c => c.ytProfile?.youtubeChannelId).filter(Boolean) as string[], [channels]);
    const [linkInput, setLinkInput] = useState('');
    const [linked, setLinked] = useState<NicheChannel | null>(null);
    const [linkBusy, setLinkBusy] = useState(false);
    const linkedShown = !!linked && results.some(r => r.id === linked.id);
    const assessment: ChannelAssessment | null = useMemo(() => (linked ? assessChannel(linked) : null), [linked]);
    // a pasted channel is always shown, whatever the filters say
    const visible = useMemo(() => { const v = applyFilters(results, filters); return linked && results.some(r => r.id === linked.id) && !v.some(x => x.id === linked.id) ? [linked, ...v] : v; }, [results, filters, linked]);
    const watchedIds = useMemo(() => new Set(data.watchlist.map(w => w.id)), [data.watchlist]);

    const setQ = (patch: Partial<NicheQuery>) => setQuery(q => { const n = { ...q, ...patch }; localStorage.setItem(QUERY_KEY, JSON.stringify(n)); return n; });
    const setF = (patch: Partial<NicheFilters>) => setFilters(f => { const n = { ...f, ...patch }; localStorage.setItem(FILTER_KEY, JSON.stringify(n)); return n; });

    const [translation, setTranslation] = useState<{ from: string[]; to: string[]; lang: string } | null>(null);

    const run = async (input: NicheQuery, force = false, simOf: NicheChannel | null = null) => {
        setError('');
        let q = input;
        const lang = targetLanguage(q.relevanceLanguage, q.regionCode);
        if (q.translate !== false && lang && lang !== 'vi') {
            try {
                const from = splitKeywords(q.keywords);
                const t = await translateKeywords(from, lang, ai);
                q = { ...q, searchKeywords: t.keywords.join(', ') };
                setTranslation(t.translated ? { from, to: t.keywords, lang } : null);
            } catch (e: any) { showToast(e?.message || String(e), 'error'); setTranslation(null); }
        } else { q = { ...q, searchKeywords: undefined }; setTranslation(null); }
        q = { ...q, prefilter: { maxChannelAgeDays: filters.maxChannelAgeDays, minSubs: filters.minSubs, maxSubs: filters.maxSubs, maxVideos: filters.maxVideos, minBestViews: filters.minBestViews, format: filters.format } };
        const cached = !force && readCache(q);
        if (cached) { setResults(cached); showToast('Dùng kết quả đã tìm trong 24 giờ qua (không tốn quota).', 'info'); return cached; }
        setLoading(true);
        try {
            const r = await searchNiche(q, ytKey, setProgress, ownYtIds);
            writeCache(q, r);
            setResults(r);
            if (r.length) data.addHistory(makeHistoryRecord(q, simOf ? r.filter(x => x.id !== simOf.id) : r, simOf)).catch(e => console.warn('history save failed', e));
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
        const r = await run(q, false, c);
        if (r) setResults(r.filter(x => x.id !== c.id));
        setBusy(b => { const n = { ...b }; delete n[c.id]; return n; });
    };

    /** Paste a channel (or one of its videos) → full analysis card + plain-language verdict (≈ 3–5 quota units). */
    const analyseLink = async () => {
        if (!linkInput.trim()) return;
        if (!ytKey) { showToast('Cần YouTube API key.', 'error'); return; }
        setLinkBusy(true); setError('');
        try {
            const id = await resolveChannelInput(linkInput, ytKey);
            const [c] = await analyseChannels([id], ytKey);
            if (!c) throw new Error('Không đọc được dữ liệu kênh này.');
            setSimilarOf(null); setPrevResults(null);
            setResults([c]); setLinked(c);
            data.addHistory(makeHistoryRecord({ ...query, keywords: `Link: ${c.title}` }, [c])).catch(e => console.warn('history save failed', e));
            showToast(`Đã phân tích kênh "${c.title}".`, 'success');
        } catch (e: any) { setError(e?.message || String(e)); }
        finally { setLinkBusy(false); }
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

    const launch = data.activeLaunch;
    const isCompetitor = (id: string) => !!launch?.competitorIds.includes(id);
    const toggleCompetitor = async (c: NicheChannel) => {
        let l = launch;
        if (!l) { l = await data.saveLaunch({ ...newLaunch(), keywords: query.keywords }); data.setActiveLaunchId(l.id); }
        if (l.competitorIds.includes(c.id)) {
            await data.saveLaunch({ ...l, competitorIds: l.competitorIds.filter(x => x !== c.id) });
            showToast(`Đã bỏ "${c.title}" khỏi danh sách đối thủ.`, 'info');
            return;
        }
        if (l.competitorIds.length >= 3) { showToast('Mỗi dự án chọn tối đa 3 đối thủ.', 'info'); return; }
        await data.saveLaunch({ ...l, keywords: l.keywords || query.keywords, competitorIds: [...l.competitorIds, c.id], competitorTitles: { ...l.competitorTitles, [c.id]: c.title } });
        if (!watchedIds.has(c.id)) await data.add(c);
        showToast(`Đã chọn "${c.title}" làm đối thủ và đưa vào danh sách theo dõi.`, 'success');
    };
    const removeCompetitor = async (id: string) => { if (launch) await data.saveLaunch({ ...launch, competitorIds: launch.competitorIds.filter(x => x !== id) }); };

    const toggleWatch = async (c: NicheChannel) => {
        if (watchedIds.has(c.id)) { await data.remove(c.id); showToast(`Đã bỏ theo dõi "${c.title}".`, 'info'); }
        else { await data.add(c); showToast(`Đã thêm "${c.title}" vào danh sách theo dõi.`, 'success'); }
    };

    /** Resolve a channel (from results, or fetch ≈2 quota units) then open the kit options. */
    const resolveChannel = async (id: string): Promise<NicheChannel | null> => {
        const r = results.find(x => x.id === id);
        if (r) return r;
        if (!ytKey) { showToast('Cần YouTube API key.', 'error'); return null; }
        try { const [c] = await analyseChannels([id], ytKey); return c || null; }
        catch (e: any) { showToast(e?.message || String(e), 'error'); return null; }
    };

    const openKit = async (idOrChannel: string | NicheChannel) => {
        if (!aiKey) { showToast(`Chưa có API key ${selectedProvider} trong Cài đặt.`, 'error'); return; }
        const c = typeof idOrChannel === 'string' ? await resolveChannel(idOrChannel) : idOrChannel;
        if (c) setKitFor(c);
    };

    const runKit = async (o: { market: 'vi-mixed' | 'en'; direction: string; useFormula: boolean }) => {
        if (!kitFor) return;
        setKitBusy(true);
        try {
            setKitProgress('AI đang soạn tên kênh, mô tả, tags, prompt ảnh…');
            const formula = o.useFormula ? data.formulas.find(f => f.sourceChannelId === kitFor.id) : null;
            let kit = await generateChannelKit(kitFor, { market: o.market, direction: o.direction, formula, myChannelNames: channels.map(c => c.name) }, ai);
            if (ytKey && kit.names.length) {
                setKitProgress('Đang kiểm tra handle trên YouTube…');
                kit = { ...kit, names: await checkHandles(kit.names, ytKey) };
            }
            await data.saveKit(kit);
            setOpenKitId(kit.id);
            setKitFor(null);
            setTab('kit');
            showToast('Đã tạo Bộ khởi tạo kênh.', 'success');
        } catch (e: any) {
            showToast(friendlyAIError(selectedProvider, selectedModel, e), 'error');
        } finally { setKitBusy(false); setKitProgress(''); }
    };

    const [reopening, setReopening] = useState<string | null>(null);
    const reopenHistory = async (h: NicheSearchRecord) => {
        if (h.expired) {
            setQuery(h.query); setShowHistory(false);
            showToast('Kết quả lần tìm này đã quá 30 ngày nên được xóa theo chính sách YouTube. Từ khóa đã được điền lại, bấm "Tìm kênh" để tìm mới.', 'info');
            return;
        }
        setReopening(h.id);
        const saved = h.results || await data.loadHistoryResults(h.id).catch(() => null);
        setReopening(null);
        if (!saved) { showToast('Không đọc được kết quả đã lưu của lần tìm này. Bấm "Tìm kênh" để tìm lại.', 'error'); setQuery(h.query); return; }
        // thumbnails are not stored (derived from the video id)
        const results = saved.map(c => ({ ...c, recentVideos: c.recentVideos.map(v => ({ ...v, thumbnailUrl: v.thumbnailUrl || `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg` })) }));
        setQuery(h.query);
        setResults(results);
        setSimilarOf(null); setPrevResults(null);
        setError('');
        setShowHistory(false);
        showToast(`Mở lại kết quả ngày ${new Date(h.at).toLocaleString('vi-VN')} (không tốn quota).`, 'info');
    };

    const tabs: { id: Tab; label: string; icon: React.ReactNode; badge?: number }[] = [
        { id: 'find', label: 'Tìm ngách', icon: <Radar size={16} /> },
        { id: 'watch', label: `Theo dõi đối thủ (${data.watchlist.length})`, icon: <Bell size={16} />, badge: data.unseen },
        { id: 'kit', label: `Lập kênh mới (${data.kits.length})`, icon: <Rocket size={16} /> },
        { id: 'engine', label: `Bộ máy kịch bản (${data.engines.length})`, icon: <Cpu size={16} /> },
        { id: 'ideas', label: 'Ý tưởng', icon: <Lightbulb size={16} /> },

        ...(data.formulas.length ? [{ id: 'formula' as Tab, label: `Công thức cũ (${data.formulas.length})`, icon: <FlaskConical size={16} /> }] : []),
    ];

    return (
        <div className="max-w-7xl mx-auto space-y-5">
            <div>
                <h2 className="text-2xl font-bold">Săn ngách</h2>
                <p className="text-sm text-gray-500 dark:text-gray-400">Tìm ngách, giải mã đối thủ, mở kênh mới và cho hệ thống tự viết kịch bản. Câu chữ luôn nguyên bản của kênh mình.</p>
            </div>

            <LaunchBar data={data} channels={channels} activeTab={tab} onGo={(t) => t === 'auto' ? props.onGoAutomation(launch?.channelId) : setTab(t as Tab)} onRemoveCompetitor={removeCompetitor} />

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

            <div className={tab === 'find' ? '' : 'hidden'}>
                <>
                    <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm space-y-3">
                        <div className="flex flex-col md:flex-row gap-2">
                            <KeywordInput value={query.keywords} disabled={loading} onChange={v => setQ({ keywords: v })}
                                onSubmit={() => { if (!loading) { setLinked(null); setSimilarOf(null); setPrevResults(null); run(query); } }} />
                            <button
                                onClick={() => { setLinked(null); setSimilarOf(null); setPrevResults(null); run(query); }}
                                disabled={loading || !ytKey}
                                className="flex items-center justify-center gap-2 px-5 py-2 rounded-lg bg-primary text-white font-semibold hover:bg-primary-dark disabled:opacity-60"
                            >
                                {loading ? <Loader size={18} className="animate-spin" /> : <Radar size={18} />} Tìm kênh
                            </button>
                            <button onClick={() => setShowHistory(s => !s)} className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-sm ${showHistory ? 'border-primary text-primary' : 'border-gray-300 dark:border-gray-600'}`}>
                                <History size={16} /> Lịch sử ({data.history.length})
                            </button>
                            {results.length > 0 && !loading && (
                                <button onClick={() => run(similarOf ? similarQueryFor(similarOf, query) : query, true, similarOf)} className="px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm">Tìm lại (bỏ cache)</button>
                            )}
                        </div>
                        <div className="flex flex-col md:flex-row gap-2 items-stretch">
                            <div className="relative flex-1">
                                <Link2 size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                                <input value={linkInput} onChange={e => setLinkInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !linkBusy) analyseLink(); }} disabled={linkBusy}
                                    placeholder="Hoặc dán link kênh muốn làm theo: youtube.com/@ten-kenh, /channel/UC… hoặc link một video của kênh"
                                    className="w-full pl-9 pr-3 py-2 rounded-lg bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 text-sm" />
                            </div>
                            <button onClick={analyseLink} disabled={linkBusy || !ytKey || !linkInput.trim()} className="flex items-center justify-center gap-2 px-5 py-2 rounded-lg border border-primary text-primary font-semibold hover:bg-primary/10 disabled:opacity-60">
                                {linkBusy ? <Loader size={18} className="animate-spin" /> : <Search size={18} />} Phân tích kênh
                            </button>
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
                                    <option value="">Toàn cầu</option><option value="VN">Việt Nam</option><option value="US">Mỹ</option><option value="GB">Anh</option><option value="CA">Canada</option><option value="AU">Úc</option><option value="IN">Ấn Độ</option><option value="DE">Đức</option><option value="FR">Pháp</option><option value="ES">Tây Ban Nha</option><option value="MX">Mexico</option><option value="BR">Brazil</option><option value="JP">Nhật</option><option value="KR">Hàn Quốc</option><option value="ID">Indonesia</option><option value="TH">Thái Lan</option>
                                </select></label>
                            <label className="space-y-1"><span className="text-xs text-gray-500">Ngôn ngữ</span>
                                <select value={query.relevanceLanguage || ''} onChange={e => setQ({ relevanceLanguage: e.target.value })} className={inputCls}>
                                    <option value="">Theo khu vực</option><option value="vi">Tiếng Việt</option><option value="en">Tiếng Anh</option><option value="es">Tây Ban Nha</option><option value="pt">Bồ Đào Nha</option><option value="fr">Pháp</option><option value="de">Đức</option><option value="ja">Nhật</option><option value="ko">Hàn</option><option value="id">Indonesia</option><option value="hi">Hindi</option>
                                </select></label>
                            <label className="space-y-1"><span className="text-xs text-gray-500">Độ sâu</span>
                                <select value={`${query.pagesPerKeyword}-${query.maxChannels}`} onChange={e => { const [p, m] = e.target.value.split('-').map(Number); setQ({ pagesPerKeyword: p as 1 | 2, maxChannels: m }); }} className={inputCls}>
                                    <option value="1-25">Nhanh (25 kênh)</option><option value="1-40">Vừa (40 kênh)</option><option value="2-80">Sâu (80 kênh)</option>
                                </select></label>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
                            <span className={estimateQuota(query) > 2000 ? 'text-yellow-700 dark:text-yellow-300' : ''}>
                                {splitKeywords(query.keywords).length} từ khóa · ước tính tốn khoảng {estimateQuota(query).toLocaleString('vi-VN')} / 10.000 quota YouTube mỗi ngày (mỗi từ khóa khoảng 200–300). Kết quả được giữ 24 giờ.
                            </span>
                            {targetLanguage(query.relevanceLanguage, query.regionCode) && targetLanguage(query.relevanceLanguage, query.regionCode) !== 'vi' && (
                                <label className="flex items-center gap-1">
                                    <input type="checkbox" checked={query.translate !== false} onChange={e => setQ({ translate: e.target.checked })} />
                                    Tự dịch từ khóa sang {LANGUAGE_NAMES[targetLanguage(query.relevanceLanguage, query.regionCode)] || 'ngôn ngữ đã chọn'}
                                </label>
                            )}
                        </div>
                        {translation && (
                            <div className="text-xs p-2 rounded-lg bg-blue-500/10 text-blue-800 dark:text-blue-200">
                                Đã tìm bằng {LANGUAGE_NAMES[translation.lang] || translation.lang}: {translation.from.map((f, i) => <span key={i} className="mr-2">“{f}” → <b>{translation.to[i]}</b>{i < translation.from.length - 1 ? ';' : ''}</span>)}
                            </div>
                        )}
                    </div>

                    {showHistory && (
                        <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm space-y-2">
                            <h3 className="font-bold flex items-center gap-2"><History size={16} /> Lịch sử tìm ngách</h3>
                            {data.history.length === 0 ? <p className="text-sm text-gray-500">Chưa có lần tìm nào được lưu.</p> : (
                                <div className="max-h-96 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-800">
                                    {data.history.map(h => (
                                        <div key={h.id} className="flex items-center gap-3 py-2 text-sm">
                                            <div className="flex-1 min-w-0">
                                                <div className="font-semibold truncate">{h.similarOf ? `Kênh tương tự "${h.similarOf.title}"` : h.query.keywords}</div>
                                                <div className="text-xs text-gray-500 truncate">
                                                    {new Date(h.at).toLocaleString('vi-VN')} · {h.resultCount} kênh · video {h.query.videoPublishedWithinDays} ngày{h.query.regionCode ? ` · ${h.query.regionCode}` : ''}{h.topChannels.length ? ` · ${h.topChannels.slice(0, 3).join(', ')}` : ''}
                                                </div>
                                            </div>
                                            <button onClick={() => reopenHistory(h)} disabled={!!reopening} className="flex items-center gap-1 px-2 py-1 rounded text-primary hover:bg-primary/10 disabled:opacity-50">{reopening === h.id ? <Loader size={14} className="animate-spin" /> : <FolderOpen size={14} />} Mở lại</button>
                                            <button onClick={() => { if (window.confirm('Xóa lần tìm này khỏi lịch sử?')) data.removeHistory(h.id); }} className="p-1 text-red-500 opacity-60 hover:opacity-100"><Trash2 size={14} /></button>
                                        </div>
                                    ))}
                                </div>
                            )}
                            <p className="text-xs text-gray-500">Lưu tối đa 60 lần tìm gần nhất. "Mở lại" hiển thị đúng kết quả lúc đó, không tốn quota; bấm "Tìm lại (bỏ cache)" nếu muốn số liệu mới.</p>
                        </div>
                    )}

                    <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm">
                        <button onClick={() => setShowFilters(s => !s)} className="flex items-center gap-2 font-semibold text-sm"><SlidersHorizontal size={16} /> Bộ lọc kênh {showFilters ? '▲' : '▼'}</button>
                        {showFilters && (
                            <div className="grid grid-cols-2 md:grid-cols-5 lg:grid-cols-9 gap-2 mt-3 text-sm">
                                <label className="space-y-1"><span className="text-xs text-gray-500">Tuổi kênh tối đa</span>
                                    <select value={filters.maxChannelAgeDays} onChange={e => setF({ maxChannelAgeDays: +e.target.value })} className={inputCls}>
                                        <option value={30}>30 ngày</option><option value={90}>3 tháng</option><option value={180}>6 tháng</option><option value={365}>1 năm</option><option value={0}>Không giới hạn</option>
                                    </select></label>
                                <label className="space-y-1"><span className="text-xs text-gray-500">Có video đạt ≥ (view)</span>
                                    <input type="number" min={0} step={1000} value={filters.minBestViews} onChange={e => setF({ minBestViews: +e.target.value })} className={inputCls} /></label>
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
                                <label className="flex items-center gap-2 col-span-2 md:col-span-5 lg:col-span-9 text-sm">
                                    <input type="checkbox" checked={filters.facelessOnly} onChange={e => setF({ facelessOnly: e.target.checked })} />
                                    Chỉ kênh ẩn mặt {results.length > 0 && !isClassified(results) ? <span className="text-yellow-700 dark:text-yellow-300">(chưa áp dụng — bấm "AI phân loại ẩn mặt" ở dưới trước)</span> : '(cần bấm "AI phân loại ẩn mặt" bên dưới)'}
                                    <button onClick={() => setFilters(() => { localStorage.setItem(FILTER_KEY, JSON.stringify(DEFAULT_FILTERS)); return DEFAULT_FILTERS; })} className="ml-auto text-xs underline text-gray-500">Đặt lại bộ lọc</button>
                                </label>
                            </div>
                        )}
                    </div>

                    {(loading || faceBusy) && progress && <div className="flex items-center gap-2 text-sm text-gray-500"><Loader size={16} className="animate-spin" /> {progress}</div>}
                    {error && <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-sm text-red-700 dark:text-red-300">{error}</div>}

                    {linkedShown && assessment && linked && (
                        <div className={`p-4 rounded-xl border space-y-3 ${assessment.verdict === 'good' ? 'bg-green-500/10 border-green-500/30' : assessment.verdict === 'ok' ? 'bg-yellow-500/10 border-yellow-500/30' : 'bg-red-500/10 border-red-500/30'}`}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2 font-semibold">
                                    {assessment.verdict === 'good' ? <CheckCircle2 size={18} className="text-green-600" /> : <AlertTriangle size={18} className={assessment.verdict === 'ok' ? 'text-yellow-600' : 'text-red-600'} />}
                                    "{linked.title}": {assessment.headline} <span className="text-xs font-normal text-gray-500">Điểm ngách {Math.round(linked.opportunityScore)}/100</span>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    <button onClick={() => toggleCompetitor(linked)} className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${isCompetitor(linked.id) ? 'bg-green-600 text-white' : 'bg-primary text-white'}`}>{isCompetitor(linked.id) ? '✓ Đã là đối thủ' : '+ Chọn làm đối thủ'}</button>
                                    <button onClick={() => toggleWatch(linked)} className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 text-sm">{watchedIds.has(linked.id) ? 'Bỏ theo dõi' : 'Theo dõi'}</button>
                                    <button onClick={() => findSimilar(linked)} disabled={!!busy[linked.id]} className="px-3 py-1.5 rounded-lg border border-primary text-primary text-sm font-semibold disabled:opacity-60">{busy[linked.id] === 'similar' ? 'Đang tìm…' : 'Tìm kênh tương tự'}</button>
                                </div>
                            </div>
                            <ul className="text-sm space-y-1 list-disc pl-5">{assessment.points.map((p, i) => <li key={i}>{p}</li>)}</ul>
                            {assessment.breakouts.length > 0 && (
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                                    {assessment.breakouts.map(v => (
                                        <a key={v.id} href={`https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noreferrer" className="flex gap-2 text-xs hover:underline">
                                            <img src={v.thumbnailUrl || `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`} alt="" className="w-24 aspect-video object-cover rounded" />
                                            <span className="line-clamp-3">{v.title}<span className="block text-gray-500">{v.views.toLocaleString('vi-VN')} view</span></span>
                                        </a>
                                    ))}
                                </div>
                            )}
                            <p className="text-xs text-gray-500">"Tìm kênh tương tự" tự rút từ khóa từ tiêu đề video của kênh này để tìm thêm đối thủ cùng ngách (tốn quota như một lần tìm ngách).</p>
                        </div>
                    )}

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
                                onWatch={() => toggleWatch(c)} onSimilar={() => findSimilar(c)} onFormula={() => openEngineBuilder(c.id)} onDream100={() => setDreamFor(c)} onKit={() => openKit(c)}
                                competitor={isCompetitor(c.id)} onCompetitor={() => toggleCompetitor(c)} />
                        ))}
                    </div>
                    {results.length > 0 && visible.length < results.length && !loading && (() => {
                        const bd = filterBreakdown(results, filters);
                        return (
                            <div className={`p-4 rounded-xl text-sm space-y-2 ${visible.length === 0 ? 'bg-yellow-500/10 border border-yellow-500/30' : 'bg-gray-50 dark:bg-gray-800/50'}`}>
                                <div className="font-semibold">{visible.length === 0 ? `Tìm thấy ${results.length} kênh nhưng bộ lọc đang ẩn hết.` : `Bộ lọc đang ẩn ${results.length - visible.length}/${results.length} kênh.`} Lý do:</div>
                                <div className="flex flex-wrap gap-2">
                                    {bd.map(b => (
                                        <button key={b.key} onClick={() => setF(b.reset)} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-light-card dark:bg-dark-card border border-gray-300 dark:border-gray-600 hover:border-primary">
                                            <b>{b.removed}</b> kênh {b.label} <span className="text-primary ml-1">· bỏ lọc này</span>
                                        </button>
                                    ))}
                                </div>
                                {visible.length === 0 && (
                                    <button onClick={() => setFilters(() => { const f = { ...DEFAULT_FILTERS, maxChannelAgeDays: 0, minMedianViews: 0, format: 'any' as const }; localStorage.setItem(FILTER_KEY, JSON.stringify(f)); return f; })}
                                        className="px-4 py-2 rounded-lg bg-primary text-white font-semibold">Xem tất cả {results.length} kênh</button>
                                )}
                            </div>
                        );
                    })()}
                </>
            </div>

            <div className={tab === 'watch' ? '' : 'hidden'}>
                <WatchlistTab data={data} ytKey={ytKey} showToast={showToast}
                    onFormula={(id) => openEngineBuilder(id)}
                    onOldFormula={async (id) => {
                        const r = results.find(x => x.id === id);
                        if (r) return doFormula(r);
                        setBusy(b => ({ ...b, [id]: 'formula' }));
                        try { const [c] = await analyseChannels([id], ytKey); if (c) await doFormula(c); }
                        catch (e: any) { showToast(e?.message || String(e), 'error'); }
                        finally { setBusy(b => { const n = { ...b }; delete n[id]; return n; }); }
                    }}
                    busyIds={busy} onKit={(id) => openKit(id)} />
            </div>

            <div className={tab === 'engine' ? '' : 'hidden'}>
                <EngineTab data={data} channels={channels} canManageChannel={canManageChannel} results={results}
                    apiKeys={apiKeys} selectedProvider={selectedProvider} selectedModel={selectedModel} showToast={showToast}
                    request={null} onRequestHandled={() => {}} onGoAutomation={props.onGoAutomation}
                    onOpenProject={props.onOpenProject} onIdeaDone={props.onIdeaDone} initialCompetitorId={engineCompetitor}
                    initialMyChannelId={launch?.channelId} defaultCompetitorId={launch?.competitorIds[0]} />
            </div>

            <div className={tab === 'formula' ? '' : 'hidden'}>
                <FormulaTab {...props} openId={openFormulaId} setOpenId={setOpenFormulaId} onKit={(id) => openKit(id)} />
            </div>

            <div className={tab === 'kit' ? '' : 'hidden'}>
                <div className="space-y-4">
                    {launch && launch.competitorIds.length > 0 && !launch.channelId && (
                        <div className="p-4 rounded-xl bg-primary/5 border border-primary/30 flex flex-wrap items-center justify-between gap-2 text-sm">
                            <span>Lập kênh mới từ ngách của đối thủ đã chọn:</span>
                            <div className="flex flex-wrap gap-2">
                                {launch.competitorIds.map(id => (
                                    <button key={id} onClick={() => openKit(id)} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary text-white font-semibold"><Rocket size={14} /> {launch.competitorTitles[id] || id}</button>
                                ))}
                            </div>
                        </div>
                    )}
                    <KitTab data={data} apiKeys={apiKeys} selectedProvider={selectedProvider} selectedModel={selectedModel} showToast={showToast}
                        openId={openKitId} setOpenId={setOpenKitId} onUpdateInHub={props.onUpdateChannelFromKit} hubChannels={channels}
                        onCreateInHub={async (kit, idx, asAnother) => {
                            const name = kit.names[idx]?.name || '';
                            const norm = (x: string) => x.trim().toLowerCase();
                            if (asAnother && channels.some(c => norm(c.name) === norm(name))
                                && !window.confirm(`Trong Hub đã có kênh tên "${name}". Vẫn tạo thêm một kênh cùng tên?`)) return null;
                            const id = await props.onCreateChannelFromKit(kit, idx);
                            if (id && launch && (asAnother || !launch.channelId)) {
                                // A new channel starts its own steps: no engine, ideas or scripts yet
                                const { engineId, ideasAdded, scriptsDone, ...rest } = launch;
                                await data.saveLaunch({ ...rest, channelId: id, kitId: kit.id, name: name || launch.name, ...(asAnother ? {} : { engineId, ideasAdded, scriptsDone }) } as any);
                                showToast(asAnother ? 'Dự án đã chuyển sang kênh mới. Bước tiếp: tạo Bộ máy kịch bản cho kênh mới.' : 'Đã gắn kênh mới vào dự án. Bước tiếp: tạo Bộ máy kịch bản.', 'info');
                            }
                            return id;
                        }} />
                </div>
            </div>

            <div className={tab === 'ideas' ? '' : 'hidden'}>
                <IdeasTab data={data} channels={channels} canManageChannel={canManageChannel} apiKeys={apiKeys} selectedProvider={selectedProvider} selectedModel={selectedModel}
                    showToast={showToast} onAddIdeas={props.onAddIdeas} defaultChannelId={launch?.channelId}
                    onSaved={(n, chId) => { if (launch && launch.channelId === chId) data.saveLaunch({ ...launch, ideasAdded: (launch.ideasAdded || 0) + n }); }} />
                {launch?.channelId && (
                    <div className="mt-4 p-4 rounded-xl bg-green-500/10 border border-green-500/30 flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span>Kênh đã có bộ máy và ý tưởng? Sang <b>Tự động hóa</b> để viết kịch bản và chạy hàng loạt.</span>
                        <button onClick={() => props.onGoAutomation(launch.channelId)} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-green-600 text-white font-semibold"><Bot size={15} /> Chuyển sang Tự động hóa</button>
                    </div>
                )}
            </div>



            {kitFor && (
                <KitOptionsModal channelTitle={kitFor.title} hasFormula={data.formulas.some(f => f.sourceChannelId === kitFor.id)}
                    busy={kitBusy} progress={kitProgress} onCancel={() => setKitFor(null)} onConfirm={runKit} />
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

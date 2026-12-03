import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Cpu, Loader, Plus, Trash2, Search, CheckCircle2, AlertTriangle, FileText, Play, Square, Copy, Download, Save, RefreshCw, PenLine, Flame, ChevronDown, ChevronUp } from 'lucide-react';
import { AIModel, AIProvider, ApiKeys, Channel, Project, ProjectStatus } from '../../types';
import { NicheData } from './useWatchlist';
import { NicheChannel } from '../../services/nicheService';
import { resolveChannelInput } from '../../services/watchlistService';
import {
    CompetitorScan, CompetitorVideo, ScriptEngine, WORDS_PER_MINUTE, buildEnginePrompts, countWords, decodeCompetitor,
    fetchTranscript, scanCompetitor, competitorLanguage, suggestMinutes, trimVideosForStore, upgradeMasterPrompt, UPGRADE_PRESET,
} from '../../services/competitorEngine';
import {
    ScriptDraft, WriterStage, draftScriptText, draftWords, writeChapter, runScriptPipeline, newDraft, StopError, draftToProject,
} from '../../services/scriptWriter';
import { friendlyAIError } from '../../services/channelExpertReview';
import { formatCompact } from '../channelDashboardUtils';
import { ThumbnailStudio } from './ThumbnailStudio';
import { analyseChapter } from '../../services/scriptQuality';
import { langLabel, wrongLanguage } from '../../services/langDetect';
import { ThumbStyle, analyseThumbStyle, pickThumbSources, thumbUrl } from '../../services/thumbStyle';

type Toast = (m: string, t: 'success' | 'error' | 'info') => void;

export interface ScriptRequest { channelId: string; title: string; brief?: string; ideaId?: string }

interface Props {
    data: NicheData;
    channels: Channel[];
    canManageChannel: (id: string) => boolean;
    results: NicheChannel[];
    apiKeys: ApiKeys;
    selectedProvider: AIProvider;
    selectedModel: AIModel;
    showToast: Toast;
    request: ScriptRequest | null;
    onRequestHandled: () => void;
    onOpenProject: (p: Project) => void;
    onIdeaDone: (channelId: string, ideaId: string) => void;
    initialCompetitorId?: string | null;
    initialMyChannelId?: string;
    defaultCompetitorId?: string;
    onGoAutomation?: (channelId?: string) => void;
}

const inputCls = 'w-full p-2 rounded-lg bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm';
const card = 'p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm';
/** Edits to an engine shared by the channel owner are sent for approval instead of being saved. */
const savedToastFor = (showToast: (m: string, t: 'success' | 'error' | 'info') => void) => (r: 'saved' | 'requested', msg: string) =>
    r === 'requested' ? showToast('Đây là bộ máy của chủ kênh: thay đổi đã được gửi, chủ kênh duyệt xong mới áp dụng.', 'info') : showToast(msg, 'success');

const DRAFT_KEY = 'ytbhub-script-draft';

/** Keeps the thumbnail small enough for one Firestore project document (≈450 KB). */
const shrinkDataUrl = async (url: string, maxChars = 450000): Promise<string> => {
    if (!url || url.length <= maxChars) return url;
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
    c.getContext('2d')!.drawImage(img, 0, 0, 1280, 720);
    let q = 0.85, out = c.toDataURL('image/jpeg', q);
    while (out.length > maxChars && q > 0.4) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
    return out;
};
const BUILDER_KEY = 'ytbhub-engine-builder';

const copyText = (t: string, toast: Toast, what = 'nội dung') => navigator.clipboard?.writeText(t).then(() => toast(`Đã sao chép ${what}.`, 'success'), () => toast('Không sao chép được.', 'error'));
const download = (text: string, name: string) => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
};
const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 60) || 'kich-ban';
const mins = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

// ======================= builder =======================

const EngineBuilder: React.FC<Props & { onDone: (e: ScriptEngine) => void; onCancel: () => void }> = (p) => {
    const { data, channels, canManageChannel, results, apiKeys, selectedProvider, selectedModel, showToast, onDone, onCancel, initialCompetitorId, initialMyChannelId, defaultCompetitorId } = p;
    const ytKey = apiKeys.youtube || '';
    const ai = { apiKeys, provider: selectedProvider, model: selectedModel };
    const myChannels = channels.filter(c => canManageChannel(c.id));
    const competitorOptions = useMemo(() => {
        const m = new Map<string, string>();
        data.watchlist.forEach(w => m.set(w.id, w.title));
        results.forEach(r => m.set(r.id, r.title));
        return Array.from(m.entries());
    }, [data.watchlist, results]);

    const saved = useMemo(() => { try { return JSON.parse(localStorage.getItem(BUILDER_KEY) || 'null'); } catch { return null; } }, []);
    const [competitorId, setCompetitorId] = useState(initialCompetitorId || saved?.competitorId || defaultCompetitorId || competitorOptions[0]?.[0] || '');
    const [link, setLink] = useState('');
    const [myId, setMyId] = useState(initialMyChannelId && myChannels.some(c => c.id === initialMyChannelId) ? initialMyChannelId : (saved?.myId && myChannels.some(c => c.id === saved.myId) ? saved.myId : (myChannels[0]?.id || '')));
    const keepDraft = saved && (!initialCompetitorId || saved.scan?.channelId === initialCompetitorId);
    const [scan, setScan] = useState<CompetitorScan | null>(keepDraft ? saved.scan : null);
    const [picked, setPicked] = useState<string[]>(keepDraft ? saved.picked || [] : []);
    const [tx, setTx] = useState<Record<string, { text: string; source?: string; error?: string; loading?: boolean }>>(keepDraft ? saved.tx || {} : {});
    const [minutes, setMinutes] = useState(keepDraft ? saved.minutes || 25 : 25);
    // autosave the draft (pasted transcripts are laborious to redo)
    useEffect(() => {
        try {
            if (!scan) return;
            const cleanTx = Object.fromEntries(Object.entries(tx).map(([k, v]: [string, any]) => [k, { text: v.text, source: v.source }]));
            localStorage.setItem(BUILDER_KEY, JSON.stringify({ competitorId, myId, scan, picked, tx: cleanTx, minutes }));
        } catch { /* storage full */ }
    }, [competitorId, myId, scan, picked, tx, minutes]);
    const [busy, setBusy] = useState('');
    const [showAll, setShowAll] = useState(false);

    const doScan = async () => {
        setBusy('Đang tìm 3 video bùng nổ mới nhất…');
        try {
            const id = link.trim() ? await resolveChannelInput(link, ytKey) : competitorId;
            if (!id) throw new Error('Chọn hoặc dán link kênh đối thủ.');
            const s = await scanCompetitor(id, ytKey);
            setScan(s); setPicked(s.pickedIds); setTx({});
            const avg = s.candidates.filter(v => s.pickedIds.includes(v.id)).reduce((a, v) => a + v.durationSec, 0) / Math.max(1, s.pickedIds.length) / 60;
            setMinutes(suggestMinutes(avg || 20));
        } catch (e: any) { showToast(e?.message || String(e), 'error'); }
        finally { setBusy(''); }
    };

    const videos = scan ? scan.candidates.filter(v => picked.includes(v.id)) : [];

    const getTranscripts = async () => {
        for (const v of videos) {
            if (tx[v.id]?.text) continue;
            setTx(m => ({ ...m, [v.id]: { text: '', loading: true } }));
            try {
                const r = await fetchTranscript(v, apiKeys, competitorLanguage(scan?.candidates || []));
                setTx(m => ({ ...m, [v.id]: { text: r.text, source: r.source } }));
            } catch (e: any) {
                setTx(m => ({ ...m, [v.id]: { text: '', error: e?.message || String(e) } }));
            }
        }
    };

    const ready = videos.length > 0 && videos.every(v => countWords(tx[v.id]?.text || '') > 100);

    const build = async () => {
        const mine = channels.find(c => c.id === myId);
        if (!scan) { showToast('Chọn kênh đối thủ và bấm quét trước.', 'error'); return; }
        if (!mine) {
            showToast(myChannels.length
                ? 'Chọn "Kênh của anh" ở bước 1 trước khi giải mã.'
                : 'Tài khoản này chưa có kênh của riêng mình. Tạo kênh ở bước "Lập kênh mới" (hoặc thêm kênh trong Dự án), rồi quay lại giải mã.', 'error');
            return;
        }
        if (!ready) { showToast('Mỗi video đã chọn cần có lời thoại (ít nhất 100 chữ). Dán phụ đề vào ô của từng video.', 'error'); return; }
        try {
            const vids: CompetitorVideo[] = videos.map(v => ({ ...v, transcript: tx[v.id].text, transcriptSource: (tx[v.id].source as any) || 'manual' }));
            setBusy('AI đang giải mã cách đối thủ viết (1–2 phút)…');
            const decode = await decodeCompetitor(scan, vids, ai);
            setBusy('AI đang đóng gói thành Prompt chuẩn cho kênh của anh…');
            const lang = competitorLanguage([...vids, ...scan.candidates]);  // follow the competitor's own language
            const prompts = await buildEnginePrompts(decode, { name: mine.name, dna: mine.dna }, { targetMinutes: minutes, language: lang }, ai);
            setBusy('AI đang nhìn kỹ thumbnail các video bùng nổ để học phong cách…');
            let thumbStyle: ThumbStyle | undefined;
            try { thumbStyle = await analyseThumbStyle(scan.channelTitle, pickThumbSources(videos, scan.candidates), lang, ai); }
            catch (e: any) { showToast(`Chưa học được phong cách thumbnail (${e?.message || e}). Có thể học lại trong bộ máy.`, 'info'); }
            const now = new Date().toISOString();
            const existing = data.engines.find(e => e.competitorChannelId === scan.channelId && e.myChannelId === mine.id);
            const engine: ScriptEngine = {
                id: existing?.id || `eng-${scan.channelId}-${mine.id}`,
                createdAt: existing?.createdAt || now, updatedAt: now,
                competitorChannelId: scan.channelId, competitorTitle: scan.channelTitle, competitorHandle: scan.handle,
                myChannelId: mine.id, myChannelName: mine.name,
                targetMinutes: minutes, language: lang,
                videos: trimVideosForStore(vids), decode, prompts,
                provider: selectedProvider, model: selectedModel,
                thumbStyle: thumbStyle || existing?.thumbStyle,
            };
            await data.saveEngine(engine);
            try { localStorage.removeItem(BUILDER_KEY); } catch { /* ignore */ }
            showToast(`Đã tạo bộ máy kịch bản từ "${scan.channelTitle}" cho kênh "${mine.name}".`, 'success');
            onDone(engine);
        } catch (e: any) {
            showToast(friendlyAIError(selectedProvider, selectedModel, e), 'error');
        } finally { setBusy(''); }
    };

    const toggle = (id: string) => setPicked(ps => ps.includes(id) ? ps.filter(x => x !== id) : ps.length >= 3 ? ps : [...ps, id]);

    return (
        <div className="space-y-4">
            <div className={`${card} space-y-3`}>
                <h3 className="font-bold">1. Chọn kênh đối thủ và kênh của anh</h3>
                <div className="grid md:grid-cols-2 gap-3 text-sm">
                    <label className="space-y-1"><span className="text-xs text-gray-500">Kênh đối thủ (đang theo dõi / vừa tìm)</span>
                        <select value={competitorId} onChange={e => setCompetitorId(e.target.value)} className={inputCls}>
                            {competitorOptions.length === 0 && <option value="">— chưa có, dán link bên dưới —</option>}
                            {competitorOptions.map(([id, t]) => <option key={id} value={id}>{t}</option>)}
                        </select></label>
                    <label className="space-y-1"><span className="text-xs text-gray-500">Kênh của anh sẽ dùng bộ máy này</span>
                        <select value={myId} onChange={e => setMyId(e.target.value)} className={inputCls}>
                            {myChannels.map(c => <option key={c.id} value={c.id}>{c.name}{(c.dna || '').length < 50 ? ' (chưa có DNA)' : ''}</option>)}
                        </select></label>
                    <label className="space-y-1 md:col-span-2"><span className="text-xs text-gray-500">Hoặc dán link kênh đối thủ</span>
                        <input value={link} onChange={e => setLink(e.target.value)} placeholder="https://www.youtube.com/@ten-kenh" className={inputCls} /></label>
                </div>
                <div className="flex gap-2">
                    <button onClick={doScan} disabled={!!busy || !ytKey || (!competitorId && !link.trim())} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white font-semibold text-sm disabled:opacity-60">
                        {busy && !scan ? <Loader size={15} className="animate-spin" /> : <Search size={15} />} Tìm 3 video bùng nổ mới nhất
                    </button>
                    <button onClick={onCancel} className="px-4 py-2 rounded-lg text-sm hover:bg-gray-200 dark:hover:bg-gray-700">Hủy</button>
                </div>
            </div>

            {scan && (
                <div className={`${card} space-y-3`}>
                    <div className="flex items-center justify-between">
                        <h3 className="font-bold">2. Video được chọn ({picked.length}/3) — "{scan.channelTitle}"</h3>
                        <span className="text-xs text-gray-500">View thường lệ: {formatCompact(scan.medianViews, 'vi')}</span>
                    </div>
                    {scan.note && <p className="text-xs text-yellow-700 dark:text-yellow-300 flex gap-1"><AlertTriangle size={13} className="mt-0.5" /> {scan.note}</p>}
                    <div className="space-y-2">
                        {(showAll ? scan.candidates : scan.candidates.filter(v => picked.includes(v.id) || v.breakout).slice(0, 12)).map(v => {
                            const on = picked.includes(v.id);
                            const t = tx[v.id];
                            return (
                                <div key={v.id} className={`rounded-lg border p-2 ${on ? 'border-primary bg-primary/5' : 'border-gray-200 dark:border-gray-700'}`}>
                                    <label className="flex gap-3 items-start cursor-pointer">
                                        <input type="checkbox" className="mt-1" checked={on} onChange={() => toggle(v.id)} />
                                        <img src={v.thumbnailUrl} alt="" className="w-28 aspect-video object-cover rounded shrink-0" />
                                        <div className="min-w-0 text-sm flex-1">
                                            <a href={`https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noreferrer" className="font-semibold hover:text-primary line-clamp-2">{v.title}</a>
                                            <div className="text-xs text-gray-500">{new Date(v.publishedAt).toLocaleDateString('vi-VN')} · {mins(v.durationSec)} · {formatCompact(v.views, 'vi')} view · {v.fresh ? <span className="text-gray-400">mới đăng, chưa đủ 7 ngày để so</span> : <span className={v.breakout ? 'text-orange-600 font-semibold' : ''}>{v.breakout && <Flame size={11} className="inline -mt-0.5" />} x{v.ratio.toFixed(1)} so với thường lệ</span>}</div>
                                            {on && t && (
                                                <div className="text-xs mt-1">
                                                    {t.loading && <span className="flex items-center gap-1 text-gray-500"><Loader size={11} className="animate-spin" /> Đang lấy lời thoại…</span>}
                                                    {t.text && <span className="flex items-center gap-1 text-green-600"><CheckCircle2 size={12} /> {countWords(t.text)} chữ lời thoại ({t.source === 'auto' ? 'phụ đề YouTube' : t.source === 'ai' ? 'Gemini chép lại' : 'anh dán'})</span>}
                                                    {t.error && <span className="text-red-500" title={t.error}>Không lấy tự động được{/429|quota/i.test(t.error) ? ' (key Gemini đã hết lượt miễn phí hôm nay)' : /bot|sign in/i.test(t.error) ? ' (YouTube chặn máy chủ)' : ''}. Anh dán phụ đề vào ô bên dưới.</span>}
                                                </div>
                                            )}
                                        </div>
                                    </label>
                                    {on && (
                                        <div className="mt-2 space-y-1">
                                            <div className="flex items-center justify-between text-xs">
                                                <span className="font-semibold">Lời thoại / phụ đề video này</span>
                                                <span className={countWords(t?.text || '') > 100 ? 'text-green-600' : 'text-gray-500'}>{countWords(t?.text || '').toLocaleString('vi-VN')} chữ{countWords(t?.text || '') > 0 && countWords(t?.text || '') <= 100 ? ' (cần trên 100 chữ)' : ''}</span>
                                            </div>
                                            <textarea value={t?.text || ''} disabled={t?.loading}
                                                onChange={e => setTx(m => ({ ...m, [v.id]: { text: e.target.value, source: 'manual' } }))} rows={5}
                                                placeholder="Dán phụ đề vào đây. Cách lấy: mở video trên YouTube → bấm '...thêm' ở phần mô tả → 'Hiện bản chép lời' → bấm ⋮ ở khung bản chép lời → tắt 'Mốc thời gian' → bôi đen toàn bộ chữ → Ctrl+C → dán vào đây (Ctrl+V)."
                                                className={inputCls} />
                                            <a href={`https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noreferrer" className="text-xs text-primary">Mở video trên YouTube để lấy phụ đề ↗</a>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                    <button onClick={() => setShowAll(s => !s)} className="text-xs text-primary flex items-center gap-1">{showAll ? <ChevronUp size={13} /> : <ChevronDown size={13} />} {showAll ? 'Thu gọn' : `Xem tất cả ${scan.candidates.length} video để đổi lựa chọn`}</button>
                    <div className="flex flex-wrap items-center gap-2">
                        <button onClick={getTranscripts} disabled={!!busy || picked.length === 0} className="flex items-center gap-2 px-4 py-2 rounded-lg border border-primary text-primary font-semibold text-sm disabled:opacity-60">
                            <FileText size={15} /> Thử lấy phụ đề tự động
                        </button>
                        <span className="text-xs text-gray-500">Không bắt buộc. Anh có thể dán phụ đề trực tiếp vào ô của từng video ở trên.</span>
                    </div>
                </div>
            )}

            {scan && (
                <div className={`${card} space-y-3`}>
                    <h3 className="font-bold">3. Giải mã & tạo Prompt chuẩn</h3>
                    <div className="flex flex-wrap items-end gap-3 text-sm">
                        <label className="space-y-1"><span className="text-xs text-gray-500">Thời lượng video của mình (phút)</span>
                            <input type="number" min={5} max={90} value={minutes} onChange={e => setMinutes(+e.target.value || 25)} className={`${inputCls} w-32`} /></label>
                        <span className="text-xs text-gray-500 pb-2">≈ {(minutes * WORDS_PER_MINUTE).toLocaleString('vi-VN')} chữ ({WORDS_PER_MINUTE} chữ/phút). Đối thủ trung bình {Math.round(videos.reduce((a, v) => a + v.durationSec, 0) / Math.max(1, videos.length) / 60)} phút.</span>
                    </div>
                    {!myChannels.length && <p className="text-sm text-yellow-700 dark:text-yellow-300">Tài khoản này chưa có kênh của riêng mình. Tạo kênh ở bước "Lập kênh mới" (hoặc thêm kênh trong Dự án) để gắn bộ máy kịch bản cho kênh đó.</p>}
                    {myChannels.length > 0 && !ready && <p className="text-sm text-yellow-700 dark:text-yellow-300">Còn {videos.filter(v => countWords(tx[v.id]?.text || '') <= 100).length} video chưa có lời thoại (cần ít nhất 100 chữ mỗi video).</p>}
                    <button onClick={build} disabled={!!busy} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white font-semibold text-sm disabled:opacity-60">
                        {busy && scan ? <Loader size={15} className="animate-spin" /> : <Cpu size={15} />} Giải mã & tạo Prompt chuẩn
                    </button>
                    {!ready && <p className="text-xs text-gray-500">Cần đủ lời thoại của các video đã chọn.</p>}
                    {busy && scan && <p className="text-sm text-gray-500 flex items-center gap-2"><Loader size={14} className="animate-spin" /> {busy}</p>}
                </div>
            )}
        </div>
    );
};

// ======================= engine view =======================

const List: React.FC<{ title: string; items: string[] }> = ({ title, items }) => items.length ? (
    <div><h4 className="font-semibold text-sm">{title}</h4><ul className="list-disc pl-5 text-sm">{items.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
) : null;

export const EngineView: React.FC<{ engine: ScriptEngine; data: NicheData; showToast: Toast; onWrite: () => void; onRebuild: () => void; ai: { apiKeys: ApiKeys; provider: AIProvider; model: AIModel }; dna?: string }> = ({ engine, data, showToast, onWrite, onRebuild, ai, dna }) => {
    const [tab, setTab] = useState<'prompt' | 'thumb' | 'decode'>('prompt');
    const [master, setMaster] = useState(engine.prompts.masterPrompt);
    const [titleP, setTitleP] = useState(engine.prompts.titlePrompt);
    const [thumbP, setThumbP] = useState(engine.prompts.thumbnailPrompt);
    const [packP, setPackP] = useState(engine.prompts.packagePrompt);
    const [minutes, setMinutes] = useState(engine.targetMinutes);
    const [instruction, setInstruction] = useState('');
    const [upgrading, setUpgrading] = useState(false);
    useEffect(() => { setMaster(engine.prompts.masterPrompt); setTitleP(engine.prompts.titlePrompt); setThumbP(engine.prompts.thumbnailPrompt); setPackP(engine.prompts.packagePrompt); setMinutes(engine.targetMinutes); }, [engine.id, engine.updatedAt]);
    const dirty = master !== engine.prompts.masterPrompt || titleP !== engine.prompts.titlePrompt || thumbP !== engine.prompts.thumbnailPrompt || packP !== engine.prompts.packagePrompt || minutes !== engine.targetMinutes;
    const d = engine.decode;
    const save = async () => {
        const r = await data.saveEngine({ ...engine, targetMinutes: minutes, prompts: { ...engine.prompts, masterPrompt: master, titlePrompt: titleP, thumbnailPrompt: thumbP, packagePrompt: packP }, updatedAt: new Date().toISOString() });
        savedToastFor(showToast)(r, 'Đã lưu bộ câu lệnh của kênh.');
    };
    const promptsWrongLang = wrongLanguage(`${engine.prompts.masterPrompt} ${engine.prompts.titlePrompt}`, engine.language);
    const relang = async () => {
        setUpgrading(true);
        try {
            const pr = await buildEnginePrompts(engine.decode, { name: engine.myChannelName, dna }, { targetMinutes: minutes, language: engine.language }, ai);
            const r = await data.saveEngine({ ...engine, prompts: pr, updatedAt: new Date().toISOString() });
            savedToastFor(showToast)(r, `Đã viết lại bộ câu lệnh bằng ${langLabel(engine.language)}.`);
        } catch (e: any) { showToast(friendlyAIError(ai.provider, ai.model, e), 'error'); }
        finally { setUpgrading(false); }
    };
    const upgrade = async () => {
        setUpgrading(true);
        try { setMaster(await upgradeMasterPrompt(engine, master, instruction, ai)); showToast('AI đã nâng cấp prompt. Xem lại rồi bấm "Lưu".', 'info'); }
        catch (e: any) { showToast(friendlyAIError(ai.provider, ai.model, e), 'error'); }
        finally { setUpgrading(false); }
    };

    return (
        <div className="space-y-4">
            {engine.sharedOwnerId && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/40 text-sm text-amber-900 dark:text-amber-200">
                    Đây là Bộ máy kịch bản của chủ kênh{engine.sharedOwnerName ? ` (${engine.sharedOwnerName})` : ''}. Bạn dùng được để viết và chạy tự động; mọi thay đổi câu lệnh sẽ được gửi cho chủ kênh duyệt rồi mới áp dụng.
                </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h3 className="text-lg font-bold">Bộ máy: "{engine.myChannelName}" ← học từ "{engine.competitorTitle}"</h3>
                    <p className="text-xs text-gray-500">Ngôn ngữ: <b>{langLabel(engine.language)}</b> (theo kênh đối thủ) · Đối thủ trung bình {d.avgMinutes} phút → mình {engine.targetMinutes} phút · cập nhật {new Date(engine.updatedAt).toLocaleString('vi-VN')}</p>
                </div>
                <div className="flex gap-2">
                    <button onClick={onRebuild} className="flex items-center gap-1 px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm"><RefreshCw size={14} /> Phân tích lại</button>
                    <button onClick={onWrite} className="flex items-center gap-1 px-4 py-2 rounded-lg bg-primary text-white text-sm font-semibold"><PenLine size={15} /> Viết kịch bản</button>
                </div>
            </div>
            {promptsWrongLang && (
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-yellow-500/10 border border-yellow-500/40 text-sm">
                    <span className="flex items-center gap-2"><AlertTriangle size={16} className="text-yellow-600" /> Bộ câu lệnh này đang sai ngôn ngữ: kênh đối thủ dùng <b>{langLabel(engine.language)}</b>.</span>
                    <button onClick={relang} disabled={upgrading} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-yellow-600 text-white text-sm font-semibold disabled:opacity-50">{upgrading ? <Loader size={14} className="animate-spin" /> : <RefreshCw size={14} />} Viết lại bằng {langLabel(engine.language)}</button>
                </div>
            )}
            <div className="flex gap-1 border-b border-gray-200 dark:border-gray-700">
                {[['prompt', 'Prompt chuẩn'], ['thumb', engine.thumbStyle ? 'Phong cách thumbnail' : 'Phong cách thumbnail (chưa học)'], ['decode', 'Giải mã đối thủ']].map(([id, l]) => (
                    <button key={id} onClick={() => setTab(id as any)} className={`px-3 py-2 text-sm font-semibold border-b-2 -mb-px ${tab === id ? 'border-primary text-primary' : 'border-transparent text-gray-500'}`}>{l}</button>
                ))}
            </div>
            {tab === 'prompt' ? (
                <div className={`${card} space-y-3`}>
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-sm text-gray-500">Bộ câu lệnh riêng của kênh — anh sửa trực tiếp được. {'{{TITLE}}'} sẽ được thay bằng tiêu đề video.</span>
                        <div className="flex items-center gap-2">
                            <label className="text-xs flex items-center gap-1">Thời lượng <input type="number" min={5} max={90} value={minutes} onChange={e => setMinutes(+e.target.value || engine.targetMinutes)} className="w-16 p-1 rounded bg-gray-100 dark:bg-gray-800" /> phút</label>
                            <button onClick={() => copyText(master, showToast, 'Prompt chuẩn')} className="p-2 rounded hover:bg-gray-200 dark:hover:bg-gray-700"><Copy size={15} /></button>
                            <button onClick={save} disabled={!dirty} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-green-600 text-white text-sm disabled:opacity-40"><Save size={14} /> Lưu</button>
                        </div>
                    </div>
                    <h4 className="font-semibold text-sm">Prompt viết kịch bản</h4>
                    <textarea value={master} onChange={e => setMaster(e.target.value)} rows={20} className={`${inputCls} font-mono text-xs leading-relaxed`} />
                    <div className="flex flex-col md:flex-row gap-2">
                        <input value={instruction} onChange={e => setInstruction(e.target.value)} placeholder="Muốn nâng cấp thế nào? VD: thêm nhiều đối thoại nhân vật, hook gây sốc hơn, giọng trầm ấm kiểu kể chuyện đêm khuya…" className={`${inputCls} flex-1`} />
                        <button onClick={upgrade} disabled={upgrading} className="flex items-center justify-center gap-1 px-3 py-2 rounded-lg border border-primary text-primary text-sm font-semibold disabled:opacity-60">
                            {upgrading ? <Loader size={14} className="animate-spin" /> : <RefreshCw size={14} />} Nâng cấp bằng AI
                        </button>
                        <button onClick={() => { setInstruction(UPGRADE_PRESET); }} disabled={upgrading} title="Điền sẵn yêu cầu: an toàn nhất, chống chung chung, chống lặp, giữ chân tối đa" className="flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-primary/10 text-primary text-sm font-semibold disabled:opacity-60">
                            Mẫu "an toàn & cuốn hút nhất"
                        </button>
                    </div>
                    <div className="grid md:grid-cols-3 gap-3 text-sm">
                        <label className="space-y-1"><span className="font-semibold">Công thức tiêu đề</span><textarea value={titleP} onChange={e => setTitleP(e.target.value)} rows={6} className={`${inputCls} text-xs`} /></label>
                        <label className="space-y-1"><span className="font-semibold">Quy tắc thumbnail</span><textarea value={thumbP} onChange={e => setThumbP(e.target.value)} rows={6} className={`${inputCls} text-xs`} /></label>
                        <label className="space-y-1"><span className="font-semibold">Mô tả, tags, hashtag</span><textarea value={packP} onChange={e => setPackP(e.target.value)} rows={6} className={`${inputCls} text-xs`} /></label>
                    </div>
                    <div className="text-sm"><h4 className="font-semibold">Khung kịch bản</h4><ul className="text-xs space-y-0.5">{engine.prompts.outlineTemplate.map((o, i) => <li key={i}><b>{o.sharePct}%</b> {o.part} — {o.purpose}</li>)}</ul></div>
                    <p className="text-xs text-gray-500">Dù prompt viết thế nào, app luôn tự áp dụng: quy tắc chống chung chung, chống lặp, an toàn nội dung; kiểm tra chất lượng từng chương (câu lặp, sáo ngữ, câu thiếu chi tiết) và tự viết lại chương kém; làm sạch kịch bản cho tool đọc giọng (số thành chữ, bỏ ghi chú, mỗi câu một dòng).</p>
                </div>
            ) : tab === 'thumb' ? (
                <ThumbStyleView engine={engine} data={data} showToast={showToast} ai={ai} />
            ) : (
                <div className={`${card} space-y-3`}>
                    <p className="text-sm">{d.summary}</p>
                    <div className="grid md:grid-cols-2 gap-4 text-sm">
                        <div><h4 className="font-semibold">Hook</h4><p>{d.hookFormula}</p></div>
                        <div><h4 className="font-semibold">Nhịp & giọng</h4><p>{d.pacing} — {d.voice}</p></div>
                        <div><h4 className="font-semibold">Cách dạy kiến thức</h4><p>{d.educationalApproach}</p></div>
                        <div><h4 className="font-semibold">Cách giải trí</h4><p>{d.entertainmentApproach}</p></div>
                        <div className="md:col-span-2"><h4 className="font-semibold">Cấu trúc</h4>
                            <ul className="text-sm space-y-0.5">{d.structureTemplate.map((s, i) => <li key={i}><b>{s.sharePct}% {s.part}:</b> {s.purpose} <span className="text-gray-500">({s.techniques})</span></li>)}</ul></div>
                        <List title="Hệ thống giữ chân" items={d.retentionSystem} />
                        <List title="Công thức tiêu đề" items={d.titleFormula} />
                        <List title="Công thức thumbnail" items={d.thumbnailFormula} />
                        <div><h4 className="font-semibold">Mô tả & tags</h4><p>{d.descriptionFormula}</p><p className="text-gray-500">{d.tagsPattern}</p></div>
                        <List title="Điểm yếu của đối thủ" items={d.weaknesses} />
                        <List title="Cơ hội nâng cấp" items={d.upgradeOpportunities} />
                    </div>
                    <div>
                        <h4 className="font-semibold text-sm">3 video đã phân tích</h4>
                        {engine.videos.map(v => {
                            const pv = d.perVideo.find(x => x.videoId === v.id);
                            return <div key={v.id} className="text-sm py-1"><a href={`https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noreferrer" className="font-semibold hover:text-primary">{v.title}</a> <span className="text-xs text-gray-500">x{v.ratio.toFixed(1)} · {formatCompact(v.views, 'vi')} view</span>{pv && <div className="text-xs text-gray-500">{pv.whyItWorked}</div>}</div>;
                        })}
                    </div>
                </div>
            )}
        </div>
    );
};

// ======================= thumbnail style =======================

const ThumbStyleView: React.FC<{ engine: ScriptEngine; data: NicheData; showToast: Toast; ai: { apiKeys: ApiKeys; provider: AIProvider; model: AIModel } }> = ({ engine, data, showToast, ai }) => {
    const t = engine.thumbStyle;
    const [busy, setBusy] = useState(false);
    const [tpl, setTpl] = useState(t?.promptTemplate || '');
    useEffect(() => { setTpl(t?.promptTemplate || ''); }, [t?.analysedAt]);
    const learn = async () => {
        setBusy(true);
        try {
            let pool = engine.videos;
            let cands: any[] = [];
            if (ai.apiKeys.youtube) {
                try { const sc = await scanCompetitor(engine.competitorChannelId, ai.apiKeys.youtube); cands = sc.candidates; } catch { /* use stored videos */ }
            }
            const st = await analyseThumbStyle(engine.competitorTitle, pickThumbSources(pool, cands), engine.language, ai);
            const r = await data.saveEngine({ ...engine, thumbStyle: st, updatedAt: new Date().toISOString() });
            savedToastFor(showToast)(r, `Đã học phong cách từ ${st.sources.length} thumbnail bùng nổ.`);
        } catch (e: any) { showToast(friendlyAIError(ai.provider, ai.model, e), 'error'); }
        finally { setBusy(false); }
    };
    const saveTpl = async () => {
        if (!t) return;
        const r = await data.saveEngine({ ...engine, thumbStyle: { ...t, promptTemplate: tpl }, updatedAt: new Date().toISOString() });
        savedToastFor(showToast)(r, 'Đã lưu mẫu prompt thumbnail.');
    };
    const learnBtn = (
        <button onClick={learn} disabled={busy} className="flex items-center gap-1 px-3 py-2 rounded-lg bg-primary text-white text-sm font-semibold disabled:opacity-50">
            {busy ? <Loader size={14} className="animate-spin" /> : <RefreshCw size={14} />} {t ? 'Học lại từ thumbnail bùng nổ' : 'Học phong cách thumbnail của đối thủ'}
        </button>
    );
    if (!t) return (
        <div className={`${card} space-y-3 text-sm`}>
            <p>AI sẽ <b>nhìn trực tiếp</b> thumbnail của tối đa 6 video bùng nổ nhất của "{engine.competitorTitle}", rồi giải mã bố cục, ánh sáng, bảng màu, kiểu chữ… thành một mẫu prompt chi tiết. Mỗi video mới sẽ có prompt thumbnail đúng phong cách đó, dùng được ngay.</p>
            {learnBtn}
            {busy && <p className="text-xs text-gray-500">Đang tải ảnh và phân tích (khoảng 30–60 giây)…</p>}
        </div>
    );
    const Row = ({ k, v }: { k: string; v: string }) => v ? <div><h4 className="font-semibold">{k}</h4><p>{v}</p></div> : null;
    return (
        <div className={`${card} space-y-4 text-sm`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-gray-500">Học từ {t.sources.length} thumbnail · {new Date(t.analysedAt).toLocaleString('vi-VN')}</span>
                {learnBtn}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                {t.sources.map(v => (
                    <a key={v.id} href={`https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noreferrer" className="block">
                        <img src={thumbUrl(v.id)} alt="" className="w-full aspect-video object-cover rounded-lg" />
                        <span className="text-xs line-clamp-1">{v.title}</span>
                        <span className="text-[11px] text-gray-500">x{v.ratio.toFixed(1)} · {formatCompact(v.views, 'vi')} view</span>
                    </a>
                ))}
            </div>
            <p>{t.summary}</p>
            {t.palette.length > 0 && <div className="flex items-center gap-2"><b>Bảng màu:</b>{t.palette.map(c => <span key={c} title={c} className="inline-flex items-center gap-1 text-xs"><span className="w-5 h-5 rounded border border-gray-300" style={{ background: c }} />{c}</span>)}</div>}
            <div className="grid md:grid-cols-2 gap-3">
                <Row k="Thể loại ảnh" v={t.artStyle} /><Row k="Bố cục" v={t.composition} /><Row k="Chủ thể" v={t.subject} /><Row k="Ánh sáng" v={t.lighting} />
                <Row k="Nền" v={t.background} /><Row k="Đồ hoạ" v={t.graphics} /><Row k="Cảm xúc" v={t.mood} />
                <Row k="Chữ" v={`${t.text.lines} dòng · ${t.text.wordsPerLine} từ/dòng · ${t.text.caps ? 'VIẾT HOA' : 'chữ thường'} · ${t.text.placement}. ${t.text.look}. Làm nổi: ${t.text.highlight}`} />
                <List title="Vì sao được bấm nhiều" items={t.whyItWorks} />
                <List title="Quy tắc bắt buộc" items={t.rules} />
                <List title="Không làm" items={t.avoid} />
            </div>
            <div className="space-y-1">
                <div className="flex items-center justify-between"><h4 className="font-semibold">Mẫu prompt ảnh nền (mỗi video tự thay chủ thể và bối cảnh)</h4>
                    <button onClick={saveTpl} disabled={tpl === t.promptTemplate} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-green-600 text-white text-sm disabled:opacity-40"><Save size={14} /> Lưu</button></div>
                <textarea value={tpl} onChange={e => setTpl(e.target.value)} rows={9} className={`${inputCls} font-mono text-xs`} />
                <p className="text-xs text-gray-500">Chữ trên thumbnail do app tự vẽ theo đúng màu, viền, vị trí của đối thủ, nên dấu tiếng Việt luôn đúng.</p>
            </div>
        </div>
    );
};

// ======================= writer =======================

const STAGES: { id: WriterStage; label: string }[] = [
    { id: 'research', label: 'Nghiên cứu tư liệu' }, { id: 'outline', label: 'Lập dàn ý' }, { id: 'write', label: 'Viết từng chương' },
    { id: 'review', label: 'Rà soát' }, { id: 'package', label: 'Đóng gói' },
];

export const ScriptWriterPanel: React.FC<Props & { engine: ScriptEngine | null; setEngineId: (id: string) => void; prefill: ScriptRequest | null }> = (p) => {
    const { data, apiKeys, selectedProvider, selectedModel, showToast, engine, setEngineId, prefill, onOpenProject, onIdeaDone, channels } = p;
    const ai = { apiKeys, provider: selectedProvider, model: selectedModel };
    const [title, setTitle] = useState(prefill?.title || '');
    const [brief, setBrief] = useState(prefill?.brief || '');
    const [minutes, setMinutes] = useState(engine?.targetMinutes || 25);
    const [draft, setDraft] = useState<ScriptDraft | null>(() => { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { return null; } });
    const [stage, setStage] = useState<WriterStage | null>(null);
    const [progress, setProgress] = useState('');
    const [thumbRaw, setThumb] = useState('');
    const [grounded, setGrounded] = useState<boolean | null>(null);
    const stopRef = useRef(false);

    useEffect(() => { if (prefill) { setTitle(prefill.title); setBrief(prefill.brief || ''); } }, [prefill]);
    useEffect(() => { if (engine) setMinutes(engine.targetMinutes); }, [engine?.id]);
    useEffect(() => { try { if (draft) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch { /* too big */ } }, [draft]);

    const running = stage !== null && stage !== 'done';

    const run = async (from?: WriterStage) => {
        if (!engine) return;
        stopRef.current = false;
        const start: ScriptDraft = from && draft ? draft : newDraft(engine, title, brief, minutes, prefill?.ideaId);
        try {
            const d = await runScriptPipeline(start, engine, ai, {
                onUpdate: setDraft,
                onStage: (st, msg) => { setStage(st); setProgress(msg); },
                shouldStop: () => stopRef.current,
                onGrounded: setGrounded,
            });
            showToast(`Xong kịch bản ${draftWords(d).toLocaleString('vi-VN')} chữ (~${Math.round(draftWords(d) / WORDS_PER_MINUTE)} phút).`, 'success');
        } catch (e: any) {
            if (e instanceof StopError) showToast('Đã dừng. Bấm "Chạy tiếp" để làm tiếp.', 'info');
            else showToast(friendlyAIError(selectedProvider, selectedModel, e), 'error');
            setStage(null); setProgress('');
        }
    };

    const rewriteChapter = async (i: number) => {
        if (!draft || !engine) return;
        const note = window.prompt('Muốn sửa chương này thế nào? (để trống = viết lại hay hơn)', '') ?? null;
        if (note === null) return;
        setStage('write'); setProgress(`Đang viết lại chương ${i + 1}…`);
        try {
            const issues = draft.review.filter(r => r.toLowerCase().includes(`chương ${i + 1}`)).join('; ');
            const text = await writeChapter(draft, i, engine, ai, [note, issues].filter(Boolean).join('. '));
            setDraft({ ...draft, chapters: draft.chapters.map((c, k) => k === i ? { ...c, text } : c) });
        } catch (e: any) { showToast(friendlyAIError(selectedProvider, selectedModel, e), 'error'); }
        finally { setStage('done'); setProgress(''); }
    };

    const saveProject = async () => {
        if (!draft) return;
        const thumb = await shrinkDataUrl(thumbRaw);
        onOpenProject(draftToProject(draft, engine?.language || 'vi', thumb));
        if (draft.ideaId) onIdeaDone(draft.channelId, draft.ideaId);
    };

    const words = draft ? draftWords(draft) : 0;
    const stageIdx = stage ? STAGES.findIndex(s => s.id === stage) : -1;
    const myChannel = engine ? channels.find(c => c.id === engine.myChannelId) : null;

    return (
        <div className="space-y-4">
            <div className={`${card} space-y-3`}>
                <h3 className="font-bold flex items-center gap-2"><PenLine size={18} /> Gõ tiêu đề → kịch bản</h3>
                <div className="grid md:grid-cols-[1fr_200px_120px] gap-2 text-sm">
                    <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Tiêu đề / đề tài video" className={inputCls} />
                    <select value={engine?.id || ''} onChange={e => setEngineId(e.target.value)} className={inputCls}>
                        {data.engines.map(e => <option key={e.id} value={e.id}>{e.myChannelName} ← {e.competitorTitle}</option>)}
                    </select>
                    <label className="flex items-center gap-1 text-xs"><input type="number" min={5} max={90} value={minutes} onChange={e => setMinutes(+e.target.value || 25)} className={`${inputCls} w-16`} /> phút</label>
                </div>
                <textarea value={brief} onChange={e => setBrief(e.target.value)} rows={2} placeholder="Định hướng / góc kể (không bắt buộc)" className={inputCls} />
                <div className="flex flex-wrap items-center gap-2">
                    <button onClick={() => { setDraft(null); setThumb(''); localStorage.removeItem(DRAFT_KEY); setTimeout(() => run(), 0); }} disabled={running || !engine || !title.trim()}
                        className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white font-semibold text-sm disabled:opacity-60">
                        <Play size={15} /> Viết kịch bản mới
                    </button>
                    {draft && !running && stage !== 'done' && (draft.chapters.some(c => !c.text) || !draft.pack) && (
                        <button onClick={() => run('research')} className="flex items-center gap-2 px-4 py-2 rounded-lg border border-primary text-primary text-sm font-semibold"><Play size={15} /> Chạy tiếp bản đang dở</button>
                    )}
                    {running && <button onClick={() => { stopRef.current = true; }} className="flex items-center gap-2 px-4 py-2 rounded-lg border border-red-500 text-red-500 text-sm"><Square size={14} /> Dừng</button>}
                    <span className="text-xs text-gray-500">≈ {(minutes * WORDS_PER_MINUTE).toLocaleString('vi-VN')} chữ · khoảng {Math.ceil(minutes / 4) + 4} lượt gọi AI · 3–6 phút</span>
                </div>
                {myChannel && (myChannel.dna || '').length < 50 && <p className="text-xs text-yellow-700 dark:text-yellow-300 flex gap-1"><AlertTriangle size={13} className="mt-0.5" /> Kênh "{myChannel.name}" chưa có DNA, nên giọng riêng sẽ do AI tự suy ra. Nên bổ sung DNA trong Quản lý Kênh.</p>}
                {(running || stage === 'done') && (
                    <div className="flex flex-wrap gap-2 text-xs">
                        {STAGES.map((s, i) => (
                            <span key={s.id} className={`px-2 py-1 rounded-full ${stage === 'done' || i < stageIdx ? 'bg-green-500/15 text-green-700 dark:text-green-300' : i === stageIdx ? 'bg-primary/15 text-primary' : 'bg-gray-100 dark:bg-gray-800 text-gray-500'}`}>
                                {i === stageIdx && running ? <Loader size={11} className="inline animate-spin mr-1" /> : null}{s.label}
                            </span>
                        ))}
                    </div>
                )}
                {progress && <p className="text-sm text-gray-500 flex items-center gap-2"><Loader size={14} className="animate-spin" /> {progress}</p>}
                {grounded === false && <p className="text-xs text-yellow-700 dark:text-yellow-300">Tư liệu chưa được tra Google (cần key Gemini). Nên kiểm tra kỹ dữ kiện.</p>}
            </div>

            {draft && draft.chapters.length > 0 && (
                <div className={`${card} space-y-3`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h3 className="font-bold">{draft.title}</h3>
                            <p className="text-xs text-gray-500">{words.toLocaleString('vi-VN')} / {(draft.targetMinutes * WORDS_PER_MINUTE).toLocaleString('vi-VN')} chữ · ~{Math.round(words / WORDS_PER_MINUTE)} phút · {draft.chapters.length} chương</p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <button onClick={() => copyText(draftScriptText(draft, engine?.language), showToast, 'kịch bản')} className="flex items-center gap-1 px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm"><Copy size={14} /> Sao chép</button>
                            <button onClick={() => download(draftScriptText(draft, engine?.language), `${slug(draft.title)}.txt`)} className="flex items-center gap-1 px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm"><Download size={14} /> .txt</button>
                            <button onClick={saveProject} disabled={running} className="flex items-center gap-1 px-4 py-2 rounded-lg bg-green-600 text-white text-sm font-semibold disabled:opacity-60"><Save size={14} /> Lưu thành dự án</button>
                        </div>
                    </div>
                    {draft.review.length > 0 && (
                        <details className="rounded-lg bg-yellow-500/10 border border-yellow-500/30 p-3 text-sm">
                            <summary className="font-semibold cursor-pointer">Ghi chú rà soát ({draft.review.length})</summary>
                            <ul className="list-disc pl-5 mt-2">{draft.review.map((r, i) => <li key={i}>{r}</li>)}</ul>
                        </details>
                    )}
                    <div className="space-y-3 max-h-[640px] overflow-y-auto pr-1">
                        {draft.chapters.map((c, i) => (
                            <div key={i} className="rounded-lg border border-gray-200 dark:border-gray-700">
                                <div className="flex items-center justify-between gap-2 px-3 py-2 bg-gray-50 dark:bg-gray-800/60 rounded-t-lg">
                                    <div className="text-sm font-semibold">{i + 1}. {c.title} <span className="text-xs text-gray-500 font-normal">{countWords(c.text)}/{c.targetWords} chữ</span>
                                        {c.text && (() => { const q = analyseChapter(c.text, draft.chapters.slice(0, i).map(x => x.text), engine?.language || 'vi'); return <span title={`Câu lặp: ${q.repeatedSentences.length} · sáo ngữ: ${q.cliches.reduce((a, x) => a + x.count, 0)} · câu thiếu chi tiết: ${Math.round(q.vagueRatio * 100)}%`} className={`ml-2 text-[11px] px-1.5 py-0.5 rounded ${q.score >= 85 ? 'bg-green-500/15 text-green-700 dark:text-green-300' : q.score >= 70 ? 'bg-yellow-500/15 text-yellow-700' : 'bg-red-500/15 text-red-600'}`}>chất lượng {q.score}</span>; })()}
                                    </div>
                                    {c.text && !running && <button onClick={() => rewriteChapter(i)} className="text-xs text-primary flex items-center gap-1"><RefreshCw size={12} /> Viết lại</button>}
                                </div>
                                <div className="p-3 text-sm whitespace-pre-wrap leading-relaxed">{c.text || <span className="text-gray-400">{c.goal}</span>}</div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {draft?.pack && (
                <div className="grid lg:grid-cols-2 gap-4">
                    <div className={`${card} space-y-3 text-sm`}>
                        <h3 className="font-bold">Tiêu đề & mô tả</h3>
                        <ol className="list-decimal pl-5 space-y-0.5">{draft.pack.titles.map((t, i) => <li key={i} className={t.title === draft.pack!.bestTitle ? 'font-semibold text-primary' : ''}>{t.title} <button onClick={() => copyText(t.title, showToast, 'tiêu đề')} className="inline p-0.5 opacity-60"><Copy size={11} /></button></li>)}</ol>
                        <div>
                            <div className="flex items-center justify-between"><h4 className="font-semibold">Mô tả</h4><button onClick={() => copyText(`${draft.pack!.description}\n\n${draft.pack!.hashtags.join(' ')}`, showToast, 'mô tả')} className="p-1"><Copy size={13} /></button></div>
                            <div className="whitespace-pre-wrap bg-gray-100 dark:bg-gray-800 rounded p-2 text-xs">{draft.pack.description}{'\n\n'}{draft.pack.hashtags.join(' ')}</div>
                        </div>
                        <div>
                            <div className="flex items-center justify-between"><h4 className="font-semibold">Tags</h4><button onClick={() => copyText(draft.pack!.tags.join(', '), showToast, 'tags')} className="p-1"><Copy size={13} /></button></div>
                            <div className="flex flex-wrap gap-1">{draft.pack.tags.map(t => <span key={t} className="text-xs px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-800">{t}</span>)}</div>
                        </div>
                        {draft.pack.pinnedComment && <p><b>Bình luận ghim:</b> {draft.pack.pinnedComment}</p>}
                    </div>
                    <div className={`${card} space-y-2`}>
                        <h3 className="font-bold">Thumbnail</h3>
                        <ThumbnailStudio thumbStyle={engine?.thumbStyle} line1={draft.pack.thumbLine1} line2={draft.pack.thumbLine2} imagePrompt={draft.pack.thumbnailImagePrompt}
                            apiKeys={apiKeys} provider={selectedProvider} showToast={showToast} onChange={setThumb} fileName={slug(draft.title)} />
                    </div>
                </div>
            )}
        </div>
    );
};

// ======================= tab =======================

export const EngineTab: React.FC<Props> = (props) => {
    const { data, request, onRequestHandled, showToast } = props;
    const [mode, setMode] = useState<'view' | 'build' | 'write'>(data.engines.length ? 'view' : 'build');
    const [engineId, setEngineId] = useState<string>(data.engines[0]?.id || '');
    const [prefill, setPrefill] = useState<ScriptRequest | null>(null);
    const engine = data.engines.find(e => e.id === engineId) || data.engines[0] || null;

    useEffect(() => { if (props.initialCompetitorId) setMode('build'); }, [props.initialCompetitorId]);
    useEffect(() => {
        if (!request) return;
        const e = data.engines.find(x => x.myChannelId === request.channelId) || null;
        if (!e) {
            showToast('Kênh này chưa có Bộ máy kịch bản. Hãy tạo bộ máy từ một kênh đối thủ trước.', 'info');
            setMode('build');
        } else {
            setEngineId(e.id); setPrefill(request); setMode('write');
        }
        onRequestHandled();
    }, [request]);

    return (
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-4">
            <div className="space-y-2">
                <button onClick={() => setMode('build')} className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-primary text-white text-sm font-semibold"><Plus size={15} /> Tạo bộ máy từ đối thủ</button>
                {data.engines.length > 0 && props.onGoAutomation && <button onClick={() => props.onGoAutomation!(engine?.myChannelId)} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold bg-green-600 text-white"><PenLine size={15} /> Viết kịch bản ở Tự động hóa</button>}
                <div className="text-xs text-gray-500 px-1 pt-2">Bộ máy đã có ({data.engines.length})</div>
                {data.engines.map(e => (
                    <div key={e.id} className={`flex items-center gap-1 rounded-lg ${mode === 'view' && engine?.id === e.id ? 'bg-primary/10 text-primary' : 'hover:bg-gray-100 dark:hover:bg-gray-800'}`}>
                        <button onClick={() => { setEngineId(e.id); setMode('view'); }} className="flex-1 text-left p-2 min-w-0">
                            <div className="font-semibold text-sm truncate flex items-center gap-1"><Cpu size={14} /> {e.myChannelName}</div>
                            <div className="text-xs text-gray-500 truncate">học từ "{e.competitorTitle}" · {e.targetMinutes} phút</div>
                        </button>
                        {e.sharedOwnerId ? <span className="p-2 text-[10px] text-gray-500" title={`Bộ máy của chủ kênh${e.sharedOwnerName ? ` ${e.sharedOwnerName}` : ''}`}>chủ kênh</span>
                            : <button onClick={() => { if (window.confirm('Xóa bộ máy này?')) data.removeEngine(e.id); }} className="p-2 text-red-500 opacity-60 hover:opacity-100"><Trash2 size={14} /></button>}
                    </div>
                ))}
            </div>
            <div>
                {mode === 'build' && <EngineBuilder {...props} onDone={(e) => { setEngineId(e.id); setMode('view'); }} onCancel={() => setMode(data.engines.length ? 'view' : 'build')} />}
                {mode === 'view' && engine && <EngineView engine={engine} data={data} showToast={showToast} onWrite={() => props.onGoAutomation ? props.onGoAutomation(engine.myChannelId) : setMode('write')} onRebuild={() => setMode('build')} ai={{ apiKeys: props.apiKeys, provider: props.selectedProvider, model: props.selectedModel }} dna={props.channels.find(c => c.id === engine.myChannelId)?.dna} />}
                {mode === 'write' && (engine
                    ? <ScriptWriterPanel {...props} engine={engine} setEngineId={setEngineId} prefill={prefill} />
                    : <div className="text-sm text-gray-500 py-10 text-center">Chưa có bộ máy nào. Bấm "Tạo bộ máy từ đối thủ".</div>)}
            </div>
        </div>
    );
};

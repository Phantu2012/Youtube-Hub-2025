import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Play, Square, Loader, CheckCircle2, XCircle, Clock, Bot, RotateCcw } from 'lucide-react';
import { AIModel, AIProvider, ApiKeys, Channel, IdeaStatus, Project } from '../../types';
import { NicheData } from './useWatchlist';
import { WORDS_PER_MINUTE } from '../../services/competitorEngine';
import { ScriptDraft, StopError, draftScriptText, draftToProject, draftWords, newDraft, runScriptPipeline } from '../../services/scriptWriter';
import { buildFiles, narrationComplete, newNarration, runNarration } from '../../services/tts/engine';
import { saveProjectVoice, uploadNarration } from '../../services/tts/storage';
import { providerReady } from '../../services/tts/providers';
import { voiceDisplay } from '../../services/tts/voices';
import { clock } from '../../services/tts/subtitles';
import { friendlyAIError } from '../../services/channelExpertReview';

interface Props {
    data: NicheData;
    channels: Channel[];
    canManageChannel: (id: string) => boolean;
    apiKeys: ApiKeys;
    selectedProvider: AIProvider;
    selectedModel: AIModel;
    showToast: (m: string, t: 'success' | 'error' | 'info') => void;
    onSaveProjectDirect: (p: Project) => Promise<string | null>;
    onIdeaDone: (channelId: string, ideaId: string) => Promise<void> | void;
    defaultChannelId?: string;
    onScriptSaved?: (channelId: string) => void;
}

type ItemStatus = 'waiting' | 'running' | 'done' | 'error';
interface QueueItem { ideaId: string; title: string; brief: string; status: ItemStatus; message?: string; words?: number }
interface QueueState { channelId: string; engineId: string; minutes: number; items: QueueItem[]; draft?: ScriptDraft | null }

const QKEY = 'ytbhub-auto-queue';

/**
 * The batch runner lives at module level, not inside the component: leaving the
 * "Tự động hóa" page, switching channel or switching to "Quy trình 8 bước" unmounts
 * the component, and before this the loop kept going unseen while the screen
 * (re-read from localStorage) showed a stale spinner and a "Chạy tiếp" button that
 * would start a second, duplicate loop. Now every mount sees the one live run.
 */
interface RunnerState { queue: QueueState | null; running: boolean; progress: string }
const loadQueue = (): QueueState | null => {
    try {
        const q: QueueState | null = JSON.parse(localStorage.getItem(QKEY) || 'null');
        // A fresh page load means nothing is running: an item saved as 'running' was cut off.
        return q ? { ...q, items: q.items.map(i => i.status === 'running' ? { ...i, status: 'waiting', message: 'Bị ngắt giữa chừng (tải lại trang/đóng tab). Bấm "Chạy tiếp".' } : i) } : null;
    } catch { return null; }
};
const runner = {
    state: { queue: loadQueue(), running: false, progress: '' } as RunnerState,
    stop: false,
    listeners: new Set<() => void>(),
    set(patch: Partial<RunnerState>) {
        this.state = { ...this.state, ...patch };
        if ('queue' in patch) { try { this.state.queue ? localStorage.setItem(QKEY, JSON.stringify(this.state.queue)) : localStorage.removeItem(QKEY); } catch { /* storage full */ } }
        this.listeners.forEach(l => l());
    },
    subscribe(l: () => void) { runner.listeners.add(l); return () => { runner.listeners.delete(l); }; },
};
if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', e => { if (runner.state.running) { e.preventDefault(); e.returnValue = ''; } });
}
/** Waits by wall clock, so a background tab (timers throttled to ~1/min) does not stretch a 45s wait into 45 minutes. */
const waitUntil = async (end: number, tick: (left: number) => void, stop: () => boolean) => {
    while (Date.now() < end) {
        if (stop()) throw new StopError();
        tick(Math.ceil((end - Date.now()) / 1000));
        await new Promise(r => setTimeout(r, 1000));
    }
};
const inputCls = 'p-2 rounded-lg bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm';

export const AutoRunTab: React.FC<Props> = ({ data, channels, canManageChannel, apiKeys, selectedProvider, selectedModel, showToast, onSaveProjectDirect, onIdeaDone, defaultChannelId, onScriptSaved }) => {
    const usable = useMemo(() => channels.filter(c => canManageChannel(c.id)), [channels, canManageChannel]);
    const { queue, running, progress } = useSyncExternalStore(runner.subscribe, () => runner.state);
    const setQueue = (q: QueueState | null) => runner.set({ queue: q });
    const [channelId, setChannelId] = useState(defaultChannelId || queue?.channelId || usable[0]?.id || '');
    const enginesFor = data.engines.filter(e => e.myChannelId === channelId);
    const [engineId, setEngineId] = useState('');
    const [minutes, setMinutes] = useState(25);
    const [picked, setPicked] = useState<Set<string>>(new Set());
    const [autoVoice, setAutoVoice] = useState(() => { try { return localStorage.getItem('ytbhub-auto-voice') === '1'; } catch { return false; } });
    useEffect(() => { try { localStorage.setItem('ytbhub-auto-voice', autoVoice ? '1' : '0'); } catch { /* ignore */ } }, [autoVoice]);

    useEffect(() => { if (defaultChannelId && !running) setChannelId(defaultChannelId); }, [defaultChannelId]);
    useEffect(() => { const e = enginesFor[0]; setEngineId(e?.id || ''); if (e) setMinutes(e.targetMinutes); setPicked(new Set()); }, [channelId, data.engines.length]);

    const channel = channels.find(c => c.id === channelId);
    const pending = (channel?.ideas || []).filter(i => i.status !== IdeaStatus.Done);
    const unfinished = queue && queue.items.some(i => i.status === 'waiting' || i.status === 'running');

    const start = (resume: boolean) => {
        let q = queue;
        if (!resume) {
            if (!channel || !engineId || !picked.size) return;
            q = { channelId, engineId, minutes, draft: null, items: pending.filter(i => picked.has(i.id)).map(i => ({ ideaId: i.id, title: i.title, brief: i.content || '', status: 'waiting' })) };
            setQueue(q);
        }
        if (q) process(q);
    };

    /** Put items back in line and run: 'errors' = only failed ones, 'all' = every item, or one idea id. */
    const rerun = (which: 'errors' | 'all' | string) => {
        if (!queue || running) return;
        const doneCount = queue.items.filter(i => i.status === 'done').length;
        if (which === 'all' && doneCount && !window.confirm(`${doneCount} kịch bản đã xong sẽ được viết lại và lưu thành dự án MỚI (dự án cũ vẫn giữ). Tiếp tục?`)) return;
        const hit = (i: QueueItem) => which === 'all' ? true : which === 'errors' ? i.status === 'error' : i.ideaId === which;
        const q: QueueState = { ...queue, draft: null, items: queue.items.map(i => hit(i) ? { ...i, status: 'waiting', message: '', words: undefined } : i) };
        setQueue(q);
        process(q);
    };

    const process = async (initial: QueueState) => {
        if (runner.state.running) { showToast('Hàng đợi đang chạy rồi.', 'info'); return; }
        const engine = data.engines.find(e => e.id === initial.engineId);
        if (!engine) { showToast('Không tìm thấy bộ máy kịch bản của hàng đợi.', 'error'); return; }
        runner.stop = false;
        runner.set({ running: true });
        const setProgress = (m: string) => runner.set({ progress: m });
        let q: QueueState = { ...initial, items: initial.items.map(i => i.status === 'running' ? { ...i, status: 'waiting' } : i) };
        const update = (patch: Partial<QueueState>) => { q = { ...q, ...patch }; setQueue(q); };
        const setItem = (id: string, patch: Partial<QueueItem>) => update({ items: q.items.map(i => i.ideaId === id ? { ...i, ...patch } : i) });
        const ai = { apiKeys, provider: selectedProvider, model: selectedModel };
        let ok = 0;
        try {
            for (const item of q.items) {
                if (item.status === 'done' || item.status === 'error') continue;
                if (runner.stop) throw new StopError();
                setItem(item.ideaId, { status: 'running', message: '' });
                const draft = q.draft && q.draft.ideaId === item.ideaId ? q.draft : newDraft(engine, item.title, item.brief, q.minutes, item.ideaId);
                try {
                    // AI overload (503) or short rate limits (429) usually clear within a minute: wait and retry twice before giving up.
                    let d: ScriptDraft | null = null;
                    for (let attempt = 0; ; attempt++) {
                        try {
                            d = await runScriptPipeline(q.draft && q.draft.ideaId === item.ideaId ? q.draft : draft, engine, ai, {
                                onUpdate: (x) => update({ draft: x }),
                                onStage: (_, msg) => { setProgress(msg); setItem(item.ideaId, { message: msg }); },
                                shouldStop: () => runner.stop,
                            });
                            break;
                        } catch (err: any) {
                            if (err instanceof StopError || attempt >= 2 || !/503|UNAVAILABLE|overload|high demand|429|RESOURCE_EXHAUSTED|rate/i.test(String(err?.message || err))) throw err;
                            const wait = attempt === 0 ? 45 : 90;
                            await waitUntil(Date.now() + wait * 1000, s => {
                                const m = `AI đang quá tải/hết lượt tạm thời, tự thử lại sau ${s}s (lần ${attempt + 1}/2)…`;
                                setProgress(m); setItem(item.ideaId, { message: m });
                            }, () => runner.stop);
                        }
                    }
                    if (!d) throw new Error('Không tạo được kịch bản.');
                    const id = await onSaveProjectDirect(draftToProject(d, engine.language));
                    if (!id) throw new Error('Không lưu được dự án.');
                    await onIdeaDone(q.channelId, item.ideaId);
                    let voiceNote = '';
                    const ch = channels.find(c => c.id === q.channelId);
                    if (autoVoice && ch?.voiceProfile) {
                        // narration + subtitles with the channel's fixed voice, saved to the project (Firebase Storage)
                        try {
                            const n = newNarration(draftScriptText(d, engine.language), ch.voiceProfile, engine.language);
                            await runNarration(n, apiKeys, { onChunk: (done, total) => { setProgress(`Đang tạo giọng đọc ${done}/${total} đoạn…`); setItem(item.ideaId, { message: `Đang tạo giọng đọc ${done}/${total} đoạn…` }); } });
                            if (!narrationComplete(n)) throw new Error('một số đoạn tạo giọng bị lỗi, mở dự án để tạo lại');
                            const f = await buildFiles(n, { title: d.title, lang: engine.language, channel: ch.name });
                            const urls = await uploadNarration({ ownerId: ch.ownerId, channelId: ch.id, projectId: id }, f, `giong-doc-${id}`);
                            await saveProjectVoice(ch.ownerId, id, { provider: ch.voiceProfile.provider, voice: ch.voiceProfile.voiceLabel || ch.voiceProfile.voice, durationSec: +f.duration.toFixed(1), createdAt: new Date().toISOString(), ...urls });
                            voiceNote = ` · giọng đọc ${clock(f.duration)} + phụ đề`;
                        } catch (ve: any) { voiceNote = ` · giọng đọc lỗi: ${String(ve?.message || ve).slice(0, 120)}`; }
                    }
                    setItem(item.ideaId, { status: 'done', words: draftWords(d), message: `Đã lưu thành dự án${voiceNote}` });
                    update({ draft: null });
                    onScriptSaved?.(q.channelId);
                    ok++;
                } catch (e: any) {
                    if (e instanceof StopError) throw e;
                    setItem(item.ideaId, { status: 'error', message: friendlyAIError(selectedProvider, selectedModel, e) });
                    update({ draft: null });
                    if (/quota|429|API key|billing/i.test(String(e?.message || e))) { showToast('AI hết lượt hoặc lỗi key, dừng hàng đợi.', 'error'); break; }
                }
            }
            showToast(`Hoàn tất: ${ok} kịch bản đã lưu thành dự án.`, 'success');
        } catch (e: any) {
            if (e instanceof StopError) showToast('Đã dừng. Bấm "Chạy tiếp" để làm tiếp từ chỗ dở.', 'info');
            else showToast(friendlyAIError(selectedProvider, selectedModel, e), 'error');
        } finally { runner.set({ running: false, progress: '' }); }
    };

    const icon = (s: ItemStatus) => s === 'done' ? <CheckCircle2 size={16} className="text-green-600" /> : s === 'error' ? <XCircle size={16} className="text-red-500" /> : s === 'running' ? <Loader size={16} className="animate-spin text-primary" /> : <Clock size={16} className="text-gray-400" />;

    return (
        <div className="space-y-4">
            <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm space-y-3">
                <h3 className="font-bold flex items-center gap-2"><Bot size={18} /> Chạy tự động: ý tưởng → kịch bản → dự án</h3>
                <div className="flex flex-wrap items-end gap-2 text-sm">
                    <label className="space-y-1"><span className="block text-xs text-gray-500">Kênh</span>
                        <select value={channelId} disabled={running} onChange={e => setChannelId(e.target.value)} className={inputCls}>{usable.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
                    <label className="space-y-1"><span className="block text-xs text-gray-500">Bộ câu lệnh (bộ máy)</span>
                        <select value={engineId} disabled={running} onChange={e => setEngineId(e.target.value)} className={inputCls}>
                            {enginesFor.length === 0 && <option value="">— kênh chưa có bộ máy —</option>}
                            {enginesFor.map(e => <option key={e.id} value={e.id}>học từ {e.competitorTitle}</option>)}
                        </select></label>
                    <label className="space-y-1"><span className="block text-xs text-gray-500">Thời lượng (phút)</span>
                        <input type="number" min={5} max={90} value={minutes} disabled={running} onChange={e => setMinutes(+e.target.value || 25)} className={`${inputCls} w-20`} /></label>
                    <span className="text-xs text-gray-500 pb-2">≈ {(minutes * WORDS_PER_MINUTE).toLocaleString('vi-VN')} chữ/kịch bản · 3–6 phút mỗi kịch bản</span>
                </div>
                {enginesFor.length === 0 && <p className="text-sm text-yellow-700 dark:text-yellow-300">Kênh này chưa có Bộ máy kịch bản. Tạo ở tab "Bộ máy kịch bản" trước.</p>}
                <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-1" checked={autoVoice} disabled={running} onChange={e => setAutoVoice(e.target.checked)} />
                    <span>Tạo luôn giọng đọc MP3 + phụ đề sau mỗi kịch bản và lưu vào dự án
                        <span className="block text-xs text-gray-500">{channel?.voiceProfile
                            ? `Giọng của kênh: ${voiceDisplay(channel.voiceProfile)}${providerReady(channel.voiceProfile.provider, apiKeys) ? '' : ' — chưa có API key cho nhà cung cấp này'}. Cần bật Firebase Storage.`
                            : 'Kênh chưa có giọng cố định: mở một dự án → "Tạo giọng đọc" → "Đặt làm giọng của kênh".'}</span></span>
                </label>
            </div>

            {!running && !unfinished && (
                <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm space-y-2">
                    <div className="flex items-center justify-between">
                        <h4 className="font-semibold text-sm">Ý tưởng chưa làm trong kho ({pending.length})</h4>
                        {pending.length > 0 && <button onClick={() => setPicked(picked.size === pending.length ? new Set() : new Set(pending.map(i => i.id)))} className="text-xs text-primary">{picked.size === pending.length ? 'Bỏ chọn hết' : 'Chọn hết'}</button>}
                    </div>
                    {pending.length === 0 ? <p className="text-sm text-gray-500">Kho ý tưởng trống. Tạo ý tưởng ở tab "Ý tưởng".</p> : (
                        <div className="max-h-80 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-800">
                            {pending.map(i => (
                                <label key={i.id} className="flex items-start gap-3 py-2 text-sm cursor-pointer">
                                    <input type="checkbox" className="mt-1" checked={picked.has(i.id)} onChange={() => setPicked(p => { const n = new Set(p); n.has(i.id) ? n.delete(i.id) : n.add(i.id); return n; })} />
                                    <div className="min-w-0"><div className="font-medium">{i.title}</div>{i.content && <div className="text-xs text-gray-500 line-clamp-1">{i.content}</div>}</div>
                                </label>
                            ))}
                        </div>
                    )}
                    <div className="flex justify-end">
                        <button onClick={() => start(false)} disabled={!picked.size || !engineId} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white font-semibold disabled:opacity-60"><Play size={15} /> Chạy {picked.size} kịch bản</button>
                    </div>
                </div>
            )}

            {queue && (
                <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-semibold text-sm">Hàng đợi ({queue.items.filter(i => i.status === 'done').length}/{queue.items.length} xong)</h4>
                        <div className="flex gap-2">
                            {running && <button onClick={() => { runner.stop = true; }} className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-500 text-red-500 text-sm"><Square size={13} /> Dừng sau bước hiện tại</button>}
                            {!running && unfinished && <button onClick={() => start(true)} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary text-white text-sm font-semibold"><Play size={13} /> Chạy tiếp</button>}
                            {!running && queue.items.some(i => i.status === 'error') && <button onClick={() => rerun('errors')} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary text-white text-sm font-semibold"><RotateCcw size={13} /> Chạy lại {queue.items.filter(i => i.status === 'error').length} kịch bản lỗi</button>}
                            {!running && <button onClick={() => rerun('all')} className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-primary text-primary text-sm font-semibold"><RotateCcw size={13} /> Chạy lại toàn bộ</button>}
                            {!running && <button onClick={() => setQueue(null)} className="px-3 py-1.5 rounded-lg text-sm hover:bg-gray-200 dark:hover:bg-gray-700">Xóa hàng đợi</button>}
                        </div>
                    </div>
                    {running && <p className="text-xs text-yellow-700 dark:text-yellow-300">Đang chạy trên trình duyệt: có thể chuyển sang trang/tab khác trong app, nhưng đừng tải lại hay đóng tab Youtube Hub, không tắt máy.</p>}
                    {queue.items.map(i => (
                        <div key={i.ideaId} className="flex items-start gap-3 py-1.5 text-sm">
                            {icon(i.status)}
                            <div className="min-w-0 flex-1">
                                <div className="font-medium">{i.title}</div>
                                {i.message && <div className={`text-xs ${i.status === 'error' ? 'text-red-500' : 'text-gray-500'}`}>{i.message}{i.words ? ` · ${i.words.toLocaleString('vi-VN')} chữ (~${Math.round(i.words / WORDS_PER_MINUTE)} phút)` : ''}</div>}
                            </div>
                            {!running && i.status === 'error' && <button onClick={() => rerun(i.ideaId)} className="shrink-0 flex items-center gap-1 px-2 py-1 rounded border border-gray-300 dark:border-gray-600 text-xs"><RotateCcw size={12} /> Chạy lại</button>}
                        </div>
                    ))}
                    {progress && <p className="text-xs text-gray-500 flex items-center gap-1"><Loader size={12} className="animate-spin" /> {progress}</p>}
                </div>
            )}
        </div>
    );
};

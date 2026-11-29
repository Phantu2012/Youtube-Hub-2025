import React, { useEffect, useMemo, useState } from 'react';
import { Lightbulb, Loader, Save, Swords, Sparkles } from 'lucide-react';
import { AIModel, AIProvider, ApiKeys, Channel } from '../../types';
import { NicheData } from './useWatchlist';
import { GeneratedIdea, competitorTopTitles, generateIdeas } from '../../services/ideaGenerator';
import { friendlyAIError } from '../../services/channelExpertReview';

interface Props {
    data: NicheData;
    channels: Channel[];
    canManageChannel: (id: string) => boolean;
    apiKeys: ApiKeys;
    selectedProvider: AIProvider;
    selectedModel: AIModel;
    showToast: (m: string, t: 'success' | 'error' | 'info') => void;
    onAddIdeas: (channel: Channel, ideas: { title: string; content: string }[]) => Promise<void>;
    defaultChannelId?: string;
    onSaved?: (count: number, channelId: string) => void;
}

const inputCls = 'p-2 rounded-lg bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm';

export const ideaContent = (g: GeneratedIdea) => [
    `Góc kể: ${g.angle}`, g.hook ? `Hook: ${g.hook}` : '',
    g.source === 'competitor' && g.basedOn ? `Cảm hứng từ chủ đề đối thủ: ${g.basedOn}` : 'Chủ đề mới trong ngách',
].filter(Boolean).join('\n');

export const IdeasTab: React.FC<Props> = ({ data, channels, canManageChannel, apiKeys, selectedProvider, selectedModel, showToast, onAddIdeas, defaultChannelId, onSaved }) => {
    const usable = useMemo(() => channels.filter(c => canManageChannel(c.id)), [channels, canManageChannel]);
    const [channelId, setChannelId] = useState(defaultChannelId || usable[0]?.id || '');
    const enginesFor = data.engines.filter(e => e.myChannelId === channelId);
    const [engineId, setEngineId] = useState('');
    const [nComp, setNComp] = useState(10);
    const [nNew, setNNew] = useState(10);
    const [ideas, setIdeas] = useState<GeneratedIdea[]>([]);
    const [picked, setPicked] = useState<Set<number>>(new Set());
    const [busy, setBusy] = useState('');

    useEffect(() => { if (defaultChannelId) setChannelId(defaultChannelId); }, [defaultChannelId]);
    useEffect(() => { setEngineId(enginesFor[0]?.id || ''); setIdeas([]); }, [channelId, data.engines.length]);
    const channel = channels.find(c => c.id === channelId);
    const engine = data.engines.find(e => e.id === engineId) || null;

    const run = async () => {
        if (!channel) return;
        try {
            setBusy('Đang đọc các video của đối thủ…');
            const comp = engine && apiKeys.youtube ? await competitorTopTitles(engine.competitorChannelId, apiKeys.youtube) : [];
            setBusy('AI đang nghĩ ý tưởng…');
            const existing = [...(channel.ideas || []).map(i => i.title), ...(channel.recentVideos || []).map(v => v.title)];
            const r = await generateIdeas({ channelName: channel.name, dna: channel.dna, engine, competitorTitles: comp, existingTitles: existing, fromCompetitor: nComp, fresh: nNew, language: engine?.language || 'vi' }, { apiKeys, provider: selectedProvider, model: selectedModel });
            setIdeas(r); setPicked(new Set(r.map((_, i) => i)));
            if (!r.length) showToast('AI không trả về ý tưởng mới nào, thử lại.', 'info');
        } catch (e: any) { showToast(friendlyAIError(selectedProvider, selectedModel, e), 'error'); }
        finally { setBusy(''); }
    };

    const save = async () => {
        if (!channel || !picked.size) return;
        setBusy('Đang lưu vào Kho ý tưởng…');
        try {
            const list = ideas.filter((_, i) => picked.has(i));
            await onAddIdeas(channel, list.map(g => ({ title: g.title, content: ideaContent(g) })));
            showToast(`Đã lưu ${list.length} ý tưởng vào Kho ý tưởng của "${channel.name}".`, 'success');
            onSaved?.(list.length, channel.id);
            setIdeas([]); setPicked(new Set());
        } catch (e: any) { showToast(e?.message || String(e), 'error'); }
        finally { setBusy(''); }
    };

    return (
        <div className="space-y-4">
            <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm space-y-3">
                <h3 className="font-bold flex items-center gap-2"><Lightbulb size={18} className="text-yellow-500" /> Tạo ý tưởng cho kênh</h3>
                <div className="flex flex-wrap items-end gap-2 text-sm">
                    <label className="space-y-1"><span className="block text-xs text-gray-500">Kênh</span>
                        <select value={channelId} onChange={e => setChannelId(e.target.value)} className={inputCls}>{usable.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
                    <label className="space-y-1"><span className="block text-xs text-gray-500">Bộ máy (đối thủ)</span>
                        <select value={engineId} onChange={e => setEngineId(e.target.value)} className={inputCls}>
                            <option value="">— không dùng đối thủ —</option>
                            {enginesFor.map(e => <option key={e.id} value={e.id}>{e.competitorTitle}</option>)}
                        </select></label>
                    <label className="space-y-1"><span className="block text-xs text-gray-500">Từ đối thủ</span><input type="number" min={0} max={20} value={nComp} onChange={e => setNComp(+e.target.value)} className={`${inputCls} w-20`} /></label>
                    <label className="space-y-1"><span className="block text-xs text-gray-500">Sáng tạo thêm</span><input type="number" min={0} max={20} value={nNew} onChange={e => setNNew(+e.target.value)} className={`${inputCls} w-20`} /></label>
                    <button onClick={run} disabled={!!busy || !channel || nComp + nNew === 0} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white font-semibold disabled:opacity-60">
                        {busy ? <Loader size={15} className="animate-spin" /> : <Sparkles size={15} />} Tạo {nComp + nNew} ý tưởng
                    </button>
                </div>
                {!engine && <p className="text-xs text-gray-500">Chưa chọn bộ máy nên AI chỉ dựa vào DNA kênh; ý tưởng "từ đối thủ" sẽ chuyển thành ý tưởng sáng tạo.</p>}
                {busy && <p className="text-sm text-gray-500 flex items-center gap-2"><Loader size={14} className="animate-spin" /> {busy}</p>}
            </div>

            {ideas.length > 0 && (
                <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm space-y-2">
                    <div className="flex items-center justify-between">
                        <span className="text-sm text-gray-500">Đã chọn {picked.size}/{ideas.length}</span>
                        <button onClick={() => setPicked(picked.size === ideas.length ? new Set() : new Set(ideas.map((_, i) => i)))} className="text-xs text-primary">{picked.size === ideas.length ? 'Bỏ chọn hết' : 'Chọn hết'}</button>
                    </div>
                    {ideas.map((g, i) => (
                        <label key={i} className="flex gap-3 p-3 rounded-lg border border-gray-200 dark:border-gray-700 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800">
                            <input type="checkbox" className="mt-1" checked={picked.has(i)} onChange={() => setPicked(p => { const n = new Set(p); n.has(i) ? n.delete(i) : n.add(i); return n; })} />
                            <div className="text-sm min-w-0">
                                <div className="font-semibold flex items-center gap-2">
                                    {g.title}
                                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full shrink-0 ${g.source === 'competitor' ? 'bg-orange-500/15 text-orange-700 dark:text-orange-300' : 'bg-purple-500/15 text-purple-700 dark:text-purple-300'}`}>
                                        {g.source === 'competitor' ? <><Swords size={10} className="inline -mt-0.5" /> từ đối thủ</> : <><Sparkles size={10} className="inline -mt-0.5" /> sáng tạo</>}
                                    </span>
                                </div>
                                <div className="text-gray-600 dark:text-gray-300">{g.angle}</div>
                                {g.hook && <div className="text-gray-500 italic">Hook: {g.hook}</div>}
                                {g.basedOn && <div className="text-xs text-gray-400">Cảm hứng: {g.basedOn}</div>}
                            </div>
                        </label>
                    ))}
                    <div className="flex justify-end">
                        <button onClick={save} disabled={!!busy || !picked.size} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-green-600 text-white font-semibold disabled:opacity-60"><Save size={15} /> Lưu {picked.size} ý tưởng vào kênh</button>
                    </div>
                </div>
            )}
        </div>
    );
};

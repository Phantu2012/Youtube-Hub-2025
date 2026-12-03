import React, { useEffect, useMemo, useState } from 'react';
import { PenLine, Bot, Cpu, Archive, ExternalLink, Mic } from 'lucide-react';
import { AIModel, AIProvider, ApiKeys, Channel, Project, ProjectStatus } from '../../types';
import { NicheData } from '../niche/useWatchlist';
import { EngineView, ScriptRequest, ScriptWriterPanel } from '../niche/EngineTab';
import { AutoRunTab } from '../niche/AutoRunTab';
import { countWords, WORDS_PER_MINUTE } from '../../services/competitorEngine';
import { VoiceStudio } from '../voice/VoiceStudio';
import { detectLanguage } from '../../services/langDetect';
import { clock } from '../../services/tts/subtitles';

type Tab = 'write' | 'batch' | 'prompts' | 'saved';

interface Props {
    channel: Channel;
    channels: Channel[];
    projects: Project[];
    data: NicheData;
    canManageChannel: (id: string) => boolean;
    apiKeys: ApiKeys;
    selectedProvider: AIProvider;
    selectedModel: AIModel;
    showToast: (m: string, t: 'success' | 'error' | 'info') => void;
    request: ScriptRequest | null;
    onRequestHandled: () => void;
    onOpenProject: (p: Project) => void;
    onIdeaDone: (channelId: string, ideaId: string) => Promise<void> | void;
    onSaveProjectDirect: (p: Project) => Promise<string | null>;
    onOpenIdeaBank: () => void;
}

/** Production area inside "Tự động hóa" for channels that have a script engine. */
export const EngineStudio: React.FC<Props> = (p) => {
    const { channel, data, request, onRequestHandled } = p;
    const engines = data.engines.filter(e => e.myChannelId === channel.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const [engineId, setEngineId] = useState(engines[0]?.id || '');
    const [tab, setTab] = useState<Tab>('write');
    const [prefill, setPrefill] = useState<ScriptRequest | null>(null);
    useEffect(() => { if (!engines.some(e => e.id === engineId)) setEngineId(engines[0]?.id || ''); }, [channel.id, engines.length]);
    useEffect(() => {
        if (request && request.channelId === channel.id) { setPrefill(request); setTab('write'); onRequestHandled(); }
    }, [request, channel.id]);
    const engine = engines.find(e => e.id === engineId) || engines[0] || null;

    const [voiceFor, setVoiceFor] = useState<Project | null>(null);
    const saved = useMemo(() => p.projects.filter(x => x.channelId === channel.id && (x.scriptEngineId || countWords(x.voiceoverScript || x.script || '') > 500))
        .sort((a, b) => String(b.publishDateTime).localeCompare(String(a.publishDateTime))), [p.projects, channel.id]);

    const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
        { id: 'write', label: 'Viết kịch bản', icon: <PenLine size={16} /> },
        { id: 'batch', label: 'Chạy hàng loạt', icon: <Bot size={16} /> },
        { id: 'prompts', label: 'Bộ câu lệnh kênh', icon: <Cpu size={16} /> },
        { id: 'saved', label: `Kịch bản đã lưu (${saved.length})`, icon: <Archive size={16} /> },
    ];
    const common: any = {
        data, channels: p.channels, canManageChannel: p.canManageChannel, results: [], apiKeys: p.apiKeys,
        selectedProvider: p.selectedProvider, selectedModel: p.selectedModel, showToast: p.showToast,
        request: null, onRequestHandled: () => {}, onOpenProject: p.onOpenProject, onIdeaDone: p.onIdeaDone,
    };
    if (!engine) return null;

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-1 border-b border-gray-200 dark:border-gray-700 overflow-x-auto">
                    {tabs.map(t => (
                        <button key={t.id} onClick={() => setTab(t.id)} className={`flex items-center gap-2 px-4 py-2 text-sm font-semibold whitespace-nowrap border-b-2 -mb-px ${tab === t.id ? 'border-primary text-primary' : 'border-transparent text-gray-500'}`}>{t.icon}{t.label}</button>
                    ))}
                </div>
                <button onClick={p.onOpenIdeaBank} className="text-sm px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600">Kho ý tưởng ({(channel.ideas || []).length})</button>
            </div>

            <div className={tab === 'write' ? '' : 'hidden'}>
                <ScriptWriterPanel {...common} engine={engine} setEngineId={setEngineId} prefill={prefill} />
            </div>
            <div className={tab === 'batch' ? '' : 'hidden'}>
                <AutoRunTab data={data} channels={p.channels} canManageChannel={p.canManageChannel} apiKeys={p.apiKeys} selectedProvider={p.selectedProvider} selectedModel={p.selectedModel}
                    showToast={p.showToast} onSaveProjectDirect={p.onSaveProjectDirect} onIdeaDone={p.onIdeaDone} defaultChannelId={channel.id} />
            </div>
            <div className={tab === 'prompts' ? '' : 'hidden'}>
                {engines.length > 1 && (
                    <select value={engine.id} onChange={e => setEngineId(e.target.value)} className="mb-3 p-2 rounded-lg bg-gray-100 dark:bg-gray-800 text-sm">
                        {engines.map(e => <option key={e.id} value={e.id}>Bộ máy học từ "{e.competitorTitle}"</option>)}
                    </select>
                )}
                <EngineView engine={engine} data={data} showToast={p.showToast} onWrite={() => setTab('write')} onRebuild={() => p.showToast('Phân tích lại đối thủ ở Săn ngách → Bộ máy kịch bản.', 'info')}
                    ai={{ apiKeys: p.apiKeys, provider: p.selectedProvider, model: p.selectedModel }} dna={p.channels.find(c => c.id === engine.myChannelId)?.dna} />
            </div>
            <div className={tab === 'saved' ? '' : 'hidden'}>
                <div className="rounded-xl bg-light-card dark:bg-dark-card shadow-sm divide-y divide-gray-100 dark:divide-gray-800">
                    {saved.length === 0 && <p className="p-6 text-sm text-gray-500 text-center">Chưa có kịch bản nào được lưu cho kênh này.</p>}
                    {saved.map(x => {
                        const w = countWords(x.voiceoverScript || x.script || '');
                        return (
                            <div key={x.id} className="flex items-center hover:bg-gray-50 dark:hover:bg-gray-800">
                                <button onClick={() => p.onOpenProject(x)} className="flex-1 min-w-0 flex items-center gap-3 p-3 text-left">
                                    {x.thumbnailData ? <img src={x.thumbnailData} alt="" className="w-24 aspect-video object-cover rounded shrink-0" /> : <div className="w-24 aspect-video rounded bg-gray-200 dark:bg-gray-700 shrink-0" />}
                                    <div className="min-w-0 flex-1">
                                        <div className="font-semibold truncate">{x.videoTitle || x.projectName}</div>
                                        <div className="text-xs text-gray-500">{new Date(x.publishDateTime).toLocaleDateString('vi-VN')} · {w.toLocaleString('vi-VN')} chữ (~{Math.round(w / WORDS_PER_MINUTE)} phút) · {x.status === ProjectStatus.Idea ? 'Ý tưởng' : x.status === ProjectStatus.Production ? 'Sản xuất' : x.status}</div>
                                    </div>
                                    <ExternalLink size={15} className="text-gray-400" />
                                </button>
                                <button onClick={() => setVoiceFor(x)} title="Tạo giọng đọc MP3 + phụ đề" className={`mr-3 flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border ${x.voice?.audioUrl ? 'border-green-500/50 text-green-700 dark:text-green-400' : 'border-gray-300 dark:border-gray-600'} hover:border-primary`}>
                                    <Mic size={13} /> {x.voice?.audioUrl ? clock(x.voice.durationSec) : 'Giọng đọc'}
                                </button>
                            </div>
                        );
                    })}
                </div>
                <p className="text-xs text-gray-500 mt-2">Kịch bản được lưu thành dự án của kênh trên đám mây, xem và sửa ở đây hoặc trang Dự án. Bản đang viết dở được giữ tạm trên trình duyệt này.</p>
            </div>
            {voiceFor && (
                <VoiceStudio
                    script={voiceFor.voiceoverScript || voiceFor.script || ''}
                    lang={detectLanguage([(voiceFor.voiceoverScript || voiceFor.script || '').slice(0, 4000)], 'vi')}
                    title={voiceFor.videoTitle || voiceFor.projectName}
                    channel={channel}
                    project={{ id: voiceFor.id, ownerId: channel.ownerId, voice: voiceFor.voice }}
                    apiKeys={p.apiKeys}
                    canEditChannel={p.canManageChannel(channel.id)}
                    showToast={p.showToast}
                    onClose={() => setVoiceFor(null)}
                />
            )}
        </div>
    );
};

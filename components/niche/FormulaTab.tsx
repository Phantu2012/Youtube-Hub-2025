import React, { useEffect, useMemo, useState } from 'react';
import { FlaskConical, Trash2, Lightbulb, Loader, Dna, Copy, ShieldAlert, ChevronRight, Rocket } from 'lucide-react';
import { AIModel, AIProvider, ApiKeys, Channel, User } from '../../types';
import { NicheData } from './useWatchlist';
import { OriginalIdea, StyleFormula, formulaToText, generateOriginalIdeas, ideaToContent } from '../../services/styleFormulaService';
import { friendlyAIError } from '../../services/channelExpertReview';

interface Props {
    user: User;
    channels: Channel[];
    data: NicheData;
    apiKeys: ApiKeys;
    selectedProvider: AIProvider;
    selectedModel: AIModel;
    showToast: (message: string, type: 'success' | 'error' | 'info') => void;
    canManageChannel: (channelId: string) => boolean;
    onAddIdeas: (channel: Channel, ideas: { title: string; content: string }[]) => Promise<void>;
    onAppendDna: (channel: Channel, text: string) => Promise<void>;
    openId: string | null;
    setOpenId: (id: string | null) => void;
    onKit: (channelId: string) => void;
}

const Section: React.FC<{ title: string; items: string[] }> = ({ title, items }) => items.length ? (
    <div>
        <h4 className="font-semibold text-sm mb-1">{title}</h4>
        <ul className="list-disc pl-5 text-sm space-y-0.5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
) : null;

export const FormulaTab: React.FC<Props> = ({ user, channels, data, apiKeys, selectedProvider, selectedModel, showToast, canManageChannel, onAddIdeas, onAppendDna, openId, setOpenId, onKit }) => {
    const formula = data.formulas.find(f => f.id === openId) || data.formulas[0] || null;
    const usable = useMemo(() => channels.filter(c => canManageChannel(c.id)), [channels, canManageChannel]);
    const [targetId, setTargetId] = useState(usable[0]?.id || '');
    const [ideas, setIdeas] = useState<OriginalIdea[]>([]);
    const [picked, setPicked] = useState<Set<number>>(new Set());
    const [gen, setGen] = useState(false);
    const [saving, setSaving] = useState(false);

    useEffect(() => { setIdeas([]); setPicked(new Set()); }, [formula?.id, targetId]);
    useEffect(() => { if (!targetId && usable[0]) setTargetId(usable[0].id); }, [usable, targetId]);
    const target = channels.find(c => c.id === targetId);

    if (!data.formulas.length) {
        return <div className="text-center text-sm text-gray-500 py-10">Chưa có công thức nào. Ở tab Tìm ngách hoặc Theo dõi đối thủ, bấm "Phân tích công thức" trên một kênh.</div>;
    }

    const generate = async () => {
        if (!formula || !target) return;
        setGen(true);
        try {
            const existingTitles = [...(target.ideas || []).map(i => i.title), ...(target.recentVideos || []).map(v => v.title)];
            const r = await generateOriginalIdeas(formula, { name: target.name, dna: target.dna, existingTitles }, { apiKeys, provider: selectedProvider, model: selectedModel }, 10, 'vi');
            setIdeas(r);
            setPicked(new Set(r.map((_, i) => i)));
            if (!r.length) showToast('AI không trả về ý tưởng nào, thử lại.', 'info');
        } catch (e: any) {
            showToast(friendlyAIError(selectedProvider, selectedModel, e), 'error');
        } finally { setGen(false); }
    };

    const pushIdeas = async () => {
        if (!formula || !target || !picked.size) return;
        setSaving(true);
        try {
            await onAddIdeas(target, ideas.filter((_, i) => picked.has(i)).map(i => ({ title: i.title, content: ideaToContent(i, formula) })));
            showToast(`Đã đưa ${picked.size} ý tưởng vào Kho ý tưởng của "${target.name}".`, 'success');
            setIdeas([]); setPicked(new Set());
        } catch (e: any) { showToast(e?.message || String(e), 'error'); }
        finally { setSaving(false); }
    };

    const appendDna = async () => {
        if (!formula || !target) return;
        if (!window.confirm(`Thêm tóm tắt công thức này vào cuối DNA kênh "${target.name}"? AI sẽ dùng nó khi viết kịch bản cho kênh.`)) return;
        try { await onAppendDna(target, formulaToText(formula)); showToast('Đã thêm vào DNA kênh.', 'success'); }
        catch (e: any) { showToast(e?.message || String(e), 'error'); }
    };

    return (
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-4">
            <div className="space-y-1">
                {data.formulas.map(f => (
                    <div key={f.id} className={`flex items-center gap-1 rounded-lg ${formula?.id === f.id ? 'bg-primary/10 text-primary' : 'hover:bg-gray-100 dark:hover:bg-gray-800'}`}>
                        <button onClick={() => setOpenId(f.id)} className="flex-1 text-left p-2 min-w-0">
                            <div className="font-semibold text-sm truncate flex items-center gap-1"><FlaskConical size={14} /> {f.sourceChannelTitle}</div>
                            <div className="text-xs text-gray-500">{new Date(f.createdAt).toLocaleDateString('vi-VN')}</div>
                        </button>
                        <button onClick={() => { if (window.confirm('Xóa công thức này?')) data.removeFormula(f.id); }} className="p-2 text-red-500 opacity-60 hover:opacity-100"><Trash2 size={14} /></button>
                    </div>
                ))}
            </div>

            {formula && (
                <div className="space-y-4">
                    <div className="p-5 rounded-xl bg-light-card dark:bg-dark-card shadow-sm space-y-4">
                        <div className="flex items-start justify-between gap-2">
                            <div>
                                <h3 className="text-lg font-bold">Công thức của "{formula.sourceChannelTitle}"</h3>
                                <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">{formula.summary}</p>
                                {formula.audience && <p className="text-sm mt-1"><b>Khán giả:</b> {formula.audience}</p>}
                            </div>
                            <button onClick={() => onKit(formula.sourceChannelId)} className="flex items-center gap-1 px-3 py-2 rounded-lg bg-primary text-white text-sm font-semibold shrink-0"><Rocket size={15} /> Lập kênh mới</button>
                            <button onClick={() => { navigator.clipboard?.writeText(formulaToText(formula)); showToast('Đã sao chép.', 'success'); }} title="Sao chép" className="p-2 rounded hover:bg-gray-200 dark:hover:bg-gray-700"><Copy size={16} /></button>
                        </div>
                        <div className="grid md:grid-cols-2 gap-4">
                            <Section title="Trụ cột nội dung" items={formula.contentPillars} />
                            <div>
                                <h4 className="font-semibold text-sm mb-1">Mẫu tiêu đề</h4>
                                <ul className="text-sm space-y-1">{formula.titlePatterns.map((p, i) => <li key={i}><span className="font-mono text-xs px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800">{p.pattern}</span>{p.why && <span className="text-gray-500"> — {p.why}</span>}</li>)}</ul>
                            </div>
                            <Section title="Mẫu thumbnail" items={formula.thumbnailPatterns} />
                            <Section title="Hook & cấu trúc video" items={formula.hookAndStructure} />
                            <Section title="Điều làm video kém" items={formula.whatUnderperforms} />
                            <Section title="Cách làm khác biệt, tốt hơn" items={formula.differentiationTips} />
                        </div>
                        {formula.formatNotes && <p className="text-sm"><b>Định dạng:</b> {formula.formatNotes}</p>}
                        {formula.risks.length > 0 && (
                            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30">
                                <h4 className="font-semibold text-sm flex items-center gap-1 text-red-700 dark:text-red-300"><ShieldAlert size={14} /> Cần tránh</h4>
                                <ul className="list-disc pl-5 text-sm">{formula.risks.map((x, i) => <li key={i}>{x}</li>)}</ul>
                            </div>
                        )}
                    </div>

                    <div className="p-5 rounded-xl bg-light-card dark:bg-dark-card shadow-sm space-y-3">
                        <h3 className="font-bold flex items-center gap-2"><Lightbulb size={18} className="text-yellow-500" /> Áp dụng cho kênh của bạn</h3>
                        {usable.length === 0 ? (
                            <p className="text-sm text-gray-500">Bạn chưa có kênh nào được phép chỉnh.</p>
                        ) : (
                            <div className="flex flex-col md:flex-row gap-2">
                                <select value={targetId} onChange={e => setTargetId(e.target.value)} className="flex-1 p-2 rounded-lg bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm">
                                    {usable.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                </select>
                                <button onClick={generate} disabled={gen || !target} className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-primary text-white font-semibold disabled:opacity-60">
                                    {gen ? <Loader size={16} className="animate-spin" /> : <Lightbulb size={16} />} Gợi ý 10 ý tưởng gốc
                                </button>
                                {target && target.ownerId === user.uid && (
                                    <button onClick={appendDna} className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-primary text-primary font-semibold">
                                        <Dna size={16} /> Thêm vào DNA kênh
                                    </button>
                                )}
                            </div>
                        )}

                        {ideas.length > 0 && (
                            <>
                                <div className="space-y-2">
                                    {ideas.map((i, idx) => (
                                        <label key={idx} className="flex gap-3 p-3 rounded-lg border border-gray-200 dark:border-gray-700 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800">
                                            <input type="checkbox" className="mt-1" checked={picked.has(idx)}
                                                onChange={() => setPicked(p => { const n = new Set(p); n.has(idx) ? n.delete(idx) : n.add(idx); return n; })} />
                                            <div className="text-sm">
                                                <div className="font-semibold">{i.title}</div>
                                                {i.angle && <div className="text-gray-600 dark:text-gray-300"><ChevronRight size={12} className="inline" /> {i.angle}</div>}
                                                {i.hook && <div className="text-gray-500 italic">Hook: {i.hook}</div>}
                                                {i.thumbnailConcept && <div className="text-gray-500">Thumbnail: {i.thumbnailConcept}</div>}
                                            </div>
                                        </label>
                                    ))}
                                </div>
                                <div className="flex justify-end">
                                    <button onClick={pushIdeas} disabled={saving || !picked.size} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-green-600 text-white font-semibold disabled:opacity-60">
                                        {saving && <Loader size={16} className="animate-spin" />} Đưa {picked.size} ý tưởng vào Kho ý tưởng
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

import React, { useState } from 'react';
import { X, Check, Ban, Loader } from 'lucide-react';
import { ScriptEngine } from '../services/competitorEngine';
import { EngineRequest } from '../services/engineSharing';

type Toast = (m: string, t: 'success' | 'error' | 'info') => void;
interface Props {
    channelName: string;
    requests: EngineRequest[];
    engines: ScriptEngine[];            // the owner's own engines
    onApprove: (r: EngineRequest) => Promise<void>;
    onReject: (r: EngineRequest, reason: string) => Promise<void>;
    onClose: () => void;
    showToast: Toast;
}

const FIELDS: { key: string; label: string; get: (x: any) => string }[] = [
    { key: 'minutes', label: 'Thời lượng (phút)', get: x => String(x?.targetMinutes ?? '') },
    { key: 'master', label: 'Câu lệnh viết kịch bản (master)', get: x => x?.prompts?.masterPrompt || '' },
    { key: 'title', label: 'Câu lệnh tiêu đề', get: x => x?.prompts?.titlePrompt || '' },
    { key: 'thumb', label: 'Câu lệnh thumbnail', get: x => x?.prompts?.thumbnailPrompt || '' },
    { key: 'package', label: 'Câu lệnh gói SEO', get: x => x?.prompts?.packagePrompt || '' },
    { key: 'outline', label: 'Dàn ý', get: x => (x?.prompts?.outlineTemplate || []).map((o: any) => `${o.part} (${o.sharePct}%): ${o.purpose}`).join('\n') },
    { key: 'thumbTpl', label: 'Mẫu prompt thumbnail', get: x => x?.thumbStyle?.promptTemplate || '' },
];

const fmt = (iso: string) => new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

export const EngineRequestsModal: React.FC<Props> = ({ channelName, requests, engines, onApprove, onReject, onClose, showToast }) => {
    const [busy, setBusy] = useState('');
    const run = async (id: string, fn: () => Promise<void>, ok: string) => {
        setBusy(id);
        try { await fn(); showToast(ok, 'success'); } catch (e: any) { showToast(`Không thực hiện được: ${e?.message || e}`, 'error'); }
        finally { setBusy(''); }
    };
    return (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
            <div className="bg-light-card dark:bg-dark-card rounded-xl shadow-xl w-full max-w-5xl max-h-[92vh] overflow-y-auto p-5 space-y-4" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between">
                    <h3 className="text-lg font-bold">Đề xuất sửa Bộ máy kịch bản · {channelName}</h3>
                    <button onClick={onClose}><X size={18} /></button>
                </div>
                {requests.length === 0 && <p className="text-sm text-gray-500">Không còn đề xuất nào chờ duyệt.</p>}
                {requests.map(r => {
                    const cur = engines.find(e => e.id === r.engineId);
                    const changed = FIELDS.filter(f => f.get(cur) !== f.get(r.proposed));
                    return (
                        <div key={r.id} className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="text-sm"><b>{r.byName || 'Nhân sự'}</b> đề xuất sửa bộ máy học từ <b>{r.competitorTitle}</b> · {fmt(r.at)}</div>
                                <div className="flex gap-2">
                                    <button disabled={!!busy || !cur} onClick={() => run(r.id, () => onApprove(r), 'Đã duyệt và áp dụng thay đổi.')}
                                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-green-600 text-white text-sm font-semibold disabled:opacity-50">
                                        {busy === r.id ? <Loader size={14} className="animate-spin" /> : <Check size={14} />} Duyệt
                                    </button>
                                    <button disabled={!!busy} onClick={() => { const reason = window.prompt('Lý do từ chối (không bắt buộc):'); if (reason !== null) run(r.id, () => onReject(r, reason), 'Đã từ chối đề xuất.'); }}
                                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-500 text-red-600 text-sm font-semibold disabled:opacity-50"><Ban size={14} /> Từ chối</button>
                                </div>
                            </div>
                            {!cur && <p className="text-sm text-red-600">Bộ máy này không còn trong tài khoản của bạn nên không áp dụng được.</p>}
                            {cur && changed.length === 0 && <p className="text-sm text-gray-500">Đề xuất này giống hệt bộ máy hiện tại.</p>}
                            {cur && changed.map(f => (
                                <div key={f.key} className="space-y-1">
                                    <div className="text-xs font-semibold text-gray-600 dark:text-gray-300">{f.label}</div>
                                    <div className="grid md:grid-cols-2 gap-2">
                                        <div><div className="text-[11px] text-gray-500 mb-0.5">Hiện tại</div>
                                            <pre className="whitespace-pre-wrap text-xs p-2 rounded bg-red-50 dark:bg-red-900/20 max-h-56 overflow-y-auto">{f.get(cur) || '—'}</pre></div>
                                        <div><div className="text-[11px] text-gray-500 mb-0.5">Đề xuất</div>
                                            <pre className="whitespace-pre-wrap text-xs p-2 rounded bg-green-50 dark:bg-green-900/20 max-h-56 overflow-y-auto">{f.get(r.proposed) || '—'}</pre></div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

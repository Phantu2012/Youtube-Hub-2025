import React, { useState } from 'react';
import { Rocket, CheckCircle2, ChevronRight, Plus, Trash2, X } from 'lucide-react';
import { Channel } from '../../types';
import { NicheData } from './useWatchlist';
import { ChannelLaunch, LAUNCH_STEPS, LaunchStep, newLaunch } from '../../services/launchService';

export const launchProgress = (l: ChannelLaunch, data: NicheData, channels: Channel[]): Record<LaunchStep, boolean> => {
    const watched = new Set(data.watchlist.map(w => w.id));
    const ch = l.channelId ? channels.find(c => c.id === l.channelId) : null;
    return {
        1: l.competitorIds.length > 0,
        2: l.competitorIds.length > 0 && l.competitorIds.every(id => watched.has(id)),
        3: !!ch,
        4: !!ch && data.engines.some(e => e.myChannelId === ch.id),
        5: !!ch && (ch.ideas || []).length > 0,
        6: (l.scriptsDone || 0) > 0,
    };
};

export const LaunchBar: React.FC<{
    data: NicheData;
    channels: Channel[];
    activeTab: string;
    onGo: (tab: string) => void;
    onRemoveCompetitor: (id: string) => void;
}> = ({ data, channels, activeTab, onGo, onRemoveCompetitor }) => {
    const l = data.activeLaunch;
    const [editing, setEditing] = useState(false);

    const create = async () => {
        const x = await data.saveLaunch(newLaunch());
        data.setActiveLaunchId(x.id);
        onGo('find');
    };

    if (!l) {
        return (
            <div className="p-4 rounded-xl border-2 border-dashed border-primary/40 bg-primary/5 flex flex-wrap items-center justify-between gap-3">
                <div className="text-sm">
                    <div className="font-bold flex items-center gap-2"><Rocket size={18} className="text-primary" /> Mở kênh mới theo quy trình 6 bước</div>
                    <div className="text-gray-600 dark:text-gray-300">Tìm ngách → chọn đối thủ → lập kênh → bộ máy kịch bản → ý tưởng → chạy tự động.</div>
                </div>
                <div className="flex gap-2">
                    {data.launches.length > 0 && (
                        <select onChange={e => e.target.value && data.setActiveLaunchId(e.target.value)} defaultValue="" className="p-2 rounded-lg bg-light-card dark:bg-dark-card border border-gray-200 dark:border-gray-700 text-sm">
                            <option value="">Mở dự án đã có…</option>
                            {data.launches.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
                        </select>
                    )}
                    <button onClick={create} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white font-semibold text-sm"><Plus size={15} /> Bắt đầu mở kênh mới</button>
                </div>
            </div>
        );
    }

    const done = launchProgress(l, data, channels);
    const next = LAUNCH_STEPS.find(s => !done[s.step]);
    const ch = l.channelId ? channels.find(c => c.id === l.channelId) : null;

    return (
        <div className="p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm space-y-3 border border-primary/30">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                    <Rocket size={18} className="text-primary shrink-0" />
                    {editing ? (
                        <input autoFocus defaultValue={l.name} onBlur={e => { setEditing(false); if (e.target.value.trim() && e.target.value !== l.name) data.saveLaunch({ ...l, name: e.target.value.trim() }); }}
                            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} className="p-1 rounded bg-gray-100 dark:bg-gray-800 text-sm font-bold" />
                    ) : (
                        <button onClick={() => setEditing(true)} className="font-bold truncate" title="Đổi tên dự án">{ch ? ch.name : l.name}</button>
                    )}
                    {next && <span className="text-xs text-gray-500 hidden md:inline">· Bước tiếp: <b>{next.label}</b></span>}
                </div>
                <div className="flex items-center gap-2">
                    <select value={l.id} onChange={e => data.setActiveLaunchId(e.target.value)} className="p-1.5 rounded-lg bg-gray-100 dark:bg-gray-800 text-xs">
                        {data.launches.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </select>
                    <button onClick={create} title="Dự án kênh mới khác" className="p-1.5 rounded hover:bg-gray-200 dark:hover:bg-gray-700"><Plus size={15} /></button>
                    <button onClick={() => data.setActiveLaunchId('')} title="Đóng quy trình (không xóa)" className="p-1.5 rounded hover:bg-gray-200 dark:hover:bg-gray-700"><X size={15} /></button>
                    <button onClick={() => { if (window.confirm('Xóa dự án mở kênh này? (Kênh, ý tưởng, kịch bản đã tạo vẫn giữ nguyên)')) { data.removeLaunch(l.id); data.setActiveLaunchId(''); } }} title="Xóa dự án" className="p-1.5 rounded text-red-500 hover:bg-red-500/10"><Trash2 size={15} /></button>
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-1">
                {LAUNCH_STEPS.map((s, i) => {
                    const isNext = next?.step === s.step;
                    return (
                        <React.Fragment key={s.step}>
                            <button onClick={() => onGo(s.tab)}
                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${done[s.step] ? 'bg-green-500/10 border-green-500/40 text-green-700 dark:text-green-300' : isNext ? 'bg-primary text-white border-primary' : 'border-gray-300 dark:border-gray-600 text-gray-500'} ${activeTab === s.tab ? 'ring-2 ring-primary/40' : ''}`}>
                                {done[s.step] ? <CheckCircle2 size={13} /> : <span className="w-4 text-center">{s.step}</span>} {s.label}
                            </button>
                            {i < LAUNCH_STEPS.length - 1 && <ChevronRight size={14} className="text-gray-400" />}
                        </React.Fragment>
                    );
                })}
            </div>
            {l.competitorIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 text-xs">
                    <span className="text-gray-500">Đối thủ:</span>
                    {l.competitorIds.map(id => (
                        <span key={id} className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-500/10 text-orange-700 dark:text-orange-300">
                            {l.competitorTitles[id] || id}<button onClick={() => onRemoveCompetitor(id)} className="opacity-60 hover:opacity-100"><X size={11} /></button>
                        </span>
                    ))}
                </div>
            )}
        </div>
    );
};

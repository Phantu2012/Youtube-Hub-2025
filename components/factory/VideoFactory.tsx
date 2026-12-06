import React, { useEffect, useMemo, useState } from 'react';
import {
    Clapperboard, Server, Loader, X, CheckCircle2, AlertTriangle, RotateCcw, Trash2, Youtube, Send, Ban, Copy, Check,
    FolderInput, Image as ImageIcon, Film, Clock, Sparkles, ChevronRight, Plus, ExternalLink,
} from 'lucide-react';
import { Channel, Project, User } from '../../types';
import {
    JobStatus, PublishInfo, RESTART_STEPS, STATUS_META, STEPS, VideoJob, VideoWorker, approveJob, cancelJob, createJobFromProject,
    deleteJob, fmtDuration, rejectJob, restartJob, retryUpload, stepIndex, workerOnline,
} from '../../services/videoFactory';

type Toast = (m: string, t: 'success' | 'error' | 'info') => void;
interface Props {
    user: User;
    channels: Channel[];
    projects: Project[];
    jobs: VideoJob[];
    workers: VideoWorker[];
    error: string;
    showToast: Toast;
}

const card = 'bg-light-card dark:bg-dark-card rounded-xl shadow-sm border border-gray-200 dark:border-gray-700';
const inputCls = 'w-full p-2 rounded-lg bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 text-sm';
const btn = 'flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-semibold disabled:opacity-50';
const ago = (iso?: string) => {
    if (!iso) return '';
    const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
    return s < 60 ? 'vừa xong' : s < 3600 ? `${Math.round(s / 60)} phút trước` : s < 86400 ? `${Math.round(s / 3600)} giờ trước` : new Date(iso).toLocaleDateString('vi-VN');
};
const toLocalInput = (iso: string) => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const Badge: React.FC<{ s: JobStatus }> = ({ s }) => <span className={`px-2 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap ${STATUS_META[s]?.cls || ''}`}>{STATUS_META[s]?.label || s}</span>;

// ---------------- Worker ----------------

const WorkerPanel: React.FC<{ user: User; workers: VideoWorker[] }> = ({ user, workers }) => {
    const [copied, setCopied] = useState(false);
    const online = workers.filter(workerOnline);
    const copy = () => { navigator.clipboard.writeText(user.uid); setCopied(true); setTimeout(() => setCopied(false), 1500); };
    if (!workers.length) return (
        <div className={`${card} p-5 space-y-3`}>
            <div className="flex items-center gap-2 font-bold"><Server size={18} className="text-primary" /> Kết nối Worker</div>
            <p className="text-sm text-gray-600 dark:text-gray-300">Worker là chương trình chạy trên VPS (hoặc máy cá nhân) làm phần nặng: Claude phân cảnh, vẽ khung hình, render và đăng YouTube. Hub chỉ hiển thị tiến độ và cho anh duyệt.</p>
            <ol className="text-sm list-decimal pl-5 space-y-1 text-gray-600 dark:text-gray-300">
                <li>Trên VPS: tải mã nguồn repo, vào thư mục <code className="px-1 rounded bg-gray-100 dark:bg-gray-800">worker/</code>, chạy <code className="px-1 rounded bg-gray-100 dark:bg-gray-800">npm install</code> rồi <code className="px-1 rounded bg-gray-100 dark:bg-gray-800">npm run setup</code>.</li>
                <li>Sao chép <code className="px-1 rounded bg-gray-100 dark:bg-gray-800">.env.example</code> thành <code className="px-1 rounded bg-gray-100 dark:bg-gray-800">.env</code>, điền khoá Claude, khoá Firebase và UID bên dưới.</li>
                <li>Chạy <code className="px-1 rounded bg-gray-100 dark:bg-gray-800">npm start</code> — worker sẽ hiện ở đây trong vòng 30 giây.</li>
            </ol>
            <div className="flex items-center gap-2 text-sm">
                <span className="text-gray-500">OWNER_UID:</span>
                <code className="px-2 py-1 rounded bg-gray-100 dark:bg-gray-800 font-mono">{user.uid}</code>
                <button onClick={copy} className="p-1.5 rounded hover:bg-gray-200 dark:hover:bg-gray-700">{copied ? <Check size={14} className="text-green-500" /> : <Copy size={14} />}</button>
            </div>
            <p className="text-xs text-gray-500">Hướng dẫn chi tiết: <code>worker/README.md</code> trong repo.</p>
        </div>
    );
    return (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {workers.map(w => {
                const on = workerOnline(w);
                return (
                    <div key={w.id} className={`${card} p-4 space-y-2`}>
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2 font-semibold"><Server size={16} className={on ? 'text-green-500' : 'text-gray-400'} /> {w.name}</div>
                            <span className={`text-xs px-2 py-0.5 rounded-full ${on ? 'bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-200' : 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300'}`}>{on ? (w.busyJobId ? 'Đang dựng' : 'Sẵn sàng') : `Mất kết nối · ${ago(w.lastSeen)}`}</span>
                        </div>
                        <div className="text-xs text-gray-500 dark:text-gray-400 space-y-0.5">
                            <div>Claude: {w.model}{w.directorModel && w.directorModel !== w.model ? ` · đạo diễn ${w.directorModel}` : ''}</div>
                            <div>Ảnh AI: {w.images ? w.imageModel : 'tắt'} · Kiểm tra khung hình: {w.qc ? 'bật' : 'tắt'} · {w.fps || 24}fps{w.turbo ? ' turbo' : ''}</div>
                            <div>Kênh YouTube đã kết nối: {w.youtubeChannels?.length ? w.youtubeChannels.map(c => c.title).join(', ') : <span className="text-orange-500">chưa có (npm run auth-youtube)</span>}</div>
                            {!!w.queue && <div>Hàng chờ: {w.queue} video</div>}
                        </div>
                    </div>
                );
            })}
            {!online.length && <div className={`${card} p-4 text-sm text-orange-600 flex items-start gap-2`}><AlertTriangle size={16} className="mt-0.5 flex-shrink-0" /> Không có worker nào đang chạy — video mới sẽ nằm chờ tới khi worker bật lại.</div>}
        </div>
    );
};

// ---------------- Gửi từ dự án ----------------

const FromProjectModal: React.FC<{ user: User; channels: Channel[]; projects: Project[]; jobs: VideoJob[]; onClose: () => void; showToast: Toast }> = ({ user, channels, projects, jobs, onClose, showToast }) => {
    const ready = projects.filter(p => p.voice?.audioUrl && p.voice?.srtUrl && channels.find(c => c.id === p.channelId)?.ownerId === user.uid);
    const sent = new Set(jobs.filter(j => !['canceled', 'rejected', 'failed'].includes(j.status)).map(j => j.projectId));
    const [pick, setPick] = useState<string>(ready.find(p => !sent.has(p.id))?.id || '');
    const [aiImages, setAiImages] = useState(true);
    const [ratio, setRatio] = useState(20);
    const [captions, setCaptions] = useState(true);
    const [busy, setBusy] = useState(false);
    const go = async () => {
        const p = ready.find(x => x.id === pick); if (!p) return;
        setBusy(true);
        try { await createJobFromProject(user, p, channels.find(c => c.id === p.channelId), { aiImages, aiImageRatio: ratio / 100, captions }); showToast('Đã gửi sang Xưởng Video.', 'success'); onClose(); }
        catch (e: any) { showToast(String(e?.message || e), 'error'); }
        finally { setBusy(false); }
    };
    return (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
            <div className={`${card} w-full max-w-xl max-h-[90vh] overflow-y-auto p-5 space-y-4`} onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between"><h3 className="text-lg font-bold">Dựng video từ dự án</h3><button onClick={onClose}><X size={18} /></button></div>
                {!ready.length ? (
                    <p className="text-sm text-gray-500">Chưa có dự án nào có giọng đọc + phụ đề trên cloud. Mở dự án → "Tạo giọng đọc" → lưu lên cloud, hoặc thả file voice + .srt vào thư mục theo dõi của worker.</p>
                ) : (
                    <>
                        <div className="space-y-1 max-h-72 overflow-y-auto">
                            {ready.map(p => (
                                <label key={p.id} className={`flex items-center gap-3 p-2 rounded-lg border cursor-pointer ${pick === p.id ? 'border-primary bg-primary/5' : 'border-gray-200 dark:border-gray-700'}`}>
                                    <input type="radio" checked={pick === p.id} onChange={() => setPick(p.id)} />
                                    <div className="min-w-0 flex-1">
                                        <div className="text-sm font-semibold truncate">{p.videoTitle || p.projectName}</div>
                                        <div className="text-xs text-gray-500">{channels.find(c => c.id === p.channelId)?.name} · giọng đọc {fmtDuration(p.voice?.durationSec)}{sent.has(p.id) ? ' · đã gửi trước đó' : ''}</div>
                                    </div>
                                </label>
                            ))}
                        </div>
                        <div className="space-y-2 text-sm">
                            <label className="flex items-center gap-2"><input type="checkbox" checked={aiImages} onChange={e => setAiImages(e.target.checked)} /> Dùng ảnh AI xen kẽ cảnh bản đồ / Countryball</label>
                            {aiImages && <label className="flex items-center gap-3 pl-6">Tỉ lệ cảnh ảnh AI <input type="range" min={5} max={50} step={5} value={ratio} onChange={e => setRatio(+e.target.value)} /> <b>{ratio}%</b></label>}
                            <label className="flex items-center gap-2"><input type="checkbox" checked={captions} onChange={e => setCaptions(e.target.checked)} /> Gắn phụ đề vào hình</label>
                        </div>
                        <div className="flex justify-end gap-2">
                            <button onClick={onClose} className={`${btn} border border-gray-300 dark:border-gray-600`}>Huỷ</button>
                            <button onClick={go} disabled={!pick || busy} className={`${btn} bg-primary text-white`}>{busy ? <Loader size={14} className="animate-spin" /> : <Send size={14} />} Gửi dựng</button>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
};

// ---------------- Chi tiết + duyệt ----------------

const PublishForm: React.FC<{ user: User; job: VideoJob; project?: Project; workers: VideoWorker[]; onDone: () => void; showToast: Toast }> = ({ user, job, project, workers, onDone, showToast }) => {
    const ytChannels = useMemo(() => {
        const m = new Map<string, string>();
        workers.forEach(w => (w.youtubeChannels || []).forEach(c => m.set(c.id, c.title)));
        return [...m.entries()].map(([id, title]) => ({ id, title }));
    }, [workers]);
    const titles = [project?.videoTitle, ...(job.seo?.titles || [])].filter(Boolean) as string[];
    const [f, setF] = useState<PublishInfo>({
        youtubeChannelId: job.publish?.youtubeChannelId || ytChannels[0]?.id || '',
        title: job.publish?.title || titles[0] || job.title,
        description: job.publish?.description || project?.description || job.seo?.description || '',
        tags: job.publish?.tags || (project?.tags?.length ? project.tags : job.seo?.tags || []),
        privacy: job.publish?.privacy || 'private',
        publishAt: job.publish?.publishAt || null,
        categoryId: '27',
        syntheticMedia: job.publish?.syntheticMedia ?? !!job.stats?.aiImagesOk,
    });
    const [schedule, setSchedule] = useState(!!f.publishAt);
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState('');
    const set = (p: Partial<PublishInfo>) => setF(x => ({ ...x, ...p }));

    const approve = async () => {
        if (!f.youtubeChannelId) { showToast('Chọn kênh YouTube (kết nối trên worker bằng npm run auth-youtube).', 'error'); return; }
        if (!f.title.trim()) { showToast('Nhập tiêu đề.', 'error'); return; }
        if (schedule && (!f.publishAt || new Date(f.publishAt).getTime() < Date.now() + 15 * 60000)) { showToast('Giờ lên lịch phải sau hiện tại ít nhất 15 phút.', 'error'); return; }
        setBusy('approve');
        try { await approveJob(user, job, { ...f, publishAt: schedule ? f.publishAt : null }); showToast('Đã duyệt — worker sẽ đăng lên YouTube.', 'success'); onDone(); }
        catch (e: any) { showToast(String(e?.message || e), 'error'); } finally { setBusy(''); }
    };
    const reject = async () => {
        setBusy('reject');
        try { await rejectJob(user, job, reason.trim()); showToast('Đã từ chối video.', 'info'); onDone(); }
        catch (e: any) { showToast(String(e?.message || e), 'error'); } finally { setBusy(''); }
    };

    return (
        <div className="space-y-3">
            <h4 className="font-bold flex items-center gap-2"><Youtube size={18} className="text-red-500" /> Duyệt & đăng</h4>
            <div className="grid sm:grid-cols-2 gap-3">
                <label className="text-sm space-y-1"><span className="font-semibold">Kênh YouTube</span>
                    <select className={inputCls} value={f.youtubeChannelId} onChange={e => set({ youtubeChannelId: e.target.value })}>
                        {!ytChannels.length && <option value="">— chưa kết nối kênh nào trên worker —</option>}
                        {ytChannels.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
                    </select>
                </label>
                <label className="text-sm space-y-1"><span className="font-semibold">Chế độ</span>
                    <select className={inputCls} value={schedule ? 'schedule' : f.privacy} onChange={e => { const v = e.target.value; if (v === 'schedule') { setSchedule(true); if (!f.publishAt) { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(19, 0, 0, 0); set({ publishAt: d.toISOString() }); } } else { setSchedule(false); set({ privacy: v as any }); } }}>
                        <option value="private">Riêng tư (tự công khai sau)</option>
                        <option value="unlisted">Không công khai</option>
                        <option value="public">Công khai ngay</option>
                        <option value="schedule">Lên lịch công khai</option>
                    </select>
                </label>
            </div>
            {schedule && <label className="text-sm space-y-1 block"><span className="font-semibold">Giờ công khai</span><input type="datetime-local" className={inputCls} value={f.publishAt ? toLocalInput(f.publishAt) : ''} onChange={e => set({ publishAt: e.target.value ? new Date(e.target.value).toISOString() : null })} /></label>}
            <label className="text-sm space-y-1 block"><span className="font-semibold">Tiêu đề</span>
                <input className={inputCls} value={f.title} maxLength={100} onChange={e => set({ title: e.target.value })} />
                {titles.length > 1 && <div className="flex flex-wrap gap-1 pt-1">{titles.map((t, i) => <button key={i} type="button" onClick={() => set({ title: t })} className="text-xs px-2 py-0.5 rounded-full border border-gray-300 dark:border-gray-600 hover:border-primary truncate max-w-full">{t}</button>)}</div>}
            </label>
            <label className="text-sm space-y-1 block"><span className="font-semibold">Mô tả</span><textarea className={inputCls} rows={6} value={f.description} onChange={e => set({ description: e.target.value })} /></label>
            <label className="text-sm space-y-1 block"><span className="font-semibold">Thẻ (phân cách bằng dấu phẩy)</span><input className={inputCls} value={f.tags.join(', ')} onChange={e => set({ tags: e.target.value.split(',').map(x => x.trim()).filter(Boolean) })} /></label>
            <label className="text-sm flex items-start gap-2"><input type="checkbox" className="mt-1" checked={!!f.syntheticMedia} onChange={e => set({ syntheticMedia: e.target.checked })} /> <span>Khai báo "nội dung chỉnh sửa / tạo bằng AI trông như thật" với YouTube{job.stats?.aiImagesOk ? ` (video có ${job.stats.aiImagesOk} ảnh AI)` : ''}</span></label>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-200 dark:border-gray-700">
                <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                    <input className={inputCls} placeholder="Lý do từ chối (tuỳ chọn)" value={reason} onChange={e => setReason(e.target.value)} />
                    <button onClick={reject} disabled={!!busy} className={`${btn} border border-orange-400 text-orange-600 whitespace-nowrap`}>{busy === 'reject' ? <Loader size={14} className="animate-spin" /> : <Ban size={14} />} Từ chối</button>
                </div>
                <button onClick={approve} disabled={!!busy} className={`${btn} bg-green-600 text-white`}>{busy === 'approve' ? <Loader size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Duyệt & đăng</button>
            </div>
        </div>
    );
};

const JobDetail: React.FC<{ user: User; job: VideoJob; project?: Project; workers: VideoWorker[]; onClose: () => void; showToast: Toast }> = ({ user, job, project, workers, onClose, showToast }) => {
    const [restart, setRestart] = useState('render');
    const [busy, setBusy] = useState('');
    const st = job.status; const meta = STATUS_META[st];
    const building = meta?.group === 'building' && !['approved', 'uploading'].includes(st);
    const act = async (k: string, fn: () => Promise<any>, ok: string) => { setBusy(k); try { await fn(); showToast(ok, 'success'); } catch (e: any) { showToast(String(e?.message || e), 'error'); } finally { setBusy(''); } };
    const cur = stepIndex(st);
    const failedStep = st === 'failed' ? Math.max(0, STEPS.findIndex(s => s.key === ({ prep: 'plan', plan: 'plan', images: 'images', qc: 'qc', render: 'render', preview: 'render' } as any)[job.stage || 'plan'])) : -1;
    const s = job.stats || {};

    return (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-2 sm:p-4" onClick={onClose}>
            <div className={`${card} w-full max-w-5xl max-h-[95vh] overflow-y-auto`} onClick={e => e.stopPropagation()}>
                <div className="sticky top-0 z-10 bg-light-card dark:bg-dark-card flex items-start justify-between gap-3 p-4 border-b border-gray-200 dark:border-gray-700">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap"><Badge s={st} /><span className="text-xs text-gray-500">{job.channelName || 'Chưa gán kênh'} · {job.source === 'folder' ? `thư mục ${job.folderKey}` : 'từ dự án'} · tạo {ago(job.createdAt)}</span></div>
                        <h3 className="text-lg font-bold truncate mt-1">{job.title}</h3>
                    </div>
                    <button onClick={onClose} className="p-1"><X size={20} /></button>
                </div>

                <div className="p-4 space-y-5">
                    {/* các bước */}
                    <div className="flex items-center gap-1 overflow-x-auto pb-1">
                        {STEPS.map((x, i) => {
                            const doneStep = st === 'published' || i < cur; const active = i === cur && !['published', 'canceled'].includes(st); const bad = i === failedStep || (st === 'upload_failed' && x.key === 'publish');
                            return (
                                <React.Fragment key={x.key}>
                                    <div className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${bad ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200' : doneStep ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200' : active ? 'bg-primary/10 text-primary' : 'bg-gray-100 text-gray-500 dark:bg-gray-800'}`}>
                                        {bad ? <AlertTriangle size={13} /> : doneStep ? <CheckCircle2 size={13} /> : active && building ? <Loader size={13} className="animate-spin" /> : <span className="w-3 text-center">{i + 1}</span>}{x.label}
                                    </div>
                                    {i < STEPS.length - 1 && <ChevronRight size={14} className="text-gray-400 flex-shrink-0" />}
                                </React.Fragment>
                            );
                        })}
                    </div>
                    {(building || st === 'approved' || st === 'uploading') && (
                        <div>
                            <div className="flex justify-between text-xs text-gray-500 mb-1"><span>{job.message || meta?.label}</span><span>{job.progress || 0}%</span></div>
                            <div className="h-2 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden"><div className="h-full bg-primary transition-all" style={{ width: `${job.progress || 0}%` }} /></div>
                        </div>
                    )}
                    {job.error && <div className="p-3 rounded-lg bg-red-50 dark:bg-red-900/30 text-sm text-red-700 dark:text-red-200 whitespace-pre-wrap font-mono">{job.error}</div>}
                    {st === 'published' && job.youtube && (
                        <a href={job.youtube.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 p-3 rounded-lg bg-green-50 dark:bg-green-900/30 text-green-800 dark:text-green-200 text-sm font-semibold"><Youtube size={18} /> {job.message} — {job.youtube.url} <ExternalLink size={14} /></a>
                    )}
                    {st === 'rejected' && <div className="p-3 rounded-lg bg-orange-50 dark:bg-orange-900/30 text-sm">Đã từ chối{job.rejectReason ? `: ${job.rejectReason}` : ''}. Có thể dựng lại bên dưới.</div>}

                    {/* xem trước */}
                    {(job.preview?.videoUrl || job.preview?.thumbUrl) && (
                        <div className="grid lg:grid-cols-3 gap-4">
                            <div className="lg:col-span-2">
                                {job.preview?.videoUrl
                                    ? <video src={job.preview.videoUrl} controls preload="metadata" poster={job.preview.thumbUrl} className="w-full rounded-lg bg-black aspect-video" />
                                    : <div className="aspect-video rounded-lg bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-sm text-gray-500">Bản xem trước đã được xoá sau khi đăng</div>}
                                <p className="text-xs text-gray-500 mt-1">Bản xem trước {job.preview?.videoUrl ? '360p' : ''} · bản gốc 1080p {job.preview?.sizeMb ? `${job.preview.sizeMb} MB ` : ''}nằm trên worker.</p>
                            </div>
                            <div className="space-y-2">
                                {job.preview?.thumbUrl && <div><div className="text-xs font-semibold mb-1">Thumbnail</div><img src={job.preview.thumbUrl} className="w-full rounded-lg" /></div>}
                                <div className="grid grid-cols-2 gap-2 text-xs">
                                    <Stat icon={<Clock size={13} />} label="Thời lượng" value={fmtDuration(s.durationSec)} />
                                    <Stat icon={<Film size={13} />} label="Số cảnh" value={`${s.shots || '—'}${s.uniqueTemplates ? ` · ${s.uniqueTemplates} mẫu` : ''}`} />
                                    <Stat icon={<ImageIcon size={13} />} label="Ảnh AI" value={`${s.aiImagesOk ?? s.aiImages ?? 0}${s.aiImagesFailed ? ` (${s.aiImagesFailed} lỗi)` : ''}`} />
                                    <Stat icon={<Sparkles size={13} />} label="Claude sửa" value={s.qcIssues ? `${s.qcFixed || 0}/${s.qcIssues} cảnh` : '0'} />
                                </div>
                                {!!s.renderMinutes && <div className="text-xs text-gray-500">Dựng mất {s.renderMinutes} phút{s.claudeTokensIn ? ` · Claude ${Math.round((s.claudeTokensIn + (s.claudeTokensOut || 0)) / 1000)}k token` : ''}</div>}
                            </div>
                        </div>
                    )}
                    {!!job.preview?.sheetUrls?.length && (
                        <details className="rounded-lg border border-gray-200 dark:border-gray-700">
                            <summary className="cursor-pointer p-3 text-sm font-semibold">Bảng phân cảnh ({job.preview.sheetUrls.length} tấm, 16 cảnh / tấm)</summary>
                            <div className="p-3 space-y-2">{job.preview.sheetUrls.map((u, i) => <img key={i} src={u} className="w-full rounded" loading="lazy" />)}</div>
                        </details>
                    )}

                    {st === 'review' && <PublishForm user={user} job={job} project={project} workers={workers} onDone={onClose} showToast={showToast} />}

                    {/* thao tác */}
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-200 dark:border-gray-700">
                        {(building || st === 'approved') && <button onClick={() => act('cancel', () => cancelJob(user, job), 'Đã gửi yêu cầu huỷ.')} disabled={!!busy || job.cancelRequested} className={`${btn} border border-gray-300 dark:border-gray-600`}><Ban size={14} /> {job.cancelRequested ? 'Đang huỷ…' : 'Huỷ'}</button>}
                        {st === 'upload_failed' && <button onClick={() => act('retry', () => retryUpload(user, job), 'Đã yêu cầu đăng lại.')} disabled={!!busy} className={`${btn} bg-primary text-white`}><RotateCcw size={14} /> Thử đăng lại</button>}
                        {['failed', 'review', 'rejected', 'canceled', 'upload_failed'].includes(st) && (
                            <div className="flex items-center gap-2">
                                <select className={`${inputCls} !w-auto`} value={restart} onChange={e => setRestart(e.target.value)}>{RESTART_STEPS.map(r => <option key={r.key} value={r.key}>{r.label}</option>)}</select>
                                <button onClick={() => act('restart', () => restartJob(user, job, restart), 'Đã đưa vào hàng chờ dựng lại.')} disabled={!!busy} className={`${btn} border border-primary text-primary`}><RotateCcw size={14} /> Dựng lại</button>
                            </div>
                        )}
                        {['failed', 'rejected', 'canceled', 'published'].includes(st) && <button onClick={() => { if (confirm('Xoá job này khỏi danh sách? (Không xoá video đã đăng trên YouTube)')) act('del', async () => { await deleteJob(user, job); onClose(); }, 'Đã xoá.'); }} disabled={!!busy} className={`${btn} text-red-600 ml-auto`}><Trash2 size={14} /> Xoá</button>}
                    </div>

                    {/* nhật ký */}
                    {!!job.log?.length && (
                        <details className="text-xs">
                            <summary className="cursor-pointer font-semibold text-sm">Nhật ký ({job.log.length})</summary>
                            <div className="mt-2 space-y-1 max-h-60 overflow-y-auto font-mono">
                                {[...job.log].reverse().map((l, i) => <div key={i}><span className="text-gray-400">{new Date(l.at).toLocaleString('vi-VN')}</span> {l.text}</div>)}
                            </div>
                        </details>
                    )}
                </div>
            </div>
        </div>
    );
};
const Stat: React.FC<{ icon: React.ReactNode; label: string; value: string }> = ({ icon, label, value }) => (
    <div className="p-2 rounded-lg bg-light-bg dark:bg-dark-bg"><div className="flex items-center gap-1 text-gray-500">{icon}{label}</div><div className="font-bold text-sm">{value}</div></div>
);

// ---------------- Trang chính ----------------

type Filter = 'active' | 'review' | 'done' | 'error' | 'all';

export const VideoFactory: React.FC<Props> = ({ user, channels, projects, jobs, workers, error, showToast }) => {
    const [filter, setFilter] = useState<Filter>('active');
    const [openId, setOpenId] = useState<string | null>(null);
    const [fromProject, setFromProject] = useState(false);
    const counts = useMemo(() => ({
        active: jobs.filter(j => STATUS_META[j.status]?.group === 'building').length,
        review: jobs.filter(j => j.status === 'review').length,
        done: jobs.filter(j => STATUS_META[j.status]?.group === 'done').length,
        error: jobs.filter(j => STATUS_META[j.status]?.group === 'error').length,
        all: jobs.length,
    }), [jobs]);
    useEffect(() => { if (filter === 'active' && !counts.active && counts.review) setFilter('review'); }, [counts.active, counts.review]);
    const shown = jobs.filter(j => filter === 'all' || (filter === 'review' ? j.status === 'review' : STATUS_META[j.status]?.group === (filter === 'active' ? 'building' : filter)));
    const open = jobs.find(j => j.id === openId);
    const TABS: [Filter, string][] = [['active', 'Đang làm'], ['review', 'Chờ duyệt'], ['done', 'Xong'], ['error', 'Lỗi'], ['all', 'Tất cả']];

    return (
        <div className="space-y-5 max-w-6xl mx-auto">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-2xl font-bold flex items-center gap-2"><Clapperboard className="text-primary" /> Xưởng Video</h2>
                    <p className="text-sm text-gray-500 dark:text-gray-400">Giọng đọc + phụ đề → Claude phân cảnh → bản đồ / Countryball / ảnh AI → render → anh duyệt → đăng YouTube.</p>
                </div>
                <button onClick={() => setFromProject(true)} className={`${btn} bg-primary text-white`}><Plus size={16} /> Dựng từ dự án</button>
            </div>

            <WorkerPanel user={user} workers={workers} />
            <div className={`${card} p-3 text-xs text-gray-600 dark:text-gray-300 flex items-start gap-2`}>
                <FolderInput size={16} className="text-primary flex-shrink-0 mt-0.5" />
                <span>Cách nhanh nhất: thả 1 thư mục cho mỗi video (gồm <b>voice.mp3</b> + <b>voice.srt</b>, thêm <b>kich-ban.txt</b> nếu có) vào thư mục theo dõi của worker{workers[0]?.watchDir ? <> (<code>{workers[0].watchDir}</code>)</> : ''}. Worker tự nhận sau ~30 giây khi file chép xong.</span>
            </div>

            {error && <div className="p-3 rounded-lg bg-red-50 dark:bg-red-900/30 text-sm text-red-700 dark:text-red-200">Không đọc được dữ liệu Xưởng Video: {error}. Nếu báo thiếu quyền, hãy dán lại Quy tắc Firestore mới (Quản trị → Quy tắc).</div>}

            <div className="flex gap-1 overflow-x-auto">
                {TABS.map(([k, l]) => (
                    <button key={k} onClick={() => setFilter(k)} className={`px-3 py-1.5 rounded-lg text-sm font-semibold whitespace-nowrap ${filter === k ? 'bg-primary/10 text-primary' : 'text-gray-500 hover:bg-gray-200 dark:hover:bg-gray-700'}`}>
                        {l} {!!counts[k] && <span className={`ml-1 px-1.5 rounded-full text-xs ${k === 'review' ? 'bg-yellow-400 text-black' : k === 'error' ? 'bg-red-500 text-white' : 'bg-gray-200 dark:bg-gray-700'}`}>{counts[k]}</span>}
                    </button>
                ))}
            </div>

            {!shown.length ? (
                <div className={`${card} p-10 text-center text-sm text-gray-500`}>Không có video nào ở mục này.</div>
            ) : (
                <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
                    {shown.map(j => (
                        <button key={j.id} onClick={() => setOpenId(j.id)} className={`${card} text-left overflow-hidden hover:border-primary transition-colors`}>
                            <div className="aspect-video bg-gray-100 dark:bg-gray-800 relative">
                                {j.preview?.thumbUrl ? <img src={j.preview.thumbUrl} className="w-full h-full object-cover" loading="lazy" /> : <div className="w-full h-full flex items-center justify-center text-gray-400"><Film size={36} /></div>}
                                <div className="absolute top-2 left-2"><Badge s={j.status} /></div>
                                {!!j.stats?.durationSec && <span className="absolute bottom-2 right-2 text-xs px-1.5 rounded bg-black/70 text-white">{fmtDuration(j.stats.durationSec)}</span>}
                            </div>
                            <div className="p-3 space-y-1.5">
                                <div className="font-semibold text-sm line-clamp-2">{j.title}</div>
                                <div className="text-xs text-gray-500">{j.channelName || 'Chưa gán kênh'} · {ago(j.updatedAt || j.createdAt)}</div>
                                {STATUS_META[j.status]?.group === 'building' && (
                                    <div>
                                        <div className="h-1.5 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden"><div className="h-full bg-primary transition-all" style={{ width: `${j.progress || 0}%` }} /></div>
                                        <div className="text-xs text-gray-500 mt-1 truncate">{j.message || STATUS_META[j.status].label}</div>
                                    </div>
                                )}
                                {j.status === 'published' && j.youtube && <div className="text-xs text-green-600 truncate">{j.youtube.url}</div>}
                                {STATUS_META[j.status]?.group === 'error' && <div className="text-xs text-red-600 line-clamp-2">{j.error}</div>}
                            </div>
                        </button>
                    ))}
                </div>
            )}

            {open && <JobDetail user={user} job={open} project={projects.find(p => p.id === open.projectId)} workers={workers} onClose={() => setOpenId(null)} showToast={showToast} />}
            {fromProject && <FromProjectModal user={user} channels={channels} projects={projects} jobs={jobs} onClose={() => setFromProject(false)} showToast={showToast} />}
        </div>
    );
};

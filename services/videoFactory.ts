import { useEffect, useMemo, useState } from 'react';
import { db } from '../firebase';
import { Channel, Project, User } from '../types';

// "Xưởng Video": video được dựng tự động bởi Worker (chạy trên VPS / máy cá nhân, xem thư mục worker/ trong repo).
// Hub chỉ tạo job, theo dõi tiến độ, xem trước, duyệt / từ chối và ra lệnh đăng. Worker ghi tiến độ bằng Firebase Admin.
// Dữ liệu: users/{ownerId}/video_jobs/{jobId}, users/{ownerId}/video_workers/{workerId}

export type JobStatus =
    | 'queued' | 'planning' | 'images' | 'qc' | 'rendering' | 'preview'
    | 'review' | 'approved' | 'uploading' | 'published'
    | 'rejected' | 'failed' | 'upload_failed' | 'canceled';

export interface PublishInfo {
    youtubeChannelId: string;
    title: string;
    description: string;
    tags: string[];
    privacy: 'private' | 'unlisted' | 'public';
    publishAt?: string | null;
    categoryId?: string;
    syntheticMedia?: boolean;
}

export interface VideoJob {
    id: string;
    title: string;
    source: 'folder' | 'hub';
    folderKey?: string;
    channelId?: string;
    channelName?: string;
    projectId?: string;
    language?: string;
    aiImages?: boolean;
    aiImageRatio?: number;
    status: JobStatus;
    stage?: string;
    progress?: number;
    message?: string;
    error?: string | null;
    log?: { at: string; text: string }[];
    workerId?: string;
    workerName?: string;
    createdAt: string;
    updatedAt?: string;
    startedAt?: string;
    finishedAt?: string;
    stats?: {
        shots?: number; uniqueTemplates?: number; aiImages?: number; aiImagesOk?: number; aiImagesFailed?: number;
        qcIssues?: number; qcFixed?: number; durationSec?: number; renderMinutes?: number; claudeTokensIn?: number; claudeTokensOut?: number;
    };
    preview?: { videoUrl?: string | null; thumbUrl?: string; sheetUrls?: string[]; sizeMb?: number };
    seo?: { titles?: string[]; description?: string; tags?: string[] } | null;
    bible?: { era?: string; summary?: string; title?: string };
    publish?: PublishInfo;
    approvedBy?: string;
    approvedAt?: string;
    rejectReason?: string;
    youtube?: { videoId: string; url: string; uploadedAt?: string; thumbOk?: boolean };
    restartFrom?: string | null;
    cancelRequested?: boolean;
}

export interface VideoWorker {
    id: string;
    name: string;
    version?: string;
    online?: boolean;
    lastSeen?: string;
    host?: string;
    platform?: string;
    cpus?: number;
    busyJobId?: string | null;
    uploadingJobId?: string | null;
    queue?: number;
    youtubeChannels?: { id: string; title: string }[];
    images?: boolean;
    imageModel?: string | null;
    qc?: boolean;
    model?: string;
    directorModel?: string;
    watchDir?: string;
    fps?: number;
    turbo?: boolean;
}

export const STATUS_META: Record<JobStatus, { label: string; cls: string; group: 'building' | 'review' | 'done' | 'error' }> = {
    queued: { label: 'Chờ dựng', cls: 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200', group: 'building' },
    planning: { label: 'Claude phân cảnh', cls: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-200', group: 'building' },
    images: { label: 'Tạo ảnh AI', cls: 'bg-purple-100 text-purple-800 dark:bg-purple-900/50 dark:text-purple-200', group: 'building' },
    qc: { label: 'Kiểm tra khung hình', cls: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-900/50 dark:text-cyan-200', group: 'building' },
    rendering: { label: 'Đang render', cls: 'bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200', group: 'building' },
    preview: { label: 'Tạo bản xem trước', cls: 'bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200', group: 'building' },
    review: { label: 'Chờ duyệt', cls: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/50 dark:text-yellow-200', group: 'review' },
    approved: { label: 'Đã duyệt — chờ đăng', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200', group: 'building' },
    uploading: { label: 'Đang đăng YouTube', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200', group: 'building' },
    published: { label: 'Đã đăng', cls: 'bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-200', group: 'done' },
    rejected: { label: 'Từ chối', cls: 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-200', group: 'done' },
    failed: { label: 'Lỗi dựng', cls: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200', group: 'error' },
    upload_failed: { label: 'Lỗi đăng', cls: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200', group: 'error' },
    canceled: { label: 'Đã huỷ', cls: 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300', group: 'done' },
};

export const STEPS: { key: string; label: string; statuses: JobStatus[] }[] = [
    { key: 'plan', label: 'Phân cảnh', statuses: ['queued', 'planning'] },
    { key: 'images', label: 'Ảnh AI', statuses: ['images'] },
    { key: 'qc', label: 'Kiểm tra', statuses: ['qc'] },
    { key: 'render', label: 'Render', statuses: ['rendering', 'preview'] },
    { key: 'review', label: 'Duyệt', statuses: ['review', 'rejected'] },
    { key: 'publish', label: 'Đăng', statuses: ['approved', 'uploading', 'published', 'upload_failed'] },
];
export const stepIndex = (s: JobStatus) => Math.max(0, STEPS.findIndex(x => x.statuses.includes(s)));

export const RESTART_STEPS = [
    { key: 'plan', label: 'Phân cảnh lại (Claude)' },
    { key: 'images', label: 'Tạo lại ảnh AI' },
    { key: 'qc', label: 'Kiểm tra lại khung hình' },
    { key: 'render', label: 'Chỉ render lại' },
];

/** Worker coi là đang chạy nếu báo về trong 2 phút gần nhất. */
export const workerOnline = (w?: VideoWorker | null) => !!w && w.online !== false && !!w.lastSeen && Date.now() - new Date(w.lastSeen).getTime() < 120000;

const jobsCol = (ownerId: string) => db.collection('users').doc(ownerId).collection('video_jobs');
const nowIso = () => new Date().toISOString();
const clean = (o: any) => JSON.parse(JSON.stringify(o));

export const useVideoFactory = (user: User | null) => {
    const [jobs, setJobs] = useState<VideoJob[]>([]);
    const [workers, setWorkers] = useState<VideoWorker[]>([]);
    const [error, setError] = useState('');
    const [, tick] = useState(0);
    useEffect(() => {
        if (!user) return;
        const onErr = (e: any) => { console.error('Video factory listener', e); setError(String(e?.message || e)); };
        const u1 = jobsCol(user.uid).orderBy('createdAt', 'desc').limit(150)
            .onSnapshot((s: any) => { setError(''); setJobs(s.docs.map((d: any) => ({ ...d.data(), id: d.id }) as VideoJob)); }, onErr);
        const u2 = db.collection('users').doc(user.uid).collection('video_workers')
            .onSnapshot((s: any) => setWorkers(s.docs.map((d: any) => ({ ...d.data(), id: d.id }) as VideoWorker)), onErr);
        const t = setInterval(() => tick(x => x + 1), 30000);   // cập nhật trạng thái online
        return () => { u1(); u2(); clearInterval(t); };
    }, [user?.uid]);
    const pendingReview = useMemo(() => jobs.filter(j => j.status === 'review').length, [jobs]);
    return { jobs, workers, error, pendingReview };
};

// ---------------- writes ----------------

/** Tạo job từ dự án đã có giọng đọc (MP3 + SRT trên Firebase Storage). Job nằm trong tài khoản chủ kênh. */
export const createJobFromProject = async (me: User, project: Project, channel: Channel | undefined, opts: { aiImages: boolean; aiImageRatio: number; captions: boolean }) => {
    if (!project.voice?.audioUrl) throw new Error('Dự án chưa có giọng đọc trên cloud — mở "Tạo giọng đọc" và bấm lưu lên cloud trước.');
    if (!project.voice?.srtUrl) throw new Error('Dự án chưa có phụ đề .srt trên cloud.');
    const ownerId = channel?.ownerId || me.uid;
    if (ownerId !== me.uid) throw new Error('Chỉ chủ kênh mới gửi được video sang Xưởng Video.');
    const script = (project.voiceoverScript || '').slice(0, 600000);
    const ref = jobsCol(ownerId).doc();
    await ref.set(clean({
        title: project.videoTitle || project.projectName || 'Video', source: 'hub', projectId: project.id,
        channelId: project.channelId, channelName: channel?.name || '',
        voiceUrl: project.voice.audioUrl, srtUrl: project.voice.srtUrl, script,
        aiImages: opts.aiImages, aiImageRatio: opts.aiImageRatio, captions: opts.captions,
        status: 'queued', progress: 0, createdAt: nowIso(), updatedAt: nowIso(), createdBy: me.uid,
        log: [{ at: nowIso(), text: `Gửi từ dự án bởi ${me.name || me.email}` }],
    }));
    return ref.id;
};

const patch = (me: User, j: VideoJob, data: any, text: string) =>
    jobsCol(me.uid).doc(j.id).update(clean({ ...data, updatedAt: nowIso(), log: [...(j.log || []).slice(-80), { at: nowIso(), text }] }));

export const approveJob = (me: User, j: VideoJob, publish: PublishInfo) =>
    patch(me, j, { status: 'approved', publish, approvedBy: me.uid, approvedAt: nowIso(), error: null, progress: 0 },
        `Duyệt bởi ${me.name || me.email}${publish.publishAt ? ` — lên lịch ${new Date(publish.publishAt).toLocaleString('vi-VN')}` : ` — đăng ${publish.privacy}`}`);

export const rejectJob = (me: User, j: VideoJob, reason: string) =>
    patch(me, j, { status: 'rejected', rejectReason: reason }, `Từ chối: ${reason || '(không ghi lý do)'}`);

export const restartJob = (me: User, j: VideoJob, from: string) =>
    patch(me, j, { status: 'queued', restartFrom: from, progress: 0, error: null, cancelRequested: false, message: 'Chờ dựng lại' },
        `Yêu cầu làm lại từ bước: ${RESTART_STEPS.find(s => s.key === from)?.label || from}`);

export const retryUpload = (me: User, j: VideoJob) =>
    patch(me, j, { status: 'approved', error: null, progress: 0 }, 'Thử đăng lại');

export const cancelJob = (me: User, j: VideoJob) =>
    j.status === 'queued'
        ? patch(me, j, { status: 'canceled', message: 'Đã huỷ' }, 'Huỷ trước khi dựng')
        : patch(me, j, { cancelRequested: true }, 'Yêu cầu huỷ');

export const deleteJob = (me: User, j: VideoJob) => jobsCol(me.uid).doc(j.id).delete();

export const fmtDuration = (sec?: number) => {
    if (!sec) return '—';
    const m = Math.floor(sec / 60), s = Math.round(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
};

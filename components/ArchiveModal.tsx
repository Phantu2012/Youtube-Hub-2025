import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Archive, DatabaseBackup, Upload, Loader, CheckCircle2, AlertTriangle, FileArchive, Trash2 } from 'lucide-react';
import { db, firebase } from '../firebase';
import { Channel, Permission, Project, ProjectStatus, User } from '../types';
import { useTranslation } from '../hooks/useTranslation';
import { getStatusOptions } from '../constants';
import { canCreateProject } from '../utils/permissions';
import {
    ArchiveManifest, ArchivedProject, RestoreResult, archiveFileName, buildArchiveZip, collectProjects,
    deleteArchivedProjects, formatBytes, readArchiveZip, restoreArchive, saveBlob, toPlain, verifyArchive,
} from '../services/archiveService';

type Tab = 'archive' | 'backup' | 'restore';

interface Props {
    isOpen: boolean;
    onClose: () => void;
    user: User;
    channels: Channel[];
    projects: Project[];
    preselectedIds: string[] | null;
    getProjectPermissions: (p: Project) => Permission[];
    getChannelPermissions: (channelId: string) => Permission[];
    showToast: (message: string, type: 'success' | 'error' | 'info') => void;
}

interface PendingRemoval {
    fileName: string;
    bytes: number;
    savedHow: 'picked' | 'downloaded';
    deletable: ArchivedProject[];
    notDeletable: number;
}

const LAST_BACKUP_KEY = 'ytbhub-last-full-backup';
const DAY = 86400000;

export const ArchiveModal: React.FC<Props> = ({ isOpen, onClose, user, channels, projects, preselectedIds, getProjectPermissions, getChannelPermissions, showToast }) => {
    const { t } = useTranslation();
    const statusOptions = getStatusOptions(t);
    const [tab, setTab] = useState<Tab>('archive');
    const [busy, setBusy] = useState<string>(''); // progress text
    const [error, setError] = useState('');

    // --- archive filters ---
    const [channelFilter, setChannelFilter] = useState<string>('all');
    const [statusFilter, setStatusFilter] = useState<ProjectStatus[]>([ProjectStatus.Published]);
    const [olderThanMonths, setOlderThanMonths] = useState<number>(3);
    const [pending, setPending] = useState<PendingRemoval | null>(null);
    const [removeAfter, setRemoveAfter] = useState(true); // default: remove from the system

    // --- restore ---
    const [restoreFile, setRestoreFile] = useState<File | null>(null);
    const [restoreManifest, setRestoreManifest] = useState<ArchiveManifest | null>(null);
    const [fallbackChannelId, setFallbackChannelId] = useState('');
    const [restoreMissingChannels, setRestoreMissingChannels] = useState(true);
    const [restoreResult, setRestoreResult] = useState<RestoreResult | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (!isOpen) return;
        setTab(preselectedIds && preselectedIds.length ? 'archive' : 'archive');
        setError(''); setPending(null); setRestoreResult(null); setBusy('');
    }, [isOpen, preselectedIds]);

    const savedProjects = useMemo(() => projects.filter(p => !p.id.startsWith('local_')), [projects]);

    const archiveCandidates = useMemo(() => {
        if (preselectedIds && preselectedIds.length) return savedProjects.filter(p => preselectedIds.includes(p.id));
        const cutoff = Date.now() - olderThanMonths * 30 * DAY;
        return savedProjects.filter(p =>
            (channelFilter === 'all' || p.channelId === channelFilter) &&
            (statusFilter.length === 0 || statusFilter.includes(p.status)) &&
            (olderThanMonths <= 0 || (p.publishDateTime && new Date(p.publishDateTime).getTime() < cutoff)));
    }, [savedProjects, preselectedIds, channelFilter, statusFilter, olderThanMonths]);

    const approxSize = useMemo(() => archiveCandidates.reduce((s, p) => s + (p.thumbnailData?.length || 0) + (p.script?.length || 0) + (p.description?.length || 0), 0), [archiveCandidates]);

    const ownedChannels = useMemo(() => channels.filter(c => c.ownerId === user.uid), [channels, user.uid]);
    const backupProjects = useMemo(() => savedProjects.filter(p => {
        const ch = channels.find(c => c.id === p.channelId);
        return ch ? ch.ownerId === user.uid : true; // own channels + own orphan projects
    }), [savedProjects, channels, user.uid]);
    const lastBackup = (() => { try { return localStorage.getItem(LAST_BACKUP_KEY); } catch { return null; } })();

    if (!isOpen) return null;

    const exporter = { uid: user.uid, email: user.email, name: user.name };

    // ---------- Archive ----------
    const handleArchive = async () => {
        setError('');
        if (!archiveCandidates.length) { setError('Không có video nào khớp bộ lọc.'); return; }
        try {
            setBusy(`Đang đọc dữ liệu ${archiveCandidates.length} video…`);
            const entries = await collectProjects(db, archiveCandidates, channels, user.uid);
            setBusy('Đang nén file…');
            const { blob, bytes } = await buildArchiveZip({
                kind: 'projects', exportedAt: new Date().toISOString(), exportedBy: exporter,
                channels: channels.filter(c => entries.some(e => e.doc.channelId === c.id)).map(c => toPlain({ id: c.id, name: c.name, channelUrl: c.channelUrl || '' })),
                projects: entries,
            });
            setBusy('Đang kiểm tra lại file…');
            const check = await verifyArchive(blob, entries);
            if (!check.ok) { setError('File lưu trữ không đầy đủ, đã DỪNG (không gỡ gì): ' + check.problems.slice(0, 3).join(' ')); setBusy(''); return; }
            const fileName = archiveFileName('projects');
            setBusy('Chọn nơi lưu file…');
            const how = await saveBlob(blob, fileName);
            setBusy('');
            if (how === 'cancelled') { showToast('Đã hủy lưu file. Không có gì bị gỡ.', 'info'); return; }
            const deletable = entries.filter(e => {
                const p = archiveCandidates.find(x => x.id === e.doc.id);
                return p && getProjectPermissions(p).includes('action_delete_project');
            });
            setRemoveAfter(true);
            setPending({ fileName, bytes, savedHow: how, deletable, notDeletable: entries.length - deletable.length });
        } catch (e: any) {
            console.error(e);
            setError(e?.message || String(e));
            setBusy('');
        }
    };

    const handleConfirmRemoval = async () => {
        if (!pending) return;
        if (!removeAfter || pending.deletable.length === 0) {
            showToast(`Đã lưu ${pending.fileName}. Dữ liệu trong hệ thống được giữ nguyên.`, 'success');
            setPending(null);
            return;
        }
        try {
            await deleteArchivedProjects(db, pending.deletable, (d, total) => setBusy(`Đang gỡ khỏi hệ thống ${d}/${total}…`));
            showToast(`Đã lưu trữ và gỡ ${pending.deletable.length} video khỏi hệ thống.`, 'success');
            setPending(null);
            setBusy('');
            onClose();
        } catch (e: any) {
            console.error(e);
            setError('Gỡ bị gián đoạn: ' + (e?.message || e) + '. File lưu trữ vẫn an toàn; bấm Lưu trữ lại để gỡ nốt.');
            setBusy('');
        }
    };

    // ---------- Full backup ----------
    const handleFullBackup = async () => {
        setError('');
        try {
            setBusy(`Đang đọc ${backupProjects.length} video…`);
            const entries = await collectProjects(db, backupProjects, channels, user.uid);
            setBusy('Đang đọc cài đặt kênh…');
            const channelDocs: Record<string, any>[] = [];
            for (const c of ownedChannels) {
                const snap = await db.collection('users').doc(user.uid).collection('channels').doc(c.id).get();
                if (snap.exists) channelDocs.push(toPlain({ ...snap.data(), id: snap.id }));
            }
            setBusy('Đang nén file…');
            const { blob, bytes } = await buildArchiveZip({ kind: 'full', exportedAt: new Date().toISOString(), exportedBy: exporter, channels: channelDocs, projects: entries });
            const check = await verifyArchive(blob, entries);
            if (!check.ok) { setError('Bản sao lưu bị lỗi: ' + check.problems.slice(0, 3).join(' ')); setBusy(''); return; }
            setBusy('Chọn nơi lưu file…');
            const how = await saveBlob(blob, archiveFileName('full'));
            setBusy('');
            if (how === 'cancelled') return;
            try { localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString()); } catch { /* ignore */ }
            showToast(`Đã sao lưu ${channelDocs.length} kênh, ${entries.length} video (${formatBytes(bytes)}).`, 'success');
        } catch (e: any) {
            console.error(e);
            setError(e?.message || String(e));
            setBusy('');
        }
    };

    // ---------- Restore ----------
    const handlePickFile = async (file: File | null) => {
        setRestoreFile(file); setRestoreManifest(null); setRestoreResult(null); setError('');
        if (!file) return;
        try {
            setBusy('Đang đọc file…');
            const m = await readArchiveZip(file);
            setRestoreManifest(m);
            setRestoreMissingChannels(m.kind === 'full');
        } catch (e: any) {
            setError(e?.message || String(e));
        } finally { setBusy(''); }
    };

    const creatableChannels = channels.filter(c => canCreateProject(getChannelPermissions(c.id)));

    const handleRestore = async () => {
        if (!restoreManifest) return;
        setError('');
        try {
            const channelOwners: Record<string, string> = {};
            channels.forEach(c => { channelOwners[c.id] = c.ownerId; });
            const res = await restoreArchive(db, restoreManifest, {
                currentUid: user.uid,
                channelOwners,
                canCreateIn: cid => canCreateProject(getChannelPermissions(cid)),
                fallbackChannelId,
                restoreMissingChannels,
                makeTimestamp: ms => firebase.firestore.Timestamp.fromMillis(ms),
                onProgress: (d, total) => setBusy(`Đang khôi phục ${d}/${total}…`),
            });
            setBusy('');
            setRestoreResult(res);
            showToast(`Đã khôi phục ${res.restored} video.`, res.restored ? 'success' : 'info');
        } catch (e: any) {
            console.error(e);
            setError('Khôi phục lỗi: ' + (e?.message || e));
            setBusy('');
        }
    };

    const tabBtn = (id: Tab, label: string, icon: React.ReactNode) => (
        <button onClick={() => { setTab(id); setError(''); }} disabled={!!busy || !!pending}
                className={`flex items-center gap-2 px-4 py-3 text-sm font-semibold border-b-2 ${tab === id ? 'border-primary text-primary' : 'border-transparent text-gray-500'} disabled:opacity-50`}>
            {icon}{label}
        </button>
    );

    return (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={() => !busy && onClose()}>
            <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl bg-light-card dark:bg-dark-card shadow-2xl" onClick={e => e.stopPropagation()}>
                <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
                    <h2 className="text-xl font-bold flex items-center gap-2"><FileArchive size={22} className="text-primary" /> Lưu trữ & Khôi phục</h2>
                    <button onClick={onClose} disabled={!!busy} className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-50"><X /></button>
                </div>
                <div className="px-6 flex gap-1 border-b border-gray-200 dark:border-gray-700">
                    {tabBtn('archive', 'Lưu trữ', <Archive size={16} />)}
                    {tabBtn('backup', 'Sao lưu toàn bộ', <DatabaseBackup size={16} />)}
                    {tabBtn('restore', 'Khôi phục', <Upload size={16} />)}
                </div>

                <div className="p-6 overflow-y-auto space-y-4 text-sm">
                    {/* ================= ARCHIVE ================= */}
                    {tab === 'archive' && !pending && (
                        <>
                            <p className="text-gray-600 dark:text-gray-300">Xuất các video ít dùng ra 1 file <b>.zip</b> (lưu vào máy hoặc ổ ngoài), sau đó gỡ khỏi hệ thống cho nhẹ. Khôi phục lại bất cứ lúc nào ở tab <b>Khôi phục</b>.</p>
                            {preselectedIds && preselectedIds.length ? (
                                <div className="p-3 rounded-lg bg-light-bg dark:bg-dark-bg">Đang lưu trữ <b>{archiveCandidates.length}</b> video đã chọn ở trang Dự án.</div>
                            ) : (
                                <div className="space-y-3">
                                    <label className="block">
                                        <span className="font-semibold">Kênh</span>
                                        <select value={channelFilter} onChange={e => setChannelFilter(e.target.value)} className="mt-1 w-full p-2 rounded-md bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600">
                                            <option value="all">Tất cả kênh</option>
                                            {channels.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                        </select>
                                    </label>
                                    <div>
                                        <span className="font-semibold">Trạng thái</span>
                                        <div className="mt-1 flex flex-wrap gap-1.5">
                                            {statusOptions.map(o => {
                                                const on = statusFilter.includes(o.value);
                                                return <button key={o.value} type="button" onClick={() => setStatusFilter(s => on ? s.filter(x => x !== o.value) : [...s, o.value])}
                                                               className={`px-2.5 py-1 rounded-full text-xs font-semibold ${on ? 'bg-primary text-white' : 'bg-light-bg dark:bg-dark-bg'}`}>{o.label}</button>;
                                            })}
                                        </div>
                                        <p className="text-xs text-gray-500 mt-1">Không chọn trạng thái nào = mọi trạng thái.</p>
                                    </div>
                                    <label className="block">
                                        <span className="font-semibold">Ngày đăng cũ hơn</span>
                                        <select value={olderThanMonths} onChange={e => setOlderThanMonths(Number(e.target.value))} className="mt-1 w-full p-2 rounded-md bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600">
                                            <option value={0}>Không giới hạn</option>
                                            <option value={1}>1 tháng</option>
                                            <option value={3}>3 tháng</option>
                                            <option value={6}>6 tháng</option>
                                            <option value={12}>12 tháng</option>
                                        </select>
                                    </label>
                                </div>
                            )}
                            <div className="p-3 rounded-lg bg-primary/10 flex items-center justify-between">
                                <span><b>{archiveCandidates.length}</b> video sẽ được lưu trữ (≈ {formatBytes(approxSize)} dữ liệu)</span>
                            </div>
                            {archiveCandidates.length > 0 && (
                                <ul className="max-h-40 overflow-y-auto text-xs space-y-0.5 text-gray-600 dark:text-gray-300">
                                    {archiveCandidates.slice(0, 200).map(p => <li key={p.id}>• {p.projectName || p.videoTitle || p.id} <span className="text-gray-400">— {channels.find(c => c.id === p.channelId)?.name || '?'}</span></li>)}
                                </ul>
                            )}
                            <button onClick={handleArchive} disabled={!!busy || !archiveCandidates.length}
                                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-white font-semibold hover:bg-primary-dark disabled:opacity-50">
                                {busy ? <Loader size={18} className="animate-spin" /> : <Archive size={18} />} {busy || 'Xuất file lưu trữ'}
                            </button>
                        </>
                    )}

                    {tab === 'archive' && pending && (
                        <div className="space-y-4">
                            <div className="p-4 rounded-lg bg-green-500/10 text-green-800 dark:text-green-200 flex gap-3">
                                <CheckCircle2 className="flex-shrink-0" />
                                <div>
                                    <div className="font-semibold">Đã lưu và kiểm tra file thành công</div>
                                    <div className="text-xs mt-1">{pending.fileName} · {formatBytes(pending.bytes)} · {pending.savedHow === 'picked' ? 'đã lưu vào nơi anh chọn' : 'đã tải về thư mục Downloads'}</div>
                                </div>
                            </div>
                            <label className="flex items-start gap-3 p-4 rounded-lg border border-red-300 dark:border-red-800 cursor-pointer">
                                <input type="checkbox" checked={removeAfter} onChange={e => setRemoveAfter(e.target.checked)} className="mt-1 w-4 h-4" disabled={!pending.deletable.length} />
                                <div>
                                    <div className="font-semibold flex items-center gap-1.5"><Trash2 size={16} className="text-red-500" /> Gỡ {pending.deletable.length} video này khỏi hệ thống</div>
                                    <div className="text-xs text-gray-500 mt-1">Giúp hệ thống nhẹ hơn. Chỉ khôi phục lại được từ file vừa lưu — hãy cất file cẩn thận.</div>
                                    {pending.notDeletable > 0 && <div className="text-xs text-yellow-600 mt-1">{pending.notDeletable} video sẽ được giữ lại vì anh không có quyền xóa trong kênh đó.</div>}
                                </div>
                            </label>
                            <button onClick={handleConfirmRemoval} disabled={!!busy}
                                    className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-lg font-semibold text-white disabled:opacity-50 ${removeAfter && pending.deletable.length ? 'bg-red-600 hover:bg-red-700' : 'bg-primary hover:bg-primary-dark'}`}>
                                {busy ? <Loader size={18} className="animate-spin" /> : null}
                                {busy || (removeAfter && pending.deletable.length ? `Xác nhận gỡ ${pending.deletable.length} video` : 'Xong, giữ nguyên dữ liệu')}
                            </button>
                        </div>
                    )}

                    {/* ================= FULL BACKUP ================= */}
                    {tab === 'backup' && (
                        <>
                            <p className="text-gray-600 dark:text-gray-300">Tải về 1 file chứa <b>toàn bộ kênh do anh sở hữu</b> (DNA, nhật ký, Dream 100, ý tưởng, quy trình, vai trò) và <b>mọi video</b> trong các kênh đó. Không xóa gì. Nên làm định kỳ, ví dụ mỗi tuần.</p>
                            <div className="p-3 rounded-lg bg-light-bg dark:bg-dark-bg space-y-1">
                                <div>Kênh: <b>{ownedChannels.length}</b> · Video: <b>{backupProjects.length}</b></div>
                                <div className="text-xs text-gray-500">Lần sao lưu gần nhất trên trình duyệt này: {lastBackup ? new Date(lastBackup).toLocaleString('vi-VN') : 'chưa có'}</div>
                                <div className="text-xs text-gray-500">Kênh người khác chia sẻ cho anh không nằm trong bản sao lưu này (chủ kênh đó tự sao lưu).</div>
                            </div>
                            <button onClick={handleFullBackup} disabled={!!busy}
                                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-white font-semibold hover:bg-primary-dark disabled:opacity-50">
                                {busy ? <Loader size={18} className="animate-spin" /> : <DatabaseBackup size={18} />} {busy || 'Tải bản sao lưu toàn bộ'}
                            </button>
                        </>
                    )}

                    {/* ================= RESTORE ================= */}
                    {tab === 'restore' && (
                        <>
                            <p className="text-gray-600 dark:text-gray-300">Chọn file <b>.zip</b> đã lưu trữ hoặc sao lưu. Video đã có sẵn trong hệ thống sẽ được bỏ qua (không bị trùng, không bị ghi đè).</p>
                            <input ref={fileRef} type="file" accept=".zip,application/zip" className="hidden" onChange={e => handlePickFile(e.target.files?.[0] || null)} />
                            <button onClick={() => fileRef.current?.click()} disabled={!!busy}
                                    className="w-full py-6 rounded-lg border-2 border-dashed border-gray-300 dark:border-gray-600 hover:border-primary flex flex-col items-center gap-1 disabled:opacity-50">
                                <Upload /> <span className="font-semibold">{restoreFile ? restoreFile.name : 'Chọn file lưu trữ (.zip)'}</span>
                            </button>
                            {restoreManifest && (
                                <div className="space-y-3">
                                    <div className="p-3 rounded-lg bg-light-bg dark:bg-dark-bg">
                                        <div><b>{restoreManifest.kind === 'full' ? 'Bản sao lưu toàn bộ' : 'File lưu trữ'}</b> · xuất lúc {new Date(restoreManifest.exportedAt).toLocaleString('vi-VN')}</div>
                                        <div className="text-xs text-gray-500">{restoreManifest.channels.length} kênh · {restoreManifest.projects.length} video · người xuất: {restoreManifest.exportedBy.name || restoreManifest.exportedBy.email || '—'}</div>
                                    </div>
                                    {restoreManifest.kind === 'full' && (
                                        <label className="flex items-center gap-2">
                                            <input type="checkbox" checked={restoreMissingChannels} onChange={e => setRestoreMissingChannels(e.target.checked)} />
                                            Tạo lại các kênh không còn trong hệ thống (anh sẽ là chủ kênh)
                                        </label>
                                    )}
                                    <label className="block">
                                        <span className="font-semibold">Nếu kênh gốc không còn / không có quyền, đưa video vào:</span>
                                        <select value={fallbackChannelId} onChange={e => setFallbackChannelId(e.target.value)} className="mt-1 w-full p-2 rounded-md bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600">
                                            <option value="">— Bỏ qua các video đó —</option>
                                            {creatableChannels.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                        </select>
                                    </label>
                                    <button onClick={handleRestore} disabled={!!busy}
                                            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-white font-semibold hover:bg-primary-dark disabled:opacity-50">
                                        {busy ? <Loader size={18} className="animate-spin" /> : <Upload size={18} />} {busy || `Khôi phục ${restoreManifest.projects.length} video`}
                                    </button>
                                </div>
                            )}
                            {restoreResult && (
                                <div className="p-3 rounded-lg bg-green-500/10 text-green-800 dark:text-green-200 space-y-0.5">
                                    <div className="font-semibold">Khôi phục xong</div>
                                    <div>Đã khôi phục: {restoreResult.restored} video{restoreResult.channelsRestored ? `, ${restoreResult.channelsRestored} kênh` : ''}</div>
                                    {restoreResult.skippedExisting > 0 && <div>Bỏ qua vì đã có sẵn: {restoreResult.skippedExisting}</div>}
                                    {restoreResult.skippedNoChannel > 0 && <div>Bỏ qua vì không còn kênh / không có quyền: {restoreResult.skippedNoChannel} (chọn kênh thay thế ở trên rồi khôi phục lại)</div>}
                                </div>
                            )}
                        </>
                    )}

                    {error && (
                        <div className="p-3 rounded-lg bg-red-500/10 text-red-600 dark:text-red-300 flex gap-2"><AlertTriangle size={18} className="flex-shrink-0" /> {error}</div>
                    )}
                </div>
            </div>
        </div>
    );
};

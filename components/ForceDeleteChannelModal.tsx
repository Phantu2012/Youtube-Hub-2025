import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Lock, Loader, Trash2, X } from 'lucide-react';
import { db } from '../firebase';
import { Channel, Project } from '../types';
import { useTranslation } from '../hooks/useTranslation';

// SHA-256 of the force-delete password (the plain password is not stored in the code).
const FORCE_DELETE_PASSWORD_SHA256 = '9c87a34bf95a543c4db74908c6774abbcdbb4664565dbba5b8d0eed3ba88ee79';
const MAX_ATTEMPTS = 5;
const LOCK_SECONDS = 60;

const sha256 = async (text: string) => {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
};

interface Props {
    channel: Channel;
    projects: Project[]; // projects belonging to this channel
    onClose: () => void;
    onDeleted: (summary: { projects: number }) => void;
}

export const ForceDeleteChannelModal: React.FC<Props> = ({ channel, projects, onClose, onDeleted }) => {
    const { language } = useTranslation();
    const tr = (vi: string, en: string) => (language === 'vi' ? vi : en);
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [attempts, setAttempts] = useState(0);
    const [lockedUntil, setLockedUntil] = useState<number | null>(null);
    const [now, setNow] = useState(Date.now());
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => { inputRef.current?.focus(); }, []);
    useEffect(() => {
        if (!lockedUntil) return;
        const id = window.setInterval(() => {
            setNow(Date.now());
            if (Date.now() >= lockedUntil) { setLockedUntil(null); setAttempts(0); setError(''); }
        }, 500);
        return () => window.clearInterval(id);
    }, [lockedUntil]);

    const cloudProjects = projects.filter(p => !p.id.startsWith('local_'));
    const isLocked = !!lockedUntil && now < lockedUntil;
    const busy = !!progress;

    const deleteEverything = async () => {
        const ownerRef = db.collection('users').doc(channel.ownerId);
        const total = cloudProjects.length + 1;
        setProgress({ done: 0, total });
        let done = 0;
        for (const p of cloudProjects) {
            const projectRef = ownerRef.collection('projects').doc(p.id);
            // Delete the project's "data" subcollection first (Firestore doesn't remove subcollections automatically)
            const dataSnap = await projectRef.collection('data').get();
            if (!dataSnap.empty) {
                const batch = db.batch();
                dataSnap.docs.forEach(d => batch.delete(d.ref));
                await batch.commit();
            }
            await projectRef.delete();
            done++;
            setProgress({ done, total });
        }
        await ownerRef.collection('channels').doc(channel.id).delete();
        setProgress({ done: total, total });
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (busy || isLocked || !password) return;
        const ok = (await sha256(password.trim())) === FORCE_DELETE_PASSWORD_SHA256;
        if (!ok) {
            const n = attempts + 1;
            setAttempts(n);
            setPassword('');
            if (n >= MAX_ATTEMPTS) {
                setLockedUntil(Date.now() + LOCK_SECONDS * 1000);
                setError(tr(`Sai mật khẩu ${n} lần. Tạm khóa ${LOCK_SECONDS} giây.`, `Wrong password ${n} times. Locked for ${LOCK_SECONDS} s.`));
            } else {
                setError(tr(`Sai mật khẩu. Còn ${MAX_ATTEMPTS - n} lần thử.`, `Wrong password. ${MAX_ATTEMPTS - n} attempts left.`));
            }
            return;
        }
        setError('');
        try {
            await deleteEverything();
            onDeleted({ projects: cloudProjects.length });
        } catch (err: any) {
            console.error('Force delete failed', err);
            setProgress(null);
            setError(tr(`Xóa bị gián đoạn: ${err?.message || err}. Phần đã xóa không khôi phục được; bấm xóa lại để xóa nốt.`,
                        `Deletion interrupted: ${err?.message || err}. Deleted items can't be restored; try again to finish.`));
        }
    };

    return (
        <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4" onClick={() => !busy && onClose()}>
            <form onSubmit={handleSubmit} onClick={e => e.stopPropagation()}
                  className="w-full max-w-md rounded-xl bg-light-card dark:bg-dark-card shadow-2xl overflow-hidden">
                <div className="flex items-center justify-between px-5 py-4 bg-red-600 text-white">
                    <h2 className="font-bold flex items-center gap-2"><AlertTriangle size={20} />{tr('Xóa cưỡng ép kênh', 'Force delete channel')}</h2>
                    <button type="button" onClick={onClose} disabled={busy} className="p-1 rounded hover:bg-white/20 disabled:opacity-50"><X size={18} /></button>
                </div>
                <div className="p-5 space-y-4 text-sm">
                    <p>
                        {tr('Kênh', 'Channel')} <b>"{channel.name}"</b> {tr('vẫn còn dữ liệu. Thao tác này sẽ', 'still has data. This will')} <b className="text-red-600">{tr('xóa vĩnh viễn', 'permanently delete')}</b>:
                    </p>
                    <ul className="list-disc pl-5 space-y-1">
                        <li>{tr(`${cloudProjects.length} video/dự án cùng kịch bản, SEO, prompt, thumbnail của chúng`, `${cloudProjects.length} videos/projects with their scripts, SEO, prompts and thumbnails`)}</li>
                        <li>{tr('Cài đặt kênh: DNA, nhật ký kênh, Dream 100, ngân hàng ý tưởng, quy trình tự động hóa, vai trò & thành viên', 'Channel settings: DNA, log, Dream 100, idea bank, automation steps, roles & members')}</li>
                        <li>{tr('Số liệu dashboard và đánh giá AI của kênh', 'Dashboard history and AI reviews')}</li>
                    </ul>
                    <p className="p-3 rounded-lg bg-red-500/10 text-red-700 dark:text-red-300 font-semibold">
                        {tr('Không thể hoàn tác. Kênh YouTube thật không bị ảnh hưởng.', 'This cannot be undone. The real YouTube channel is not affected.')}
                    </p>

                    <label className="block">
                        <span className="font-semibold flex items-center gap-1.5 mb-1"><Lock size={14} />{tr('Mật khẩu xóa kênh', 'Delete password')}</span>
                        <input
                            ref={inputRef}
                            type="password"
                            inputMode="numeric"
                            autoComplete="off"
                            value={password}
                            onChange={e => { setPassword(e.target.value); setError(''); }}
                            disabled={busy || isLocked}
                            className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-light-bg dark:bg-dark-bg focus:outline-none focus:ring-2 focus:ring-red-500"
                            placeholder="••••••"
                        />
                    </label>
                    {isLocked && <p className="text-red-500">{tr(`Thử lại sau ${Math.ceil(((lockedUntil as number) - now) / 1000)} giây.`, `Try again in ${Math.ceil(((lockedUntil as number) - now) / 1000)} s.`)}</p>}
                    {error && !isLocked && <p className="text-red-500">{error}</p>}
                    {progress && (
                        <div>
                            <div className="flex justify-between text-xs mb-1"><span>{tr('Đang xóa…', 'Deleting…')}</span><span>{progress.done}/{progress.total}</span></div>
                            <div className="h-2 rounded bg-gray-200 dark:bg-gray-700 overflow-hidden"><div className="h-full bg-red-600 transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
                        </div>
                    )}
                </div>
                <div className="px-5 py-4 flex justify-end gap-2 border-t border-gray-200 dark:border-gray-700">
                    <button type="button" onClick={onClose} disabled={busy} className="px-4 py-2 rounded-lg font-semibold hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-50">{tr('Hủy', 'Cancel')}</button>
                    <button type="submit" disabled={busy || isLocked || !password}
                            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white font-semibold hover:bg-red-700 disabled:opacity-50">
                        {busy ? <Loader size={16} className="animate-spin" /> : <Trash2 size={16} />}
                        {tr('Xóa vĩnh viễn', 'Delete permanently')}
                    </button>
                </div>
            </form>
        </div>
    );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Plus, Edit3, Share2, Trash2, ArrowLeft, Eye, Save, X, CheckCircle2, Users, Search, ListTree, ClipboardPaste, Heading2, Bold, List, CheckSquare, Table2, AlertTriangle } from 'lucide-react';
import { Channel, Guide, GuideProgress, GuideShareInfo, User } from '../../types';
import { useTranslation } from '../../hooks/useTranslation';
import { useTr, timeAgo } from '../channelDashboardUtils';
import { GuideMarkdown, countCheckboxes, extractHeadings } from './GuideMarkdown';
import {
    createGuide, deleteGuide, findUserByEmail, htmlToMarkdown, loadStaffCandidates, saveMyProgress,
    setGuideSharing, updateGuide, useGuideProgressAll,
} from '../../services/guidesService';

interface Props {
    user: User;
    channels: Channel[];
    owned: Guide[];
    shared: Guide[];
    myProgress: Record<string, GuideProgress>;
    error?: string;
    showToast: (message: string, type: 'success' | 'error' | 'info') => void;
}

const canAuthor = (g: Guide, user: User) => g.ownerId === user.uid;
const isUnread = (g: Guide, p?: GuideProgress) => !p?.readAt || p.readAt < g.updatedAt;

export const GuidesView: React.FC<Props> = ({ user, channels, owned, shared, myProgress, error, showToast }) => {
    const { language } = useTranslation();
    const tr = useTr(language);
    const [openId, setOpenId] = useState<string | null>(null);
    const [editing, setEditing] = useState<{ id: string | null; title: string; content: string } | null>(null);
    const [sharingId, setSharingId] = useState<string | null>(null);

    const all = useMemo(() => [...owned, ...shared], [owned, shared]);
    const open = openId ? all.find(g => g.id === openId) || null : null;
    const sharing = sharingId ? owned.find(g => g.id === sharingId) || null : null;

    if (editing) {
        return <GuideEditor initial={editing} language={language}
            onCancel={() => setEditing(null)}
            onSave={async (title, content) => {
                try {
                    if (editing.id) { await updateGuide(editing.id, { title, content }); setOpenId(editing.id); }
                    else { const id = await createGuide(user, title, content); setOpenId(id); }
                    setEditing(null);
                    showToast(tr('Đã lưu SOP.', 'SOP saved.'), 'success');
                } catch (err: any) {
                    console.error(err);
                    showToast(tr('Không lưu được SOP: ', 'Could not save SOP: ') + (err?.message || err), 'error');
                }
            }} />;
    }

    if (open) {
        return (
            <>
                <GuideReader guide={open} user={user} progress={myProgress[open.id]} language={language}
                    onBack={() => setOpenId(null)}
                    onEdit={() => setEditing({ id: open.id, title: open.title, content: open.content })}
                    onShare={() => setSharingId(open.id)}
                    onDelete={async () => {
                        if (!window.confirm(tr(`Xoá hẳn SOP "${open.title}"? Nhân sự sẽ không xem được nữa.`, `Delete "${open.title}" permanently?`))) return;
                        try { await deleteGuide(open.id); setOpenId(null); showToast(tr('Đã xoá SOP.', 'SOP deleted.'), 'success'); }
                        catch (err: any) { showToast(String(err?.message || err), 'error'); }
                    }} />
                {sharing && <ShareModal guide={sharing} user={user} channels={channels} language={language} onClose={() => setSharingId(null)} showToast={showToast} />}
            </>
        );
    }

    const Row: React.FC<{ g: Guide; mine: boolean }> = ({ g, mine }) => {
        const p = myProgress[g.id];
        const total = countCheckboxes(g.content);
        const done = Object.values(p?.checks || {}).filter(Boolean).length;
        return (
            <button onClick={() => setOpenId(g.id)} className="w-full text-left p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm hover:ring-2 hover:ring-primary/40 transition">
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                        <div className="font-semibold flex items-center gap-2">
                            <BookOpen size={18} className="text-primary flex-shrink-0" />
                            <span className="truncate">{g.title}</span>
                            {!mine && isUnread(g, p) && <span className="text-[11px] px-2 py-0.5 rounded-full bg-red-500 text-white">{p?.readAt ? tr('Có cập nhật', 'Updated') : tr('Mới', 'New')}</span>}
                        </div>
                        <div className="text-xs text-gray-500 mt-1">
                            {mine
                                ? tr(`Cập nhật ${timeAgo(g.updatedAt, language)} · chia sẻ cho ${g.sharedWith.length} người`, `Updated ${timeAgo(g.updatedAt, language)} · shared with ${g.sharedWith.length}`)
                                : tr(`Từ ${g.ownerName} · cập nhật ${timeAgo(g.updatedAt, language)}`, `From ${g.ownerName} · updated ${timeAgo(g.updatedAt, language)}`)}
                        </div>
                    </div>
                    {!mine && total > 0 && <span className="text-xs text-gray-500 whitespace-nowrap">{done}/{total} ✓</span>}
                </div>
            </button>
        );
    };

    return (
        <div className="max-w-5xl mx-auto space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h2 className="text-2xl font-bold">{tr('Hướng dẫn & SOP', 'Guides & SOPs')}</h2>
                    <p className="text-sm text-gray-500">{tr('Quy trình chuẩn để bàn giao cho nhân sự. Chỉ người được chia sẻ mới xem được.', 'Standard procedures for your team. Only people you share with can read them.')}</p>
                </div>
                <button onClick={() => setEditing({ id: null, title: '', content: '' })}
                        className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-primary text-white font-semibold hover:bg-primary-dark">
                    <Plus size={18} />{tr('Tạo SOP mới', 'New SOP')}
                </button>
            </div>
            {error && <p className="text-sm text-red-500">⚠ {tr('Không tải được SOP (cần cập nhật Firestore Rules).', 'Could not load SOPs (Firestore rules need updating).')} {error}</p>}

            {shared.length > 0 && (
                <section className="space-y-2">
                    <h3 className="font-semibold text-gray-600 dark:text-gray-300">{tr('Được giao cho tôi', 'Shared with me')}</h3>
                    {shared.map(g => <Row key={g.id} g={g} mine={false} />)}
                </section>
            )}
            <section className="space-y-2">
                <h3 className="font-semibold text-gray-600 dark:text-gray-300">{tr('SOP của tôi', 'My SOPs')}</h3>
                {owned.length ? owned.map(g => <Row key={g.id} g={g} mine />) : (
                    <div className="p-6 rounded-xl border-2 border-dashed border-gray-300 dark:border-gray-600 text-center text-sm text-gray-500">
                        {tr('Chưa có SOP nào. Bấm "Tạo SOP mới", dán nội dung anh đã tổng hợp (từ Gemini, ChatGPT, Google Docs… bảng biểu được giữ nguyên).',
                            'No SOPs yet. Click "New SOP" and paste your content (tables are kept).')}
                    </div>
                )}
            </section>
        </div>
    );
};

// ================= Reader =================
const GuideReader: React.FC<{
    guide: Guide; user: User; progress?: GuideProgress; language: string;
    onBack: () => void; onEdit: () => void; onShare: () => void; onDelete: () => void;
}> = ({ guide, user, progress, language, onBack, onEdit, onShare, onDelete }) => {
    const tr = useTr(language);
    const mine = canAuthor(guide, user);
    const headings = useMemo(() => extractHeadings(guide.content), [guide.content]);
    const total = useMemo(() => countCheckboxes(guide.content), [guide.content]);
    const [checks, setChecks] = useState<Record<string, boolean>>(progress?.checks || {});
    useEffect(() => { setChecks(progress?.checks || {}); }, [guide.id, progress?.updatedAt]);
    const done = Object.values(checks).filter(Boolean).length;
    const everyone = useGuideProgressAll(guide.id, mine);

    const toggle = (idx: number, value: boolean) => {
        const next = { ...checks, [String(idx)]: value };
        setChecks(next);
        saveMyProgress(guide.id, user, { checks: next }).catch(err => console.error('Save ticks failed', err));
    };
    const markRead = () => saveMyProgress(guide.id, user, { readAt: new Date().toISOString(), checks }).catch(err => console.error(err));
    const unread = isUnread(guide, progress);

    return (
        <div className="max-w-6xl mx-auto">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <button onClick={onBack} className="flex items-center gap-1 text-sm font-semibold text-gray-500 hover:text-primary"><ArrowLeft size={18} />{tr('Tất cả SOP', 'All SOPs')}</button>
                {mine && (
                    <div className="flex flex-wrap gap-2">
                        <button onClick={onShare} className="flex items-center gap-2 px-3 py-2 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary-dark"><Share2 size={16} />{tr(`Chia sẻ (${guide.sharedWith.length})`, `Share (${guide.sharedWith.length})`)}</button>
                        <button onClick={onEdit} className="flex items-center gap-2 px-3 py-2 rounded-lg border border-primary text-primary text-sm font-semibold hover:bg-primary/10"><Edit3 size={16} />{tr('Sửa', 'Edit')}</button>
                        <button onClick={onDelete} className="flex items-center gap-2 px-3 py-2 rounded-lg text-red-500 text-sm hover:bg-red-500/10"><Trash2 size={16} /></button>
                    </div>
                )}
            </div>

            <div className="grid lg:grid-cols-[240px_1fr] gap-6">
                <aside className="hidden lg:block">
                    <div className="sticky top-4 p-4 rounded-xl bg-light-card dark:bg-dark-card shadow-sm max-h-[80vh] overflow-auto">
                        <div className="text-xs font-semibold uppercase text-gray-500 mb-2 flex items-center gap-1"><ListTree size={14} />{tr('Mục lục', 'Contents')}</div>
                        <nav className="space-y-1 text-sm">
                            {headings.map((h, i) => (
                                <a key={i} href={`#${h.id}`} onClick={e => { e.preventDefault(); document.getElementById(h.id)?.scrollIntoView({ behavior: 'smooth' }); }}
                                   className={`block hover:text-primary ${h.level === 1 ? 'font-bold' : h.level === 2 ? 'font-semibold' : 'pl-3 text-gray-500'}`}>{h.text}</a>
                            ))}
                        </nav>
                        {total > 0 && (
                            <div className="mt-4 pt-3 border-t border-gray-200 dark:border-gray-700">
                                <div className="text-xs text-gray-500 mb-1">{tr('Tiến độ của tôi', 'My progress')}: {done}/{total}</div>
                                <div className="h-2 rounded bg-light-bg dark:bg-dark-bg overflow-hidden"><div className="h-full bg-green-500" style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
                            </div>
                        )}
                    </div>
                </aside>

                <article className="p-5 md:p-8 rounded-xl bg-light-card dark:bg-dark-card shadow-sm min-w-0">
                    <h1 className="text-2xl md:text-3xl font-black mb-1">{guide.title}</h1>
                    <p className="text-xs text-gray-500 mb-6">
                        {tr(`Soạn bởi ${guide.ownerName} · cập nhật ${new Date(guide.updatedAt).toLocaleString('vi-VN')}`, `By ${guide.ownerName} · updated ${new Date(guide.updatedAt).toLocaleString('en-US')}`)}
                    </p>
                    <GuideMarkdown content={guide.content} checks={checks} onToggle={toggle} />

                    {!mine && (
                        <div className="mt-8 p-4 rounded-xl bg-primary/10 flex flex-col sm:flex-row items-center justify-between gap-3">
                            <span className="text-sm">{unread ? tr('Đọc xong, bấm xác nhận để quản lý biết anh/chị đã nắm SOP.', 'Done reading? Confirm so your manager knows.') : tr(`Đã xác nhận đọc ${timeAgo(progress?.readAt, language)}.`, `Confirmed ${timeAgo(progress?.readAt, language)}.`)}</span>
                            {unread && <button onClick={markRead} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white font-semibold"><CheckCircle2 size={18} />{tr('Tôi đã đọc & hiểu', 'I have read this')}</button>}
                        </div>
                    )}

                    {mine && (
                        <div className="mt-8 p-4 rounded-xl border border-gray-200 dark:border-gray-700">
                            <h3 className="font-semibold flex items-center gap-2 mb-3"><Users size={18} className="text-primary" />{tr('Nhân sự đã đọc / tiến độ', 'Team progress')}</h3>
                            {guide.sharedWith.length === 0 ? <p className="text-sm text-gray-500">{tr('Chưa chia sẻ cho ai. Bấm "Chia sẻ" ở trên.', 'Not shared yet.')}</p> : (
                                <div className="space-y-2 text-sm">
                                    {guide.sharedWith.map(uid => {
                                        const info = guide.sharedInfo?.[uid];
                                        const p = everyone.find(x => x.uid === uid);
                                        const d = Object.values(p?.checks || {}).filter(Boolean).length;
                                        const read = p?.readAt && p.readAt >= guide.updatedAt;
                                        return (
                                            <div key={uid} className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-light-bg dark:bg-dark-bg">
                                                <span><b>{info?.name || uid}</b> <span className="text-gray-500">{info?.email}</span></span>
                                                <span className="flex items-center gap-3">
                                                    {total > 0 && <span className="text-gray-500">{d}/{total} ✓</span>}
                                                    {read ? <span className="text-green-600 font-semibold">✓ {tr('Đã đọc bản mới nhất', 'Read latest')}</span>
                                                          : p?.readAt ? <span className="text-yellow-600">{tr('Chưa đọc bản cập nhật', 'Not read update')}</span>
                                                          : <span className="text-gray-400">{tr('Chưa đọc', 'Not read')}</span>}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}
                </article>
            </div>
        </div>
    );
};

// ================= Editor =================
const GuideEditor: React.FC<{
    initial: { id: string | null; title: string; content: string }; language: string;
    onCancel: () => void; onSave: (title: string, content: string) => Promise<void>;
}> = ({ initial, language, onCancel, onSave }) => {
    const tr = useTr(language);
    const [title, setTitle] = useState(initial.title);
    const [content, setContent] = useState(initial.content);
    const [preview, setPreview] = useState(false);
    const [saving, setSaving] = useState(false);
    const ta = useRef<HTMLTextAreaElement>(null);

    const insert = (before: string, after = '', placeholder = '') => {
        const el = ta.current; if (!el) return;
        const s = el.selectionStart, e = el.selectionEnd;
        const sel = content.slice(s, e) || placeholder;
        const next = content.slice(0, s) + before + sel + after + content.slice(e);
        setContent(next);
        requestAnimationFrame(() => { el.focus(); el.selectionStart = s + before.length; el.selectionEnd = s + before.length + sel.length; });
    };

    const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
        const html = e.clipboardData.getData('text/html');
        if (!html) return; // plain text: default paste
        e.preventDefault();
        const md = htmlToMarkdown(html);
        const el = e.currentTarget, s = el.selectionStart, en = el.selectionEnd;
        setContent(content.slice(0, s) + md + content.slice(en));
        if (!title) { const h = /^#{1,2}\s+(.+)$/m.exec(md); if (h) setTitle(h[1].replace(/[*_`]/g, '').trim()); }
    };

    const tools = [
        { icon: <Heading2 size={16} />, label: tr('Tiêu đề mục', 'Heading'), run: () => insert('\n## ', '\n', tr('Tên mục', 'Section')) },
        { icon: <Bold size={16} />, label: tr('In đậm', 'Bold'), run: () => insert('**', '**', tr('chữ đậm', 'bold')) },
        { icon: <List size={16} />, label: tr('Gạch đầu dòng', 'Bullets'), run: () => insert('\n- ', '', tr('ý chính', 'item')) },
        { icon: <CheckSquare size={16} />, label: tr('Ô tick', 'Checkbox'), run: () => insert('\n- [ ] ', '', tr('việc cần làm', 'task')) },
        { icon: <AlertTriangle size={16} />, label: tr('Hộp lưu ý', 'Callout'), run: () => insert('\n> ⚠ **Lưu ý:** ', '\n', tr('nội dung lưu ý', 'note')) },
        { icon: <Table2 size={16} />, label: tr('Bảng', 'Table'), run: () => insert('\n| Mốc thời gian | Công việc | Chi tiết |\n|---|---|---|\n| Ngày N | ', ' | |\n', '...') },
    ];

    return (
        <div className="max-w-6xl mx-auto space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <button onClick={onCancel} className="flex items-center gap-1 text-sm font-semibold text-gray-500 hover:text-primary"><X size={18} />{tr('Huỷ', 'Cancel')}</button>
                <div className="flex gap-2">
                    <button onClick={() => setPreview(p => !p)} className="flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm font-semibold"><Eye size={16} />{preview ? tr('Soạn thảo', 'Edit') : tr('Xem trước', 'Preview')}</button>
                    <button disabled={saving || !content.trim()} onClick={async () => { setSaving(true); await onSave(title, content); setSaving(false); }}
                            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary-dark disabled:opacity-60"><Save size={16} />{saving ? tr('Đang lưu…', 'Saving…') : tr('Lưu SOP', 'Save SOP')}</button>
                </div>
            </div>
            <input value={title} onChange={e => setTitle(e.target.value)} placeholder={tr('Tên SOP, ví dụ: Quy trình Vận hành & Nuôi kênh YouTube chuẩn thuật toán', 'SOP title')}
                   className="w-full text-xl font-bold px-4 py-3 rounded-xl bg-light-card dark:bg-dark-card shadow-sm outline-none focus:ring-2 focus:ring-primary/40" />

            {preview ? (
                <div className="p-5 md:p-8 rounded-xl bg-light-card dark:bg-dark-card shadow-sm">
                    <h1 className="text-2xl md:text-3xl font-black mb-6">{title || '—'}</h1>
                    <GuideMarkdown content={content} />
                </div>
            ) : (
                <div className="rounded-xl bg-light-card dark:bg-dark-card shadow-sm overflow-hidden">
                    <div className="flex flex-wrap items-center gap-1 p-2 border-b border-gray-200 dark:border-gray-700">
                        {tools.map((t, i) => <button key={i} onClick={t.run} title={t.label} className="flex items-center gap-1 px-2 py-1.5 rounded text-sm hover:bg-light-bg dark:hover:bg-dark-bg">{t.icon}<span className="hidden md:inline">{t.label}</span></button>)}
                        <span className="ml-auto text-xs text-gray-500 flex items-center gap-1 pr-2"><ClipboardPaste size={14} />{tr('Dán từ Gemini/ChatGPT/Docs: giữ nguyên bảng & định dạng', 'Paste from Gemini/ChatGPT/Docs keeps tables')}</span>
                    </div>
                    <textarea ref={ta} value={content} onChange={e => setContent(e.target.value)} onPaste={onPaste} spellCheck={false}
                              placeholder={tr('Dán hoặc gõ nội dung SOP vào đây…\n\nMẹo: "## " = tiêu đề mục · "- " = gạch đầu dòng · "- [ ] " = ô tick cho nhân sự · "> " = hộp lưu ý', 'Paste or type your SOP here…')}
                              className="w-full min-h-[60vh] p-4 font-mono text-sm bg-transparent outline-none resize-y" />
                </div>
            )}
        </div>
    );
};

// ================= Share =================
const ShareModal: React.FC<{
    guide: Guide; user: User; channels: Channel[]; language: string; onClose: () => void;
    showToast: (m: string, t: 'success' | 'error' | 'info') => void;
}> = ({ guide, user, channels, language, onClose, showToast }) => {
    const tr = useTr(language);
    const [people, setPeople] = useState<(GuideShareInfo & { uid: string })[]>([]);
    const [picked, setPicked] = useState<Record<string, GuideShareInfo>>(guide.sharedInfo || {});
    const [email, setEmail] = useState('');
    const [busy, setBusy] = useState(false);
    const [q, setQ] = useState('');

    useEffect(() => { loadStaffCandidates(channels, user).then(setPeople).catch(console.error); }, [channels, user]);

    const list = useMemo(() => {
        const map = new Map(people.map(p => [p.uid, p]));
        Object.entries(picked).forEach(([uid, info]) => { if (!map.has(uid)) map.set(uid, { uid, ...info }); });
        const s = q.trim().toLowerCase();
        return [...map.values()].filter(p => !s || p.name.toLowerCase().includes(s) || p.email.toLowerCase().includes(s));
    }, [people, picked, q]);

    const toggle = (p: GuideShareInfo & { uid: string }) => setPicked(cur => {
        const n = { ...cur };
        if (n[p.uid]) delete n[p.uid]; else n[p.uid] = { name: p.name, email: p.email };
        return n;
    });

    const addEmail = async () => {
        if (!email.trim()) return;
        setBusy(true);
        try {
            const u = await findUserByEmail(email);
            if (!u) showToast(tr('Không tìm thấy tài khoản với email này (người đó cần đăng nhập app ít nhất 1 lần).', 'No account with that email.'), 'error');
            else if (u.uid === user.uid) showToast(tr('Đây là email của anh.', 'That is you.'), 'info');
            else { setPicked(c => ({ ...c, [u.uid]: { name: u.name, email: u.email } })); setEmail(''); }
        } catch (err: any) { showToast(String(err?.message || err), 'error'); }
        setBusy(false);
    };

    const save = async () => {
        setBusy(true);
        try {
            await setGuideSharing(guide.id, picked);
            showToast(tr(`Đã chia sẻ cho ${Object.keys(picked).length} người.`, `Shared with ${Object.keys(picked).length}.`), 'success');
            onClose();
        } catch (err: any) { showToast(tr('Không lưu được: ', 'Could not save: ') + (err?.message || err), 'error'); }
        setBusy(false);
    };

    return (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
            <div className="w-full max-w-lg rounded-xl bg-light-card dark:bg-dark-card shadow-xl p-5 space-y-4" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between">
                    <h3 className="text-lg font-bold flex items-center gap-2"><Share2 size={20} className="text-primary" />{tr('Chia sẻ SOP', 'Share SOP')}</h3>
                    <button onClick={onClose}><X size={20} /></button>
                </div>
                <p className="text-sm text-gray-500">{tr(`"${guide.title}" — người được chọn chỉ xem được, không sửa được.`, 'Selected people can read, not edit.')}</p>
                <div className="flex gap-2">
                    <input value={email} onChange={e => setEmail(e.target.value)} onKeyDown={e => e.key === 'Enter' && addEmail()} placeholder={tr('Thêm bằng email…', 'Add by email…')}
                           className="flex-1 px-3 py-2 rounded-lg bg-light-bg dark:bg-dark-bg outline-none text-sm" />
                    <button onClick={addEmail} disabled={busy} className="px-3 py-2 rounded-lg border border-primary text-primary text-sm font-semibold">{tr('Thêm', 'Add')}</button>
                </div>
                <div className="relative">
                    <Search size={16} className="absolute left-3 top-2.5 text-gray-400" />
                    <input value={q} onChange={e => setQ(e.target.value)} placeholder={tr('Tìm nhân sự…', 'Search people…')} className="w-full pl-9 pr-3 py-2 rounded-lg bg-light-bg dark:bg-dark-bg outline-none text-sm" />
                </div>
                <div className="max-h-72 overflow-auto space-y-1">
                    {list.length === 0 && <p className="text-sm text-gray-500 p-2">{tr('Chưa có nhân sự nào trong các kênh. Thêm bằng email ở trên.', 'No team members found. Add by email.')}</p>}
                    {list.map(p => (
                        <label key={p.uid} className="flex items-center gap-3 p-2 rounded-lg hover:bg-light-bg dark:hover:bg-dark-bg cursor-pointer">
                            <input type="checkbox" checked={!!picked[p.uid]} onChange={() => toggle(p)} className="w-4 h-4 accent-primary" />
                            <span className="text-sm"><b>{p.name}</b> <span className="text-gray-500">{p.email}</span></span>
                        </label>
                    ))}
                </div>
                <div className="flex justify-end gap-2">
                    <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm">{tr('Huỷ', 'Cancel')}</button>
                    <button onClick={save} disabled={busy} className="px-4 py-2 rounded-lg bg-primary text-white text-sm font-semibold disabled:opacity-60">{tr(`Lưu (${Object.keys(picked).length} người)`, `Save (${Object.keys(picked).length})`)}</button>
                </div>
            </div>
        </div>
    );
};

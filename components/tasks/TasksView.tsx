import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardList, Plus, X, Loader, Repeat, Clock, CheckCircle2, RotateCcw, Trash2, Pencil, Send, AlertTriangle, Users } from 'lucide-react';
import { Channel, User } from '../../types';
import { PublicProfile, getProfiles } from '../../services/publicProfiles';
import {
    Recurrence, STATUS_LABEL, Task, TaskInput, TaskStatus, WEEKDAYS, addComment, candidatePeople, createTask, deleteTask,
    dueState, isEvent, myStatus, overallStatus, recurrenceLabel, reviewPart, setMyProgress, updateTask,
} from '../../services/tasksService';

type Toast = (m: string, t: 'success' | 'error' | 'info') => void;
interface Props { user: User; channels: Channel[]; mine: Task[]; given: Task[]; error: string; showToast: Toast }

const card = 'bg-light-card dark:bg-dark-card rounded-xl shadow-sm border border-gray-200 dark:border-gray-700';
const inputCls = 'w-full p-2 rounded-lg bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 text-sm';
const STATUS_CLS: Record<TaskStatus, string> = {
    todo: 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200',
    doing: 'bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200',
    review: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/50 dark:text-yellow-200',
    done: 'bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-200',
};
const fmtDue = (iso: string) => new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
const relDue = (iso: string) => {
    const ms = new Date(iso).getTime() - Date.now(), h = Math.round(Math.abs(ms) / 3600000);
    const txt = h < 1 ? 'dưới 1 giờ' : h < 48 ? `${h} giờ` : `${Math.round(h / 24)} ngày`;
    return ms < 0 ? `quá hạn ${txt}` : `còn ${txt}`;
};
const toLocalInput = (iso: string) => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const defaultDue = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(17, 0, 0, 0); return d.toISOString(); };

// ---------------- form ----------------

const TaskForm: React.FC<{ user: User; channels: Channel[]; editing?: Task; onClose: () => void; showToast: Toast }> = ({ user, channels, editing, onClose, showToast }) => {
    const [title, setTitle] = useState(editing?.title || '');
    const [channelId, setChannelId] = useState(editing?.channelId || (channels[0]?.id || 'all'));
    const [people, setPeople] = useState<PublicProfile[]>([]);
    const [loadingPeople, setLoadingPeople] = useState(false);
    const [picked, setPicked] = useState<string[]>(editing?.assigneeIds || []);
    const [due, setDue] = useState(toLocalInput(editing?.dueAt || defaultDue()));
    const [note, setNote] = useState(editing?.note || '');
    const [rec, setRec] = useState<Recurrence>(editing?.recurrence || { type: 'none' });
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState('');

    useEffect(() => {
        let live = true;
        setLoadingPeople(true);
        candidatePeople(channels, channelId, user).then(ps => {
            if (!live) return;
            setPeople(ps);
            setPicked(p => p.filter(id => ps.some(x => x.uid === id) || (!!editing && editing.channelId === channelId && editing.assigneeIds.includes(id))));
        }).finally(() => live && setLoadingPeople(false));
        return () => { live = false; };
    }, [channelId]);

    const toggle = (id: string) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));
    const toggleDay = (d: number) => setRec(r => { const w = r.weekdays || []; return { ...r, weekdays: w.includes(d) ? w.filter(x => x !== d) : [...w, d] }; });

    const save = async () => {
        if (!title.trim()) { setErr('Nhập tên công việc.'); return; }
        if (!picked.length) { setErr('Chọn ít nhất 1 PIC.'); return; }
        if (!due) { setErr('Chọn thời hạn.'); return; }
        if (rec.type === 'weekly' && !(rec.weekdays || []).length) { setErr('Chọn ngày trong tuần cho việc lặp hằng tuần.'); return; }
        setSaving(true); setErr('');
        const nameOf = (id: string) => people.find(p => p.uid === id)?.name || editing?.assigneeNames?.[id] || id;
        const input: TaskInput = {
            title, channelId, channelName: channelId === 'all' ? 'Tất cả kênh' : channels.find(c => c.id === channelId)?.name || '',
            assignees: picked.map(id => ({ uid: id, name: nameOf(id) })), dueAt: new Date(due).toISOString(), note, recurrence: rec,
        };
        try {
            if (editing) await updateTask(user, editing, input); else await createTask(user, input);
            showToast(editing ? 'Đã cập nhật công việc.' : `Đã giao việc cho ${input.assignees.map(a => a.name).join(', ')}.`, 'success');
            onClose();
        } catch (e: any) { setErr(`Không lưu được: ${e?.message || e}`); }
        finally { setSaving(false); }
    };

    return (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
            <div className={`${card} w-full max-w-xl max-h-[92vh] overflow-y-auto p-5 space-y-4`} onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between"><h3 className="text-lg font-bold">{editing ? 'Sửa công việc' : 'Giao việc'}</h3><button onClick={onClose}><X size={18} /></button></div>
                <label className="block space-y-1 text-sm"><span className="font-semibold">1. Công việc</span>
                    <input value={title} onChange={e => { setTitle(e.target.value); setErr(''); }} placeholder="Viết 3 kịch bản tuần này" className={inputCls} autoFocus /></label>
                <label className="block space-y-1 text-sm"><span className="font-semibold">2. Kênh</span>
                    <select value={channelId} onChange={e => setChannelId(e.target.value)} className={inputCls}>
                        <option value="all">Tất cả kênh</option>
                        {channels.map(c => <option key={c.id} value={c.id}>{c.name}{c.ownerId !== user.uid ? ' (được chia sẻ)' : ''}</option>)}
                    </select></label>
                <div className="space-y-1 text-sm">
                    <span className="font-semibold flex items-center gap-2">3. PIC <span className="font-normal text-xs text-gray-500">(chọn 1 hoặc nhiều người; danh sách là người cùng kênh)</span></span>
                    {loadingPeople ? <p className="text-xs text-gray-500 flex items-center gap-1"><Loader size={12} className="animate-spin" /> Đang tải nhân sự…</p> : (
                        <div className="flex flex-wrap gap-2">
                            {people.map(p => (
                                <button key={p.uid} type="button" onClick={() => { toggle(p.uid); setErr(''); }}
                                    className={`flex items-center gap-2 px-3 py-1.5 rounded-full border text-sm ${picked.includes(p.uid) ? 'bg-primary text-white border-primary' : 'border-gray-300 dark:border-gray-600'}`}>
                                    {p.avatar ? <img src={p.avatar} alt="" className="w-5 h-5 rounded-full" /> : <Users size={14} />}
                                    {p.name}{p.uid === user.uid ? ' (tôi)' : ''}
                                </button>
                            ))}
                            {people.length <= 1 && <p className="text-xs text-gray-500 w-full">Kênh này chưa chia sẻ cho ai. Chia sẻ kênh trong Dự án để giao việc cho nhân sự.</p>}
                        </div>
                    )}
                </div>
                <div className="grid md:grid-cols-2 gap-3 text-sm">
                    <label className="space-y-1"><span className="font-semibold">4. Thời hạn</span>
                        <input type="datetime-local" value={due} onChange={e => setDue(e.target.value)} className={inputCls} /></label>
                    <label className="space-y-1"><span className="font-semibold">Lặp lại</span>
                        <select value={rec.type} onChange={e => setRec({ type: e.target.value as Recurrence['type'], weekdays: e.target.value === 'weekly' ? [new Date(due).getDay()] : undefined })} className={inputCls}>
                            <option value="none">Không lặp</option><option value="daily">Hằng ngày</option><option value="weekly">Hằng tuần</option><option value="monthly">Hằng tháng</option>
                        </select></label>
                </div>
                {rec.type === 'weekly' && (
                    <div className="flex flex-wrap gap-1 text-sm">{WEEKDAYS.map((d, i) => (
                        <button key={d} type="button" onClick={() => toggleDay(i)} className={`w-10 py-1 rounded border ${rec.weekdays?.includes(i) ? 'bg-primary text-white border-primary' : 'border-gray-300 dark:border-gray-600'}`}>{d}</button>
                    ))}</div>
                )}
                {rec.type !== 'none' && <p className="text-xs text-gray-500">Khi mọi PIC xong và người giao duyệt, app tự tạo lượt tiếp theo với hạn mới, giữ nguyên giờ.</p>}
                <label className="block space-y-1 text-sm"><span className="font-semibold">5. Ghi chú</span>
                    <textarea value={note} onChange={e => setNote(e.target.value)} rows={4} placeholder="Yêu cầu, tiêu chí hoàn thành, link tài liệu…" className={inputCls} /></label>
                {err && <p className="text-sm text-red-600">{err}</p>}
                <div className="flex justify-end gap-2">
                    <button onClick={onClose} className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm">Huỷ</button>
                    <button onClick={save} disabled={saving} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-sm font-semibold disabled:opacity-60">{saving && <Loader size={14} className="animate-spin" />}{editing ? 'Lưu' : 'Giao việc'}</button>
                </div>
            </div>
        </div>
    );
};

// ---------------- chat (Zalo-style) ----------------

const COLORS = ['bg-rose-500', 'bg-orange-500', 'bg-amber-500', 'bg-emerald-500', 'bg-teal-500', 'bg-sky-500', 'bg-indigo-500', 'bg-fuchsia-500'];
const TEXT_COLORS = ['text-rose-600', 'text-orange-600', 'text-amber-600', 'text-emerald-600', 'text-teal-600', 'text-sky-600', 'text-indigo-600', 'text-fuchsia-600'];
const hashOf = (id: string) => [...id].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length;
const colorOf = (id: string) => COLORS[hashOf(id)];
const textColorOf = (id: string) => TEXT_COLORS[hashOf(id)];
const initials = (n: string) => n.trim().split(/\s+/).slice(-2).map(w => w[0]?.toUpperCase() || '').join('') || '?';
const timeOnly = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
const dayLabel = (iso: string) => {
    const d = new Date(iso), today = new Date(); const y = new Date(); y.setDate(y.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return 'Hôm nay';
    if (d.toDateString() === y.toDateString()) return 'Hôm qua';
    return d.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
};

const Avatar: React.FC<{ id: string; name: string; src?: string; size?: number }> = ({ id, name, src, size = 32 }) => {
    const [bad, setBad] = useState(false);
    return src && !bad
        ? <img src={src} alt={name} referrerPolicy="no-referrer" onError={() => setBad(true)} className="rounded-full object-cover shrink-0" style={{ width: size, height: size }} />
        : <div className={`rounded-full shrink-0 flex items-center justify-center text-white text-xs font-bold ${colorOf(id)}`} style={{ width: size, height: size }}>{initials(name)}</div>;
};

export const TaskChat: React.FC<{ user: User; task: Task }> = ({ user, task: t }) => {
    const [people, setPeople] = useState<Record<string, PublicProfile>>({});
    const box = useRef<HTMLDivElement>(null);
    const log = t.log || [];
    const ids = useMemo(() => [...new Set(log.map(l => l.by))].sort().join(','), [log]);
    useEffect(() => {
        const list = ids ? ids.split(',') : [];
        if (!list.length) return;
        getProfiles(list).then(ps => setPeople(Object.fromEntries(ps.map(p => [p.uid, p])))).catch(() => { /* names from the log are enough */ });
    }, [ids]);
    useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [log.length]);
    const nameOf = (id: string, fallback: string) => {
        const n = people[id]?.name || (id === user.uid ? user.name : '') || fallback;
        return !n || n === 'User' ? (people[id]?.email || t.assigneeNames?.[id] || fallback || 'Người dùng') : n;
    };

    return (
        <div ref={box} className="max-h-[22rem] overflow-y-auto rounded-xl bg-[#e2e9f1] dark:bg-gray-900 p-3 space-y-1">
            {log.length === 0 && <p className="text-center text-xs text-gray-500 py-6">Chưa có tin nhắn.</p>}
            {log.map((l, i) => {
                const prev = log[i - 1], next = log[i + 1];
                const newDay = !prev || new Date(prev.at).toDateString() !== new Date(l.at).toDateString();
                const dayChip = newDay && <div className="flex justify-center py-2"><span className="text-[11px] px-3 py-0.5 rounded-full bg-black/10 dark:bg-white/10 text-gray-600 dark:text-gray-300">{dayLabel(l.at)}</span></div>;
                const name = nameOf(l.by, l.byName);
                if (isEvent(l)) return (
                    <React.Fragment key={i}>{dayChip}
                        <div className="flex justify-center py-1"><span className="text-xs text-center px-3 py-1 rounded-full bg-white/70 dark:bg-gray-800 text-gray-600 dark:text-gray-300 max-w-[85%]"><b>{name}</b> · {l.text} · {timeOnly(l.at)}</span></div>
                    </React.Fragment>
                );
                const mine = l.by === user.uid;
                const sameAsPrev = !newDay && prev && prev.by === l.by && !isEvent(prev) && (new Date(l.at).getTime() - new Date(prev.at).getTime() < 5 * 60000);
                const lastOfGroup = !next || next.by !== l.by || isEvent(next) || new Date(next.at).toDateString() !== new Date(l.at).toDateString() || (new Date(next.at).getTime() - new Date(l.at).getTime() >= 5 * 60000);
                return (
                    <React.Fragment key={i}>{dayChip}
                        <div className={`flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'} ${sameAsPrev ? 'mt-0.5' : 'mt-2'}`}>
                            {!mine && (lastOfGroup ? <Avatar id={l.by} name={name} src={people[l.by]?.avatar} /> : <div className="w-8 shrink-0" />)}
                            <div className={`max-w-[75%] px-3 py-2 rounded-2xl shadow-sm text-sm whitespace-pre-wrap break-words ${mine ? 'bg-[#e5efff] dark:bg-blue-900/60 text-gray-900 dark:text-gray-50 rounded-br-md' : 'bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 rounded-bl-md'}`}>
                                {!mine && !sameAsPrev && <div className={`text-xs font-semibold mb-0.5 ${textColorOf(l.by)}`}>{name}</div>}
                                {l.text}
                                {lastOfGroup && <div className="text-[10px] text-gray-500 mt-1 text-right">{timeOnly(l.at)}</div>}
                            </div>
                            {mine && (lastOfGroup ? <Avatar id={l.by} name={name} src={people[l.by]?.avatar || user.avatar} /> : <div className="w-8 shrink-0" />)}
                        </div>
                    </React.Fragment>
                );
            })}
        </div>
    );
};

// ---------------- detail ----------------

const TaskDetail: React.FC<{ user: User; task: Task; onClose: () => void; onEdit: () => void; showToast: Toast }> = ({ user, task: t, onClose, onEdit, showToast }) => {
    const [text, setText] = useState('');
    const [busy, setBusy] = useState('');
    const isCreator = t.creatorId === user.uid, isPic = t.assigneeIds.includes(user.uid);
    const run = async (key: string, fn: () => Promise<any>, ok?: string) => {
        setBusy(key);
        try { const r = await fn(); if (ok) showToast(ok, 'success'); return r; } catch (e: any) { showToast(`Không lưu được: ${e?.message || e}`, 'error'); }
        finally { setBusy(''); }
    };
    const mine = myStatus(t, user.uid);
    const ds = dueState(t);
    return (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
            <div className={`${card} w-full max-w-2xl max-h-[92vh] overflow-y-auto p-5 space-y-4`} onClick={e => e.stopPropagation()}>
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h3 className="text-lg font-bold">{t.title}</h3>
                        <p className="text-xs text-gray-500">{t.channelName} · giao bởi {t.creatorName} · {fmtDue(t.createdAt)}</p>
                    </div>
                    <button onClick={onClose}><X size={18} /></button>
                </div>
                <div className={`flex flex-wrap items-center gap-3 text-sm p-2 rounded-lg ${ds === 'overdue' ? 'bg-red-500/10 text-red-700 dark:text-red-300' : ds === 'soon' ? 'bg-yellow-500/10 text-yellow-800 dark:text-yellow-200' : 'bg-gray-500/5'}`}>
                    <span className="flex items-center gap-1"><Clock size={14} /> Hạn {fmtDue(t.dueAt)}{ds !== 'done' ? ` · ${relDue(t.dueAt)}` : ''}</span>
                    {t.recurrence?.type !== 'none' && <span className="flex items-center gap-1"><Repeat size={14} /> {recurrenceLabel(t.recurrence)}</span>}
                </div>
                {t.note && <div className="text-sm whitespace-pre-wrap p-3 rounded-lg bg-gray-50 dark:bg-gray-800">{t.note}</div>}

                <div className="space-y-2">
                    <h4 className="font-semibold text-sm">PIC</h4>
                    {t.assigneeIds.map(id => {
                        const st = t.progress?.[id]?.status || 'todo';
                        return (
                            <div key={id} className="flex flex-wrap items-center gap-2 text-sm">
                                <span className="w-40 truncate">{t.assigneeNames?.[id] || id}{id === user.uid ? ' (tôi)' : ''}</span>
                                <span className={`px-2 py-0.5 rounded-full text-xs ${STATUS_CLS[st]}`}>{STATUS_LABEL[st]}</span>
                                {t.progress?.[id]?.note && <span className="text-xs text-gray-500 truncate max-w-xs">"{t.progress[id].note}"</span>}
                                {isCreator && st !== 'done' && (
                                    <button onClick={() => run(`ok-${id}`, async () => { const next = await reviewPart(user, t, id, true); if (next) showToast('Đã tạo lượt lặp lại tiếp theo.', 'info'); }, 'Đã duyệt xong.')} disabled={!!busy}
                                        className="flex items-center gap-1 px-2 py-1 rounded border border-green-600 text-green-700 dark:text-green-400 text-xs disabled:opacity-50"><CheckCircle2 size={12} /> Duyệt xong</button>
                                )}
                                {isCreator && (st === 'review' || st === 'done') && (
                                    <button onClick={() => { const c = window.prompt('Lý do trả lại (không bắt buộc):') ?? null; if (c !== null) run(`back-${id}`, () => reviewPart(user, t, id, false, c), 'Đã trả lại.'); }} disabled={!!busy}
                                        className="flex items-center gap-1 px-2 py-1 rounded border border-gray-300 dark:border-gray-600 text-xs disabled:opacity-50"><RotateCcw size={12} /> Trả lại</button>
                                )}
                            </div>
                        );
                    })}
                </div>

                {isPic && mine !== 'done' && (
                    <div className="space-y-2 p-3 rounded-lg border border-primary/30 bg-primary/5">
                        <h4 className="font-semibold text-sm">Cập nhật phần của tôi</h4>
                        <input value={text} onChange={e => setText(e.target.value)} placeholder="Tiến độ, link kết quả… (không bắt buộc)" className={inputCls} />
                        <div className="flex flex-wrap gap-2">
                            {(['doing', 'review'] as TaskStatus[]).map(s => (
                                <button key={s} onClick={() => run(s, () => setMyProgress(user, t, s, text.trim()), `Đã chuyển sang "${STATUS_LABEL[s]}".`).then(() => setText(''))} disabled={!!busy || mine === s}
                                    className={`px-3 py-1.5 rounded-lg text-sm font-semibold disabled:opacity-50 ${s === 'review' ? 'bg-primary text-white' : 'border border-gray-300 dark:border-gray-600'}`}>
                                    {busy === s ? <Loader size={13} className="animate-spin inline" /> : null} {s === 'review' ? 'Báo xong, chờ duyệt' : 'Đang làm'}
                                </button>
                            ))}
                            {isCreator && <button onClick={() => run('self', () => reviewPart(user, t, user.uid, true), 'Đã hoàn thành.')} disabled={!!busy} className="px-3 py-1.5 rounded-lg bg-green-600 text-white text-sm font-semibold disabled:opacity-50">Xong</button>}
                        </div>
                    </div>
                )}

                <div className="space-y-2">
                    <h4 className="font-semibold text-sm">Trao đổi</h4>
                    <TaskChat user={user} task={t} />
                    {(isCreator || isPic) && (
                        <div className="flex gap-2">
                            <input value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && text.trim()) run('c', () => addComment(user, t, text.trim())).then(() => setText('')); }} placeholder="Nhắn tin…" className={`${inputCls} rounded-full px-4`} />
                            <button onClick={() => text.trim() && run('c', () => addComment(user, t, text.trim())).then(() => setText(''))} disabled={!!busy || !text.trim()} className="w-10 h-10 shrink-0 flex items-center justify-center rounded-full bg-primary text-white disabled:opacity-40"><Send size={16} /></button>
                        </div>
                    )}
                </div>

                {isCreator && (
                    <div className="flex justify-between pt-2 border-t border-gray-200 dark:border-gray-700">
                        <button onClick={() => { if (window.confirm(`Xoá công việc "${t.title}"?`)) run('del', () => deleteTask(t), 'Đã xoá công việc.').then(onClose); }} className="flex items-center gap-1 text-sm text-red-600"><Trash2 size={14} /> Xoá</button>
                        <button onClick={onEdit} className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 text-sm"><Pencil size={14} /> Sửa</button>
                    </div>
                )}
            </div>
        </div>
    );
};

// ---------------- list ----------------

export const TasksView: React.FC<Props> = ({ user, channels, mine, given, error, showToast }) => {
    const [tab, setTab] = useState<'mine' | 'given'>(() => (mine.length || !given.length ? 'mine' : 'given'));
    const [form, setForm] = useState<{ editing?: Task } | null>(null);
    const [openId, setOpenId] = useState<string | null>(null);
    const [fChannel, setFChannel] = useState('');
    const [fPic, setFPic] = useState('');
    const [fStatus, setFStatus] = useState<'' | 'open' | 'overdue' | 'review' | 'done'>('open');
    const [, tick] = useState(0);
    useEffect(() => { const i = window.setInterval(() => tick(x => x + 1), 60000); return () => window.clearInterval(i); }, []);

    const list = tab === 'mine' ? mine : given;
    const pics = useMemo(() => {
        const m = new Map<string, string>();
        given.forEach(t => t.assigneeIds.forEach(id => m.set(id, t.assigneeNames?.[id] || id)));
        return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
    }, [given]);
    const shown = useMemo(() => list.filter(t => {
        if (fChannel && t.channelId !== fChannel) return false;
        if (tab === 'given' && fPic && !t.assigneeIds.includes(fPic)) return false;
        const st = tab === 'mine' ? myStatus(t, user.uid) : overallStatus(t);
        const ds = dueState(t);
        if (fStatus === 'open') return st !== 'done';
        if (fStatus === 'overdue') return st !== 'done' && ds === 'overdue';
        if (fStatus === 'review') return st === 'review';
        if (fStatus === 'done') return st === 'done';
        return true;
    }).sort((a, b) => a.dueAt.localeCompare(b.dueAt)), [list, fChannel, fPic, fStatus, tab, user.uid]);
    const opened = [...mine, ...given].find(t => t.id === openId) || null;
    const count = (arr: Task[], mineView: boolean) => arr.filter(t => (mineView ? myStatus(t, user.uid) : overallStatus(t)) !== 'done').length;
    const overdueMine = mine.filter(t => myStatus(t, user.uid) !== 'done' && dueState(t) === 'overdue').length;

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2"><ClipboardList size={22} className="text-primary" /><h2 className="text-2xl font-bold">Giao việc</h2></div>
                <button onClick={() => setForm({})} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white font-semibold text-sm"><Plus size={16} /> Giao việc</button>
            </div>
            {error && <p className="text-sm text-red-600">Không tải được công việc: {error}. Nếu vừa cập nhật, quy tắc bảo mật cho mục Giao việc có thể chưa được đăng.</p>}
            {overdueMine > 0 && <p className="text-sm flex items-center gap-2 text-red-600"><AlertTriangle size={15} /> Bạn có {overdueMine} việc đã quá hạn.</p>}

            <div className="flex flex-wrap items-center gap-2">
                {([['mine', `Việc của tôi (${count(mine, true)})`], ['given', `Việc tôi giao (${count(given, false)})`]] as const).map(([k, l]) => (
                    <button key={k} onClick={() => setTab(k)} className={`px-4 py-2 rounded-lg text-sm font-semibold ${tab === k ? 'bg-primary text-white' : 'bg-gray-100 dark:bg-gray-800'}`}>{l}</button>
                ))}
                <div className="flex-1" />
                <select value={fChannel} onChange={e => setFChannel(e.target.value)} className="p-2 rounded-lg bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 text-sm">
                    <option value="">Mọi kênh</option><option value="all">Việc "Tất cả kênh"</option>
                    {channels.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                {tab === 'given' && (
                    <select value={fPic} onChange={e => setFPic(e.target.value)} className="p-2 rounded-lg bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 text-sm">
                        <option value="">Mọi PIC</option>{pics.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
                    </select>
                )}
                <select value={fStatus} onChange={e => setFStatus(e.target.value as any)} className="p-2 rounded-lg bg-light-bg dark:bg-dark-bg border border-gray-300 dark:border-gray-600 text-sm">
                    <option value="open">Chưa xong</option><option value="overdue">Quá hạn</option><option value="review">Chờ duyệt</option><option value="done">Đã xong</option><option value="">Tất cả</option>
                </select>
            </div>

            <div className={`${card} divide-y divide-gray-100 dark:divide-gray-800`}>
                {shown.length === 0 && <p className="p-6 text-sm text-gray-500 text-center">{tab === 'mine' ? 'Không có việc nào trong mục này.' : 'Bạn chưa giao việc nào trong mục này. Bấm "Giao việc" để bắt đầu.'}</p>}
                {shown.map(t => {
                    const ds = dueState(t);
                    const st = tab === 'mine' ? myStatus(t, user.uid) : overallStatus(t);
                    return (
                        <button key={t.id} onClick={() => setOpenId(t.id)} className={`w-full text-left p-3 flex flex-wrap items-center gap-3 hover:bg-gray-50 dark:hover:bg-gray-800 ${ds === 'overdue' ? 'border-l-4 border-red-500' : ds === 'soon' ? 'border-l-4 border-yellow-400' : 'border-l-4 border-transparent'}`}>
                            <span className={`px-2 py-0.5 rounded-full text-xs ${STATUS_CLS[st]}`}>{STATUS_LABEL[st]}</span>
                            <div className="flex-1 min-w-[12rem]">
                                <div className="font-semibold flex items-center gap-2">{t.title}{t.recurrence?.type !== 'none' && <Repeat size={13} className="text-gray-400" />}</div>
                                <div className="text-xs text-gray-500">{t.channelName} · {tab === 'mine' ? `giao bởi ${t.creatorName}` : `PIC: ${t.assigneeIds.map(id => t.assigneeNames?.[id] || id).join(', ')}`}{(t.log?.length || 0) > 1 ? ` · ${t.log.length - 1} cập nhật` : ''}</div>
                            </div>
                            {tab === 'given' && t.assigneeIds.length > 1 && (
                                <div className="flex gap-1">{t.assigneeIds.map(id => <span key={id} title={`${t.assigneeNames?.[id]}: ${STATUS_LABEL[t.progress?.[id]?.status || 'todo']}`} className={`w-2.5 h-2.5 rounded-full ${({ todo: 'bg-gray-300', doing: 'bg-blue-500', review: 'bg-yellow-400', done: 'bg-green-500' } as const)[t.progress?.[id]?.status || 'todo']}`} />)}</div>
                            )}
                            <div className={`text-xs text-right ${ds === 'overdue' ? 'text-red-600 font-semibold' : ds === 'soon' ? 'text-yellow-700 dark:text-yellow-300 font-semibold' : 'text-gray-500'}`}>
                                <div>{fmtDue(t.dueAt)}</div>{ds !== 'done' && <div>{relDue(t.dueAt)}</div>}
                            </div>
                        </button>
                    );
                })}
            </div>

            {form && <TaskForm user={user} channels={channels} editing={form.editing} onClose={() => setForm(null)} showToast={showToast} />}
            {opened && !form && <TaskDetail user={user} task={opened} onClose={() => setOpenId(null)} onEdit={() => setForm({ editing: opened })} showToast={showToast} />}
        </div>
    );
};

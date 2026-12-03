import { useEffect, useMemo, useState } from 'react';
import { db } from '../firebase';
import { Channel, User } from '../types';
import { getProfiles, PublicProfile } from './publicProfiles';

// "Giao việc": tasks with one or more PICs, a channel (or all channels), a deadline, notes and optional repetition.
// Anyone can assign to people who share a channel with them. Each PIC moves their own status;
// the person who assigned approves "done". When every PIC is done, a repeating task creates its next round.

export type TaskStatus = 'todo' | 'doing' | 'review' | 'done';
export type Recurrence = { type: 'none' | 'daily' | 'weekly' | 'monthly'; weekdays?: number[] };   // weekdays: 0=CN … 6=T7

export interface TaskProgress { status: TaskStatus; note?: string; updatedAt: string }
export interface TaskLog { by: string; byName: string; at: string; text: string; kind?: 'comment' | 'event' }

export interface Task {
    id: string;
    title: string;
    channelId: string;          // 'all' = every channel
    channelName: string;
    creatorId: string;
    creatorName: string;
    assigneeIds: string[];
    assigneeNames: Record<string, string>;
    progress: Record<string, TaskProgress>;
    dueAt: string;              // ISO
    note: string;
    recurrence: Recurrence;
    log: TaskLog[];
    createdAt: string;
    updatedAt: string;
    completedAt?: string;
    nextTaskId?: string;        // round created after this one was completed
    seriesId?: string;          // same for every round of a repeating task
}

export const STATUS_LABEL: Record<TaskStatus, string> = { todo: 'Chưa làm', doing: 'Đang làm', review: 'Chờ duyệt', done: 'Xong' };
export const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

const col = () => db.collection('tasks');
const nowIso = () => new Date().toISOString();
const clean = (o: any) => JSON.parse(JSON.stringify(o));

export const isTaskDone = (t: Task) => t.assigneeIds.length > 0 && t.assigneeIds.every(id => t.progress?.[id]?.status === 'done');
export const myStatus = (t: Task, uid: string): TaskStatus => t.progress?.[uid]?.status || 'todo';
export const overallStatus = (t: Task): TaskStatus => {
    const ss = t.assigneeIds.map(id => t.progress?.[id]?.status || 'todo');
    if (ss.every(s => s === 'done')) return 'done';
    if (ss.some(s => s === 'review')) return 'review';
    if (ss.some(s => s !== 'todo')) return 'doing';
    return 'todo';
};
export type DueState = 'overdue' | 'soon' | 'ok' | 'done';
export const dueState = (t: Task, now = Date.now()): DueState => {
    if (isTaskDone(t)) return 'done';
    const ms = new Date(t.dueAt).getTime() - now;
    return ms < 0 ? 'overdue' : ms < 86400000 ? 'soon' : 'ok';
};

export const recurrenceLabel = (r: Recurrence) =>
    r.type === 'daily' ? 'Hằng ngày'
        : r.type === 'weekly' ? `Hằng tuần${r.weekdays?.length ? ` (${[...r.weekdays].sort().map(d => WEEKDAYS[d]).join(', ')})` : ''}`
            : r.type === 'monthly' ? 'Hằng tháng' : '';

/** Next deadline after `from`, keeping the time of day. */
export const nextDue = (fromIso: string, r: Recurrence, now = new Date()): string | null => {
    if (r.type === 'none') return null;
    const d = new Date(fromIso);
    const step = () => {
        if (r.type === 'daily') d.setDate(d.getDate() + 1);
        else if (r.type === 'monthly') d.setMonth(d.getMonth() + 1);
        else {
            const days = r.weekdays?.length ? r.weekdays : [new Date(fromIso).getDay()];
            do { d.setDate(d.getDate() + 1); } while (!days.includes(d.getDay()));
        }
    };
    step();
    // a late completion must not create a round that is already overdue
    let guard = 0;
    while (d.getTime() < now.getTime() && guard++ < 400) step();
    return d.toISOString();
};

// ---------------- live data ----------------

export const useTasks = (user: User | null) => {
    const [mine, setMine] = useState<Task[]>([]);       // assigned to me
    const [given, setGiven] = useState<Task[]>([]);     // I assigned
    const [error, setError] = useState('');
    useEffect(() => {
        if (!user) return;
        const onErr = (e: any) => { console.error('Tasks listener failed', e); setError(String(e?.message || e)); };
        const map = (s: any) => s.docs.map((d: any) => ({ ...d.data(), id: d.id }) as Task);
        const u1 = col().where('assigneeIds', 'array-contains', user.uid).onSnapshot((s: any) => setMine(map(s)), onErr);
        const u2 = col().where('creatorId', '==', user.uid).onSnapshot((s: any) => setGiven(map(s)), onErr);
        return () => { u1(); u2(); };
    }, [user?.uid]);
    const open = useMemo(() => mine.filter(t => myStatus(t, user?.uid || '') !== 'done').length, [mine, user?.uid]);
    const overdue = useMemo(() => mine.filter(t => myStatus(t, user?.uid || '') !== 'done' && new Date(t.dueAt).getTime() < Date.now()).length, [mine, user?.uid]);
    return { mine, given, open, overdue, error };
};

// ---------------- people who can be PIC ----------------

/** Everyone who shares the given channel (or any of my channels for 'all'), me included. */
export const candidatePeople = async (channels: Channel[], channelId: string, me: User): Promise<PublicProfile[]> => {
    const chs = channelId === 'all' ? channels : channels.filter(c => c.id === channelId);
    const ids = new Set<string>([me.uid]);
    chs.forEach(c => { if (c.ownerId) ids.add(c.ownerId); (c.memberIds || []).forEach(id => ids.add(id)); Object.keys(c.members || {}).forEach(id => ids.add(id)); });
    const profiles = await getProfiles([...ids]);
    const known = new Set(profiles.map(p => p.uid));
    if (!known.has(me.uid)) profiles.push({ uid: me.uid, name: me.name || me.email, email: me.email, avatar: me.avatar });
    return profiles.sort((a, b) => (a.uid === me.uid ? -1 : b.uid === me.uid ? 1 : a.name.localeCompare(b.name)));
};

// ---------------- writes ----------------

export interface TaskInput { title: string; channelId: string; channelName: string; assignees: { uid: string; name: string }[]; dueAt: string; note: string; recurrence: Recurrence }

export const createTask = async (me: User, input: TaskInput, seriesId?: string): Promise<string> => {
    const ref = col().doc();
    const t: Omit<Task, 'id'> = {
        title: input.title.trim(), channelId: input.channelId, channelName: input.channelName,
        creatorId: me.uid, creatorName: me.name || me.email,
        assigneeIds: input.assignees.map(a => a.uid),
        assigneeNames: Object.fromEntries(input.assignees.map(a => [a.uid, a.name])),
        progress: Object.fromEntries(input.assignees.map(a => [a.uid, { status: 'todo', updatedAt: nowIso() }])),
        dueAt: input.dueAt, note: input.note.trim(), recurrence: input.recurrence,
        log: [{ by: me.uid, byName: me.name || me.email, at: nowIso(), text: `Giao việc cho ${input.assignees.map(a => a.name).join(', ')}`, kind: 'event' }],
        createdAt: nowIso(), updatedAt: nowIso(), seriesId: seriesId || ref.id,
    };
    await ref.set(clean(t));
    return ref.id;
};

export const updateTask = async (me: User, t: Task, input: TaskInput) => {
    const progress: Record<string, TaskProgress> = {};
    input.assignees.forEach(a => { progress[a.uid] = t.progress?.[a.uid] || { status: 'todo', updatedAt: nowIso() }; });
    await col().doc(t.id).update(clean({
        title: input.title.trim(), channelId: input.channelId, channelName: input.channelName,
        assigneeIds: input.assignees.map(a => a.uid), assigneeNames: Object.fromEntries(input.assignees.map(a => [a.uid, a.name])),
        progress, dueAt: input.dueAt, note: input.note.trim(), recurrence: input.recurrence, updatedAt: nowIso(),
        log: [...(t.log || []), { by: me.uid, byName: me.name || me.email, at: nowIso(), text: 'Sửa công việc', kind: 'event' }],
    }));
};

/** PIC moves their own status (todo → doing → review), optionally with a progress note. */
export const setMyProgress = async (me: User, t: Task, status: TaskStatus, note?: string) => {
    const p: TaskProgress = { status, updatedAt: nowIso(), ...(note ? { note } : {}) };
    await col().doc(t.id).update({
        [`progress.${me.uid}`]: p,
        updatedAt: nowIso(),
        log: [...(t.log || []), { by: me.uid, byName: me.name || me.email, at: nowIso(), text: `${STATUS_LABEL[status]}${note ? `: ${note}` : ''}`, kind: 'event' }],
    });
};

export const addComment = async (me: User, t: Task, text: string) => {
    await col().doc(t.id).update({ updatedAt: nowIso(), log: [...(t.log || []), { by: me.uid, byName: me.name || me.email, at: nowIso(), text, kind: 'comment' }] });
};

/** Assigner approves (done) or sends back (doing) one PIC's part. Completing the last part of a repeating task creates the next round. */
export const reviewPart = async (me: User, t: Task, uid: string, approve: boolean, comment?: string): Promise<string | null> => {
    const status: TaskStatus = approve ? 'done' : 'doing';
    const progress = { ...t.progress, [uid]: { ...(t.progress?.[uid] || {}), status, updatedAt: nowIso() } as TaskProgress };
    const name = t.assigneeNames?.[uid] || '';
    const log = [...(t.log || []), { by: me.uid, byName: me.name || me.email, at: nowIso(), text: approve ? `Duyệt xong phần của ${name}` : `Trả lại ${name}${comment ? `: ${comment}` : ''}`, kind: 'event' as const }];
    const allDone = t.assigneeIds.every(id => progress[id]?.status === 'done');
    let nextId: string | null = null;
    if (allDone && t.recurrence?.type !== 'none' && !t.nextTaskId) {
        const due = nextDue(t.dueAt, t.recurrence);
        if (due) nextId = await createTask(me, {
            title: t.title, channelId: t.channelId, channelName: t.channelName,
            assignees: t.assigneeIds.map(id => ({ uid: id, name: t.assigneeNames?.[id] || id })),
            dueAt: due, note: t.note, recurrence: t.recurrence,
        }, t.seriesId || t.id);
    }
    await col().doc(t.id).update(clean({
        progress, log, updatedAt: nowIso(),
        ...(allDone ? { completedAt: nowIso() } : {}),
        ...(nextId ? { nextTaskId: nextId } : {}),
    }));
    return nextId;
};

export const deleteTask = (t: Task) => col().doc(t.id).delete();

/** Old entries have no kind: status changes and approvals are recognised by their wording. */
export const isEvent = (l: TaskLog) => l.kind ? l.kind === 'event'
    : /^(Giao việc cho|Sửa công việc|Duyệt xong phần|Trả lại |Chưa làm|Đang làm|Chờ duyệt|Xong)(:|$|\s)/.test((l.text || '').normalize('NFC'));

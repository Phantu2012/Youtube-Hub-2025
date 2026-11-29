import JSZip from 'jszip';
import { Channel, Project } from '../types';

// Archive / backup of projects (and optionally channels) to a single .zip file.
//
// ZIP layout:
//   manifest.json        – all data (projects, their "data" sub-collection docs, channels)
//   thumbnails/<id>.png  – thumbnails extracted from the base64 data URLs (they are what makes the DB heavy)
//   DANH-SACH.txt        – human-readable list of what is inside

export const ARCHIVE_FORMAT = 'youtube-video-hub-archive';
export const ARCHIVE_VERSION = 1;

export type ArchiveKind = 'projects' | 'full';

export interface ArchivedProject {
    ownerId: string;
    doc: Record<string, any>;             // project document (thumbnailData replaced by a file reference)
    data: { id: string; doc: Record<string, any> }[]; // "data" sub-collection documents
    thumbnailFile?: string;               // path inside the zip
}

export interface ArchiveManifest {
    format: typeof ARCHIVE_FORMAT;
    version: number;
    kind: ArchiveKind;
    exportedAt: string;
    exportedBy: { uid: string; email?: string; name?: string };
    channels: Record<string, any>[];      // channel documents (full backups, or channel info for reference)
    projects: ArchivedProject[];
}

// ---------- (de)serialisation of Firestore values ----------

const isTimestamp = (v: any) => v && typeof v === 'object' && typeof v.toMillis === 'function' && 'seconds' in v;

/** Converts Firestore Timestamps to {__type:'timestamp', ms} and drops undefined, so it survives JSON. */
export const toPlain = (v: any): any => {
    if (v === null || v === undefined) return v ?? null;
    if (isTimestamp(v)) return { __type: 'timestamp', ms: v.toMillis() };
    if (v instanceof Date) return { __type: 'timestamp', ms: v.getTime() };
    if (Array.isArray(v)) return v.map(toPlain);
    if (typeof v === 'object') {
        // FieldValue sentinels (e.g. pending serverTimestamp) can't be stored; skip them
        if (v.constructor && v.constructor !== Object && !Array.isArray(v)) {
            if (typeof v.isEqual === 'function' && !('seconds' in v)) return null;
        }
        const out: Record<string, any> = {};
        Object.entries(v).forEach(([k, val]) => { if (val !== undefined) out[k] = toPlain(val); });
        return out;
    }
    return v;
};

/** Inverse of toPlain. `makeTimestamp` builds a Firestore Timestamp from milliseconds. */
export const fromPlain = (v: any, makeTimestamp: (ms: number) => any): any => {
    if (v === null || v === undefined) return v;
    if (Array.isArray(v)) return v.map(x => fromPlain(x, makeTimestamp));
    if (typeof v === 'object') {
        if (v.__type === 'timestamp' && typeof v.ms === 'number') return makeTimestamp(v.ms);
        const out: Record<string, any> = {};
        Object.entries(v).forEach(([k, val]) => { out[k] = fromPlain(val, makeTimestamp); });
        return out;
    }
    return v;
};

// ---------- thumbnails ----------

const DATA_URL = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s;
const extFor = (mime: string) => (mime.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg');

// ---------- build / read the zip ----------

const fmtDate = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '' : d.toLocaleDateString('vi-VN');
};

export const buildArchiveZip = async (manifestIn: Omit<ArchiveManifest, 'format' | 'version'>): Promise<{ blob: Blob; bytes: number; manifest: ArchiveManifest }> => {
    const zip = new JSZip();
    const projects: ArchivedProject[] = [];

    for (const p of manifestIn.projects) {
        const doc = { ...p.doc };
        let thumbnailFile: string | undefined;
        const m = typeof doc.thumbnailData === 'string' ? doc.thumbnailData.match(DATA_URL) : null;
        if (m) {
            thumbnailFile = `thumbnails/${doc.id}.${extFor(m[1])}`;
            zip.file(thumbnailFile, m[2], { base64: true });
            doc.thumbnailData = '';
            doc.__thumbnailMime = m[1];
        }
        projects.push({ ...p, doc, thumbnailFile });
    }

    const manifest: ArchiveManifest = { format: ARCHIVE_FORMAT, version: ARCHIVE_VERSION, ...manifestIn, projects };
    zip.file('manifest.json', JSON.stringify(manifest, null, 1));

    const channelName = (id: string) => manifest.channels.find(c => c.id === id)?.name || id;
    const lines = [
        `YOUTUBE VIDEO HUB – ${manifest.kind === 'full' ? 'BẢN SAO LƯU TOÀN BỘ' : 'FILE LƯU TRỮ'}`,
        `Xuất lúc: ${new Date(manifest.exportedAt).toLocaleString('vi-VN')}`,
        `Người xuất: ${manifest.exportedBy.name || ''} ${manifest.exportedBy.email ? `<${manifest.exportedBy.email}>` : ''}`,
        `Số kênh: ${manifest.channels.length}   Số video: ${projects.length}`,
        '',
        'Khôi phục: mở app → Dự án → "Lưu trữ & Khôi phục" → tab Khôi phục → chọn file .zip này.',
        '',
        'STT | Kênh | Tên dự án | Tiêu đề | Trạng thái | Ngày đăng',
        ...projects.map((p, i) => [i + 1, channelName(p.doc.channelId), p.doc.projectName || '', p.doc.videoTitle || '', p.doc.status || '', fmtDate(p.doc.publishDateTime)].join(' | ')),
    ];
    zip.file('DANH-SACH.txt', '﻿' + lines.join('\r\n'));

    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    return { blob, bytes: blob.size, manifest };
};

/** Reads an archive zip and restores thumbnails into the project docs (as data URLs). */
export const readArchiveZip = async (file: Blob | ArrayBuffer | Uint8Array): Promise<ArchiveManifest> => {
    const zip = await JSZip.loadAsync(file as any);
    const mf = zip.file('manifest.json');
    if (!mf) throw new Error('File không phải bản lưu trữ của YouTube Video Hub (thiếu manifest.json).');
    const manifest = JSON.parse(await mf.async('string')) as ArchiveManifest;
    if (manifest.format !== ARCHIVE_FORMAT) throw new Error('File không đúng định dạng lưu trữ của YouTube Video Hub.');
    if (manifest.version > ARCHIVE_VERSION) throw new Error('File được tạo bởi phiên bản app mới hơn. Hãy cập nhật app.');

    for (const p of manifest.projects) {
        if (p.thumbnailFile) {
            const f = zip.file(p.thumbnailFile);
            if (!f) throw new Error(`Thiếu ảnh thumbnail ${p.thumbnailFile} trong file lưu trữ.`);
            const b64 = await f.async('base64');
            p.doc.thumbnailData = `data:${p.doc.__thumbnailMime || 'image/png'};base64,${b64}`;
        }
        delete p.doc.__thumbnailMime;
    }
    return manifest;
};

/**
 * Checks that the zip really contains every expected project with its content and thumbnail
 * before anything is removed from the database.
 */
export const verifyArchive = async (blob: Blob, expected: ArchivedProject[]): Promise<{ ok: boolean; problems: string[] }> => {
    const problems: string[] = [];
    let manifest: ArchiveManifest;
    try {
        manifest = await readArchiveZip(blob);
    } catch (e: any) {
        return { ok: false, problems: [e?.message || String(e)] };
    }
    const byId = new Map(manifest.projects.map(p => [p.doc.id, p]));
    for (const e of expected) {
        const got = byId.get(e.doc.id);
        if (!got) { problems.push(`Thiếu video "${e.doc.projectName || e.doc.id}".`); continue; }
        for (const key of ['script', 'description', 'videoTitle', 'voiceoverScript', 'seoMetadata']) {
            if ((e.doc[key] || '') !== (got.doc[key] || '')) problems.push(`Video "${e.doc.projectName}": trường ${key} không khớp.`);
        }
        if ((e.doc.thumbnailData || '') !== (got.doc.thumbnailData || '')) problems.push(`Video "${e.doc.projectName}": thumbnail không khớp.`);
        if ((e.data?.length || 0) !== (got.data?.length || 0)) problems.push(`Video "${e.doc.projectName}": dữ liệu phụ không khớp.`);
    }
    return { ok: problems.length === 0, problems };
};

// ---------- Firestore operations (db is the compat Firestore instance) ----------

/** Collects projects (fresh, with their "data" sub-collection) into archive entries. */
export const collectProjects = async (db: any, projects: Project[], channels: Channel[], fallbackOwnerId: string): Promise<ArchivedProject[]> => {
    const out: ArchivedProject[] = [];
    for (const p of projects) {
        if (p.id.startsWith('local_')) continue; // never saved
        const ownerId = channels.find(c => c.id === p.channelId)?.ownerId || fallbackOwnerId;
        const ref = db.collection('users').doc(ownerId).collection('projects').doc(p.id);
        const snap = await ref.get();
        if (!snap.exists) continue;
        const dataSnap = await ref.collection('data').get();
        out.push({
            ownerId,
            doc: toPlain({ ...snap.data(), id: snap.id }),
            data: dataSnap.docs.map((d: any) => ({ id: d.id, doc: toPlain(d.data()) })),
        });
    }
    return out;
};

/** Permanently removes the given projects (and their "data" sub-collection). */
export const deleteArchivedProjects = async (db: any, entries: ArchivedProject[], onProgress?: (done: number, total: number) => void) => {
    let done = 0;
    for (const e of entries) {
        const ref = db.collection('users').doc(e.ownerId).collection('projects').doc(e.doc.id);
        const dataSnap = await ref.collection('data').get();
        const batch = db.batch();
        dataSnap.docs.forEach((d: any) => batch.delete(d.ref));
        batch.delete(ref);
        await batch.commit();
        onProgress?.(++done, entries.length);
    }
};

export interface RestoreOptions {
    currentUid: string;
    /** channelId -> ownerId for channels the user can see now */
    channelOwners: Record<string, string>;
    /** channels the user may create projects in */
    canCreateIn: (channelId: string) => boolean;
    /** used when the original channel no longer exists / is not allowed; '' = skip such projects */
    fallbackChannelId: string;
    /** recreate channel documents from a full backup when they no longer exist (owner = current user) */
    restoreMissingChannels: boolean;
    makeTimestamp: (ms: number) => any;
    onProgress?: (done: number, total: number) => void;
}

export interface RestoreResult { restored: number; skippedExisting: number; skippedNoChannel: number; channelsRestored: number; }

export const restoreArchive = async (db: any, manifest: ArchiveManifest, opts: RestoreOptions): Promise<RestoreResult> => {
    const res: RestoreResult = { restored: 0, skippedExisting: 0, skippedNoChannel: 0, channelsRestored: 0 };
    const owners = { ...opts.channelOwners };

    // 1) Channels from a full backup that don't exist any more -> recreate under the current user
    if (opts.restoreMissingChannels) {
        for (const ch of manifest.channels) {
            if (owners[ch.id]) continue;
            const ref = db.collection('users').doc(opts.currentUid).collection('channels').doc(ch.id);
            const snap = await ref.get();
            if (snap.exists) { owners[ch.id] = opts.currentUid; continue; }
            const data = fromPlain(ch, opts.makeTimestamp);
            await ref.set({ ...data, id: ch.id, ownerId: opts.currentUid, members: {}, memberIds: [] });
            owners[ch.id] = opts.currentUid;
            res.channelsRestored++;
        }
    }

    // 2) Projects
    let done = 0;
    for (const p of manifest.projects) {
        let channelId: string = p.doc.channelId;
        const allowed = (cid: string) => !!owners[cid] && (owners[cid] === opts.currentUid || opts.canCreateIn(cid));
        if (!allowed(channelId)) {
            if (opts.fallbackChannelId && allowed(opts.fallbackChannelId)) channelId = opts.fallbackChannelId;
            else { res.skippedNoChannel++; opts.onProgress?.(++done, manifest.projects.length); continue; }
        }
        const ownerId = owners[channelId];
        const ref = db.collection('users').doc(ownerId).collection('projects').doc(p.doc.id);
        const exists = await ref.get().then((s: any) => s.exists).catch(() => false);
        if (exists) { res.skippedExisting++; opts.onProgress?.(++done, manifest.projects.length); continue; }

        const doc = fromPlain({ ...p.doc, channelId }, opts.makeTimestamp);
        await ref.set(doc);
        for (const d of p.data || []) {
            await ref.collection('data').doc(d.id).set(fromPlain(d.doc, opts.makeTimestamp));
        }
        res.restored++;
        opts.onProgress?.(++done, manifest.projects.length);
    }
    return res;
};

// ---------- saving the file ----------

export const archiveFileName = (kind: ArchiveKind) => {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
    return `ytbhub-${kind === 'full' ? 'sao-luu-toan-bo' : 'luu-tru'}-${stamp}.zip`;
};

/** Lets the user pick where to save (Chrome/Edge: any folder or external drive); falls back to a normal download. */
export const saveBlob = async (blob: Blob, fileName: string): Promise<'picked' | 'downloaded' | 'cancelled'> => {
    const w = window as any;
    if (typeof w.showSaveFilePicker === 'function') {
        try {
            const handle = await w.showSaveFilePicker({ suggestedName: fileName, types: [{ description: 'File lưu trữ (.zip)', accept: { 'application/zip': ['.zip'] } }] });
            const writable = await handle.createWritable();
            await writable.write(blob);
            await writable.close();
            return 'picked';
        } catch (e: any) {
            if (e?.name === 'AbortError') return 'cancelled';
            // fall through to download
        }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return 'downloaded';
};

export const formatBytes = (n: number) => n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

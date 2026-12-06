// Kết nối Youtube Hub (Firestore + Storage) bằng Firebase Admin — worker không đi qua quy tắc bảo mật của trình duyệt.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import admin from 'firebase-admin';
import { CFG } from './config.mjs';
import { nowIso, slug } from './util.mjs';

let db = null, bucket = null;
export const FieldValue = admin.firestore.FieldValue;
export const WORKER_ID = slug(CFG.workerName);

// HUB_OFFLINE=1: chạy thử không cần Firebase (in tiến độ ra màn hình, file "tải lên" được chép vào WORK_DIR/offline-uploads)
export const OFFLINE = /^(1|true)$/i.test(process.env.HUB_OFFLINE || '');

export function initHub() {
  if (db || OFFLINE) return;
  if (!fs.existsSync(CFG.serviceAccount)) throw new Error(`Thiếu file khoá Firebase: ${CFG.serviceAccount}`);
  if (!CFG.ownerUid) throw new Error('Thiếu OWNER_UID trong .env');
  const sa = JSON.parse(fs.readFileSync(CFG.serviceAccount, 'utf8'));
  admin.initializeApp({ credential: admin.credential.cert(sa), storageBucket: CFG.bucket });
  db = admin.firestore();
  db.settings({ ignoreUndefinedProperties: true });
  bucket = admin.storage().bucket();
}

const user = () => db.collection('users').doc(CFG.ownerUid);
export const jobs = () => user().collection('video_jobs');
export const jobRef = (id) => jobs().doc(id);

export const ACTIVE = ['queued', 'planning', 'images', 'qc', 'rendering', 'preview', 'approved', 'uploading'];

export async function updateJob(id, patch) {
  if (OFFLINE) { if (patch.progress !== undefined || patch.status) console.log(`  · ${id} ${patch.status || ''} ${patch.progress ?? ''}%`); return; }
  await jobRef(id).set({ ...patch, updatedAt: nowIso() }, { merge: true });
}
export async function logJob(id, text, extra = {}) {
  if (OFFLINE) { console.log(`  » ${id} ${extra.status || ''}: ${text}`); return; }
  await jobRef(id).set({ ...extra, updatedAt: nowIso(), log: FieldValue.arrayUnion({ at: nowIso(), text: String(text).slice(0, 500) }) }, { merge: true });
}
export async function createJob(data) {
  const ref = jobs().doc();
  await ref.set({ ...data, status: 'queued', progress: 0, createdAt: nowIso(), updatedAt: nowIso(), log: [{ at: nowIso(), text: 'Đã nhận video, đang chờ dựng' }] });
  return ref.id;
}
export async function getJob(id) { const s = await jobRef(id).get(); return s.exists ? { id: s.id, ...s.data() } : null; }

/** Lắng nghe job cần worker xử lý (chờ dựng, đã duyệt, hoặc bị yêu cầu huỷ). */
export function listenJobs(onChange) {
  return jobs().where('status', 'in', ACTIVE).onSnapshot(
    (s) => onChange(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (e) => console.error('Lỗi lắng nghe Firestore:', e.message),
  );
}

export async function findJobByFolder(folder) {
  const s = await jobs().where('folderKey', '==', folder).limit(1).get();
  return s.empty ? null : { id: s.docs[0].id, ...s.docs[0].data() };
}

export async function getChannel(channelId) {
  if (!channelId || OFFLINE) return null;
  const s = await user().collection('channels').doc(channelId).get();
  return s.exists ? { id: s.id, ...s.data() } : null;
}
export async function updateProject(projectId, patch) {
  if (!projectId || OFFLINE) return;
  await user().collection('projects').doc(projectId).set(patch, { merge: true }).catch(() => {});
}

export async function heartbeat(state) {
  await user().collection('video_workers').doc(WORKER_ID).set({ id: WORKER_ID, name: CFG.workerName, version: CFG.version, lastSeen: nowIso(), ...state }, { merge: true });
}

/** Tải file lên Storage, trả về link tải (có token như getDownloadURL của trình duyệt). */
export async function uploadFile(local, dest, contentType) {
  if (OFFLINE) { const out = path.join(CFG.workDir, 'offline-uploads', dest); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.copyFileSync(local, out); return 'file://' + out; }
  const token = crypto.randomUUID();
  await bucket.upload(local, { destination: dest, resumable: fs.statSync(local).size > 8 * 1024 * 1024, metadata: { contentType, cacheControl: 'public,max-age=86400', metadata: { firebaseStorageDownloadTokens: token } } });
  return `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(dest)}?alt=media&token=${token}`;
}
export async function deletePrefix(prefix) {
  if (OFFLINE) return;
  try { await bucket.deleteFiles({ prefix }); } catch (e) { console.warn('Xoá Storage lỗi:', e.message); }
}
export const storagePrefix = (jobId) => `video_jobs/${CFG.ownerUid}/${jobId}/`;

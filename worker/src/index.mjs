// Xưởng Video — Worker chạy trên VPS hoặc máy cá nhân.
//   npm start            chạy liên tục (theo dõi thư mục + nhận lệnh từ Youtube Hub)
//   npm run once         xử lý các job đang chờ rồi thoát
import os from 'node:os';
import { CFG } from './config.mjs';
import { initHub, listenJobs, heartbeat, updateJob, logJob, getJob, WORKER_ID } from './hub.mjs';
import { startWatcher } from './watcher.mjs';
import { produce, publish, resetFrom } from './pipeline.mjs';
import { listChannels } from './youtube.mjs';
import { imagesEnabled } from './images.mjs';
import { log, sleep } from './util.mjs';

initHub();
const ONCE = process.argv.includes('--once');
const lanes = { render: null, upload: null };      // job đang chạy ở mỗi làn
const controllers = new Map();
let latest = [];

const isMine = (j) => !j.workerId || j.workerId === WORKER_ID;
const BUILD_STATES = ['queued', 'planning', 'images', 'qc', 'rendering', 'preview'];

async function beat() {
  await heartbeat({
    online: true, host: os.hostname(), platform: process.platform, cpus: os.cpus().length,
    busyJobId: lanes.render?.id || null, uploadingJobId: lanes.upload?.id || null,
    queue: latest.filter((j) => j.status === 'queued').length,
    youtubeChannels: listChannels(), images: imagesEnabled(), imageModel: CFG.geminiKey ? CFG.imageModel : null,
    qc: CFG.qc, model: CFG.model, directorModel: CFG.directorModel, watchDir: CFG.watchDir, fps: CFG.fps, turbo: CFG.turbo,
  }).catch((e) => log('Heartbeat lỗi:', e.message));
}

async function runLane(lane, job, fn) {
  lanes[lane] = job; const ac = new AbortController(); controllers.set(job.id, ac);
  try {
    await updateJob(job.id, { workerId: WORKER_ID, workerName: CFG.workerName });
    if (job.restartFrom) { resetFrom(job.id, job.restartFrom); await updateJob(job.id, { restartFrom: null }); }
    await fn({ ...job, workerId: WORKER_ID }, ac.signal);
  } catch (e) {
    const cur = await getJob(job.id).catch(() => null);
    if (cur?.cancelRequested || ac.signal.aborted) await logJob(job.id, 'Đã huỷ theo yêu cầu', { status: 'canceled', cancelRequested: false, message: 'Đã huỷ' });
    else {
      log(`❌ Job ${job.id}:`, e.message);
      await logJob(job.id, `Lỗi: ${e.message}`.slice(0, 480), { status: lane === 'upload' ? 'upload_failed' : 'failed', error: String(e.message).slice(0, 1500), message: 'Lỗi' });
    }
  } finally { lanes[lane] = null; controllers.delete(job.id); beat(); pump(); }
}

function pump() {
  // huỷ job đang chạy nếu Hub yêu cầu
  for (const j of latest) if (j.cancelRequested && controllers.has(j.id)) controllers.get(j.id).abort();
  if (!lanes.render) {
    // job dở dang của chính worker này (vd máy khởi động lại) được ưu tiên, rồi tới job chờ cũ nhất
    const next = latest.filter((j) => BUILD_STATES.includes(j.status) && isMine(j) && !j.cancelRequested)
      .sort((a, b) => (a.status === 'queued') - (b.status === 'queued') || String(a.createdAt).localeCompare(String(b.createdAt)))[0];
    if (next) { log(`🎬 Bắt đầu dựng: ${next.title} (${next.id})`); runLane('render', next, produce); }
  }
  if (!lanes.upload) {
    const up = latest.find((j) => (j.status === 'approved' || j.status === 'uploading') && isMine(j) && !j.cancelRequested);
    if (up) { log(`⬆️  Đăng YouTube: ${up.title} (${up.id})`); runLane('upload', up, publish); }
  }
  if (ONCE && !lanes.render && !lanes.upload && !latest.some((j) => (BUILD_STATES.includes(j.status) || j.status === 'approved') && isMine(j))) { log('Không còn việc, thoát.'); shutdown(); }
}

async function shutdown() {
  for (const c of controllers.values()) c.abort();
  await heartbeat({ online: false, busyJobId: null }).catch(() => {});
  process.exit(0);
}
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);

log(`🚀 Xưởng Video worker "${CFG.workerName}" (${WORKER_ID}) — Claude: ${CFG.model} / ${CFG.directorModel} — ảnh AI: ${imagesEnabled() ? CFG.imageModel : 'tắt'}`);
await beat(); setInterval(beat, 30000);
if (!ONCE) startWatcher();
listenJobs((list) => { latest = list; pump(); });
if (ONCE) { await sleep(5000); pump(); }

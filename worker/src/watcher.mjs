// Theo dõi thư mục: mỗi thư mục con = 1 video. Khi có giọng đọc + phụ đề (hoặc kịch bản) và file đã ngừng thay đổi 30 giây → tạo job trên Hub.
// Tuỳ chọn trong thư mục: job.json { "title": "...", "channelId": "...", "aiImages": true, "aiImageRatio": 0.2, "captions": true }
import fs from 'node:fs';
import path from 'node:path';
import chokidar from 'chokidar';
import { CFG } from './config.mjs';
import { createJob, findJobByFolder, getChannel } from './hub.mjs';
import { log, readJson } from './util.mjs';

const AUDIO = /\.(mp3|wav|m4a|ogg|flac)$/i;
const MARK = '.hub-job';
const timers = new Map();

function snapshot(dir) {
  try { return fs.readdirSync(dir).filter((f) => !f.startsWith('.')).map((f) => { const st = fs.statSync(path.join(dir, f)); return `${f}:${st.size}:${st.mtimeMs | 0}`; }).sort().join('|'); }
  catch { return ''; }
}
function ready(dir) {
  const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  if (files.includes(MARK)) return false;
  const audio = files.some((f) => AUDIO.test(f));
  const text = files.some((f) => /\.srt$/i.test(f) || (/\.txt$/i.test(f) && !/^job/i.test(f)));
  return audio && text;
}

async function submit(dir) {
  const key = path.basename(dir);
  if (fs.existsSync(path.join(dir, MARK))) return;
  const exists = await findJobByFolder(key);
  if (exists) { fs.writeFileSync(path.join(dir, MARK), exists.id); return; }
  const meta = readJson(path.join(dir, 'job.json'), {}) || {};
  const channelId = meta.channelId || CFG.defaultChannelId || '';
  const ch = channelId ? await getChannel(channelId).catch(() => null) : null;
  const id = await createJob({
    source: 'folder', folderKey: key, folderPath: dir, title: meta.title || key.replace(/[-_]+/g, ' '),
    channelId, channelName: ch?.name || '', language: meta.language || 'vi',
    aiImages: meta.aiImages !== false, ...(typeof meta.aiImageRatio === 'number' ? { aiImageRatio: meta.aiImageRatio } : {}),
    captions: meta.captions !== false, createdBy: 'worker',
  });
  fs.writeFileSync(path.join(dir, MARK), id);
  log(`📥 Video mới "${key}" → job ${id}`);
}

function check(dir) {
  if (!ready(dir)) return;
  clearTimeout(timers.get(dir));
  const snap = snapshot(dir);
  timers.set(dir, setTimeout(() => {
    if (snapshot(dir) !== snap) return check(dir);   // vẫn đang chép file
    submit(dir).catch((e) => log('Không tạo được job:', e.message));
  }, 30000));
}

export function startWatcher() {
  fs.mkdirSync(CFG.watchDir, { recursive: true });
  const w = chokidar.watch(CFG.watchDir, { depth: 1, ignoreInitial: false, awaitWriteFinish: false, ignored: (p) => path.basename(p).startsWith('.') && path.basename(p) !== path.basename(CFG.watchDir) });
  const onPath = (p) => { const rel = path.relative(CFG.watchDir, p); if (!rel || rel.startsWith('..')) return; const top = rel.split(path.sep)[0]; const dir = path.join(CFG.watchDir, top); if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) check(dir); };
  w.on('add', onPath).on('change', onPath).on('addDir', onPath);
  log(`👀 Theo dõi thư mục: ${CFG.watchDir}`);
  return w;
}

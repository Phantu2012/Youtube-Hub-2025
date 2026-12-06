// Dây chuyền 1 video: nhận đầu vào → Claude phân cảnh → ảnh AI → Claude kiểm tra khung hình → render → bản xem trước → (chờ duyệt) → đăng.
import fs from 'node:fs';
import path from 'node:path';
import { CFG, KIT } from './config.mjs';
import { run, readJson, writeJson, duration, download, scriptToLines, pool, log } from './util.mjs';
import { updateJob, logJob, uploadFile, storagePrefix, getChannel, updateProject, deletePrefix } from './hub.mjs';
import { makeBible, planShots, replanShots, normalizePlan, deRepeat, TEMPLATES } from './planner.mjs';
import { makeImage, imagesEnabled } from './images.mjs';
import { reviewSheets } from './qc.mjs';
import { uploadVideo } from './youtube.mjs';
import { usage } from './claude.mjs';

const AUDIO = /\.(mp3|wav|m4a|ogg|flac)$/i;
const env = () => (CFG.chromePath ? { CHROME_PATH: CFG.chromePath } : {});
const tool = (n) => path.join(KIT, 'tools', n);
const mark = (P, k) => path.join(P, `.done_${k}`);
const done = (P, k) => fs.existsSync(mark(P, k));
const setDone = (P, k) => fs.writeFileSync(mark(P, k), new Date().toISOString());
export const projectDir = (jobId) => path.join(CFG.workDir, 'jobs', jobId);
const STAGES = ['prep', 'plan', 'images', 'qc', 'render', 'preview'];

/** Xoá dấu hoàn thành từ 1 bước trở đi (dùng khi bấm "Làm lại từ bước…" trên Hub). */
export function resetFrom(jobId, stage) {
  const P = projectDir(jobId); const i = STAGES.indexOf(stage); if (i < 0) return;
  STAGES.slice(i).forEach((k) => { try { fs.unlinkSync(mark(P, k)); } catch {} });
  if (i <= STAGES.indexOf('plan')) { try { fs.unlinkSync(path.join(P, 'story', 'shots.json')); } catch {} }
  if (i <= STAGES.indexOf('render')) { try { fs.rmSync(path.join(P, 'out'), { recursive: true, force: true }); } catch {} }
}

// ------------------------------------------------------------------ 1. Đầu vào
async function prep(job, P, say) {
  const IN = path.join(P, 'input'); fs.mkdirSync(IN, { recursive: true });
  let scriptTxt = '';
  if (job.source === 'folder') {
    const dir = job.folderPath; if (!fs.existsSync(dir)) throw new Error(`Không thấy thư mục ${dir}`);
    const files = fs.readdirSync(dir);
    const audios = files.filter((f) => AUDIO.test(f)).sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }));
    if (!audios.length) throw new Error('Thư mục chưa có file giọng đọc (.mp3/.wav/.m4a)');
    const srts = files.filter((f) => /\.srt$/i.test(f));
    audios.forEach((a, i) => {
      const base = `phan_${String(i + 1).padStart(2, '0')}`;
      fs.copyFileSync(path.join(dir, a), path.join(IN, base + path.extname(a).toLowerCase()));
      const same = srts.find((s) => path.parse(s).name === path.parse(a).name) || (audios.length === 1 && srts.length === 1 ? srts[0] : null);
      if (same) fs.copyFileSync(path.join(dir, same), path.join(IN, base + '.srt'));
    });
    const txts = files.filter((f) => /\.txt$/i.test(f) && !/^(job|kenh)\b/i.test(f)).map((f) => path.join(dir, f)).sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);
    if (txts[0]) scriptTxt = fs.readFileSync(txts[0], 'utf8');
  } else {
    if (!job.voiceUrl) throw new Error('Job thiếu link giọng đọc');
    say('Tải giọng đọc và phụ đề từ Hub…');
    await download(job.voiceUrl, path.join(IN, 'phan_01.mp3'));
    if (job.srtUrl) await download(job.srtUrl, path.join(IN, 'phan_01.srt'));
    scriptTxt = job.script || '';
  }
  const hasSrt = fs.readdirSync(IN).some((f) => f.endsWith('.srt'));
  if (scriptTxt.trim()) fs.writeFileSync(path.join(IN, 'kich-ban.txt'), scriptToLines(scriptTxt));
  const ch = await getChannel(job.channelId).catch(() => null);
  const cfg = {
    title: job.title || 'Video', pack: 'bando', style: 'dark', resolution: '1080p', fps: CFG.fps, aspect: '16:9', bars: 'none',
    captions: job.captions !== false, captionStyle: 'cinematic', lang: job.language || 'vi',
    music: { enabled: job.music !== false, gainDb: -16 }, sfx: { enabled: true, gainDb: -6 }, loudness: -14, channel: ch?.name || '',
  };
  writeJson(path.join(P, 'config.json'), cfg);
  say('Đồng bộ giọng đọc với phụ đề…');
  if (hasSrt) await run(CFG.python, [tool('prep_srt.py'), '--project', P, ...(scriptTxt.trim() ? ['--script', path.join(IN, 'kich-ban.txt')] : [])]);
  else if (scriptTxt.trim()) {
    const a = fs.readdirSync(IN).find((f) => AUDIO.test(f));
    await run(CFG.python, [tool('prep_voice.py'), '--project', P, '--single', path.join(IN, a), '--script', path.join(IN, 'kich-ban.txt')]);
  } else throw new Error('Cần file phụ đề .srt (hoặc kịch bản .txt) đi kèm giọng đọc');
  await run(CFG.python, [tool('draft_shots.py'), '--project', P, '--force', '--min', '2.5', '--max', '4.0']);
  const lines = readJson(path.join(P, 'timeline', 'lines.json'), []);
  if (!lines.length) throw new Error('Không đọc được câu thoại nào từ phụ đề');
  setDone(P, 'prep');
}

// ------------------------------------------------------------------ 2. Claude phân cảnh
const lineAt = (lines, t) => { let cur = lines[0]; for (const l of lines) { if (l.start <= t + 0.05) cur = l; else break; } return cur; };
const fromLine = (lines, id) => lines.find((l) => l.id === id)?.start ?? null;

function trackAt(track, lines, t, key) {
  let v = null;
  for (const it of track || []) { const s = fromLine(lines, it.fromLine); if (s !== null && s <= t + 0.05) v = it[key]; }
  return v ?? (track && track[0] ? track[0][key] : null);
}

async function plan(job, P, say, pct) {
  const lines = readJson(path.join(P, 'timeline', 'lines.json'), []);
  const draft = readJson(path.join(P, 'story', 'shots.json'), {});
  const cfg = readJson(path.join(P, 'config.json'), {});
  const images = imagesEnabled() && job.aiImages !== false;
  const ratio = typeof job.aiImageRatio === 'number' ? job.aiImageRatio : CFG.aiImageRatio;

  say('Claude đọc toàn bộ kịch bản (thời kỳ, phe, địa danh, chương)…');
  let bible = readJson(path.join(P, 'story', 'bible.json'));
  if (!bible) { bible = await makeBible({ title: job.title, lines }); writeJson(path.join(P, 'story', 'bible.json'), bible); }
  pct(0.15);

  const base = (draft.shots || []).map((s) => ({ ...s, lineId: lineAt(lines, s.start)?.id || 'L001' }));
  say(`Claude phân cảnh ${base.length} shot…`);
  const planned = await planShots({ bible, shots: base, images, ratio, onProgress: (k) => pct(0.15 + 0.85 * k) });

  const imgs = []; let n = 0;
  const shots = base.map((s) => {
    const pl = planned.get(s.id) || {};
    let { code, args } = normalizePlan(pl.code, pl.args, { images, bible });
    if (TEMPLATES[code].ai) {
      if (imgs.length >= CFG.aiImageMax) ({ code, args } = normalizePlan('G1', { title: args.title || args.caption || '' }, { images: false, bible }));
      else { const id = `I${String(++n).padStart(3, '0')}`; imgs.push({ id, shot: s.id, prompt: args.imgPrompt }); args.img = id; }
    }
    const t = TEMPLATES[code];
    return {
      id: s.id, start: s.start, end: s.end, block: s.block, text: s.text, line: s.text,
      code, tpl: code, canonical: t.name, group: t.group, bg: s.bg, camera: s.camera,
      hud: { date: trackAt(bible.dateTrack, lines, s.start, 'date') || '', counter: trackAt(bible.chapters, lines, s.start, 'num') || '', region: '' },
      args: { era: bible.era, ...args },
      sfx: pl.sfx ? [{ at: 0.05, name: String(pl.sfx).replace(/\.wav$/, ''), gain: -6 }] : [],
    };
  });
  deRepeat(shots);
  const dur = draft.duration || shots.at(-1)?.end || 0;
  const music = (bible.music || []).map((m) => ({ start: fromLine(lines, m.fromLine), bed: m.bed })).filter((m) => m.start !== null).sort((a, b) => a.start - b.start)
    .map((m, i, arr) => ({ start: i === 0 ? 0 : m.start, end: arr[i + 1]?.start ?? dur, bed: m.bed }));
  writeJson(path.join(P, 'story', 'shots.json'), { title: bible.title || job.title, duration: dur, shots, music: music.length ? music : [{ start: 0, end: dur, bed: 'tension' }] });
  writeJson(path.join(P, 'story', 'images.json'), imgs);
  Object.assign(cfg, { title: bible.title || cfg.title, era: bible.era, flags: bible.flags || {}, lang: bible.language === 'en' ? 'en' : cfg.lang, thumb: { ...(bible.thumbnail || {}) } });
  writeJson(path.join(P, 'config.json'), cfg);
  setDone(P, 'plan');
  return { bible, shots: shots.length, uniqueTemplates: new Set(shots.map((s) => s.tpl)).size, aiImages: imgs.length };
}

// ------------------------------------------------------------------ 3. Ảnh AI
function dropImageShot(P, shotId, bible) {
  const story = readJson(path.join(P, 'story', 'shots.json'));
  const s = story.shots.find((x) => x.id === shotId); if (!s) return;
  const { code, args } = normalizePlan('G1', { title: s.args.title || s.args.caption || '' }, { images: false, bible });
  Object.assign(s, { code, tpl: code, canonical: TEMPLATES[code].name, group: 'MAP', args: { era: bible.era, ...args } });
  writeJson(path.join(P, 'story', 'shots.json'), story);
}
async function genImages(P, list, bible, say, pct) {
  const dir = path.join(P, 'anh'); fs.mkdirSync(dir, { recursive: true });
  let ok = 0, fail = 0, k = 0;
  await pool(list, 3, async (it) => {
    const dest = path.join(dir, `${it.id}.png`);
    const good = fs.existsSync(dest) || await makeImage(it.prompt, bible.imageStyle, dest);
    if (good) ok++; else { fail++; if (it.shot) dropImageShot(P, it.shot, bible); }
    pct(++k / Math.max(1, list.length)); if (k % 5 === 0) say(`Tạo ảnh AI ${k}/${list.length}…`);
  });
  return { ok, fail };
}
async function images(job, P, say, pct) {
  const bible = readJson(path.join(P, 'story', 'bible.json'), {});
  const list = readJson(path.join(P, 'story', 'images.json'), []);
  const cfg = readJson(path.join(P, 'config.json'), {});
  let res = { ok: 0, fail: 0 };
  if (imagesEnabled() && job.aiImages !== false) {
    if (cfg.thumb?.imgPrompt) list.push({ id: 'THUMB', prompt: cfg.thumb.imgPrompt + ' Dramatic, high contrast, room on the left for a big title.' });
    if (list.length) { say(`Tạo ${list.length} ảnh AI…`); res = await genImages(P, list, bible, say, pct); }
    if (fs.existsSync(path.join(P, 'anh', 'THUMB.png'))) { cfg.thumb.img = 'THUMB'; writeJson(path.join(P, 'config.json'), cfg); }
  }
  setDone(P, 'images');
  return res;
}

// ------------------------------------------------------------------ 4. Claude kiểm tra khung hình (trước khi render cả video)
async function renderSheets(P, ids) {
  const dir = path.join(P, 'build', 'sheets'); fs.rmSync(dir, { recursive: true, force: true });
  await run('node', [path.join(KIT, 'render.mjs'), '--project', P, '--sheet', '--scale', '0.35', ...(ids ? ['--ids', ids.join(',')] : [])], { env: env() });
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).sort().map((f) => path.join(dir, f)) : [];
}
async function qc(job, P, say, pct) {
  const story = readJson(path.join(P, 'story', 'shots.json'));
  say('Vẽ ảnh tổng hợp 1 khung / shot…');
  const sheets = await renderSheets(P);
  fs.mkdirSync(path.join(P, 'build', 'storyboard'), { recursive: true });
  sheets.slice(0, 4).forEach((s, i) => fs.copyFileSync(s, path.join(P, 'build', 'storyboard', `sb_${i + 1}.jpg`)));
  pct(0.3);
  let found = 0, fixed = 0;
  if (CFG.qc && job.qc !== false) {
    say(`Claude kiểm tra ${story.shots.length} khung hình…`);
    const issues = await reviewSheets(sheets, story.shots);
    found = issues.size; pct(0.7);
    if (issues.size) {
      say(`Sửa ${issues.size} shot bị đánh lỗi…`);
      const bible = readJson(path.join(P, 'story', 'bible.json'), {});
      const bad = story.shots.filter((s) => issues.has(s.id));
      const images = imagesEnabled() && job.aiImages !== false;
      const ratio = typeof job.aiImageRatio === 'number' ? job.aiImageRatio : CFG.aiImageRatio;
      const re = await replanShots({ bible, shots: bad.map((s) => ({ ...s, code: s.tpl })), issues, images, ratio }).catch((e) => { log('Sửa shot lỗi:', e.message); return new Map(); });
      const newImgs = [];
      for (const s of bad) {
        const pl = re.get(s.id); if (!pl) continue;
        let { code, args } = normalizePlan(pl.code, pl.args, { images, bible });
        if (TEMPLATES[code].ai) { const id = `Q${s.id.slice(1)}`; newImgs.push({ id, shot: s.id, prompt: args.imgPrompt }); args.img = id; }
        Object.assign(s, { code, tpl: code, canonical: TEMPLATES[code].name, group: TEMPLATES[code].group, args: { era: bible.era, ...args } });
        fixed++;
      }
      writeJson(path.join(P, 'story', 'shots.json'), story);
      if (newImgs.length) await genImages(P, newImgs, bible, say, () => {});
    }
  }
  setDone(P, 'qc');
  return { qcIssues: found, qcFixed: fixed };
}

// ------------------------------------------------------------------ 5. Render
async function render(job, P, say, pct, signal) {
  const args = [tool('fast_build.py'), '--project', P];
  if (CFG.turbo || job.turbo) args.push('--turbo');
  if (CFG.renderWorkers > 0) args.push('--workers', String(CFG.renderWorkers));
  let last = 0;
  await run(CFG.python, args, {
    env: env(), signal,
    onLine: (l) => {
      const m = l.match(/\[(\d+(?:\.\d+)?)%\]/); if (m) { const p = +m[1] / 100; if (p - last > 0.02) { last = p; pct(p * 0.95); say(`Render ${m[1]}%${(l.match(/Con lai ~(\d+) phut/) || [])[1] ? ` — còn ~${l.match(/Con lai ~(\d+) phut/)[1]} phút` : ''}`); } }
      else if (/LỖI NẶNG|LOI NANG/.test(l)) say(l.slice(0, 200));
    },
  });
  const out = path.join(P, 'out', 'video_1080p.mp4');
  if (!fs.existsSync(out)) throw new Error('Render xong nhưng không thấy file video');
  if (!fs.existsSync(path.join(P, 'out', 'thumbnail.png'))) await run('node', [path.join(KIT, 'render.mjs'), '--project', P, '--thumb'], { env: env() }).catch(() => {});
  setDone(P, 'render');
  return { durationSec: Math.round(duration(out)) };
}

// ------------------------------------------------------------------ 6. Bản xem trước lên Hub
async function preview(job, P, say) {
  const out = path.join(P, 'out', 'video_1080p.mp4');
  const pv = path.join(P, 'build', 'preview.mp4');
  say('Nén bản xem trước…');
  await run('ffmpeg', ['-v', 'error', '-y', '-i', out, '-vf', `scale=-2:${CFG.previewHeight}`, '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', `${CFG.previewKbps}k`, '-maxrate', `${CFG.previewKbps * 1.5}k`, '-bufsize', `${CFG.previewKbps * 3}k`, '-c:a', 'aac', '-b:a', '64k', '-ac', '1', '-movflags', '+faststart', pv]);
  say('Tải bản xem trước lên Hub…');
  const pre = storagePrefix(job.id);
  const r = { videoUrl: await uploadFile(pv, pre + 'preview.mp4', 'video/mp4'), sizeMb: +(fs.statSync(out).size / 1048576).toFixed(1) };
  const th = [path.join(P, 'out', 'thumbnail_1280.jpg'), path.join(P, 'out', 'thumbnail.png')].find((f) => fs.existsSync(f));
  if (th) r.thumbUrl = await uploadFile(th, pre + path.basename(th), th.endsWith('.png') ? 'image/png' : 'image/jpeg');
  const sbDir = path.join(P, 'build', 'storyboard');
  r.sheetUrls = [];
  if (fs.existsSync(sbDir)) for (const f of fs.readdirSync(sbDir).sort()) r.sheetUrls.push(await uploadFile(path.join(sbDir, f), pre + f, 'image/jpeg'));
  setDone(P, 'preview');
  return r;
}

// ------------------------------------------------------------------ chạy cả dây chuyền
const RANGE = { prep: [0, 3], plan: [3, 15], images: [15, 25], qc: [25, 33], render: [33, 95], preview: [95, 100] };
const STATUS = { prep: 'planning', plan: 'planning', images: 'images', qc: 'qc', render: 'rendering', preview: 'preview' };

export async function produce(job, signal) {
  const P = projectDir(job.id); fs.mkdirSync(P, { recursive: true });
  const t0 = Date.now(); const stats = { ...(job.stats || {}) };
  let stage = 'prep', lastWrite = 0;
  const say = (m) => { log(`[${job.id}] ${m}`); updateJob(job.id, { message: m }).catch(() => {}); };
  const pct = (k) => {
    const [a, b] = RANGE[stage]; const v = Math.round(a + (b - a) * Math.min(1, Math.max(0, k)));
    if (Date.now() - lastWrite > 4000) { lastWrite = Date.now(); updateJob(job.id, { progress: v }).catch(() => {}); }
  };
  const enter = async (s, msg) => { if (signal.aborted) throw new Error('Đã huỷ'); stage = s; await logJob(job.id, msg, { status: STATUS[s], stage: s, progress: RANGE[s][0], message: msg }); };

  await updateJob(job.id, { startedAt: job.startedAt || new Date().toISOString(), error: null, workerId: job.workerId });
  if (!done(P, 'prep')) { await enter('prep', 'Chuẩn bị giọng đọc + phụ đề'); await prep(job, P, say); }
  if (!done(P, 'plan')) {
    await enter('plan', 'Claude đang phân cảnh');
    Object.assign(stats, await plan(job, P, say, pct));
    const bible = readJson(path.join(P, 'story', 'bible.json'), {});
    await updateJob(job.id, { stats, seo: bible.seo || null, language: bible.language === 'en' ? 'en' : (job.language || 'vi'), bible: { era: bible.era, summary: bible.summary || '', title: bible.title || '' } });
  }
  if (!done(P, 'images')) { await enter('images', 'Tạo ảnh AI cho cảnh minh hoạ'); const r = await images(job, P, say, pct); stats.aiImagesOk = r.ok; stats.aiImagesFailed = r.fail; await updateJob(job.id, { stats }); }
  if (!done(P, 'qc')) { await enter('qc', 'Claude kiểm tra khung hình'); Object.assign(stats, await qc(job, P, say, pct)); await updateJob(job.id, { stats }); }
  if (!done(P, 'render')) { await enter('render', 'Đang render video 1080p'); Object.assign(stats, await render(job, P, say, pct, signal)); }
  let pv = job.preview || null;
  if (!done(P, 'preview') || !pv) { await enter('preview', 'Tạo bản xem trước'); pv = await preview(job, P, say); }
  stats.renderMinutes = +(((stats.renderMinutes || 0) + (Date.now() - t0) / 60000)).toFixed(1);
  stats.claudeTokensIn = usage.input; stats.claudeTokensOut = usage.output;
  await logJob(job.id, 'Xong — chờ duyệt trước khi đăng', { status: 'review', stage: 'review', progress: 100, message: 'Chờ duyệt', preview: pv, stats, finishedAt: new Date().toISOString(), localFile: path.join(P, 'out', 'video_1080p.mp4') });
  if (job.projectId) await updateProject(job.projectId, { status: 'Optimization' });
}

export async function publish(job, signal) {
  const P = projectDir(job.id); const file = path.join(P, 'out', 'video_1080p.mp4');
  const pb = job.publish || {};
  if (!fs.existsSync(file)) throw new Error('Không còn file video trên worker — bấm "Dựng lại"');
  if (!pb.youtubeChannelId) throw new Error('Chưa chọn kênh YouTube để đăng');
  await logJob(job.id, 'Đang tải video lên YouTube', { status: 'uploading', progress: 0, message: 'Đang tải lên YouTube' });
  let last = 0;
  const thumb = pb.customThumbUrl ? await download(pb.customThumbUrl, path.join(P, 'build', 'thumb_custom.jpg')).catch(() => null) : null;
  const r = await uploadVideo({
    channelId: pb.youtubeChannelId, file, thumb: thumb || [path.join(P, 'out', 'thumbnail_1280.jpg')].find((f) => fs.existsSync(f)),
    title: pb.title || job.title, description: pb.description || '', tags: pb.tags || [], privacy: pb.privacy || 'private', publishAt: pb.publishAt || null,
    categoryId: pb.categoryId || '27', language: job.language || 'vi', madeForKids: false, syntheticMedia: !!pb.syntheticMedia,
    onProgress: (k) => { if (k - last > 0.05) { last = k; updateJob(job.id, { progress: Math.round(k * 100) }).catch(() => {}); } },
  });
  await logJob(job.id, `Đã đăng: ${r.url}${r.thumbOk ? '' : ' (thumbnail chưa đặt được — kênh cần xác minh số điện thoại)'}`, {
    status: 'published', progress: 100, message: pb.publishAt ? `Đã lên lịch ${new Date(pb.publishAt).toLocaleString('vi-VN')}` : 'Đã đăng', youtube: { ...r, uploadedAt: new Date().toISOString() },
  });
  if (job.projectId) await updateProject(job.projectId, { youtubeLink: `https://www.youtube.com/watch?v=${r.videoId}`, status: pb.publishAt ? 'Scheduled' : 'Published', ...(pb.publishAt ? { publishDateTime: pb.publishAt } : {}) });
  if (CFG.deletePreviewAfterPublish) { await deletePrefix(storagePrefix(job.id)); await updateJob(job.id, { preview: { videoUrl: null } }).catch(() => {}); }
}

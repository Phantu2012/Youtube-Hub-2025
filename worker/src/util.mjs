import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const nowIso = () => new Date().toISOString();
export const log = (...a) => console.log(`[${new Date().toLocaleTimeString('vi-VN')}]`, ...a);

export const slug = (s) => (s || 'video').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd')
  .replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 60) || 'video';

export const readJson = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
export const writeJson = (p, v) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(v, null, 1)); };

/** Chạy lệnh, gọi onLine cho từng dòng log; ném lỗi kèm 30 dòng cuối nếu thất bại. */
export function run(cmd, args, { cwd, env, onLine, signal } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', ...env } });
    const tail = [];
    const feed = (buf) => String(buf).split(/\r?\n/).forEach((l) => {
      if (!l.trim()) return; tail.push(l); if (tail.length > 30) tail.shift();
      try { onLine && onLine(l); } catch {}
    });
    p.stdout.on('data', feed); p.stderr.on('data', feed);
    if (signal) signal.addEventListener('abort', () => { try { p.kill('SIGKILL'); } catch {} }, { once: true });
    p.on('error', reject);
    p.on('close', (code) => code === 0 ? resolve(tail) : reject(new Error(`${path.basename(cmd)} ${args.slice(0, 2).join(' ')} lỗi (mã ${code}):\n${tail.slice(-12).join('\n')}`)));
  });
}

export function duration(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { encoding: 'utf8' });
  return +(r.stdout || '0').trim() || 0;
}

export async function download(url, dest) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Tải ${url.slice(0, 80)} lỗi ${res.status}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
  return dest;
}

/** Tách kịch bản thành mỗi câu 1 dòng (kit cần định dạng này để khớp chữ với phụ đề). */
export function scriptToLines(txt) {
  return String(txt || '')
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^(#|\[|\(|---|===)/.test(l))
    .flatMap((l) => l.split(/(?<=[.!?…])\s+(?=[A-ZÀ-Ỹ"“0-9])/u))
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');
}

export const pool = async (items, n, fn) => {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
};

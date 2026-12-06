// Đăng video lên YouTube (Data API v3, tải lên kiểu resumable) bằng refresh token đã lưu cho từng kênh.
import fs from 'node:fs';
import path from 'node:path';
import { CFG, TOKENS_DIR } from './config.mjs';
import { readJson, writeJson } from './util.mjs';

export const SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly'];

/** Các kênh YouTube đã kết nối trên máy này: [{id, title}] */
export function listChannels() {
  if (!fs.existsSync(TOKENS_DIR)) return [];
  return fs.readdirSync(TOKENS_DIR).filter((f) => f.endsWith('.json'))
    .map((f) => readJson(path.join(TOKENS_DIR, f), null)).filter((t) => t && t.channelId)
    .map((t) => ({ id: t.channelId, title: t.title || t.channelId }));
}
export const saveToken = (t) => writeJson(path.join(TOKENS_DIR, `${t.channelId}.json`), t);

async function accessToken(channelId) {
  const file = path.join(TOKENS_DIR, `${channelId}.json`);
  const t = readJson(file, null);
  if (!t?.refresh_token) throw new Error(`Chưa kết nối kênh YouTube ${channelId} trên worker (chạy: npm run auth-youtube)`);
  if (t.access_token && t.expires_at > Date.now() + 60000) return t.access_token;
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CFG.ytClientId, client_secret: CFG.ytClientSecret, refresh_token: t.refresh_token, grant_type: 'refresh_token' }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Làm mới token YouTube lỗi: ${j.error_description || j.error || r.status} — có thể cần kết nối lại kênh`);
  t.access_token = j.access_token; t.expires_at = Date.now() + (j.expires_in || 3600) * 1000; writeJson(file, t);
  return t.access_token;
}

const clip = (s, n) => String(s || '').slice(0, n);
function tagsWithin(tags, max = 480) {
  const out = []; let len = 0;
  for (const t of (tags || []).map((x) => String(x).replace(/[<>,]/g, '').trim()).filter(Boolean)) { if (len + t.length + 3 > max) break; out.push(t); len += t.length + 3; }
  return out;
}

/**
 * @param {object} p { channelId, file, thumb, title, description, tags, privacy, publishAt, categoryId, language, madeForKids, syntheticMedia, onProgress }
 */
export async function uploadVideo(p) {
  const tok = await accessToken(p.channelId);
  const status = { privacyStatus: p.publishAt ? 'private' : (p.privacy || 'private'), selfDeclaredMadeForKids: !!p.madeForKids };
  if (p.publishAt) status.publishAt = new Date(p.publishAt).toISOString();
  if (p.syntheticMedia) status.containsSyntheticMedia = true;
  const body = {
    snippet: { title: clip(p.title, 100), description: clip(p.description, 4900), tags: tagsWithin(p.tags), categoryId: String(p.categoryId || '27'), defaultLanguage: p.language || 'vi', defaultAudioLanguage: p.language || 'vi' },
    status,
  };
  const size = fs.statSync(p.file).size;
  const start = async (b) => fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-length': String(size), 'x-upload-content-type': 'video/mp4' },
    body: JSON.stringify(b),
  });
  let r = await start(body);
  if (r.status === 400 && status.containsSyntheticMedia) { delete body.status.containsSyntheticMedia; r = await start(body); }
  if (!r.ok) throw new Error(`YouTube từ chối tạo video: ${r.status} ${(await r.text()).slice(0, 300)}`);
  const url = r.headers.get('location');

  const CHUNK = 32 * 1024 * 1024; const fd = fs.openSync(p.file, 'r'); let off = 0, video = null;
  try {
    while (off < size) {
      const len = Math.min(CHUNK, size - off); const buf = Buffer.alloc(len); fs.readSync(fd, buf, 0, len, off);
      let res = null;
      for (let attempt = 1; attempt <= 5; attempt++) {
        try {
          res = await fetch(url, { method: 'PUT', headers: { authorization: `Bearer ${tok}`, 'content-length': String(len), 'content-range': `bytes ${off}-${off + len - 1}/${size}` }, body: buf });
          if (res.status >= 500) throw new Error('server ' + res.status);
          break;
        } catch (e) { if (attempt === 5) throw e; await new Promise((x) => setTimeout(x, 3000 * attempt)); }
      }
      if (res.status === 308) {
        const rg = res.headers.get('range'); off = rg ? +rg.split('-')[1] + 1 : off + len;
      } else if (res.ok) { video = await res.json(); off = size; }
      else throw new Error(`Tải lên YouTube lỗi ${res.status}: ${(await res.text()).slice(0, 300)}`);
      p.onProgress && p.onProgress(off / size);
    }
  } finally { fs.closeSync(fd); }
  if (!video?.id) throw new Error('YouTube không trả mã video');

  let thumbOk = false;
  if (p.thumb && fs.existsSync(p.thumb)) {
    const tr = await fetch(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${video.id}&uploadType=media`, {
      method: 'POST', headers: { authorization: `Bearer ${tok}`, 'content-type': 'image/jpeg' }, body: fs.readFileSync(p.thumb),
    });
    thumbOk = tr.ok;
  }
  return { videoId: video.id, url: `https://youtu.be/${video.id}`, thumbOk };
}

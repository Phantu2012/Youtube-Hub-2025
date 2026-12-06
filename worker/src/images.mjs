// Tạo ảnh AI cho cảnh H1/H2 và nền thumbnail. Hỗ trợ Gemini (gemini-*-image) và Imagen (imagen-*). Có bộ nhớ đệm theo prompt.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CFG } from './config.mjs';
import { sleep } from './util.mjs';

const API = 'https://generativelanguage.googleapis.com/v1beta/models';
const SAFE = 'cinematic 16:9 composition, no text, no letters, no captions, no watermark, no logos';

async function callGemini(prompt) {
  const model = CFG.imageModel;
  if (/^imagen/i.test(model)) {
    const r = await fetch(`${API}/${model}:predict`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': CFG.geminiKey },
      body: JSON.stringify({ instances: [{ prompt }], parameters: { sampleCount: 1, aspectRatio: '16:9', personGeneration: 'allow_adult' } }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j?.error?.message || `Imagen lỗi ${r.status}`), { status: r.status });
    const b = j?.predictions?.[0]?.bytesBase64Encoded;
    if (!b) throw new Error('Imagen không trả ảnh (có thể bị bộ lọc an toàn chặn)');
    return Buffer.from(b, 'base64');
  }
  const r = await fetch(`${API}/${model}:generateContent`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': CFG.geminiKey },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '16:9' } } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j?.error?.message || `Gemini lỗi ${r.status}`), { status: r.status });
  const part = (j?.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData?.data);
  if (!part) throw new Error('Gemini không trả ảnh (có thể bị bộ lọc an toàn chặn)');
  return Buffer.from(part.inlineData.data, 'base64');
}

/** Tạo 1 ảnh, lưu vào dest (.png). Trả về true nếu thành công. */
export async function makeImage(prompt, style, dest) {
  const full = `${prompt.trim()} Style: ${style || 'documentary realism, film grain'}. ${SAFE}.`;
  const key = crypto.createHash('sha1').update(CFG.imageModel + '|' + full).digest('hex');
  const cacheDir = path.join(CFG.workDir, 'image-cache'); fs.mkdirSync(cacheDir, { recursive: true });
  const cached = path.join(cacheDir, key + '.png');
  if (fs.existsSync(cached)) { fs.copyFileSync(cached, dest); return true; }
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const buf = await callGemini(full);
      fs.writeFileSync(cached, buf); fs.copyFileSync(cached, dest);
      return true;
    } catch (e) {
      if (e.status === 400 || e.status === 403 || /an toàn|safety|blocked/i.test(e.message)) return false;
      await sleep(5000 * attempt);
    }
  }
  return false;
}

export const imagesEnabled = () => !!CFG.geminiKey && CFG.aiImageRatio > 0;

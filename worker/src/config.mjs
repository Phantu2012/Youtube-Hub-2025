import 'dotenv/config';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const KIT = path.join(ROOT, 'kit');
const abs = (p, d) => path.resolve(ROOT, p || d);
const num = (v, d) => (v === undefined || v === '' || Number.isNaN(+v) ? d : +v);
const bool = (v, d) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(v));

export const CFG = {
  version: '1.0.0',
  anthropicKey: process.env.ANTHROPIC_API_KEY || '',
  model: process.env.CLAUDE_MODEL || 'claude-sonnet-5-5',
  directorModel: process.env.CLAUDE_MODEL_DIRECTOR || process.env.CLAUDE_MODEL || 'claude-opus-5-5',
  geminiKey: process.env.GEMINI_API_KEY || '',
  imageModel: process.env.IMAGE_MODEL || 'gemini-2.5-flash-image',
  aiImageRatio: Math.min(0.5, Math.max(0, num(process.env.AI_IMAGE_RATIO, 0.2))),
  aiImageMax: num(process.env.AI_IMAGE_MAX, 120),
  serviceAccount: abs(process.env.FIREBASE_SERVICE_ACCOUNT, './service-account.json'),
  bucket: process.env.FIREBASE_STORAGE_BUCKET || 'video-hub-1aabc.firebasestorage.app',
  ownerUid: process.env.OWNER_UID || '',
  watchDir: abs(process.env.WATCH_DIR, './inbox'),
  workDir: abs(process.env.WORK_DIR, './work'),
  defaultChannelId: process.env.DEFAULT_CHANNEL_ID || '',
  fps: num(process.env.FPS, 24),
  turbo: bool(process.env.TURBO, false),
  renderWorkers: num(process.env.RENDER_WORKERS, 0),
  chromePath: process.env.CHROME_PATH || '',
  qc: bool(process.env.QC_ENABLED, true),
  previewHeight: num(process.env.PREVIEW_HEIGHT, 360),
  previewKbps: num(process.env.PREVIEW_VIDEO_KBPS, 450),
  deletePreviewAfterPublish: bool(process.env.DELETE_PREVIEW_AFTER_PUBLISH, true),
  ytClientId: process.env.YOUTUBE_CLIENT_ID || '',
  ytClientSecret: process.env.YOUTUBE_CLIENT_SECRET || '',
  workerName: process.env.WORKER_NAME || os.hostname(),
  python: process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
};
export const TOKENS_DIR = path.join(ROOT, 'youtube-tokens');

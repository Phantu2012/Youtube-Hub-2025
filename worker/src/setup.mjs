// Cài đặt / kiểm tra máy chạy worker.
//   npm run setup     cài bộ dựng (Node + Python + Chromium + thư viện âm thanh)
//   npm run doctor    chỉ kiểm tra
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { CFG, KIT, ROOT } from './config.mjs';

const CHECK = process.argv.includes('--check');
const sh = (cmd, args, cwd = ROOT) => spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' }).status === 0;
const has = (cmd, args = ['--version']) => spawnSync(cmd, args, { stdio: 'ignore', shell: process.platform === 'win32' }).status === 0;
let ok = true;
const line = (good, name, fix = '') => { console.log(`${good ? '✅' : '❌'} ${name}${!good && fix ? `  → ${fix}` : ''}`); if (!good) ok = false; };

line(+process.versions.node.split('.')[0] >= 20, `Node.js ${process.versions.node} (cần ≥ 20)`, 'cài Node 20 LTS');
line(has('ffmpeg', ['-version']), 'ffmpeg', process.platform === 'win32' ? 'winget install Gyan.FFmpeg' : 'sudo apt-get install -y ffmpeg');
line(has(CFG.python), `Python (${CFG.python})`, 'cài Python 3.10+');

if (!CHECK) {
  console.log('\n— Cài thư viện Python (numpy, scipy, soundfile)…');
  sh(CFG.python, ['-m', 'pip', 'install', '-q', 'numpy', 'scipy', 'soundfile', ...(process.platform === 'linux' ? ['--break-system-packages'] : [])]);
  console.log('\n— Cài gói Node của bộ dựng…');
  sh('npm', ['install', '--no-audit', '--no-fund'], KIT);
  if (!CFG.chromePath) { console.log('\n— Tải Chromium cho Playwright…'); sh('npx', ['playwright', 'install', '--with-deps', 'chromium'], KIT) || sh('npx', ['playwright', 'install', 'chromium'], KIT); }
  if (!fs.existsSync(path.join(KIT, 'audio', 'music')) || fs.readdirSync(path.join(KIT, 'audio', 'music')).length < 6) {
    console.log('\n— Tạo thư viện nhạc nền + hiệu ứng âm thanh (1–3 phút)…'); sh(CFG.python, [path.join(KIT, 'audio', 'build_audio.py')], KIT);
  }
}

console.log('\n— Kiểm tra');
line(spawnSync(CFG.python, ['-c', 'import numpy, scipy, soundfile'], { stdio: 'ignore' }).status === 0, 'Python: numpy, scipy, soundfile', 'npm run setup');
line(fs.existsSync(path.join(KIT, 'node_modules', 'playwright')), 'Bộ dựng: gói Node', 'npm run setup');
line(fs.existsSync(path.join(KIT, 'audio', 'music')) && fs.readdirSync(path.join(KIT, 'audio', 'music')).length >= 6, 'Bộ dựng: nhạc nền + SFX', 'npm run setup');
line(!!CFG.anthropicKey, 'ANTHROPIC_API_KEY', 'điền vào .env');
line(fs.existsSync(CFG.serviceAccount), `Khoá Firebase (${path.basename(CFG.serviceAccount)})`, 'tải từ Firebase Console → Service accounts');
line(!!CFG.ownerUid, 'OWNER_UID', 'copy từ Hub → Xưởng Video → Kết nối Worker');
console.log(`${CFG.geminiKey ? '✅' : '➖'} Ảnh AI ${CFG.geminiKey ? `(${CFG.imageModel})` : '(tắt — chưa có GEMINI_API_KEY)'}`);
console.log(`${CFG.ytClientId ? '✅' : '➖'} Đăng YouTube ${CFG.ytClientId ? '' : '(chưa có YOUTUBE_CLIENT_ID)'}`);
console.log(ok ? '\nSẴN SÀNG — chạy: npm start' : '\nChưa đủ — làm theo gợi ý ở trên.');

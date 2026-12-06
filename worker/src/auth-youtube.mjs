// Kết nối 1 kênh YouTube với worker (làm 1 lần cho mỗi kênh).
//   npm run auth-youtube
// Trên VPS không có trình duyệt: từ máy cá nhân mở đường hầm trước:  ssh -L 53682:127.0.0.1:53682 user@IP-VPS
// rồi mở link in ra trên trình duyệt máy cá nhân, đăng nhập đúng tài khoản Google của kênh.
import http from 'node:http';
import { CFG } from './config.mjs';
import { SCOPES, saveToken, listChannels } from './youtube.mjs';

const PORT = 53682, REDIRECT = `http://127.0.0.1:${PORT}/`;
if (!CFG.ytClientId || !CFG.ytClientSecret) { console.error('Thiếu YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET trong .env'); process.exit(1); }

const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
  client_id: CFG.ytClientId, redirect_uri: REDIRECT, response_type: 'code', scope: SCOPES.join(' '), access_type: 'offline', prompt: 'consent select_account',
});
console.log('\nMở link sau trên trình duyệt, đăng nhập tài khoản Google sở hữu kênh, chọn đúng kênh:\n\n' + url + '\n');

const server = http.createServer(async (req, res) => {
  const code = new URL(req.url, REDIRECT).searchParams.get('code');
  if (!code) { res.end('Thiếu mã'); return; }
  try {
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: CFG.ytClientId, client_secret: CFG.ytClientSecret, redirect_uri: REDIRECT, grant_type: 'authorization_code' }),
    });
    const t = await r.json(); if (!r.ok) throw new Error(t.error_description || t.error);
    const c = await (await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { authorization: `Bearer ${t.access_token}` } })).json();
    const ch = c.items?.[0]; if (!ch) throw new Error('Tài khoản này chưa có kênh YouTube');
    if (!t.refresh_token) throw new Error('Google không trả refresh token — vào myaccount.google.com/permissions gỡ quyền ứng dụng rồi làm lại');
    saveToken({ channelId: ch.id, title: ch.snippet.title, refresh_token: t.refresh_token, access_token: t.access_token, expires_at: Date.now() + t.expires_in * 1000 });
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(`<h2>Đã kết nối kênh: ${ch.snippet.title}</h2>Có thể đóng tab này.`);
    console.log(`✅ Đã kết nối kênh "${ch.snippet.title}" (${ch.id}). Các kênh hiện có:`, listChannels().map((x) => x.title).join(', '));
  } catch (e) { res.end('Lỗi: ' + e.message); console.error('❌', e.message); }
  setTimeout(() => process.exit(0), 500);
});
server.listen(PORT, '127.0.0.1');

# Xưởng Video — Worker

Worker là chương trình chạy trên **VPS** (hoặc máy cá nhân). Nó dựng video tự động, không cần Claude Desktop vì gọi thẳng **Claude API**.

```
Thư mục inbox/<video>/  ─┐
  voice.mp3 + voice.srt  │      ┌─ Claude (đạo diễn): đọc toàn kịch bản → thời kỳ, phe, địa danh + toạ độ, chương, nhạc, SEO
  (+ kich-ban.txt)       ├──►   ├─ Claude: phân cảnh từng shot 2,5–4 giây → bản đồ toạ độ thật / Countryball / số liệu / ảnh AI
Hub: "Dựng video tự động"│      ├─ Gemini: vẽ ảnh AI cho các cảnh minh hoạ
  (giọng đọc trên cloud) ┘      ├─ Claude: xem ảnh tổng hợp từng khung → sửa cảnh lỗi / lệch lời thoại
                                ├─ Render 1080p (Chromium + ffmpeg), phụ đề, nhạc nền, SFX, −14 LUFS, thumbnail
                                ├─ Bản xem trước 360p lên Hub → anh DUYỆT trên Hub
                                └─ Đăng YouTube (riêng tư / công khai / lên lịch) + gắn link vào dự án
```

Bộ dựng nằm trong `kit/`. Đây là bản sao của bộ dựng trong skill `lam-video-bando` (Dark Map + Countryball), có thêm các phần sau:

- Mẫu cảnh mới:
  - `geo_map`: bản đồ theo toạ độ thật, có ghim địa danh và mũi tên tiến quân
  - `geo_focus`: camera zoom vào đúng một địa danh
  - `ai_scene`: ảnh AI toàn khung, máy quay chuyển động chậm
  - `ai_photo`: ảnh AI in kiểu ảnh tư liệu cũ
  - `thumb`: tạo thumbnail
- Thêm hơn 30 lá cờ Countryball, gồm các nước hiện đại và nhà nước lịch sử (Nguyên, Minh, Thanh, Đại Việt, Chăm Pa…).
- Sửa lỗi phụ đề bị vẽ chữ 10px do chuỗi font sai. Phụ đề giờ hiện theo cụm chữ, chữ đang đọc tô vàng.
- Hỗ trợ biến môi trường `CHROME_PATH` cho máy không tự tải được Chromium.

---

## 1. Cấu hình VPS nên có

- Ubuntu 22.04 / 24.04 (Windows Server cũng chạy được)
- Từ 4 vCPU và 8 GB RAM. Video 30 phút render bằng CPU mất khoảng 1–2 giờ. Thêm nhân CPU thì nhanh hơn gần tương ứng.
- Từ 40 GB ổ trống. Trong lúc dựng, mỗi video 30 phút cần khoảng 3–6 GB.

## 2. Cài đặt (một lần)

```bash
# Node 20+, ffmpeg, python3, git
sudo apt-get update && sudo apt-get install -y ffmpeg python3 python3-pip git
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt-get install -y nodejs

git clone https://github.com/Phantu2012/Youtube-Hub-2025.git
cd Youtube-Hub-2025/worker
npm install
npm run setup          # cài thư viện Python, gói Node của bộ dựng, Chromium, tạo nhạc nền + SFX
cp .env.example .env   # rồi điền các khoá ở mục 3
npm run doctor         # kiểm tra lại, báo SẴN SÀNG là được
```

## 3. Các khoá cần điền trong `.env`

| Khoá | Lấy ở đâu |
|---|---|
| `ANTHROPIC_API_KEY` | console.anthropic.com → API Keys |
| `FIREBASE_SERVICE_ACCOUNT` | Firebase Console → ⚙ Project settings → **Service accounts** → *Generate new private key*. Lưu file thành `worker/service-account.json`. **Không gửi file này cho ai và không đưa lên GitHub** (`.gitignore` đã chặn sẵn). |
| `OWNER_UID` | Youtube Hub → **Xưởng Video** → ô "Kết nối Worker" có sẵn UID và nút sao chép |
| `GEMINI_API_KEY` | (tuỳ chọn, để bật ảnh AI) aistudio.google.com → Get API key |
| `YOUTUBE_CLIENT_ID/SECRET` | (để đăng tự động) xem mục 5 |

## 4. Dán lại quy tắc bảo mật Firebase

Bản cập nhật này thêm dữ liệu mới, gồm `video_jobs` và `video_workers` trong Firestore, cùng `video_jobs/` trong Storage.

1. Mở Hub → **Quản trị** → sao chép **Quy tắc Firestore**.
2. Dán vào Firebase Console → Firestore → Rules → **Publish**.
3. Làm tương tự với **Quy tắc Storage**: Hub → Dự án → Tạo giọng đọc → nút "Quy tắc Storage".

## 5. Kết nối kênh YouTube để đăng tự động

1. Vào Google Cloud Console, chọn đúng project của Firebase (`video-hub-1aabc`). Mở **APIs & Services** → **Enable APIs** → bật **YouTube Data API v3**.
2. Vào **OAuth consent screen** → chọn External, điền tên ứng dụng → bấm **Publish app** để chuyển sang *In production*.
   - Nếu để ở chế độ *Testing*, Google sẽ huỷ quyền sau 7 ngày.
   - Lúc đăng nhập sẽ có cảnh báo "ứng dụng chưa xác minh". Bấm *Advanced → Go to …* là được, vì chỉ anh dùng.
3. Vào **Credentials** → *Create credentials* → **OAuth client ID** → loại **Desktop app**. Chép Client ID và Secret vào `.env`.
4. Kết nối từng kênh:
   ```bash
   # VPS không có trình duyệt: trên MÁY CÁ NHÂN mở đường hầm trước
   ssh -L 53682:127.0.0.1:53682 user@IP-VPS
   # rồi trên VPS:
   npm run auth-youtube
   ```
   Mở link được in ra trên trình duyệt máy cá nhân, đăng nhập Google, rồi chọn đúng kênh. Mỗi kênh làm một lần.

   Theo tài liệu hiện tại của Google, việc tải video dùng một hạn mức riêng, mặc định 100 video/ngày cho mỗi project Google Cloud. Như vậy là thoải mái.

   **Lưu ý:** trước đây Google khoá ở chế độ *Riêng tư* các video tải lên từ project chưa qua kiểm duyệt (audit). Nếu video đăng lên bị khoá riêng tư và không đổi được, anh điền form *YouTube API Services – Audit and Quota Extension*. Trong lúc chờ duyệt form, anh vào YouTube Studio công khai hoặc lên lịch bằng tay.

## 6. Chạy nền 24/7

```bash
sudo npm i -g pm2
pm2 start npm --name xuong-video -- start
pm2 save && pm2 startup      # tự chạy lại khi VPS khởi động
pm2 logs xuong-video         # xem nhật ký
```

Trên Hub, mục **Xưởng Video** sẽ hiện thẻ **VPS — Sẵn sàng**.

## 7. Đưa video vào xưởng

**Cách A — thả thư mục.** Mỗi video là một thư mục con trong `inbox/`:

```
inbox/
  dien-bien-phu/
    voice.mp3          ← giọng đọc (có thể nhiều phần: phan_1.mp3 + phan_1.srt, phan_2.mp3 + phan_2.srt…)
    voice.srt          ← phụ đề cùng tên
    kich-ban.txt       ← (tuỳ chọn, nên có) kịch bản gốc để khớp chữ chính xác hơn
    job.json           ← (tuỳ chọn) {"title": "...", "channelId": "<ID kênh trong Hub>", "aiImageRatio": 0.25}
```

Worker tự nhận thư mục sau khoảng 30 giây, khi các file đã ngừng thay đổi. Sau đó nó ghi file `.hub-job` vào thư mục để không làm lại lần hai.

Để đồng bộ thư mục từ máy cá nhân lên VPS, có thể dùng **Syncthing** (tự động 2 chiều), **WinSCP** (kéo thả), hoặc `rclone`/`scp`.

**Cách B — từ Hub.** Mở dự án → *Tạo giọng đọc* → lưu lên cloud → bấm **Dựng video tự động**. Cũng có thể vào Xưởng Video → **Dựng từ dự án**.

## 8. Duyệt và đăng

Hub → Xưởng Video → tab **Chờ duyệt** → mở video. Ở đây anh xem được:

- bản xem trước 360p
- thumbnail
- bảng phân cảnh
- số cảnh Claude đã sửa

Sau đó chọn kênh YouTube, sửa tiêu đề, mô tả và thẻ (đã gợi ý sẵn từ Claude hoặc từ dự án), chọn Riêng tư / Công khai / Lên lịch, rồi bấm **Duyệt & đăng**.

- Chưa ưng: bấm **Từ chối**, hoặc chọn "Dựng lại từ bước…" (phân cảnh lại / tạo lại ảnh / chỉ render lại).
- Nếu bật `DELETE_PREVIEW_AFTER_PUBLISH`, bản xem trước trên Firebase Storage sẽ bị xoá sau khi đăng để đỡ tốn dung lượng.

## 9. Chạy thử không cần Firebase

```bash
HUB_OFFLINE=1 npm run once
```

Ở chế độ này worker in tiến độ ra màn hình. Các file đáng lẽ tải lên Hub sẽ được chép vào `work/offline-uploads/`.

## 10. Sự cố thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| Hub báo "Mất kết nối" | `pm2 status`, `pm2 logs xuong-video` |
| `Chua co Chromium` | `cd kit && npx playwright install --with-deps chromium`, hoặc đặt `CHROME_PATH=/usr/bin/google-chrome` |
| Render quá chậm | Đặt `TURBO=true` (nhanh gấp khoảng 2 lần), hoặc thuê VPS nhiều nhân hơn |
| Ảnh AI lỗi nhiều | Kiểm tra `GEMINI_API_KEY`/hạn mức. Cảnh lỗi tự chuyển sang bản đồ, video vẫn ra |
| Đăng lỗi "Làm mới token" | Chạy lại `npm run auth-youtube` cho kênh đó |
| Thumbnail không lên | Kênh phải xác minh số điện thoại mới được đặt thumbnail tuỳ chỉnh |

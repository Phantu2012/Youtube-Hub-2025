// Channel journey checklist: account warm-up → channel creation → customisation → each upload → growth milestones.

export interface ChecklistItem { id: string; text: string; tip?: string }
export interface ChecklistPhase { id: string; title: string; when: string; repeat?: boolean; items: ChecklistItem[] }
export type ChecklistState = Record<string, string>; // itemId -> date done (YYYY-MM-DD)

export const CHECKLIST: ChecklistPhase[] = [
    {
        id: 'warmup', title: '1. Chuẩn bị & nuôi tài khoản Gmail', when: '7–14 ngày trước khi lập kênh', items: [
            { id: 'w1', text: 'Tạo Gmail mới trên một profile trình duyệt và proxy/IP riêng cho kênh này', tip: 'Ghi profile/proxy vào ô "Proxy / profile trình duyệt" bên dưới.' },
            { id: 'w2', text: 'Điền thông tin thật, nhất quán: tên, ngày sinh (đủ 18 tuổi), giới tính, quốc gia trùng với IP' },
            { id: 'w3', text: 'Thêm số điện thoại và email khôi phục, bật xác minh 2 bước' },
            { id: 'w4', text: 'Dùng Gmail như người thật mỗi ngày: gửi/nhận vài email, mở Google Drive, Maps, tìm kiếm Google' },
            { id: 'w5', text: 'Xem YouTube 30–60 phút/ngày đúng ngách sẽ làm, xem hết video, không tua liên tục' },
            { id: 'w6', text: 'Thích, đăng ký, bình luận tự nhiên ở vài kênh cùng ngách; tạo 1–2 danh sách phát', tip: 'Không dùng tool tăng tương tác, không sub chéo: dễ bị đánh dấu spam.' },
            { id: 'w7', text: 'Không đăng nhập nhiều tài khoản cùng một trình duyệt/IP; không đổi IP liên tục' },
        ],
    },
    {
        id: 'create', title: '2. Tạo kênh', when: 'sau khi nuôi đủ ngày', items: [
            { id: 'c1', text: 'Tạo kênh (nên dùng Tài khoản thương hiệu để sau này thêm người quản lý)' },
            { id: 'c2', text: 'Đặt tên kênh và @handle theo Hồ sơ kênh; kiểm tra handle còn trống' },
            { id: 'c3', text: 'Xác minh số điện thoại trong YouTube Studio', tip: 'Mở video dài hơn 15 phút, thumbnail tùy chỉnh, livestream.' },
            { id: 'c4', text: 'Kiểm tra mục "Tính năng" trong Studio: tính năng trung cấp/nâng cao đã bật' },
            { id: 'c5', text: 'Ghi ngày lập kênh và mail kênh vào phần Thông tin kênh' },
        ],
    },
    {
        id: 'brand', title: '3. Tùy chỉnh kênh', when: 'trước video đầu tiên', items: [
            { id: 'b1', text: 'Ảnh đại diện 800×800 (prompt trong Hồ sơ kênh)' },
            { id: 'b2', text: 'Ảnh bìa 2560×1440, chữ nằm trong vùng an toàn 1546×423' },
            { id: 'b3', text: 'Dán mô tả kênh (kèm hashtag) và từ khóa kênh từ Hồ sơ kênh' },
            { id: 'b4', text: 'Thêm email liên hệ công việc, liên kết mạng xã hội' },
            { id: 'b5', text: 'Hình mờ (watermark) nút đăng ký' },
            { id: 'b6', text: 'Tạo danh sách phát theo từng chuyên mục trong định vị kênh' },
            { id: 'b7', text: 'Cài đặt mặc định tải lên: tags video, danh mục, ngôn ngữ, mô tả mẫu' },
            { id: 'b8', text: 'Đặt quốc gia kênh và chọn "Không dành cho trẻ em" mặc định' },
            { id: 'b9', text: 'Bố cục trang chủ: video nổi bật / trailer kênh khi đã có video' },
        ],
    },
    {
        id: 'pre', title: '4. Trước khi đăng (mỗi video)', when: 'lặp lại cho từng video', repeat: true, items: [
            { id: 'p1', text: 'Kịch bản đã rà soát: dữ kiện đúng, không nội dung nhạy cảm, nguyên bản' },
            { id: 'p2', text: 'Nhạc, hình ảnh, video có bản quyền hoặc được phép dùng' },
            { id: 'p3', text: 'Thumbnail 1280×720, chữ rõ khi xem nhỏ trên điện thoại' },
            { id: 'p4', text: 'Tiêu đề, mô tả có mốc thời gian, tags, hashtag' },
            { id: 'p5', text: 'Phụ đề (tải file phụ đề từ kịch bản nếu có)' },
            { id: 'p6', text: 'Màn hình kết thúc và thẻ gợi ý video khác; thêm vào danh sách phát' },
            { id: 'p7', text: 'Khai báo "nội dung chỉnh sửa/tổng hợp" nếu có hình ảnh hay giọng nói AI giống thật', tip: 'Yêu cầu của YouTube với nội dung AI trông như thật.' },
            { id: 'p8', text: 'Lên lịch đăng vào giờ khán giả online nhiều (xem tab Số liệu)' },
        ],
    },
    {
        id: 'warm', title: '5. Tương tác trước khi đăng', when: '30–60 phút trước giờ đăng', repeat: true, items: [
            { id: 'h1', text: 'Xem và tương tác tự nhiên 2–3 video mới của kênh cùng ngách' },
            { id: 'h2', text: 'Đăng bài Cộng đồng hoặc Shorts nhá hàng video sắp ra' },
            { id: 'h3', text: 'Chuẩn bị sẵn bình luận ghim (câu hỏi gợi thảo luận)' },
        ],
    },
    {
        id: 'post', title: '6. Sau khi đăng', when: '0–48 giờ sau khi đăng', repeat: true, items: [
            { id: 'a1', text: 'Ghim bình luận ngay khi video lên' },
            { id: 'a2', text: 'Trả lời bình luận trong 1–2 giờ đầu' },
            { id: 'a3', text: 'Chia sẻ tới nhóm/trang phù hợp, không spam' },
            { id: 'a4', text: 'Sau 24 giờ: xem CTR, thời gian xem trung bình, tỉ lệ giữ chân' },
            { id: 'a5', text: 'Sau 48 giờ: CTR thấp thì đổi thumbnail/tiêu đề; ghi lại bài học cho video sau' },
            { id: 'a6', text: 'Bấm "Cập nhật" ở Dashboard kênh để lưu số liệu' },
        ],
    },
    {
        id: 'grow', title: '7. Mốc phát triển & kiếm tiền', when: 'theo dõi hằng tuần', items: [
            { id: 'g1', text: 'Đăng đủ 10 video đầu theo lịch cố định' },
            { id: 'g2', text: 'Đạt 1.000 người đăng ký' },
            { id: 'g3', text: 'Đạt 4.000 giờ xem (12 tháng) hoặc 10 triệu lượt xem Shorts (90 ngày)' },
            { id: 'g4', text: 'Đăng ký Chương trình Đối tác YouTube (YPP)' },
            { id: 'g5', text: 'Liên kết AdSense, ghi mail AdSense vào Thông tin kênh' },
            { id: 'g6', text: 'Được duyệt bật kiếm tiền (ghi ngày)' },
            { id: 'g7', text: 'Kiểm tra cảnh báo/gậy bản quyền và nguyên tắc cộng đồng mỗi tuần' },
        ],
    },
];

export const checklistProgress = (s: ChecklistState) => {
    const total = CHECKLIST.reduce((a, p) => a + p.items.length, 0);
    const done = CHECKLIST.reduce((a, p) => a + p.items.filter(i => s[i.id]).length, 0);
    return { done, total, pct: total ? Math.round((done / total) * 100) : 0 };
};

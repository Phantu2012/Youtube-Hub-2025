import { AIProvider, ApiKeys } from '../types';
import { blobToBase64, callAI, parseJsonLoose, ThumbImage } from './aiClient';
import { TextPosition, ThumbTextStyle } from './thumbnailMaker';
import { Lang } from './langDetect';

// Learns the exact thumbnail style of a competitor by LOOKING at the thumbnails of its breakout videos.

export interface ThumbStyle {
    analysedAt: string;
    sources: { id: string; title: string; views: number; ratio: number }[];
    summary: string;              // Vietnamese, for the owner to read
    artStyle: string;
    composition: string;
    subject: string;
    lighting: string;
    palette: string[];            // hex colours
    background: string;
    graphics: string;             // arrows, circles, maps, frames, icons...
    mood: string;
    text: {
        lines: number;
        wordsPerLine: string;
        caps: boolean;
        placement: string;
        look: string;             // font family look, weight, stroke, shadow, highlight box
        highlight: string;        // how the key word is emphasised
    };
    whyItWorks: string[];
    rules: string[];              // MUST rules
    avoid: string[];
    promptTemplate: string;       // English, detailed, uses {{SUBJECT}} and {{SCENE}}
    negativePrompt: string;
    textStyle: Partial<ThumbTextStyle>;  // app text renderer settings matching the competitor
}

type AI = { apiKeys: ApiKeys; provider: AIProvider; model: string };
type Vid = { id: string; title: string; views: number; ratio: number; thumbnailUrl?: string };

const str = (v: any) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v));
const arr = (v: any) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const hex = (v: any, d: string) => (/^#[0-9a-f]{6}$/i.test(str(v)) ? str(v).toUpperCase() : d);

export const thumbUrl = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

/** Biggest available thumbnail (maxres → sd → hq), as base64. */
const fetchBig = async (v: Vid): Promise<{ mime: string; base64: string } | null> => {
    for (const url of [`https://i.ytimg.com/vi/${v.id}/maxresdefault.jpg`, `https://i.ytimg.com/vi/${v.id}/sddefault.jpg`, thumbUrl(v.id), v.thumbnailUrl].filter(Boolean) as string[]) {
        try {
            const res = await fetch(url, { mode: 'cors' });
            if (!res.ok) continue;
            const blob = await res.blob();
            if (blob.size < 3000) continue;   // YouTube's grey "no image" placeholder
            return { mime: blob.type || 'image/jpeg', base64: await blobToBase64(blob) };
        } catch { /* try next size */ }
    }
    return null;
};

/** Breakouts first (highest ratio), then the picked videos; up to `max` distinct videos. */
export const pickThumbSources = (picked: Vid[], candidates: (Vid & { breakout?: boolean })[], max = 6): Vid[] => {
    const out: Vid[] = [];
    const add = (v: Vid) => { if (!out.some(o => o.id === v.id) && out.length < max) out.push(v); };
    picked.forEach(add);
    [...candidates].filter(v => v.breakout).sort((a, b) => b.ratio - a.ratio).forEach(add);
    return out;
};

const POSITIONS: TextPosition[] = ['left', 'right', 'center', 'bottom'];

export const analyseThumbStyle = async (channelTitle: string, videos: Vid[], lang: Lang, ai: AI): Promise<ThumbStyle> => {
    const apiKey = (ai.apiKeys as any)[ai.provider];
    if (!apiKey) throw new Error(`Chưa có API key cho ${ai.provider}. Vào Cài đặt để nhập.`);
    const imgs: ThumbImage[] = [];
    const used: Vid[] = [];
    for (const v of videos) {
        const t = await fetchBig(v);
        if (t) { imgs.push({ videoId: v.id, label: `"${v.title}" — ${v.views.toLocaleString('en-US')} views, gấp ${v.ratio.toFixed(1)} lần thường lệ`, ...t }); used.push(v); }
    }
    if (imgs.length < 2) throw new Error('Không tải được ảnh thumbnail của đối thủ (cần ít nhất 2 ảnh).');
    const langName = lang === 'vi' ? 'tiếng Việt' : 'tiếng Anh';
    const prompt = `Bạn là giám đốc nghệ thuật thumbnail YouTube hàng đầu. Đây là ${imgs.length} thumbnail của các video BÙNG NỔ nhất của kênh "${channelTitle}". Hãy NHÌN KỸ TỪNG ẢNH và giải mã chính xác phong cách chung để kênh mới tái tạo ĐÚNG phong cách này (không sao chép nhân vật, logo hay chữ của họ).

Phân tích cụ thể, đo đếm được, không nói chung chung:
- artStyle: loại hình ảnh (ảnh chụp thật, tranh sơn dầu, tranh minh hoạ, 3D render, ảnh tư liệu phục chế, bản đồ…), mức độ chân thực, chất liệu, độ hạt, hậu kỳ màu.
- composition: bố cục chính xác (chủ thể chiếm bao nhiêu % khung, ở trái/phải/giữa, cỡ cảnh, góc máy, độ sâu, vùng trống dành cho chữ ở đâu, chiếm bao nhiêu %).
- subject: chủ thể thường gặp (người/đồ vật/bản đồ), biểu cảm, trang phục, ánh mắt, số lượng chủ thể.
- lighting: hướng sáng, độ tương phản, rim light, khói, lửa, bầu trời…
- palette: 4-6 mã màu HEX chủ đạo ĐO TỪ ẢNH.
- background: nền gì, làm mờ hay chi tiết.
- graphics: các yếu tố đồ hoạ (mũi tên, vòng tròn đỏ, khung, viền, bản đồ chồng, icon, dấu X, hiệu ứng tách nền, vignette…).
- mood: cảm xúc chủ đạo.
- text: số dòng chữ, số từ mỗi dòng, viết hoa hay không, vị trí đặt chữ, kiểu chữ (đậm, nén, có chân/không chân), màu chữ, viền, bóng, hộp nền, cách làm nổi từ khoá.
- whyItWorks: 3-5 lý do khiến các thumbnail này được bấm nhiều.
- rules: 6-10 quy tắc BẮT BUỘC để tái tạo đúng phong cách.
- avoid: những điều phong cách này không bao giờ làm.
- promptTemplate: một prompt TIẾNG ANH cực chi tiết (180-280 từ) để AI tạo ẢNH NỀN 16:9 đúng phong cách này cho một video bất kỳ, dùng đúng hai biến {{SUBJECT}} (chủ thể chính) và {{SCENE}} (bối cảnh). Mô tả đầy đủ: thể loại ảnh, ống kính và cỡ cảnh, vị trí chủ thể, biểu cảm, ánh sáng, bảng màu kèm mã HEX, nền, chất liệu, đồ hoạ (nếu có), hậu kỳ, vùng trống cho chữ ở phía nào. Ảnh KHÔNG được có chữ, logo, watermark. Prompt phải dùng được ngay, không cần sửa.
- negativePrompt: tiếng Anh, những gì cần loại bỏ.
- textStyle: cài đặt để ứng dụng tự vẽ chữ giống đối thủ: {"position":"left|right|center|bottom","color1":"#HEX dòng 1","color2":"#HEX dòng 2","stroke":"#HEX viền","sizePct": 11-20 (cỡ chữ dòng 1 theo % chiều cao ảnh),"font":"Anton" nếu chữ nén cao kiểu poster, ngược lại "Be Vietnam Pro","shade": true nếu có lớp tối phía sau chữ}.
- summary: tóm tắt phong cách bằng tiếng Việt 3-5 câu cho chủ kênh đọc.
Các trường mô tả (trừ promptTemplate, negativePrompt) viết bằng tiếng Việt. Chữ trên thumbnail của kênh mới sẽ là ${langName}.
Chỉ trả về JSON: {"summary":"","artStyle":"","composition":"","subject":"","lighting":"","palette":[""],"background":"","graphics":"","mood":"","text":{"lines":2,"wordsPerLine":"","caps":true,"placement":"","look":"","highlight":""},"whyItWorks":[""],"rules":[""],"avoid":[""],"promptTemplate":"","negativePrompt":"","textStyle":{}}`;
    const j = parseJsonLoose(await callAI(ai.provider, ai.model, apiKey, prompt, imgs, { maxTokens: 8000, imageDetail: 'high' }));
    const ts = j.textStyle || {};
    const tpl = str(j.promptTemplate);
    if (tpl.split(/\s+/).length < 60) throw new Error('AI trả về mẫu prompt thumbnail quá ngắn, hãy thử lại (nên dùng model mạnh hơn).');
    return {
        analysedAt: new Date().toISOString(),
        sources: used.map(v => ({ id: v.id, title: v.title, views: v.views, ratio: v.ratio })),
        summary: str(j.summary), artStyle: str(j.artStyle), composition: str(j.composition), subject: str(j.subject),
        lighting: str(j.lighting), palette: arr(j.palette).filter(c => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 6),
        background: str(j.background), graphics: str(j.graphics), mood: str(j.mood),
        text: {
            lines: Math.min(3, Math.max(1, Number(j.text?.lines) || 2)), wordsPerLine: str(j.text?.wordsPerLine), caps: j.text?.caps !== false,
            placement: str(j.text?.placement), look: str(j.text?.look), highlight: str(j.text?.highlight),
        },
        whyItWorks: arr(j.whyItWorks), rules: arr(j.rules), avoid: arr(j.avoid),
        promptTemplate: tpl, negativePrompt: str(j.negativePrompt),
        textStyle: {
            position: POSITIONS.includes(ts.position) ? ts.position : 'left',
            color1: hex(ts.color1, '#FFE600'), color2: hex(ts.color2, '#FFFFFF'), stroke: hex(ts.stroke, '#000000'),
            sizePct: Math.min(20, Math.max(10, Number(ts.sizePct) || 15)),
            font: ts.font === 'Anton' ? 'Anton' : 'Be Vietnam Pro',
            shade: ts.shade !== false,
        },
    };
};

/** Style block given to the packaging step so each video's prompt follows the competitor exactly. */
export const thumbStyleBrief = (t: ThumbStyle) => [
    `PHONG CÁCH THUMBNAIL ĐÃ HỌC TỪ ${t.sources.length} THUMBNAIL BÙNG NỔ CỦA ĐỐI THỦ:`,
    `Thể loại ảnh: ${t.artStyle}`, `Bố cục: ${t.composition}`, `Chủ thể: ${t.subject}`, `Ánh sáng: ${t.lighting}`,
    `Bảng màu: ${t.palette.join(', ')}`, `Nền: ${t.background}`, `Đồ hoạ: ${t.graphics}`, `Cảm xúc: ${t.mood}`,
    `Chữ: ${t.text.lines} dòng, ${t.text.wordsPerLine} từ/dòng, ${t.text.caps ? 'VIẾT HOA' : 'thường'}, ${t.text.placement}; ${t.text.look}; làm nổi: ${t.text.highlight}`,
    `Quy tắc bắt buộc: ${t.rules.join(' | ')}`, `Không làm: ${t.avoid.join(' | ')}`,
    `MẪU PROMPT ẢNH NỀN (giữ nguyên mọi chi tiết phong cách, chỉ thay {{SUBJECT}} và {{SCENE}}):\n${t.promptTemplate}`,
    `Negative: ${t.negativePrompt}`,
].join('\n');

/** Full prompt incl. headline, for image tools that can render text (Nano Banana, GPT image...). */
export const thumbFullPrompt = (bgPrompt: string, t: ThumbStyle | undefined, line1: string, line2: string) => {
    if (!t) return `${bgPrompt}\n\nTHUMBNAIL TEXT: ${line1} / ${line2}`;
    const ts = t.textStyle;
    return `${bgPrompt}

Add the headline text exactly as written, in ${t.text.lines >= 2 ? 'two lines' : 'one line'}${t.text.caps ? ', ALL CAPS' : ''}, placed ${t.text.placement || ts.position}:
Line 1: "${line1}" in ${ts.color1}
Line 2: "${line2}" in ${ts.color2}
Typography: ${t.text.look}. Outline ${ts.stroke}. Emphasis: ${t.text.highlight}. Spell every letter and diacritic exactly; no other text, no logo, no watermark.
Negative prompt: ${t.negativePrompt}`;
};

import { GoogleGenAI } from '@google/genai';
import { AIProvider, ApiKeys } from '../types';
import { NicheChannel } from './nicheService';
import { StyleFormula, formulaToText } from './styleFormulaService';
import { apiGet } from './channelAnalyticsService';
import { GEMINI_IMAGE_MODELS } from './modelCatalog';
import { classifyGeminiError, markSick, maskKey, rotatedKeys } from './geminiKeys';
import { ThumbImage, blobToBase64, callAI, parseJsonLoose } from './aiClient';
import { avatarText, composeAvatarPrompt, composeBannerPrompt } from './brandImages';

// "Bộ khởi tạo kênh": a full launch kit for a NEW channel inspired by (not copying) a chosen channel.

export type KitMarket = 'vi-mixed' | 'en';
export type HandleStatus = 'free' | 'taken' | 'unknown' | 'invalid';

export interface KitName { name: string; handle: string; why: string; handleStatus?: HandleStatus }
export interface KitImagePrompt { concept: string; promptMidjourney: string; promptGeneral: string; text?: string }

export interface ChannelKit {
    id: string;
    createdAt: string;
    sourceChannelId: string;
    sourceChannelTitle: string;
    market: KitMarket;
    direction?: string;
    names: KitName[];
    avatar: KitImagePrompt;
    banner: KitImagePrompt & { bannerText: string; tagline: string };
    brand: { colors: { name: string; hex: string }[]; fonts: string[] };
    description: string;
    hashtags: string[];
    channelKeywords: string[];
    videoTags: string[];
    positioning: { audience: string; pillars: string[]; differentiation: string; uploadSchedule: string; firstVideos: string[] };
    warnings: string[];
    createdChannelId?: string;
    chosenIndex?: number;          // name the kit content was written for
    hubNameIndex?: number;         // name used for the channel created in the Hub
    custom?: boolean[];            // names typed by the user
    provider?: string;
    model?: string;
}

// ---- YouTube limits ----
export const AVATAR_SIZE = { w: 800, h: 800 };
export const BANNER_SIZE = { w: 2560, h: 1440 };
export const BANNER_SAFE = { w: 1546, h: 423 };
export const DESCRIPTION_MAX = 1000;
export const TAGS_MAX = 500;
export const HASHTAGS_MAX = 5;

/** Length as YouTube counts it: commas between tags, quotes around tags that contain spaces. */
export const tagsLength = (tags: string[]) => tags.reduce((s, t) => s + t.length + (/\s/.test(t) ? 2 : 0), 0) + Math.max(0, tags.length - 1);

export const fitTags = (tags: string[], max = TAGS_MAX): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const raw of tags) {
        const t = String(raw).replace(/[<>,#]/g, ' ').replace(/\s+/g, ' ').trim();
        const k = t.toLowerCase();
        if (!t || t.length > 100 || seen.has(k)) continue;
        if (tagsLength([...out, t]) > max) continue;
        out.push(t); seen.add(k);
    }
    return out;
};

const stripDiacritics = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');

export const normalizeHashtag = (h: string): string => {
    const words = stripDiacritics(String(h)).replace(/^#+/, '').replace(/[^a-zA-Z0-9\s_]/g, ' ').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return '';
    const joined = words.length === 1 ? words[0] : words.map(w => w[0].toUpperCase() + w.slice(1)).join('');
    return '#' + joined.slice(0, 40);
};

export const normalizeHandle = (h: string): string =>
    stripDiacritics(String(h)).replace(/^@+/, '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 30);

export const isValidHandle = (h: string) => /^[a-z0-9][a-z0-9._-]{2,29}$/.test(h);

/** Cuts the description at a sentence/line boundary under the limit. */
export const fitDescription = (d: string, max = DESCRIPTION_MAX): string => {
    const t = String(d || '').replace(/\r/g, '').trim();
    if (t.length <= max) return t;
    const cut = t.slice(0, max);
    const at = Math.max(cut.lastIndexOf('\n'), cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    return (at > max * 0.6 ? cut.slice(0, at + 1) : cut).trim();
};

/** Description + hashtag line, as it should be pasted into YouTube Studio. */
export const fullDescription = (k: ChannelKit) => {
    const tags = k.hashtags.join(' ');
    const body = fitDescription(k.description, DESCRIPTION_MAX - (tags ? tags.length + 2 : 0));
    return tags ? `${body}\n\n${tags}` : body;
};

const arr = (x: any): string[] => Array.isArray(x) ? x.map(v => String(v ?? '').trim()).filter(Boolean) : [];
const str = (x: any) => String(x ?? '').trim();

const fetchImage = async (url: string) => {
    try {
        const r = await fetch(url, { mode: 'cors' });
        if (!r.ok) return null;
        const b = await r.blob();
        return { mime: b.type || 'image/jpeg', base64: await blobToBase64(b) };
    } catch { return null; }
};

export const generateChannelKit = async (
    c: NicheChannel,
    opts: { market: KitMarket; direction?: string; formula?: StyleFormula | null; myChannelNames?: string[] },
    ai: { apiKeys: ApiKeys; provider: AIProvider; model: string },
): Promise<ChannelKit> => {
    const apiKey = (ai.apiKeys as any)[ai.provider];
    if (!apiKey) throw new Error(`Chưa có API key cho ${ai.provider}. Vào Cài đặt để nhập.`);

    const top = [...c.recentVideos].sort((a, b) => b.views - a.views).slice(0, 8);
    const images: ThumbImage[] = [];
    if (c.avatarUrl) { const a = await fetchImage(c.avatarUrl); if (a) images.push({ videoId: 'avatar', label: 'Ảnh đại diện kênh mẫu', ...a }); }
    for (const v of top.slice(0, 3)) { const im = await fetchImage(v.thumbnailUrl); if (im) images.push({ videoId: v.id, label: `Thumbnail top: "${v.title}"`, ...im }); }

    const en = opts.market === 'en';
    const langRule = en
        ? 'Kênh mới nhắm khán giả QUỐC TẾ: tên kênh, mô tả, tags, hashtag đều bằng tiếng Anh.'
        : `Kênh mới nhắm khán giả VIỆT NAM, có thêm phần tiếng Anh để YouTube phân phối cả thị trường quốc tế:
- Tên kênh tiếng Việt (có thể kèm phiên bản tiếng Anh ngắn nếu hợp).
- Mô tả: thân bài tiếng Việt, cuối có 1 đoạn tiếng Anh ngắn 2-3 câu.
- channelKeywords và videoTags: khoảng 70% tiếng Việt, 30% tiếng Anh (từ khóa tương đương mà người nước ngoài sẽ tìm).
- hashtags: 4-5 cái, trộn tiếng Việt không dấu và tiếng Anh.`;

    const prompt = `Bạn là chuyên gia xây kênh YouTube. Người dùng muốn mở MỘT KÊNH MỚI trong cùng ngách với kênh mẫu dưới đây, nhưng mang bản sắc RIÊNG.
Bắt buộc: tên kênh, handle, hình ảnh KHÔNG được giống/nhái tên, logo, nhân vật hay phong cách nhận diện của kênh mẫu (tránh bị báo mạo danh/vi phạm thương hiệu). Không dùng tên người thật, thương hiệu, nhân vật có bản quyền.
${langRule}
${opts.direction ? `Hướng đi người dùng muốn: ${opts.direction}` : ''}
${opts.myChannelNames?.length ? `Các kênh người dùng đang có (tránh trùng tên): ${opts.myChannelNames.join(', ')}` : ''}

KÊNH MẪU: ${c.title}${c.handle ? ` (${c.handle})` : ''} | ${c.subs} subs | ${c.videoCount} video | tuổi ${c.ageDays} ngày | view trung bình ${Math.round(c.medianViews)} | Shorts ${Math.round(c.shortsShare * 100)}%
Chủ đề: ${c.nicheTags.join(', ')}
Video nổi bật:
${top.map(v => `- "${v.title}" (${v.views} views, ${Math.round(v.durationSec / 60)} phút)`).join('\n')}
${opts.formula ? `\nCÔNG THỨC ĐÃ PHÂN TÍCH:\n${formulaToText(opts.formula).slice(0, 3000)}` : ''}
Ảnh đính kèm: avatar và thumbnail của kênh mẫu, chỉ để hiểu ngách — không sao chép.

Yêu cầu chi tiết:
1. names: 5 phương án tên kênh dễ nhớ, dễ đọc, gợi đúng ngách; mỗi cái có handle (chỉ chữ thường không dấu, số, dấu chấm/gạch, 3-30 ký tự, không có @) và why (1 câu).
2. avatar: ảnh đại diện 800x800, YouTube cắt tròn và hiển thị rất nhỏ (48-98px). text: chữ in trên avatar, CỰC NGẮN lấy từ tên kênh (chữ viết tắt 1-3 ký tự, hoặc 1 từ ngắn nhất, dễ nhận ra). promptGeneral/promptMidjourney: CHỈ mô tả hình ảnh (biểu tượng đơn giản, nền, ánh sáng, phong cách), KHÔNG mô tả chữ, kích thước hay vị trí chữ (app tự thêm phần chữ và bố cục chuẩn). Prompt TIẾNG ANH.
3. banner: ảnh bìa 2560x1440. bannerText = đúng tên kênh; tagline = khẩu hiệu 3-7 từ, cuốn hút, nói rõ kênh mang lại gì, theo ngôn ngữ kênh. promptGeneral/promptMidjourney: CHỈ mô tả cảnh nền trải rộng toàn khung (phong cách, màu, ánh sáng, chủ đề), KHÔNG mô tả chữ hay vị trí chữ (app tự thêm). Prompt TIẾNG ANH.
4. brand: 3-4 màu (tên + mã hex) và 1-2 font gợi ý, đồng bộ avatar, bìa, thumbnail.
5. description: mô tả kênh tối đa 900 ký tự (CHƯA gồm hashtag). 150 ký tự đầu chứa từ khóa chính. Có lịch đăng và lời mời đăng ký. Không chèn hashtag vào description.
6. hashtags: 4-5 hashtag cho cuối mô tả.
7. channelKeywords: 15-25 từ khóa kênh (tổng dưới 500 ký tự).
8. videoTags: 20-30 tags video dùng chung cho ngách (tổng dưới 500 ký tự): từ khóa chính, phụ, dài.
9. positioning: audience, 3-4 pillars (chuyên mục), differentiation (khác kênh mẫu ở đâu), uploadSchedule, firstVideos (5 tiêu đề video đầu tiên, nguyên bản).

Chỉ trả về JSON:
{"names":[{"name":"","handle":"","why":""}],"avatar":{"concept":"","promptMidjourney":"","promptGeneral":"","text":""},"banner":{"concept":"","promptMidjourney":"","promptGeneral":"","bannerText":"","tagline":""},"brand":{"colors":[{"name":"","hex":"#000000"}],"fonts":[""]},"description":"","hashtags":[""],"channelKeywords":[""],"videoTags":[""],"positioning":{"audience":"","pillars":[""],"differentiation":"","uploadSchedule":"","firstVideos":[""]}}`;

    const text = await callAI(ai.provider, ai.model, apiKey, prompt, images);
    const j = parseJsonLoose(text);
    return buildKit(j, c, opts, ai);
};

/** Normalises and validates the AI answer against YouTube limits. */
export const buildKit = (j: any, c: { id: string; title: string }, opts: { market: KitMarket; direction?: string }, ai?: { provider: string; model: string }): ChannelKit => {
    const warnings: string[] = [];
    const names: KitName[] = (Array.isArray(j.names) ? j.names : []).map((n: any) => {
        const handle = normalizeHandle(n?.handle || n?.name || '');
        return { name: str(n?.name), handle, why: str(n?.why), handleStatus: isValidHandle(handle) ? undefined : 'invalid' as HandleStatus };
    }).filter((n: KitName) => n.name).slice(0, 5);
    if (!names.length) warnings.push('AI không trả về tên kênh — hãy tạo lại.');

    const rawDesc = str(j.description).replace(/(^|\s)#[^\s#]+/g, ' ').replace(/[ \t]+\n/g, '\n').trim();
    const hashtags = Array.from(new Set(arr(j.hashtags).map(normalizeHashtag).filter(h => h.length > 2))).slice(0, HASHTAGS_MAX);
    const descBudget = DESCRIPTION_MAX - (hashtags.join(' ').length + 2);
    const description = fitDescription(rawDesc, descBudget);
    if (description.length < rawDesc.length) warnings.push(`Mô tả dài quá nên đã được rút gọn còn ${description.length} ký tự để vừa giới hạn 1.000 ký tự cùng hashtag.`);

    const kwRaw = arr(j.channelKeywords), tagRaw = arr(j.videoTags);
    const channelKeywords = fitTags(kwRaw);
    const videoTags = fitTags(tagRaw);
    if (channelKeywords.length < kwRaw.length || videoTags.length < tagRaw.length) warnings.push('Đã bỏ bớt một số tags trùng hoặc vượt giới hạn 500 ký tự.');

    const img = (x: any): KitImagePrompt => ({ concept: str(x?.concept), promptMidjourney: str(x?.promptMidjourney), promptGeneral: str(x?.promptGeneral || x?.promptMidjourney), text: str(x?.text) || undefined });
    return {
        id: `kit-${c.id}-${Date.now()}`,
        createdAt: new Date().toISOString(),
        sourceChannelId: c.id,
        sourceChannelTitle: c.title,
        market: opts.market,
        direction: opts.direction || '',
        names,
        avatar: img(j.avatar),
        banner: { ...img(j.banner), bannerText: str(j.banner?.bannerText), tagline: str(j.banner?.tagline) },
        brand: {
            colors: (Array.isArray(j.brand?.colors) ? j.brand.colors : []).map((x: any) => ({ name: str(x?.name), hex: /^#[0-9a-f]{6}$/i.test(str(x?.hex)) ? str(x.hex) : '#888888' })).slice(0, 5),
            fonts: arr(j.brand?.fonts).slice(0, 3),
        },
        description,
        hashtags,
        channelKeywords,
        videoTags,
        positioning: {
            audience: str(j.positioning?.audience),
            pillars: arr(j.positioning?.pillars),
            differentiation: str(j.positioning?.differentiation),
            uploadSchedule: str(j.positioning?.uploadSchedule),
            firstVideos: arr(j.positioning?.firstVideos).slice(0, 5),
        },
        warnings,
        provider: ai?.provider,
        model: ai?.model,
    };
};

/** Checks whether each handle is already used on YouTube (1 quota unit each). */
export const checkHandles = async (names: KitName[], ytKey: string): Promise<KitName[]> => {
    const out: KitName[] = [];
    for (const n of names) {
        if (!isValidHandle(n.handle)) { out.push({ ...n, handleStatus: 'invalid' }); continue; }
        try {
            const r = await apiGet('channels', { part: 'id', forHandle: `@${n.handle}` }, ytKey);
            out.push({ ...n, handleStatus: r.items?.length ? 'taken' : 'free' });
        } catch { out.push({ ...n, handleStatus: 'unknown' }); }
    }
    return out;
};

/** Text export of the whole kit. */
export const kitToText = (k: ChannelKit): string => [
    `BỘ KHỞI TẠO KÊNH — lấy cảm hứng từ ngách của "${k.sourceChannelTitle}" (${new Date(k.createdAt).toLocaleString('vi-VN')})`,
    '',
    `TÊN KÊNH ĐÃ CHỌN: ${k.names[k.chosenIndex ?? 0]?.name || ''} (@${k.names[k.chosenIndex ?? 0]?.handle || ''})`,
    '',
    '1. CÁC PHƯƠNG ÁN TÊN KÊNH',
    ...k.names.map((n, i) => `${i + 1}. ${n.name}  @${n.handle}${n.handleStatus === 'free' ? ' (handle còn trống)' : n.handleStatus === 'taken' ? ' (handle đã có người dùng)' : ''}\n   ${n.why}`),
    '',
    `2. ẢNH ĐẠI DIỆN (${AVATAR_SIZE.w}x${AVATAR_SIZE.h} px)`,
    `Chữ trên ảnh đại diện: ${avatarText(k)}`, `Ý tưởng: ${k.avatar.concept}`, `Prompt đầy đủ có chữ (Gemini/ChatGPT): ${composeAvatarPrompt(k)}`, `Midjourney: ${composeAvatarPrompt(k, 'mj')}`,
    '',
    `3. ẢNH BÌA (${BANNER_SIZE.w}x${BANNER_SIZE.h} px, vùng an toàn chữ ${BANNER_SAFE.w}x${BANNER_SAFE.h} px ở giữa)`,
    `Chữ trên bìa: ${k.names[k.chosenIndex ?? 0]?.name || k.banner.bannerText} — ${k.banner.tagline}`,
    `Ý tưởng: ${k.banner.concept}`, `Prompt đầy đủ có chữ (Gemini/ChatGPT): ${composeBannerPrompt(k)}`, `Midjourney: ${composeBannerPrompt(k, 'mj')}`,
    '',
    '4. NHẬN DIỆN',
    `Màu: ${k.brand.colors.map(c => `${c.name} ${c.hex}`).join(', ')}`, `Font: ${k.brand.fonts.join(', ')}`,
    '',
    `5. MÔ TẢ KÊNH (kèm hashtag, ${fullDescription(k).length}/${DESCRIPTION_MAX} ký tự)`,
    fullDescription(k),
    '',
    `6. TỪ KHÓA KÊNH (${tagsLength(k.channelKeywords)}/${TAGS_MAX} ký tự)`,
    k.channelKeywords.join(', '),
    '',
    `7. TAGS VIDEO (${tagsLength(k.videoTags)}/${TAGS_MAX} ký tự)`,
    k.videoTags.join(', '),
    '',
    '8. ĐỊNH VỊ KÊNH',
    `Khán giả: ${k.positioning.audience}`,
    `Chuyên mục: ${k.positioning.pillars.join('; ')}`,
    `Khác biệt: ${k.positioning.differentiation}`,
    `Lịch đăng: ${k.positioning.uploadSchedule}`,
    '5 video đầu tiên:', ...k.positioning.firstVideos.map((v, i) => `  ${i + 1}. ${v}`),
].join('\n');

/** DNA text for a channel created in the Hub from this kit. */
export const kitToDna = (k: ChannelKit, nameIndex = 0): string => {
    const n = k.names[nameIndex] || k.names[0];
    return [
        `Tên kênh: ${n?.name || ''}`,
        `Khán giả mục tiêu: ${k.positioning.audience}`,
        `Chuyên mục: ${k.positioning.pillars.join('; ')}`,
        `Điểm khác biệt: ${k.positioning.differentiation}`,
        `Lịch đăng: ${k.positioning.uploadSchedule}`,
        `Ngôn ngữ: ${k.market === 'en' ? 'Tiếng Anh' : 'Tiếng Việt (tags/hashtag có thêm tiếng Anh)'}`,
        `Nhận diện: màu ${k.brand.colors.map(c => c.hex).join(', ')}; font ${k.brand.fonts.join(', ')}`,
        `Tags gốc: ${k.videoTags.join(', ')}`,
        `(Định vị từ Bộ khởi tạo kênh, ngách của "${k.sourceChannelTitle}". Nội dung phải nguyên bản, không sao chép kênh khác.)`,
    ].join('\n');
};

// ---------- image generation (optional) ----------

export const loadImg = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = rej; i.src = src; });

/** Scales + centre-crops an image to exactly w x h and returns a PNG data URL. */
export const fitToSize = async (dataUrl: string, w: number, h: number): Promise<string> => {
    const img = await loadImg(dataUrl);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    const scale = Math.max(w / img.width, h / img.height);
    const dw = img.width * scale, dh = img.height * scale;
    ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
    return canvas.toDataURL('image/png');
};

/** Generates one image (Imagen → Gemini image → OpenAI, in preferred order). Returns a data URL (not resized). */
export const generateImageRaw = async (p: string, aspect: '1:1' | '16:9', apiKeys: ApiKeys, preferred: AIProvider): Promise<string> => {
    const errors: string[] = [];
    const tryGemini = async () => {
        for (const m of GEMINI_IMAGE_MODELS) {
            for (const k of rotatedKeys(apiKeys.gemini, m)) {   // every Gemini key, skipping ones out of quota
                try {
                    const r: any = await new GoogleGenAI({ apiKey: k }).models.generateContent({
                        model: m,
                        contents: [{ role: 'user', parts: [{ text: `${p}\nAspect ratio ${aspect}.` }] }],
                        config: { responseModalities: ['IMAGE', 'TEXT'], imageConfig: { aspectRatio: aspect } } as any,
                    });
                    const part = r?.candidates?.[0]?.content?.parts?.find((x: any) => x.inlineData?.data);
                    if (part) return `data:${part.inlineData.mimeType || 'image/png'};base64,${part.inlineData.data}`;
                    errors.push(`${m}: không trả về ảnh`);
                    break;
                } catch (e: any) {
                    const msg = String(e?.message || e);
                    const kind = classifyGeminiError(msg);
                    if (kind === 'quota') { markSick(`${k}|${m}`, 30); errors.push(`${m} (${maskKey(k)}): key hết lượt hoặc key miễn phí không được tạo ảnh`); continue; }
                    if (kind === 'badkey') { markSick(k, 60); errors.push(`${maskKey(k)}: key không hợp lệ`); continue; }
                    errors.push(`${m}: ${msg.slice(0, 120)}`);
                    break;
                }
            }
        }
        return null;
    };
    const tryOpenAI = async () => {
        try {
            const res = await fetch('https://api.openai.com/v1/images/generations', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKeys.openai}` },
                body: JSON.stringify({ model: 'gpt-image-1', prompt: p, size: aspect === '1:1' ? '1024x1024' : '1536x1024', n: 1 }),
            });
            const d = await res.json();
            if (!res.ok) { errors.push(`OpenAI: ${d?.error?.message || res.status}`); return null; }
            const b64 = d?.data?.[0]?.b64_json;
            return b64 ? `data:image/png;base64,${b64}` : (d?.data?.[0]?.url || null);
        } catch (e: any) { errors.push(`OpenAI: ${String(e?.message || e).slice(0, 160)}`); return null; }
    };
    const order = preferred === 'openai' ? [tryOpenAI, tryGemini] : [tryGemini, tryOpenAI];
    for (const fn of order) {
        if ((fn === tryGemini && !apiKeys.gemini) || (fn === tryOpenAI && !apiKeys.openai)) continue;
        const url = await fn();
        if (url) return url;
    }
    if (!apiKeys.gemini && !apiKeys.openai) throw new Error('Tạo ảnh cần API key Gemini hoặc OpenAI trong Cài đặt. Anh vẫn có thể dùng prompt với Midjourney/Gemini/ChatGPT.');
    throw new Error(`Không tạo được ảnh. ${errors.join(' | ')}`);
};

/** Generates the avatar or banner at YouTube size. */
export const generateKitImage = async (kind: 'avatar' | 'banner', k: ChannelKit, apiKeys: ApiKeys, preferred: AIProvider): Promise<string> => {
    const p = kind === 'avatar' ? k.avatar.promptGeneral : `${k.banner.promptGeneral}${k.banner.bannerText ? ` The banner text reads "${k.banner.bannerText}"${k.banner.tagline ? ` with tagline "${k.banner.tagline}"` : ''}, placed inside the central safe area.` : ''}`;
    const size = kind === 'avatar' ? AVATAR_SIZE : BANNER_SIZE;
    const url = await generateImageRaw(p, kind === 'avatar' ? '1:1' : '16:9', apiKeys, preferred);
    return fitToSize(url, size.w, size.h);
};

/** Rewrites EVERY component of the kit for the chosen channel name (avatar, banner, brand, description, tags, positioning). */
export const rewriteKitForName = async (
    kit: ChannelKit,
    nameIndex: number,
    ai: { apiKeys: ApiKeys; provider: AIProvider; model: string },
): Promise<ChannelKit> => {
    const apiKey = (ai.apiKeys as any)[ai.provider];
    if (!apiKey) throw new Error(`Chưa có API key cho ${ai.provider}. Vào Cài đặt để nhập.`);
    const n = kit.names[nameIndex];
    if (!n) throw new Error('Chưa chọn tên kênh.');
    const en = kit.market === 'en';
    const prompt = `Bạn là chuyên gia xây kênh YouTube. Chủ kênh đã CHỐT tên kênh mới: "${n.name}" (handle @${n.handle}).
Hãy VIẾT LẠI TOÀN BỘ bộ khởi tạo kênh để mọi thành phần ăn khớp với tên này: ý nghĩa, cảm xúc và hình ảnh mà tên gợi ra phải xuyên suốt avatar, ảnh bìa, màu sắc, mô tả, từ khóa, tags và định vị.
Kênh trong ngách học từ "${kit.sourceChannelTitle}" nhưng phải có bản sắc riêng, không nhái kênh đó.
${kit.direction ? `Hướng đi chủ kênh muốn: ${kit.direction}` : ''}
${en ? 'Kênh tiếng Anh: mọi nội dung bằng tiếng Anh.' : 'Kênh tiếng Việt, có thêm phần tiếng Anh: mô tả có 1 đoạn tiếng Anh ngắn ở cuối; channelKeywords và videoTags khoảng 70% tiếng Việt, 30% tiếng Anh; hashtags trộn tiếng Việt không dấu và tiếng Anh.'}

BẢN HIỆN TẠI (tham khảo nội dung ngách, viết lại theo tên mới):
Khán giả: ${kit.positioning.audience}
Chuyên mục: ${kit.positioning.pillars.join('; ')}
Khác biệt: ${kit.positioning.differentiation}
Mô tả cũ: ${kit.description.slice(0, 800)}

Yêu cầu:
- avatar: 800x800, YouTube cắt tròn, hiển thị rất nhỏ. text: chữ in trên avatar, CỰC NGẮN lấy từ tên "${n.name}" (viết tắt 1-3 ký tự hoặc 1 từ ngắn nhất). promptGeneral/promptMidjourney: CHỈ mô tả hình ảnh (biểu tượng đơn giản thể hiện tên, nền, phong cách, tương phản cao), KHÔNG mô tả chữ hay vị trí chữ; TIẾNG ANH.
- banner: 2560x1440; bannerText = đúng "${n.name}"; tagline = khẩu hiệu 3-7 từ cuốn hút hợp tên, theo ngôn ngữ kênh. promptGeneral/promptMidjourney: CHỈ mô tả cảnh nền trải rộng toàn khung, KHÔNG mô tả chữ hay vị trí chữ (app tự thêm); TIẾNG ANH.
- brand: 3-4 màu (tên + hex) và 1-2 font hợp tinh thần tên kênh.
- description: tối đa 900 ký tự, KHÔNG chèn hashtag; câu đầu có tên kênh và từ khóa chính; có lịch đăng và lời mời đăng ký.
- hashtags: 4-5 cái, trong đó có 1 hashtag là tên kênh viết liền.
- channelKeywords: 15-25 từ khóa (có tên kênh), tổng dưới 500 ký tự.
- videoTags: 20-30 tags dùng chung (có tên kênh), tổng dưới 500 ký tự.
- positioning: audience, 3-4 pillars, differentiation, uploadSchedule, firstVideos (5 tiêu đề video đầu tiên hợp với tên kênh).

Chỉ trả về JSON:
{"avatar":{"concept":"","promptMidjourney":"","promptGeneral":"","text":""},"banner":{"concept":"","promptMidjourney":"","promptGeneral":"","bannerText":"","tagline":""},"brand":{"colors":[{"name":"","hex":"#000000"}],"fonts":[""]},"description":"","hashtags":[""],"channelKeywords":[""],"videoTags":[""],"positioning":{"audience":"","pillars":[""],"differentiation":"","uploadSchedule":"","firstVideos":[""]}}`;
    const j = parseJsonLoose(await callAI(ai.provider, ai.model, apiKey, prompt, [], { maxTokens: 8000 }));
    const rebuilt = buildKit({ ...j, names: kit.names.map(x => ({ name: x.name, handle: x.handle, why: x.why })) }, { id: kit.sourceChannelId, title: kit.sourceChannelTitle }, { market: kit.market, direction: kit.direction }, ai);
    return {
        ...rebuilt,
        id: kit.id,
        createdAt: kit.createdAt,
        names: kit.names,
        custom: kit.custom,
        chosenIndex: nameIndex,
        createdChannelId: kit.createdChannelId,
        hubNameIndex: kit.hubNameIndex,
        banner: { ...rebuilt.banner, bannerText: rebuilt.banner.bannerText || n.name },
    };
};

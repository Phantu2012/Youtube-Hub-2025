import { AIProvider, ApiKeys } from '../types';
import { NicheChannel, NicheVideo } from './nicheService';
import { ThumbImage, blobToBase64, callAI, parseJsonLoose } from './aiClient';

// Phase 2: learn the *formula* of a successful channel (structure, angles, packaging patterns),
// never its actual words – then generate ORIGINAL ideas for one of the user's own channels.

export interface StyleFormula {
    id: string;
    sourceChannelId: string;
    sourceChannelTitle: string;
    createdAt: string;
    summary: string;
    audience: string;
    contentPillars: string[];
    titlePatterns: { pattern: string; why: string }[];
    thumbnailPatterns: string[];
    hookAndStructure: string[];
    formatNotes: string;        // length, cadence, shorts vs long
    whatUnderperforms: string[];
    differentiationTips: string[];
    risks: string[];            // copyright / reused-content / policy risks to avoid
    provider?: string;
    model?: string;
}

export interface OriginalIdea {
    title: string;
    angle: string;
    hook: string;
    thumbnailConcept: string;
    whyItWorks: string;
}

const fmt = (n: number) => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(Math.round(n));

const fetchImage = async (url: string) => {
    try {
        const r = await fetch(url, { mode: 'cors' });
        if (!r.ok) return null;
        const b = await r.blob();
        return { mime: b.type || 'image/jpeg', base64: await blobToBase64(b) };
    } catch { return null; }
};

const keyFor = (ai: { apiKeys: ApiKeys; provider: AIProvider }) => {
    const k = (ai.apiKeys as any)[ai.provider];
    if (!k) throw new Error(`Chưa có API key cho ${ai.provider}. Vào Cài đặt để nhập.`);
    return k;
};

const arr = (x: any): string[] => Array.isArray(x) ? x.map(v => String(v)).filter(Boolean) : [];

export const analyseFormula = async (
    c: NicheChannel,
    ai: { apiKeys: ApiKeys; provider: AIProvider; model: string },
    lang: 'vi' | 'en' = 'vi',
): Promise<StyleFormula> => {
    const apiKey = keyFor(ai);
    const vids = [...c.recentVideos];
    const sorted = [...vids].sort((a, b) => b.views - a.views);
    const top = sorted.slice(0, 4);
    const bottom = sorted.slice(-3).filter(v => !top.includes(v));
    const line = (v: NicheVideo) => `- "${v.title}" | ${fmt(v.views)} views | ${Math.round(v.durationSec / 60)} phút | ${v.publishedAt.slice(0, 10)}`;

    const images: ThumbImage[] = [];
    for (const v of [...top.slice(0, 3), ...bottom.slice(0, 2)]) {
        const img = await fetchImage(v.thumbnailUrl);
        if (img) images.push({ videoId: v.id, label: `${top.includes(v) ? 'TOP' : 'YẾU'} — "${v.title}" (${fmt(v.views)} views)`, ...img });
    }

    const prompt = `Bạn là chuyên gia chiến lược nội dung YouTube. Hãy "giải mã công thức" của kênh dưới đây để người dùng HỌC CÁCH LÀM, không phải sao chép.
Quy tắc bắt buộc: không chép lại tiêu đề, câu chữ, kịch bản hay hình ảnh của kênh. Mô tả MẪU (pattern) ở dạng khái quát với chỗ trống, ví dụ "[Con số] + [bí mật] + [nhân vật lịch sử]".
Chỉ ra cả rủi ro "nội dung lặp lại / tái sử dụng" và bản quyền mà người dùng phải tránh.

Kênh: ${c.title}${c.handle ? ` (${c.handle})` : ''}
Tuổi kênh: ${c.ageDays} ngày | ${fmt(c.subs)} subs | ${c.videoCount} video | median ${fmt(c.medianViews)} views | ${c.uploadsPerWeek.toFixed(1)} video/tuần | Shorts ${Math.round(c.shortsShare * 100)}%
Chủ đề: ${c.nicheTags.join(', ')}
Video tốt nhất:
${top.map(line).join('\n')}
Video yếu nhất:
${bottom.map(line).join('\n') || '(không đủ dữ liệu)'}
Ảnh thumbnail đính kèm có nhãn TOP/YẾU.

Trả lời bằng ${lang === 'vi' ? 'tiếng Việt' : 'English'}, CHỈ JSON đúng mẫu:
{"summary":"2-3 câu","audience":"khán giả mục tiêu","contentPillars":["..."],"titlePatterns":[{"pattern":"...","why":"..."}],"thumbnailPatterns":["..."],"hookAndStructure":["..."],"formatNotes":"...","whatUnderperforms":["..."],"differentiationTips":["cách làm khác biệt, tốt hơn"],"risks":["..."]}`;

    const text = await callAI(ai.provider, ai.model, apiKey, prompt, images);
    const j = parseJsonLoose(text);
    return {
        id: `${c.id}-${Date.now()}`,
        sourceChannelId: c.id,
        sourceChannelTitle: c.title,
        createdAt: new Date().toISOString(),
        summary: String(j.summary || ''),
        audience: String(j.audience || ''),
        contentPillars: arr(j.contentPillars),
        titlePatterns: Array.isArray(j.titlePatterns) ? j.titlePatterns.map((p: any) => typeof p === 'string' ? { pattern: p, why: '' } : { pattern: String(p.pattern || ''), why: String(p.why || '') }).filter((p: any) => p.pattern) : [],
        thumbnailPatterns: arr(j.thumbnailPatterns),
        hookAndStructure: arr(j.hookAndStructure),
        formatNotes: String(j.formatNotes || ''),
        whatUnderperforms: arr(j.whatUnderperforms),
        differentiationTips: arr(j.differentiationTips),
        risks: arr(j.risks),
        provider: ai.provider,
        model: ai.model,
    };
};

export const formulaToText = (f: StyleFormula): string => [
    `CÔNG THỨC HỌC TỪ KÊNH "${f.sourceChannelTitle}" (${f.createdAt.slice(0, 10)})`,
    f.summary,
    `Khán giả: ${f.audience}`,
    `Trụ cột nội dung: ${f.contentPillars.join('; ')}`,
    `Mẫu tiêu đề:\n${f.titlePatterns.map(p => `- ${p.pattern}${p.why ? ` — ${p.why}` : ''}`).join('\n')}`,
    `Mẫu thumbnail:\n${f.thumbnailPatterns.map(x => `- ${x}`).join('\n')}`,
    `Hook & cấu trúc:\n${f.hookAndStructure.map(x => `- ${x}`).join('\n')}`,
    `Định dạng: ${f.formatNotes}`,
    `Làm khác biệt:\n${f.differentiationTips.map(x => `- ${x}`).join('\n')}`,
    `Tránh:\n${f.risks.map(x => `- ${x}`).join('\n')}`,
].join('\n');

export const generateOriginalIdeas = async (
    f: StyleFormula,
    target: { name: string; dna?: string; existingTitles: string[] },
    ai: { apiKeys: ApiKeys; provider: AIProvider; model: string },
    count = 10,
    lang: 'vi' | 'en' = 'vi',
): Promise<OriginalIdea[]> => {
    const apiKey = keyFor(ai);
    const prompt = `Bạn là biên tập viên nội dung YouTube. Dựa trên CÔNG THỨC (pattern) bên dưới, hãy nghĩ ${count} ý tưởng video HOÀN TOÀN MỚI cho kênh của người dùng.
Yêu cầu: chủ đề và tiêu đề phải là của riêng kênh người dùng, khớp DNA kênh; không lặp lại đề tài hay tiêu đề của kênh nguồn; không trùng với các video đã có; tiêu đề hấp dẫn nhưng không giật tít sai sự thật.

${formulaToText(f)}

KÊNH NGƯỜI DÙNG: ${target.name}
DNA kênh: ${(target.dna || '(chưa có)').slice(0, 2500)}
Video/ý tưởng đã có (tránh trùng):
${target.existingTitles.slice(0, 60).map(t => `- ${t}`).join('\n') || '(chưa có)'}

Trả lời bằng ${lang === 'vi' ? 'tiếng Việt' : 'English'}, CHỈ JSON:
{"ideas":[{"title":"...","angle":"góc kể độc đáo","hook":"câu mở đầu 15 giây","thumbnailConcept":"ý tưởng thumbnail","whyItWorks":"áp dụng mẫu nào"}]}`;
    const text = await callAI(ai.provider, ai.model, apiKey, prompt, []);
    const j = parseJsonLoose(text);
    return (Array.isArray(j.ideas) ? j.ideas : []).map((i: any) => ({
        title: String(i.title || '').trim(),
        angle: String(i.angle || ''),
        hook: String(i.hook || ''),
        thumbnailConcept: String(i.thumbnailConcept || ''),
        whyItWorks: String(i.whyItWorks || ''),
    })).filter((i: OriginalIdea) => i.title).slice(0, count);
};

export const ideaToContent = (i: OriginalIdea, f: StyleFormula) =>
    `Góc kể: ${i.angle}\nHook: ${i.hook}\nThumbnail: ${i.thumbnailConcept}\nVì sao hiệu quả: ${i.whyItWorks}\n(Ý tưởng gốc, học công thức từ "${f.sourceChannelTitle}")`;

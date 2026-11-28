import { GoogleGenAI } from '@google/genai';
import { AIProvider, ApiKeys, Channel, ChannelExpertReview, ChannelVideo, ExpertReviewReport } from '../types';
import { computeMetrics, isShort } from './channelHealth';

// AI "YouTube expert" review of a channel: reads titles + stats and looks at real thumbnails.

const DAY = 86400000;

interface ThumbImage { videoId: string; label: string; mime: string; base64: string }

const blobToBase64 = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = reject;
    r.readAsDataURL(blob);
});

const fetchThumb = async (v: ChannelVideo): Promise<{ mime: string; base64: string } | null> => {
    const urls = [`https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, v.thumbnailUrl].filter(Boolean);
    for (const url of urls) {
        try {
            const res = await fetch(url, { mode: 'cors' });
            if (!res.ok) continue;
            const blob = await res.blob();
            if (!blob.size) continue;
            return { mime: blob.type || 'image/jpeg', base64: await blobToBase64(blob) };
        } catch { /* CORS or network — try next */ }
    }
    return null;
};

const pickThumbVideos = (videos: ChannelVideo[]) => {
    const matured = videos.filter(v => (Date.now() - new Date(v.publishedAt).getTime()) / DAY >= 3);
    const perDay = (v: ChannelVideo) => v.views / Math.max(1, (Date.now() - new Date(v.publishedAt).getTime()) / DAY);
    const ranked = [...matured].sort((a, b) => perDay(b) - perDay(a));
    const best = ranked.slice(0, 4);
    const worst = ranked.slice(-4).filter(v => !best.includes(v));
    return { best, worst };
};

const buildPrompt = (channel: Channel, lang: string, thumbs: ThumbImage[]): string => {
    const m = computeMetrics(channel);
    const videos = (channel.recentVideos || []).slice(0, 30);
    const rows = videos.map((v, i) => {
        const age = Math.max(1, Math.round((Date.now() - new Date(v.publishedAt).getTime()) / DAY));
        return `${i + 1}. [${v.publishedAt.slice(0, 10)} | ${isShort(v) ? 'SHORT' : `${Math.round(v.durationSec / 60)} phút`} | ${v.views} view | ${Math.round(v.views / age)} view/ngày | ${v.likes} like | ${v.comments} bình luận] ${v.title}`;
    }).join('\n');
    const thumbList = thumbs.map((t, i) => `Ảnh ${i + 1}: ${t.label}`).join('\n');
    const outLang = lang === 'vi' ? 'tiếng Việt' : 'English';

    return `Bạn là chuyên gia tăng trưởng YouTube 10+ năm kinh nghiệm (chiến lược nội dung, tối ưu tiêu đề, thiết kế thumbnail, CTR, giữ chân người xem). Hãy đánh giá thẳng thắn, cụ thể, dựa trên dữ liệu bên dưới — không nói chung chung, không khen xã giao. Mỗi nhận xét phải dẫn chứng bằng video/tiêu đề cụ thể trong danh sách.

=== THÔNG TIN KÊNH ===
Tên: ${channel.ytProfile?.title || channel.name}
Handle: ${channel.ytProfile?.handle || '-'}
Quốc gia: ${channel.ytProfile?.country || '-'}
Người đăng ký: ${channel.stats?.subscriberCount ?? '-'} | Tổng view: ${channel.stats?.viewCount ?? '-'} | Tổng video: ${channel.stats?.videoCount ?? '-'}
Video đăng 28 ngày qua: ${m.uploads28d} (Shorts: ${m.shorts28d}) | Ngày từ video gần nhất: ${m.daysSinceLastUpload ?? '-'}
View trung vị 10 video gần nhất: ${m.recentMedianViews ?? '-'} | View trung vị các video trước đó: ${m.baselineMedianViews ?? '-'}
Tỷ lệ tương tác 10 video gần nhất: ${m.engagementRate !== null ? (m.engagementRate * 100).toFixed(2) + '%' : '-'}
DNA / định hướng kênh do chủ kênh khai báo: ${channel.dna ? channel.dna.slice(0, 1500) : '(chưa khai báo)'}

=== 30 VIDEO GẦN NHẤT (mới → cũ) ===
${rows}

=== THUMBNAIL ĐÍNH KÈM ===
${thumbs.length ? `${thumbList}\nHãy nhìn kỹ từng ảnh: bố cục, chủ thể, khuôn mặt/cảm xúc, chữ trên ảnh (số chữ, cỡ, độ dễ đọc trên điện thoại), màu sắc/độ tương phản, sự nhất quán thương hiệu, và mức "tò mò" tạo ra khi đi cùng tiêu đề. So sánh nhóm hiệu quả cao với nhóm hiệu quả thấp.` : 'Không tải được ảnh thumbnail — chỉ đánh giá thumbnail ở mức nguyên tắc chung và ghi rõ điều đó.'}

=== YÊU CẦU ===
Phân tích: (1) tiêu đề — công thức nào đang hiệu quả, lỗi lặp lại (quá dài, thiếu móc tò mò, từ khóa chính bị chôn, giật tít không khớp nội dung…); (2) thumbnail; (3) chủ đề/format nên làm tiếp và nên dừng; (4) nhịp đăng; (5) kế hoạch hành động 30 ngày.
Viết lại 5 tiêu đề yếu nhất thành tiêu đề tốt hơn (giữ đúng nội dung, ≤ 70 ký tự, không giật tít sai sự thật).
Chấm điểm 0–10 cho: titles, thumbnails, topics, consistency.

Chỉ trả về MỘT đối tượng JSON hợp lệ (không markdown, không giải thích ngoài JSON), viết bằng ${outLang}, đúng cấu trúc:
{
  "summary": "đánh giá tổng quan 3-5 câu",
  "scores": { "titles": 0, "thumbnails": 0, "topics": 0, "consistency": 0 },
  "strengths": ["..."],
  "improvements": [ { "issue": "vấn đề", "evidence": "dẫn chứng từ video cụ thể", "fix": "cách sửa cụ thể" } ],
  "titles": { "verdict": "...", "patternsThatWork": ["..."], "rewrites": [ { "old": "tiêu đề cũ", "new": "tiêu đề mới", "why": "lý do" } ] },
  "thumbnails": { "verdict": "...", "do": ["nên làm"], "dont": ["nên tránh"] },
  "topics": { "doubleDown": ["nên làm tiếp"], "stop": ["nên dừng/giảm"], "newIdeas": ["ý tưởng video mới cụ thể"] },
  "actionPlan": ["bước 1 ...", "bước 2 ..."]
}`;
};

export const parseReport = (text: string): ExpertReviewReport => {
    let t = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    const start = t.indexOf('{');
    const end = t.lastIndexOf('}');
    if (start >= 0 && end > start) t = t.slice(start, end + 1);
    const r = JSON.parse(t);
    const arr = (x: any) => (Array.isArray(x) ? x.map(String) : []);
    const num = (x: any) => Math.max(0, Math.min(10, Number(x) || 0));
    return {
        summary: String(r.summary || ''),
        scores: { titles: num(r.scores?.titles), thumbnails: num(r.scores?.thumbnails), topics: num(r.scores?.topics), consistency: num(r.scores?.consistency) },
        strengths: arr(r.strengths),
        improvements: Array.isArray(r.improvements) ? r.improvements.map((i: any) => ({ issue: String(i?.issue || ''), evidence: String(i?.evidence || ''), fix: String(i?.fix || '') })) : [],
        titles: {
            verdict: String(r.titles?.verdict || ''),
            patternsThatWork: arr(r.titles?.patternsThatWork),
            rewrites: Array.isArray(r.titles?.rewrites) ? r.titles.rewrites.map((w: any) => ({ old: String(w?.old || ''), new: String(w?.new || ''), why: String(w?.why || '') })) : [],
        },
        thumbnails: { verdict: String(r.thumbnails?.verdict || ''), do: arr(r.thumbnails?.do), dont: arr(r.thumbnails?.dont) },
        topics: { doubleDown: arr(r.topics?.doubleDown), stop: arr(r.topics?.stop), newIdeas: arr(r.topics?.newIdeas) },
        actionPlan: arr(r.actionPlan),
    };
};

const callAI = async (provider: AIProvider, model: string, apiKey: string, prompt: string, thumbs: ThumbImage[]): Promise<string> => {
    if (provider === 'gemini') {
        const ai = new GoogleGenAI({ apiKey });
        const parts: any[] = [{ text: prompt }];
        thumbs.forEach((t, i) => {
            parts.push({ text: `Ảnh ${i + 1}: ${t.label}` });
            parts.push({ inlineData: { mimeType: t.mime, data: t.base64 } });
        });
        const res = await ai.models.generateContent({
            model: model && model !== 'default' ? model : 'gemini-2.5-flash',
            contents: [{ role: 'user', parts }],
            config: { responseMimeType: 'application/json' },
        });
        return res.text || '';
    }
    if (provider === 'openai') {
        const content: any[] = [{ type: 'text', text: prompt }];
        thumbs.forEach((t, i) => {
            content.push({ type: 'text', text: `Ảnh ${i + 1}: ${t.label}` });
            content.push({ type: 'image_url', image_url: { url: `data:${t.mime};base64,${t.base64}`, detail: 'low' } });
        });
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({ model: model && model !== 'default' ? model : 'gpt-4o', messages: [{ role: 'user', content }], response_format: { type: 'json_object' } }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(`OpenAI: ${data?.error?.message || res.status}`);
        return data.choices?.[0]?.message?.content || '';
    }
    // Claude
    const content: any[] = [];
    thumbs.forEach((t, i) => {
        content.push({ type: 'text', text: `Ảnh ${i + 1}: ${t.label}` });
        content.push({ type: 'image', source: { type: 'base64', media_type: t.mime, data: t.base64 } });
    });
    content.push({ type: 'text', text: prompt });
    const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
            'content-type': 'application/json',
        },
        body: JSON.stringify({ model: model && model !== 'default' ? model : 'claude-3-5-sonnet-20241022', max_tokens: 8000, messages: [{ role: 'user', content }] }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`Claude: ${data?.error?.message || res.status}`);
    return data.content?.map((c: any) => c.text || '').join('') || '';
};

/** Turns raw provider errors (often JSON blobs) into a short Vietnamese explanation with the fix. */
export const friendlyAIError = (provider: string, model: string, err: any): string => {
    let raw = String(err?.message || err || '');
    try {
        const j = JSON.parse(raw.slice(raw.indexOf('{')));
        raw = `${j?.error?.status || ''} ${j?.error?.code || ''} ${j?.error?.message || ''}`.trim() || raw;
    } catch { /* not JSON */ }
    const s = raw.toLowerCase();
    if (provider === 'gemini') {
        if (s.includes('permission_denied') || s.includes('permission denied') || s.includes('403')) {
            return 'Gemini từ chối API key (403). Key này không được phép dùng Gemini — thường do key bị giới hạn chỉ cho YouTube Data API. Cách sửa: tạo key Gemini riêng tại aistudio.google.com/apikey rồi dán vào ô Gemini trong Cài đặt (hoặc thêm "Generative Language API" vào API restrictions của key).';
        }
        if (s.includes('api key not valid') || s.includes('api_key_invalid')) return 'Gemini API key không đúng. Kiểm tra lại ô Gemini trong Cài đặt.';
        if (s.includes('not found') || s.includes('404')) return `Model "${model}" không tồn tại hoặc key không dùng được model này. Vào Cài đặt chọn model khác (ví dụ gemini-2.5-flash).`;
        if (s.includes('resource_exhausted') || s.includes('429') || s.includes('quota')) return 'Gemini báo hết hạn mức (429). Đợi vài phút rồi thử lại, hoặc đổi model/key khác.';
    }
    if (s.includes('401') || s.includes('invalid x-api-key') || s.includes('incorrect api key')) return `API key ${provider} không đúng hoặc đã hết hạn. Kiểm tra lại trong Cài đặt.`;
    if (s.includes('429') || s.includes('rate') || s.includes('quota')) return `${provider} báo vượt giới hạn/hết hạn mức. Đợi vài phút rồi thử lại.`;
    if (s.includes('model')) return `${provider}: model "${model}" không dùng được (${raw.slice(0, 120)}). Vào Cài đặt chọn model khác.`;
    return `${provider}: ${raw.slice(0, 200)}`;
};

export const runExpertReview = async (
    channel: Channel,
    opts: { apiKeys: ApiKeys; provider: AIProvider; model: string; language: string },
): Promise<ChannelExpertReview> => {
    const apiKey = (opts.apiKeys as any)[opts.provider];
    if (!apiKey) throw new Error(`Chưa có API key cho ${opts.provider}. Vào Cài đặt để nhập.`);
    const videos = channel.recentVideos || [];
    if (videos.length < 3) throw new Error('Cần ít nhất 3 video để đánh giá. Bấm "Cập nhật" trước.');

    const { best, worst } = pickThumbVideos(videos);
    const thumbs: ThumbImage[] = [];
    const tagged = [
        ...best.map(v => ({ v, label: `NHÓM HIỆU QUẢ CAO — "${v.title}" (${v.views} view)` })),
        ...worst.map(v => ({ v, label: `NHÓM HIỆU QUẢ THẤP — "${v.title}" (${v.views} view)` })),
    ];
    const images = await Promise.all(tagged.map(t => fetchThumb(t.v)));
    images.forEach((img, i) => { if (img) thumbs.push({ videoId: tagged[i].v.id, label: tagged[i].label, ...img }); });

    const prompt = buildPrompt(channel, opts.language, thumbs);
    let text = '';
    try {
        text = await callAI(opts.provider, opts.model, apiKey, prompt, thumbs);
    } catch (err: any) {
        throw new Error(friendlyAIError(opts.provider, opts.model, err));
    }
    let report: ExpertReviewReport;
    try {
        report = parseReport(text);
    } catch {
        throw new Error('AI trả về kết quả không đúng định dạng. Bấm phân tích lại, hoặc đổi sang model mạnh hơn trong Cài đặt.');
    }
    return {
        createdAt: new Date().toISOString(),
        provider: opts.provider,
        model: opts.model,
        sawThumbnails: thumbs.length,
        language: opts.language,
        report,
    };
};

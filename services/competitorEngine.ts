import { AIProvider, ApiKeys } from '../types';
import { apiGet, parseDuration } from './channelAnalyticsService';
import { callAI, parseJsonLoose } from './aiClient';
import type { ThumbStyle } from './thumbStyle';
import { detectLanguage, langRule, wrongLanguage, Lang } from './langDetect';

// "Bộ máy kịch bản": decode HOW a competitor writes (from the transcripts of its 3 newest breakout videos)
// and turn it into an upgraded master prompt for one of the user's channels.

const DAY = 86400000;
export const WORDS_PER_MINUTE = 215; // Vietnamese narration standard used by the user's PRO-MAX workflow

export interface CompetitorVideo {
    id: string;
    title: string;
    description: string;
    tags: string[];
    thumbnailUrl: string;
    publishedAt: string;
    durationSec: number;
    views: number;
    likes: number;
    comments: number;
    ratio: number;             // views / channel median
    breakout: boolean;
    fresh?: boolean;           // < 7 days old: views not comparable yet
    transcript?: string;
    transcriptSource?: 'auto' | 'ai' | 'manual';
    transcriptLang?: string;
}

export interface CompetitorScan {
    channelId: string;
    channelTitle: string;
    handle?: string;
    avatarUrl?: string;
    medianViews: number;
    candidates: CompetitorVideo[];   // long-form uploads, newest first
    pickedIds: string[];             // default pick: 3 newest breakouts
    note: string;
}

export interface CompetitorDecode {
    summary: string;
    hookFormula: string;
    structureTemplate: { part: string; sharePct: number; purpose: string; techniques: string }[];
    pacing: string;
    voice: string;
    educationalApproach: string;
    entertainmentApproach: string;
    retentionSystem: string[];
    endingFormula: string;
    titleFormula: string[];
    thumbnailFormula: string[];
    descriptionFormula: string;
    tagsPattern: string;
    avgMinutes: number;
    weaknesses: string[];
    upgradeOpportunities: string[];
    perVideo: { videoId: string; hook: string; whyItWorked: string; weaknesses: string[] }[];
}

export interface EnginePrompts {
    masterPrompt: string;
    outlineTemplate: { part: string; sharePct: number; purpose: string }[];
    titlePrompt: string;
    thumbnailPrompt: string;
    packagePrompt: string;
}

export interface ScriptEngine {
    id: string;
    createdAt: string;
    updatedAt: string;
    competitorChannelId: string;
    competitorTitle: string;
    competitorHandle?: string;
    myChannelId: string;
    myChannelName: string;
    targetMinutes: number;
    language: 'vi' | 'en';
    videos: CompetitorVideo[];   // the 3 analysed videos (transcripts trimmed)
    decode: CompetitorDecode;
    prompts: EnginePrompts;
    provider?: string;
    model?: string;
    thumbStyle?: ThumbStyle;     // learned by looking at the competitor's breakout thumbnails
}

type AI = { apiKeys: ApiKeys; provider: AIProvider; model: string };

const keyOf = (ai: AI) => {
    const k = (ai.apiKeys as any)[ai.provider];
    if (!k) throw new Error(`Chưa có API key cho ${ai.provider}. Vào Cài đặt để nhập.`);
    return k;
};
const median = (a: number[]) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const arr = (x: any): string[] => Array.isArray(x) ? x.map(v => String(v ?? '').trim()).filter(Boolean) : [];
const str = (x: any) => String(x ?? '').trim();
export const countWords = (t: string) => (t || '').trim().split(/\s+/).filter(Boolean).length;
export const minutesOf = (words: number) => words / WORDS_PER_MINUTE;

// ---------- 1. pick the 3 newest breakout videos ----------

export const scanCompetitor = async (channelId: string, ytKey: string, now = Date.now()): Promise<CompetitorScan> => {
    if (!ytKey) throw new Error('Cần YouTube API key.');
    const ch = await apiGet('channels', { part: 'snippet,contentDetails', id: channelId }, ytKey);
    const it = ch.items?.[0];
    if (!it) throw new Error('Không tìm thấy kênh đối thủ.');
    const uploads = it.contentDetails?.relatedPlaylists?.uploads;
    const pl = await apiGet('playlistItems', { part: 'contentDetails', playlistId: uploads, maxResults: '50' }, ytKey);
    const ids: string[] = (pl.items || []).map((x: any) => x.contentDetails?.videoId).filter(Boolean);
    if (!ids.length) throw new Error('Kênh chưa có video công khai.');
    const vd = await apiGet('videos', { part: 'snippet,statistics,contentDetails', id: ids.join(','), maxResults: '50' }, ytKey);
    const all: CompetitorVideo[] = (vd.items || []).map((v: any) => ({
        id: v.id,
        title: v.snippet?.title || '',
        description: v.snippet?.description || '',
        tags: v.snippet?.tags || [],
        thumbnailUrl: v.snippet?.thumbnails?.maxres?.url || v.snippet?.thumbnails?.high?.url || v.snippet?.thumbnails?.medium?.url || '',
        publishedAt: v.snippet?.publishedAt || '',
        durationSec: parseDuration(v.contentDetails?.duration || ''),
        views: parseInt(v.statistics?.viewCount || '0', 10),
        likes: parseInt(v.statistics?.likeCount || '0', 10),
        comments: parseInt(v.statistics?.commentCount || '0', 10),
        ratio: 0,
        breakout: false,
    }));
    const long = all.filter(v => v.durationSec > 180);
    const pool = long.length >= 3 ? long : all;
    const age = (v: CompetitorVideo) => (now - new Date(v.publishedAt).getTime()) / DAY;
    // Fresh uploads have not had time to collect views, so they are neither part of the baseline nor eligible.
    const matured = pool.filter(v => age(v) >= 7);
    const med = median((matured.length ? matured : pool).map(v => v.views));
    pool.forEach(v => { v.fresh = age(v) < 7; v.ratio = med > 0 ? v.views / med : 0; v.breakout = !v.fresh && v.ratio >= 2; });
    const candidates = [...pool].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
    const breakouts = candidates.filter(v => v.breakout);
    let picked = breakouts.slice(0, 3);
    let note = '';
    if (picked.length < 3) {
        const rest = [...(matured.length ? matured : pool)].filter(v => !picked.includes(v)).sort((a, b) => b.ratio - a.ratio);
        note = picked.length
            ? `Chỉ có ${picked.length} video (đăng từ 7 ngày trở lên) đạt từ 2 lần lượt xem thường lệ; đã bổ sung video có tỉ lệ cao nhất.`
            : 'Chưa có video nào (đăng từ 7 ngày trở lên) đạt từ 2 lần lượt xem thường lệ; đã chọn 3 video có tỉ lệ cao nhất.';
        picked = [...picked, ...rest].slice(0, 3);
    }
    return {
        channelId,
        channelTitle: it.snippet?.title || '',
        handle: it.snippet?.customUrl,
        avatarUrl: it.snippet?.thumbnails?.default?.url,
        medianViews: med,
        candidates,
        pickedIds: picked.map(v => v.id),
        note,
    };
};

// ---------- 2. transcripts ----------

/** Tries the server caption endpoint, then lets Gemini transcribe the speech from the public video URL. */
export const fetchTranscript = async (v: CompetitorVideo, apiKeys: ApiKeys, lang = 'vi'): Promise<{ text: string; source: 'auto' | 'ai'; lang?: string }> => {
    const errors: string[] = [];
    try {
        const r = await fetch(`/api/transcript?v=${v.id}&lang=${lang}`);
        const ct = r.headers.get('content-type') || '';
        if (r.ok && ct.includes('json')) {
            const j = await r.json();
            if (j?.text && countWords(j.text) > 100) return { text: j.text, source: 'auto', lang: j.language };
            errors.push('phụ đề quá ngắn');
        } else {
            errors.push(ct.includes('json') ? ((await r.json().catch(() => ({})))?.error || `HTTP ${r.status}`) : `HTTP ${r.status}`);
        }
    } catch (e: any) { errors.push(String(e?.message || e)); }

    if (apiKeys.gemini) {
        try {
            const text = await callAI('gemini', 'gemini-3.5-flash', apiKeys.gemini,
                'Chép lại NGUYÊN VĂN toàn bộ lời thoại (lời người dẫn) của video này theo đúng ngôn ngữ gốc, từ đầu đến cuối. Chỉ xuất lời thoại dạng văn bản, mỗi câu một dòng, không thêm mốc thời gian, không bình luận, không tóm tắt.',
                [], { json: false, youtubeUrl: `https://www.youtube.com/watch?v=${v.id}`, maxTokens: 32000 });
            if (countWords(text) > 100) return { text: text.trim(), source: 'ai' };
            errors.push('Gemini trả về quá ngắn');
        } catch (e: any) { errors.push(`Gemini: ${String(e?.message || e).slice(0, 200)}`); }
    } else errors.push('không có key Gemini');
    throw new Error(`Không lấy được lời thoại tự động (${errors.join('; ')}). Hãy dán lời thoại vào ô bên dưới.`);
};

// ---------- 3. decode ----------

const fmt = (n: number) => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n);
const TRANSCRIPT_LIMIT = 45000;

export const decodeCompetitor = async (scan: { channelTitle: string; medianViews: number }, videos: CompetitorVideo[], ai: AI): Promise<CompetitorDecode> => {
    const apiKey = keyOf(ai);
    const blocks = videos.map((v, i) => `=== VIDEO ${i + 1} (id ${v.id}) ===
Tiêu đề: ${v.title}
Lượt xem: ${fmt(v.views)} (gấp ${v.ratio.toFixed(1)} lần thường lệ) | ${Math.round(v.durationSec / 60)} phút | đăng ${v.publishedAt.slice(0, 10)} | ${fmt(v.likes)} like, ${fmt(v.comments)} bình luận
Tags: ${v.tags.slice(0, 25).join(', ')}
Mô tả:
${v.description.slice(0, 1500)}
Lời thoại (${countWords(v.transcript || '')} chữ):
${(v.transcript || '(không có)').slice(0, TRANSCRIPT_LIMIT)}`).join('\n\n');

    const prompt = `Bạn là biên kịch trưởng và chuyên gia tăng trưởng YouTube. Hãy GIẢI MÃ cách kênh "${scan.channelTitle}" viết kịch bản và đóng gói 3 video bùng nổ gần nhất (view thường lệ của kênh: ${fmt(scan.medianViews)}).
Mục tiêu: hiểu VÌ SAO họ viết được như vậy để người dùng xây một hệ thống viết TỐT HƠN. Mô tả phương pháp ở dạng khái quát; không chép lại câu văn của họ.

${blocks}

Phân tích kỹ: câu mở đầu giữ chân bằng kỹ thuật gì; cấu trúc theo từng phần (tỉ lệ % thời lượng); nhịp kể; giọng văn & độ dài câu; cách truyền kiến thức; cách tạo giải trí (kịch tính, đối thoại, bí ẩn, hài hước); hệ thống giữ chân (vòng lặp tò mò, cliffhanger, lời hứa); cách kết và kêu gọi; công thức tiêu đề, thumbnail (dựa vào tiêu đề và mô tả), mô tả, tags. Sau đó chỉ ra điểm YẾU và cơ hội NÂNG CẤP (chỗ lê thê, thiếu bối cảnh, dữ kiện mỏng, thiếu cảm xúc, kết hụt...).

Chỉ trả về JSON:
{"summary":"","hookFormula":"","structureTemplate":[{"part":"","sharePct":10,"purpose":"","techniques":""}],"pacing":"","voice":"","educationalApproach":"","entertainmentApproach":"","retentionSystem":[""],"endingFormula":"","titleFormula":[""],"thumbnailFormula":[""],"descriptionFormula":"","tagsPattern":"","avgMinutes":20,"weaknesses":[""],"upgradeOpportunities":[""],"perVideo":[{"videoId":"","hook":"","whyItWorked":"","weaknesses":[""]}]}`;
    const j = parseJsonLoose(await callAI(ai.provider, ai.model, apiKey, prompt, [], { maxTokens: 12000 }));
    const avgReal = videos.length ? videos.reduce((s, v) => s + v.durationSec, 0) / videos.length / 60 : 0;
    return {
        summary: str(j.summary),
        hookFormula: str(j.hookFormula),
        structureTemplate: (Array.isArray(j.structureTemplate) ? j.structureTemplate : []).map((p: any) => ({ part: str(p?.part), sharePct: Number(p?.sharePct) || 0, purpose: str(p?.purpose), techniques: str(p?.techniques) })).filter((p: any) => p.part),
        pacing: str(j.pacing), voice: str(j.voice),
        educationalApproach: str(j.educationalApproach), entertainmentApproach: str(j.entertainmentApproach),
        retentionSystem: arr(j.retentionSystem), endingFormula: str(j.endingFormula),
        titleFormula: arr(j.titleFormula), thumbnailFormula: arr(j.thumbnailFormula),
        descriptionFormula: str(j.descriptionFormula), tagsPattern: str(j.tagsPattern),
        avgMinutes: Math.round(avgReal || Number(j.avgMinutes) || 20),
        weaknesses: arr(j.weaknesses), upgradeOpportunities: arr(j.upgradeOpportunities),
        perVideo: (Array.isArray(j.perVideo) ? j.perVideo : []).map((p: any) => ({ videoId: str(p?.videoId), hook: str(p?.hook), whyItWorked: str(p?.whyItWorked), weaknesses: arr(p?.weaknesses) })),
    };
};

/** Suggested length: competitor average +25–50%, rounded to 5 minutes. */
export const suggestMinutes = (avgMinutes: number) => Math.max(10, Math.round((avgMinutes * 1.35) / 5) * 5);

// ---------- 4. upgraded master prompt ----------

export const decodeToText = (d: CompetitorDecode) => [
    `Tóm tắt: ${d.summary}`,
    `Hook: ${d.hookFormula}`,
    `Cấu trúc: ${d.structureTemplate.map(p => `${p.part} (${p.sharePct}%): ${p.purpose} — ${p.techniques}`).join(' | ')}`,
    `Nhịp: ${d.pacing}`, `Giọng: ${d.voice}`,
    `Giáo dục: ${d.educationalApproach}`, `Giải trí: ${d.entertainmentApproach}`,
    `Giữ chân: ${d.retentionSystem.join('; ')}`, `Kết: ${d.endingFormula}`,
    `Tiêu đề: ${d.titleFormula.join('; ')}`, `Thumbnail: ${d.thumbnailFormula.join('; ')}`,
    `Mô tả: ${d.descriptionFormula}`, `Tags: ${d.tagsPattern}`,
    `Điểm yếu đối thủ: ${d.weaknesses.join('; ')}`, `Cơ hội nâng cấp: ${d.upgradeOpportunities.join('; ')}`,
].join('\n');

export const buildEnginePrompts = async (
    decode: CompetitorDecode,
    mine: { name: string; dna?: string },
    settings: { targetMinutes: number; language: 'vi' | 'en' },
    ai: AI,
): Promise<EnginePrompts> => {
    const apiKey = keyOf(ai);
    const words = settings.targetMinutes * WORDS_PER_MINUTE;
    const L = settings.language;
    const langName = L === 'vi' ? 'TIẾNG VIỆT' : 'TIẾNG ANH (American English)';
    const prompt = `${langRule(L)}
Bạn là kiến trúc sư prompt cho kênh YouTube "${mine.name}". Dưới đây là bản GIẢI MÃ phương pháp viết của một kênh đối thủ đang thắng lớn trong cùng ngách.
Hãy viết một PROMPT CHUẨN (master prompt) để AI viết kịch bản cho kênh "${mine.name}": giữ mọi kỹ thuật hiệu quả của đối thủ, khắc phục toàn bộ điểm yếu của họ, và nâng cấp toàn diện:
- Thời lượng ${settings.targetMinutes} phút (~${words} chữ, ${WORDS_PER_MINUTE} chữ/phút) — dài hơn đối thủ (${decode.avgMinutes} phút) nhưng KHÔNG lê thê: thêm chiều sâu, bối cảnh, nhân vật, xung đột, góc nhìn.
- Tính GIÁO DỤC cao hơn: dữ kiện thật, có nguồn, giải thích nguyên nhân – hệ quả, nhiều góc nhìn.
- Tính GIẢI TRÍ cao hơn: hook mạnh hơn, nhiều vòng lặp tò mò, đối thoại, cao trào, cảm xúc.
- Giọng và bản sắc RIÊNG theo DNA kênh, không nhại giọng đối thủ; câu chữ luôn nguyên bản.
- CHỐNG CHUNG CHUNG: mỗi đoạn phải có chi tiết cụ thể (tên, mốc, con số, sự việc, trích dẫn); cấm câu sáo rỗng; mỗi chương có một "khoảnh khắc ồ" có căn cứ; giải thích nguyên nhân, hệ quả và ý nghĩa với khán giả hôm nay.
- CHỐNG LẶP: không lặp ý, ví dụ, hình ảnh, cách mở câu; mỗi chương một cách dẫn chuyện khác (in medias res, góc nhìn nhân vật, đối thoại, giải mã bằng chứng, so sánh với hôm nay...).
- GIỮ CHÂN: vòng lặp tò mò lồng nhau, cứ 60-90 giây mở một câu hỏi mới và trả lời một câu hỏi cũ; nhịp câu thay đổi theo cảm xúc.
- AN TOÀN: đúng sự thật, nêu rõ chỗ còn tranh cãi; không mô tả chi tiết bạo lực; không kích động thù ghét; chủ đề chính trị, lịch sử nhạy cảm trình bày khách quan, phù hợp chính sách YouTube và pháp luật Việt Nam.
- Kênh đối thủ và kênh mình dùng ${langName}: kịch bản viết bằng ${langName}.

DNA KÊNH "${mine.name}":
${(mine.dna || '(chưa có DNA — tự suy ra giọng kể phù hợp ngách)').slice(0, 3000)}

GIẢI MÃ ĐỐI THỦ:
${decodeToText(decode)}

Yêu cầu đầu ra:
- masterPrompt: prompt hoàn chỉnh, chi tiết (1200-2500 chữ), có các mục: VAI TRÒ, MỤC TIÊU, GIỌNG KÊNH, CẤU TRÚC KỊCH BẢN (các phần + % thời lượng + kỹ thuật từng phần), HOOK 30 GIÂY ĐẦU, HỆ THỐNG GIỮ CHÂN, CHUẨN GIÁO DỤC (mật độ chi tiết), CHUẨN GIẢI TRÍ, CHỐNG LẶP & CHỐNG SÁO NGỮ, NÂNG CẤP SO VỚI ĐỐI THỦ, AN TOÀN NỘI DUNG, KẾT & KÊU GỌI, ĐIỀU CẤM. Dùng {{TITLE}} ở chỗ cần tiêu đề video. Không nhắc tên kênh đối thủ.
- outlineTemplate: các phần của kịch bản với sharePct cộng lại = 100.
- titlePrompt: prompt tạo 10 tiêu đề theo công thức đã nâng cấp, dùng {{TITLE}}.
- thumbnailPrompt: quy tắc thumbnail (bố cục, màu, chủ thể, tối đa mấy chữ, vị trí chữ) để tạo ảnh nền tiếng Anh + 2 dòng chữ ngắn.
- packagePrompt: quy tắc viết mô tả (2 dòng đầu, mốc thời gian, kêu gọi), tags (~30% tiếng Anh), hashtag.

NGÔN NGỮ TỪNG TRƯỜNG (bắt buộc):
- masterPrompt, outlineTemplate (part, purpose), titlePrompt, packagePrompt: viết HOÀN TOÀN bằng ${langName}.
- thumbnailPrompt: viết bằng tiếng Anh (dùng cho AI tạo ảnh), nhưng 2 dòng chữ trên thumbnail phải bằng ${langName}.

Chỉ trả về JSON: {"masterPrompt":"","outlineTemplate":[{"part":"","sharePct":10,"purpose":""}],"titlePrompt":"","thumbnailPrompt":"","packagePrompt":""}
${langRule(L)}`;
    let j = parseJsonLoose(await callAI(ai.provider, ai.model, apiKey, prompt, [], { maxTokens: 16000 }));
    if (wrongLanguage(str(j.masterPrompt) + ' ' + str(j.titlePrompt), L)) {
        j = parseJsonLoose(await callAI(ai.provider, ai.model, apiKey, `${prompt}\n\nCÂU TRẢ LỜI TRƯỚC SAI NGÔN NGỮ. ${langRule(L)} Viết lại toàn bộ JSON.`, [], { maxTokens: 16000 }));
    }
    let outline = (Array.isArray(j.outlineTemplate) ? j.outlineTemplate : []).map((p: any) => ({ part: str(p?.part), sharePct: Math.max(1, Number(p?.sharePct) || 0), purpose: str(p?.purpose) })).filter((p: any) => p.part);
    if (!outline.length) outline = decode.structureTemplate.map(p => ({ part: p.part, sharePct: p.sharePct || 10, purpose: p.purpose }));
    const total = outline.reduce((s: number, p: any) => s + p.sharePct, 0) || 1;
    outline = outline.map((p: any) => ({ ...p, sharePct: Math.round((p.sharePct / total) * 100) }));
    const master = str(j.masterPrompt);
    if (master.length < 300) throw new Error('AI trả về Prompt chuẩn quá ngắn, hãy thử lại (nên dùng model mạnh hơn).');
    return { masterPrompt: master, outlineTemplate: outline, titlePrompt: str(j.titlePrompt), thumbnailPrompt: str(j.thumbnailPrompt), packagePrompt: str(j.packagePrompt) };
};

/** Language of a competitor = language of its own titles and transcripts. */
export const competitorLanguage = (videos: { title?: string; transcript?: string; description?: string }[], fallback: Lang = 'vi'): Lang =>
    detectLanguage(videos.flatMap(v => [v.title, (v.transcript || '').slice(0, 3000)]), fallback);

/** Language an engine should use: what its competitor is actually written in. */
export const engineLanguage = (e: ScriptEngine): Lang => competitorLanguage(e.videos || [], e.language);

export const trimVideosForStore = (videos: CompetitorVideo[]): CompetitorVideo[] =>
    videos.map(v => ({ ...v, description: v.description.slice(0, 3000), transcript: (v.transcript || '').slice(0, 2500) }));  // excerpt only: keeps the engine list light

export const UPGRADE_PRESET = `Nâng cấp lên mức AN TOÀN NHẤT và CUỐN HÚT NHẤT, để khán giả không muốn rời một giây vì thông tin quá giá trị:
1. Chống chung chung: bắt buộc mỗi đoạn có chi tiết cụ thể kiểm chứng được (tên, mốc thời gian, con số, sự việc, trích dẫn); cấm câu sáo rỗng; mỗi chương có ít nhất một sự thật bất ngờ có căn cứ.
2. Chống lặp: cấm lặp ý, ví dụ, hình ảnh, cách mở câu; mỗi chương dùng một kỹ thuật dẫn chuyện khác nhau; giới hạn câu hỏi tu từ.
3. Giữ chân: vòng lặp tò mò lồng nhau mỗi 60-90 giây; cliffhanger cuối mỗi chương; nhịp câu thay đổi; dựng cảnh bằng hành động và chi tiết giác quan.
4. Giá trị: giải thích nguyên nhân – hệ quả, kết nối với cuộc sống khán giả hôm nay, để lại một bài học đáng nhớ.
5. An toàn: đúng sự thật, ghi rõ chỗ còn tranh cãi; không mô tả chi tiết bạo lực; không kích động thù ghét; chủ đề chính trị và lịch sử nhạy cảm khách quan, phù hợp chính sách YouTube và pháp luật Việt Nam; nội dung nguyên bản 100%.`;

/** Rewrites the master prompt following the user's instruction (keeps structure and {{TITLE}}). */
export const upgradeMasterPrompt = async (engine: ScriptEngine, current: string, instruction: string, ai: AI): Promise<string> => {
    const apiKey = keyOf(ai);
    const L = engineLanguage(engine);
    const prompt = `${langRule(L)}
Bạn là kiến trúc sư prompt. Dưới đây là PROMPT CHUẨN đang dùng để viết kịch bản cho kênh YouTube "${engine.myChannelName}".
Hãy NÂNG CẤP prompt theo yêu cầu của chủ kênh, giữ nguyên các mục đang tốt, giữ biến {{TITLE}}, không làm prompt ngắn đi trừ khi được yêu cầu.
YÊU CẦU NÂNG CẤP: ${instruction || UPGRADE_PRESET}

PROMPT HIỆN TẠI:
${current}

Prompt sau nâng cấp phải viết HOÀN TOÀN bằng ${L === 'vi' ? 'tiếng Việt' : 'tiếng Anh'} (đúng ngôn ngữ kênh đối thủ).
Chỉ trả về JSON: {"masterPrompt":"<prompt đã nâng cấp>","changes":["thay đổi chính"]}
${langRule(L)}`;
    const j = parseJsonLoose(await callAI(ai.provider, ai.model, apiKey, prompt, [], { maxTokens: 16000 }));
    const out = str(j.masterPrompt);
    if (out.length < 300) throw new Error('AI trả về prompt quá ngắn, hãy thử lại.');
    return out;
};

import { AIProvider, ApiKeys, Project, ProjectStatus } from '../types';
import { callAI, parseJsonLoose } from './aiClient';
import { ScriptEngine, WORDS_PER_MINUTE, countWords } from './competitorEngine';
import { fitDescription, fitTags, normalizeHashtag } from './channelKitService';
import { cleanForTTS } from './ttsClean';

// "Gõ tiêu đề → kịch bản": research, outline, chapter-by-chapter writing, review, packaging.

type AI = { apiKeys: ApiKeys; provider: AIProvider; model: string };

export interface ScriptChapter { title: string; goal: string; keyPoints: string[]; targetWords: number; text: string }
export interface ScriptPackage {
    titles: { title: string; why: string }[];
    bestTitle: string;
    thumbLine1: string;
    thumbLine2: string;
    thumbnailImagePrompt: string;
    description: string;
    hashtags: string[];
    tags: string[];
    pinnedComment: string;
}
export interface ScriptDraft {
    id: string;
    engineId: string;
    channelId: string;
    ideaId?: string;
    title: string;
    brief?: string;
    targetMinutes: number;
    createdAt: string;
    research: string;
    hook: string;
    chapters: ScriptChapter[];
    review: string[];
    pack?: ScriptPackage;
}

export type WriterStage = 'research' | 'outline' | 'write' | 'review' | 'package' | 'done';

const keyOf = (ai: AI) => {
    const k = (ai.apiKeys as any)[ai.provider];
    if (!k) throw new Error(`Chưa có API key cho ${ai.provider}. Vào Cài đặt để nhập.`);
    return k;
};
const arr = (x: any): string[] => Array.isArray(x) ? x.map(v => String(v ?? '').trim()).filter(Boolean) : [];
const str = (x: any) => String(x ?? '').trim();

/** Rules added by the app to every writing call (independent of how the master prompt was edited). */
export const SYSTEM_WRITING_RULES = (lang: 'vi' | 'en') => `[QUY TẮC HỆ THỐNG — LUÔN ÁP DỤNG]
1. Nội dung NGUYÊN BẢN của kênh: không chép, không diễn đạt sát câu chữ của bất kỳ kênh nào khác.
2. Dữ kiện phải đúng sự thật; chỗ nào chưa chắc chắn thì nói rõ là giả thuyết/tranh cãi, không bịa số liệu, tên, ngày.
3. Văn bản sẽ đưa THẲNG vào công cụ đọc giọng (TTS), nên phải SẠCH 100%: mỗi câu một dòng; không tiêu đề chương, không nhãn (Hook:, Người dẫn:, Chương 1:...), không gạch đầu dòng, không markdown, không emoji; không ghi chú, không chỉ dẫn hình ảnh/âm thanh/nhạc nền, không chú thích trong ngoặc.
4. ${lang === 'vi' ? 'Mọi con số, năm, ngày tháng, phần trăm, số La Mã đều viết thành chữ tiếng Việt (ví dụ: năm một nghìn chín trăm năm mươi tư, hai mươi phần trăm, thế kỷ mười lăm); viết đầy đủ, không viết tắt (Thành phố Hồ Chí Minh, không viết TP.HCM).' : 'Write every number, year, date and percentage as words; no abbreviations.'}
5. Chỉ xuất lời thoại người dẫn, không hỏi lại, không giải thích việc mình đang làm.`;

const fill = (tpl: string, title: string) => (tpl || '').replace(/\{\{\s*TITLE\s*\}\}/g, title);

// ---- stage 1: research ----
export const researchTopic = async (title: string, brief: string | undefined, engine: ScriptEngine, ai: AI): Promise<{ text: string; grounded: boolean }> => {
    const useGemini = !!ai.apiKeys.gemini;
    const prompt = `Bạn là nhà nghiên cứu cho kênh YouTube "${engine.myChannelName}". Hãy nghiên cứu thật kỹ đề tài video: "${title}".
${brief ? `Định hướng: ${brief}\n` : ''}Viết báo cáo tư liệu 1500-2500 chữ bằng ${engine.language === 'vi' ? 'tiếng Việt' : 'tiếng Anh'}: bối cảnh, mốc thời gian chính xác, nhân vật, diễn biến, số liệu, nguyên nhân – hệ quả, các góc nhìn khác nhau, chi tiết ít người biết nhưng có nguồn, những điểm còn tranh cãi. Cuối báo cáo liệt kê nguồn tham khảo.`;
    if (useGemini) {
        try {
            const text = await callAI('gemini', 'gemini-2.5-flash', ai.apiKeys.gemini, prompt, [], { json: false, googleSearch: true, maxTokens: 8000 });
            if (countWords(text) > 200) return { text, grounded: true };
        } catch (e) { console.warn('grounded research failed, falling back', e); }
    }
    const text = await callAI(ai.provider, ai.model, keyOf(ai), prompt, [], { json: false, maxTokens: 8000 });
    return { text, grounded: false };
};

// ---- stage 2: outline ----
export const outlineScript = async (title: string, brief: string | undefined, research: string, engine: ScriptEngine, targetMinutes: number, ai: AI): Promise<{ hook: string; chapters: ScriptChapter[] }> => {
    const words = targetMinutes * WORDS_PER_MINUTE;
    const prompt = `${fill(engine.prompts.masterPrompt, title)}

---
NHIỆM VỤ LÚC NÀY: lập DÀN Ý cho video "${title}" dài ${targetMinutes} phút (~${words} chữ).
${brief ? `Định hướng thêm: ${brief}\n` : ''}Khung phần gợi ý (tỉ lệ thời lượng): ${engine.prompts.outlineTemplate.map(p => `${p.part} ${p.sharePct}% (${p.purpose})`).join(' | ')}
Chia thành 5-9 chương; mỗi chương có tiêu đề, mục tiêu cảm xúc/kiến thức, 3-6 ý chính lấy từ tư liệu, và số chữ (tổng ≈ ${words}).
TƯ LIỆU:
${research.slice(0, 20000)}

Chỉ trả về JSON: {"hook":"ý tưởng hook 30 giây đầu","chapters":[{"title":"","goal":"","keyPoints":[""],"words":800}]}`;
    const j = parseJsonLoose(await callAI(ai.provider, ai.model, keyOf(ai), prompt, [], { maxTokens: 6000 }));
    let chapters: ScriptChapter[] = (Array.isArray(j.chapters) ? j.chapters : []).map((c: any) => ({
        title: str(c?.title), goal: str(c?.goal), keyPoints: arr(c?.keyPoints), targetWords: Math.max(150, Number(c?.words) || 0), text: '',
    })).filter((c: ScriptChapter) => c.title);
    if (!chapters.length) throw new Error('AI không lập được dàn ý, hãy thử lại.');
    const sum = chapters.reduce((s, c) => s + c.targetWords, 0) || 1;
    chapters = chapters.map(c => ({ ...c, targetWords: Math.round((c.targetWords / sum) * words) }));
    return { hook: str(j.hook), chapters };
};

// ---- stage 3: write one chapter ----
export const writeChapter = async (draft: ScriptDraft, index: number, engine: ScriptEngine, ai: AI, extraNote = ''): Promise<string> => {
    const ch = draft.chapters[index];
    const prev = index > 0 ? draft.chapters[index - 1].text : '';
    const isFirst = index === 0, isLast = index === draft.chapters.length - 1;
    const base = `${fill(engine.prompts.masterPrompt, draft.title)}

${SYSTEM_WRITING_RULES(engine.language)}

---
VIDEO: "${draft.title}" — tổng ${draft.targetMinutes} phút, ${draft.chapters.length} chương.
${draft.brief ? `Định hướng: ${draft.brief}\n` : ''}Hook đã chốt: ${draft.hook}
DÀN Ý: ${draft.chapters.map((c, i) => `${i + 1}. ${c.title} — ${c.goal}`).join(' | ')}
TƯ LIỆU (chỉ dùng dữ kiện có ở đây hoặc kiến thức chắc chắn):
${draft.research.slice(0, 14000)}
${prev ? `\nĐOẠN CUỐI CHƯƠNG TRƯỚC (viết tiếp liền mạch, không lặp lại):\n${prev.slice(-1500)}\n` : ''}
NHIỆM VỤ: viết TRỌN chương ${index + 1}/${draft.chapters.length}: "${ch.title}".
Mục tiêu: ${ch.goal}
Ý chính: ${ch.keyPoints.join('; ')}
Độ dài: khoảng ${ch.targetWords} chữ (không ít hơn ${Math.round(ch.targetWords * 0.9)}).
${isFirst ? 'Đây là chương mở đầu: bắt đầu NGAY bằng hook 30 giây cực mạnh, không chào hỏi dài dòng.' : 'Không chào lại, không tóm tắt lại chương trước.'}
${isLast ? 'Đây là chương cuối: cao trào – kết lắng đọng, bài học, kêu gọi đăng ký tự nhiên, gợi mở video tiếp theo.' : 'Kết chương bằng một câu móc nối khiến người xem phải xem tiếp.'}
${extraNote ? `Yêu cầu sửa: ${extraNote}` : ''}
Chỉ xuất lời thoại của chương này.`;
    let text = (await callAI(ai.provider, ai.model, keyOf(ai), base, [], { json: false, maxTokens: 16000 })).trim();
    // one top-up if the model stopped far too short
    if (countWords(text) < ch.targetWords * 0.7) {
        const more = await callAI(ai.provider, ai.model, keyOf(ai), `${base}\n\nPHẦN ĐÃ VIẾT (quá ngắn, cần viết TIẾP thêm khoảng ${ch.targetWords - countWords(text)} chữ, nối liền mạch, không lặp):\n${text.slice(-3000)}`, [], { json: false, maxTokens: 12000 });
        text = `${text}\n${more.trim()}`;
    }
    return cleanForTTS(cleanScript(text), engine.language);
};

/** Removes markdown/headers the model may still add. */
export const cleanScript = (t: string) => t
    .replace(/^```[a-z]*\n?|```$/gim, '')
    .split('\n')
    .map(l => l.replace(/^\s*(#{1,6}\s+|[-*•]\s+|\*\*|__)/, '').replace(/\*\*|__/g, '').trimEnd())
    .filter(l => !/^\s*(chương|chapter|phần)\s*\d+\s*[:.\-–]/i.test(l) || l.length > 60)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

// ---- stage 4: review ----
export const reviewScript = async (draft: ScriptDraft, engine: ScriptEngine, ai: AI): Promise<string[]> => {
    const full = draft.chapters.map((c, i) => `[Chương ${i + 1}: ${c.title}]\n${c.text}`).join('\n\n');
    const prompt = `Bạn là biên tập viên trưởng kiêm người kiểm chứng sử liệu. Đọc kịch bản video "${draft.title}" của kênh "${engine.myChannelName}" và liệt kê tối đa 12 vấn đề CỤ THỂ cần sửa (ghi rõ chương): sai/không chắc về dữ kiện, chỗ lặp ý, chuyển chương gượng, đoạn nhạt cần tăng kịch tính, câu khó đọc với giọng AI, rủi ro chính sách YouTube (bạo lực chi tiết, thông tin sai lệch, nội dung nhạy cảm chính trị). Nếu ổn, ghi điểm mạnh.
TƯ LIỆU THAM CHIẾU:
${draft.research.slice(0, 8000)}
KỊCH BẢN:
${full.slice(0, 90000)}
Chỉ trả về JSON: {"issues":["Chương 2: ..."]}`;
    const j = parseJsonLoose(await callAI(ai.provider, ai.model, keyOf(ai), prompt, [], { maxTokens: 4000 }));
    return arr(j.issues);
};

// ---- stage 5: packaging ----
export const packageScript = async (draft: ScriptDraft, engine: ScriptEngine, ai: AI): Promise<ScriptPackage> => {
    const words = draft.chapters.reduce((s, c) => s + countWords(c.text), 0);
    let minute = 0;
    const chapterTimes = draft.chapters.map(c => { const at = minute; minute += countWords(c.text) / WORDS_PER_MINUTE; return `${String(Math.floor(at)).padStart(2, '0')}:00 ${c.title}`; });
    const prompt = `Bạn là chuyên gia đóng gói YouTube cho kênh "${engine.myChannelName}".
CÔNG THỨC TIÊU ĐỀ: ${fill(engine.prompts.titlePrompt, draft.title)}
CÔNG THỨC THUMBNAIL: ${engine.prompts.thumbnailPrompt}
QUY TẮC MÔ TẢ/TAGS/HASHTAG: ${engine.prompts.packagePrompt}

Video: "${draft.title}" (~${Math.round(words / WORDS_PER_MINUTE)} phút). Mốc chương gợi ý:
${chapterTimes.join('\n')}
Mở đầu kịch bản:
${draft.chapters[0]?.text.slice(0, 2500)}

Yêu cầu:
- titles: 10 tiêu đề (≤ 70 ký tự, không giật tít sai sự thật), chọn bestTitle.
- thumbLine1/thumbLine2: 2 dòng chữ thumbnail cực ngắn (mỗi dòng ≤ 4 từ), ${engine.language === 'vi' ? 'tiếng Việt có dấu' : 'English'}.
- thumbnailImagePrompt: prompt TIẾNG ANH tạo ảnh nền 16:9 KHÔNG có chữ, để trống vùng đặt chữ, theo công thức thumbnail.
- description: ≤ 850 ký tự, 2 dòng đầu chứa từ khóa, có mốc thời gian, kêu gọi đăng ký; không chèn hashtag.
- hashtags: 3-5 (trộn ${engine.language === 'vi' ? 'tiếng Việt không dấu và tiếng Anh' : 'English'}).
- tags: 20-30 tags (~30% tiếng Anh nếu kênh tiếng Việt).
- pinnedComment: bình luận ghim gợi thảo luận.
Chỉ trả về JSON: {"titles":[{"title":"","why":""}],"bestTitle":"","thumbLine1":"","thumbLine2":"","thumbnailImagePrompt":"","description":"","hashtags":[""],"tags":[""],"pinnedComment":""}`;
    const j = parseJsonLoose(await callAI(ai.provider, ai.model, keyOf(ai), prompt, [], { maxTokens: 6000 }));
    const titles = (Array.isArray(j.titles) ? j.titles : []).map((t: any) => typeof t === 'string' ? { title: t, why: '' } : { title: str(t?.title), why: str(t?.why) }).filter((t: any) => t.title).slice(0, 10);
    const hashtags = Array.from(new Set(arr(j.hashtags).map(normalizeHashtag).filter(h => h.length > 2))).slice(0, 5);
    return {
        titles,
        bestTitle: str(j.bestTitle) || titles[0]?.title || draft.title,
        thumbLine1: str(j.thumbLine1), thumbLine2: str(j.thumbLine2),
        thumbnailImagePrompt: str(j.thumbnailImagePrompt),
        description: fitDescription(str(j.description).replace(/(^|\s)#[^\s#]+/g, ' ').trim(), 1000 - hashtags.join(' ').length - 2),
        hashtags,
        tags: fitTags(arr(j.tags)),
        pinnedComment: str(j.pinnedComment),
    };
};

/** Final script for the TTS tool: clean text only, one sentence per line, numbers as words. */
export const draftScriptText = (d: ScriptDraft, lang: 'vi' | 'en' = 'vi') => cleanForTTS(d.chapters.map(c => c.text).filter(Boolean).join('\n'), lang);

export const newDraft = (engine: ScriptEngine, title: string, brief: string, minutes: number, ideaId?: string): ScriptDraft => ({
    id: `draft-${Date.now()}`, engineId: engine.id, channelId: engine.myChannelId, ideaId,
    title: title.trim(), brief: brief.trim(), targetMinutes: minutes, createdAt: new Date().toISOString(),
    research: '', hook: '', chapters: [], review: [],
});

export interface PipelineHooks {
    onUpdate: (d: ScriptDraft) => void;
    onStage: (stage: WriterStage, message: string) => void;
    shouldStop: () => boolean;
    onGrounded?: (grounded: boolean) => void;
}

export class StopError extends Error { constructor() { super('STOP'); } }

/** Runs (or resumes) the whole title → script pipeline. Each finished part is reported through onUpdate. */
export const runScriptPipeline = async (start: ScriptDraft, engine: ScriptEngine, ai: AI, h: PipelineHooks): Promise<ScriptDraft> => {
    let d = start;
    const save = (x: ScriptDraft) => { d = x; h.onUpdate(x); };
    const check = () => { if (h.shouldStop()) throw new StopError(); };
    if (!d.research) {
        h.onStage('research', 'AI đang tra cứu tư liệu thật…');
        const r = await researchTopic(d.title, d.brief, engine, ai);
        h.onGrounded?.(r.grounded);
        save({ ...d, research: r.text });
    }
    check();
    if (!d.chapters.length) {
        h.onStage('outline', 'AI đang lập dàn ý…');
        const o = await outlineScript(d.title, d.brief, d.research, engine, d.targetMinutes, ai);
        save({ ...d, hook: o.hook, chapters: o.chapters });
    }
    for (let i = 0; i < d.chapters.length; i++) {
        if (d.chapters[i].text) continue;
        check();
        h.onStage('write', `Đang viết chương ${i + 1}/${d.chapters.length}: ${d.chapters[i].title}`);
        const text = await writeChapter(d, i, engine, ai);
        save({ ...d, chapters: d.chapters.map((c, k) => k === i ? { ...c, text } : c) });
    }
    check();
    if (!d.review.length) {
        h.onStage('review', 'AI đang rà soát dữ kiện và độ cuốn…');
        try { save({ ...d, review: await reviewScript(d, engine, ai) }); } catch (e) { console.warn('review failed', e); }
    }
    if (!d.pack) {
        h.onStage('package', 'AI đang đóng gói tiêu đề, thumbnail, mô tả, tags…');
        save({ ...d, pack: await packageScript(d, engine, ai) });
    }
    h.onStage('done', '');
    return d;
};
export const draftWords = (d: ScriptDraft) => d.chapters.reduce((s, c) => s + countWords(c.text), 0);

/** Builds a Project from a finished draft (script cleaned for TTS). */
export const draftToProject = (draft: ScriptDraft, lang: 'vi' | 'en', thumbnailData = ''): Project => {
    const pk = draft.pack;
    const script = draftScriptText(draft, lang);
    return {
        id: `local_${Date.now()}`,
        channelId: draft.channelId,
        projectName: draft.title,
        publishDateTime: new Date().toISOString(),
        status: ProjectStatus.Idea,
        videoTitle: pk?.bestTitle || draft.title,
        thumbnailData,
        description: pk ? `${pk.description}\n\n${pk.hashtags.join(' ')}`.trim() : '',
        tags: pk?.tags || [],
        pinnedComment: pk?.pinnedComment || '',
        communityPost: '', facebookPost: '', youtubeLink: '',
        script,
        thumbnailPrompt: pk ? `${pk.thumbnailImagePrompt}\n\nCHỮ TRÊN THUMBNAIL: ${pk.thumbLine1} / ${pk.thumbLine2}` : '',
        voiceoverScript: script,
        seoMetadata: pk ? `TIÊU ĐỀ GỢI Ý:\n${pk.titles.map(t => `- ${t.title}`).join('\n')}\n\nCHỮ THUMBNAIL: ${pk.thumbLine1} / ${pk.thumbLine2}${draft.review.length ? `\n\nGHI CHÚ RÀ SOÁT:\n${draft.review.map(r => `- ${r}`).join('\n')}` : ''}` : '',
        storage: 'local',
    };
};

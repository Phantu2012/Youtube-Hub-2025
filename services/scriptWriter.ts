import { AIProvider, ApiKeys, Project, ProjectStatus } from '../types';
import { callAI, parseJsonLoose } from './aiClient';
import { ScriptEngine, WORDS_PER_MINUTE, countWords } from './competitorEngine';
import { fitDescription, fitTags, normalizeHashtag } from './channelKitService';
import { cleanForTTS } from './ttsClean';
import { analyseChapter, needsRevision, revisionNotes, usedOpeners, VI_CLICHES, EN_CLICHES } from './scriptQuality';

// "Gõ tiêu đề → kịch bản": research, outline, chapter-by-chapter writing, review, packaging.

type AI = { apiKeys: ApiKeys; provider: AIProvider; model: string };

export interface ScriptChapter { title: string; goal: string; keyPoints: string[]; targetWords: number; text: string }
export interface ScriptPackage {
    titles: { title: string; why: string }[];
    bestTitle: string;
    thumbLine1: string;
    thumbLine2: string;
    thumbnailImagePrompt: string;
    thumbnailFullPrompt?: string;   // background prompt + headline spec, ready for image tools that draw text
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
export const SYSTEM_WRITING_RULES = (lang: 'vi' | 'en') => `[QUY TẮC HỆ THỐNG — LUÔN ÁP DỤNG, ƯU TIÊN CAO NHẤT]

A. GIÁ TRỊ THÔNG TIN (chống chung chung)
1. Mỗi đoạn ba đến năm câu phải có ít nhất MỘT chi tiết cụ thể kiểm chứng được: tên người, địa danh, mốc thời gian, con số, trích dẫn từ nguồn, hoặc một sự việc cụ thể. Không có chi tiết thì không viết đoạn đó.
2. Cấm câu nói chung chung không mang thông tin (kiểu "đây là một sự kiện quan trọng", "điều này đã thay đổi tất cả"). Thay bằng: cái gì đã thay đổi, thay đổi cho ai, bao nhiêu, khi nào.
3. "Cho thấy" thay vì "kể lể": dựng cảnh bằng hành động, đồ vật, âm thanh, quyết định của nhân vật; để khán giả tự rút ra kết luận.
4. Mỗi chương phải có ít nhất một "khoảnh khắc ồ": một sự thật ít người biết, một nghịch lý, một chi tiết đảo ngược hiểu biết phổ biến, có căn cứ.
5. Giải thích NGUYÊN NHÂN và HỆ QUẢ, không chỉ liệt kê sự kiện. Đặt sự kiện trong bức tranh lớn để khán giả hiểu vì sao nó quan trọng với họ hôm nay.

B. GIỮ CHÂN (khán giả không muốn rời một giây)
6. Cứ khoảng sáu mươi đến chín mươi giây lời đọc lại mở một câu hỏi hoặc lời hứa mới, và trả lời một câu hỏi đã mở trước đó (vòng lặp tò mò lồng nhau).
7. Xen kẽ nhịp: câu ngắn dồn dập ở cao trào; câu dài, giàu hình ảnh ở đoạn dựng bối cảnh. Đổi góc nhìn (nhân vật, người chứng kiến, kẻ thù, hậu thế) để làm mới cảm xúc.
8. Không bao giờ để hai chương liên tiếp có cùng cấu trúc. Không mở hai đoạn liền nhau theo cùng một kiểu.

C. CHỐNG LẶP
9. Không lặp lại ý, câu, ví dụ, so sánh hay hình ảnh đã dùng ở chương trước. Không tóm tắt lại điều đã nói.
10. Đa dạng cách mở câu; không mở nhiều câu bằng cùng một cụm từ. Không lạm dụng câu hỏi tu từ (tối đa hai câu cho mỗi chương).
11. Tránh tuyệt đối các sáo ngữ: ${(lang === 'vi' ? VI_CLICHES : EN_CLICHES).slice(0, 26).map(c => `"${c}"`).join(', ')}.

D. AN TOÀN (YouTube và pháp luật)
12. Dữ kiện phải đúng; chỗ chưa chắc chắn hoặc còn tranh cãi phải nói rõ là giả thuyết, nêu các quan điểm, không bịa số liệu, tên, ngày, lời nói.
13. Không mô tả chi tiết bạo lực, tra tấn, máu me hay cách thức gây hại; nói về chiến tranh, tội ác ở mức sự kiện và hậu quả.
14. Không kích động thù ghét dân tộc, tôn giáo, giới tính; không xúc phạm cá nhân, tổ chức. Chủ đề chính trị, chủ quyền, lịch sử nhạy cảm: trình bày khách quan, theo sử liệu chính thống, không xuyên tạc, phù hợp pháp luật Việt Nam.
15. Không đưa lời khuyên y tế, tài chính, pháp lý như chỉ dẫn; không hứa hẹn kết quả.
16. Nội dung NGUYÊN BẢN của kênh: không chép, không diễn đạt sát câu chữ của bất kỳ kênh nào khác.

E. ĐỊNH DẠNG CHO GIỌNG ĐỌC (TTS)
17. Văn bản đưa THẲNG vào công cụ đọc giọng nên phải SẠCH 100%: mỗi câu một dòng; không tiêu đề chương, không nhãn (Hook:, Người dẫn:, Chương 1:...), không gạch đầu dòng, không markdown, không emoji; không ghi chú, không chỉ dẫn hình ảnh, âm thanh, nhạc nền, không chú thích trong ngoặc.
18. ${lang === 'vi' ? 'Mọi con số, năm, ngày tháng, phần trăm, số La Mã đều viết thành chữ tiếng Việt (ví dụ: năm một nghìn chín trăm năm mươi tư, hai mươi phần trăm, thế kỷ mười lăm); viết đầy đủ, không viết tắt (Thành phố Hồ Chí Minh, không viết TP.HCM).' : 'Write every number, year, date and percentage as words; no abbreviations.'}
19. Chỉ xuất lời thoại người dẫn, không hỏi lại, không giải thích việc mình đang làm.`;

const fill = (tpl: string, title: string) => (tpl || '').replace(/\{\{\s*TITLE\s*\}\}/g, title);

export { langRule, wrongLanguage } from './langDetect';
import { thumbFullPrompt, thumbStyleBrief } from './thumbStyle';
import { langRule, wrongLanguage } from './langDetect';

// ---- stage 1: research ----
export const researchTopic = async (title: string, brief: string | undefined, engine: ScriptEngine, ai: AI): Promise<{ text: string; grounded: boolean }> => {
    const useGemini = !!ai.apiKeys.gemini;
    const prompt = `${langRule(engine.language)}
Bạn là nhà nghiên cứu cho kênh YouTube "${engine.myChannelName}". Hãy nghiên cứu thật kỹ đề tài video: "${title}".
${brief ? `Định hướng: ${brief}\n` : ''}Viết báo cáo tư liệu 2000-3000 chữ bằng ${engine.language === 'vi' ? 'tiếng Việt' : 'tiếng Anh'}, gồm các phần:
1. BỐI CẢNH và DÒNG THỜI GIAN chính xác (ngày, tháng, năm, địa điểm).
2. NHÂN VẬT: ai, vai trò, động cơ, những quyết định then chốt, lời nói được ghi chép (có nguồn).
3. KHO CHI TIẾT ĐẮT GIÁ: ít nhất 30 chi tiết cụ thể, đánh số, mỗi dòng một chi tiết (con số, sự việc nhỏ, đồ vật, thời tiết, khoảng cách, giá cả, lời trích...) — đây là nguyên liệu để kịch bản không chung chung.
4. ĐIỀU ÍT NGƯỜI BIẾT / NGHỊCH LÝ: ít nhất 6 sự thật bất ngờ có căn cứ.
5. NGUYÊN NHÂN – HỆ QUẢ và ý nghĩa đối với ngày nay.
6. CÁC GÓC NHÌN KHÁC NHAU và điểm còn tranh cãi (ghi rõ là tranh cãi).
7. NGUỒN THAM KHẢO.
Không bịa đặt; chi tiết nào không chắc chắn thì ghi "(chưa kiểm chứng)".`;
    if (useGemini) {
        try {
            const text = await callAI('gemini', ai.provider === 'gemini' ? ai.model : 'gemini-3.5-flash', ai.apiKeys.gemini, prompt, [], { json: false, googleSearch: true, maxTokens: 8000 });
            if (countWords(text) > 200) return { text, grounded: true };
        } catch (e) { console.warn('grounded research failed, falling back', e); }
    }
    const text = await callAI(ai.provider, ai.model, keyOf(ai), prompt, [], { json: false, maxTokens: 8000 });
    return { text, grounded: false };
};

// ---- stage 2: outline ----
export const outlineScript = async (title: string, brief: string | undefined, research: string, engine: ScriptEngine, targetMinutes: number, ai: AI): Promise<{ hook: string; chapters: ScriptChapter[] }> => {
    const words = targetMinutes * WORDS_PER_MINUTE;
    const prompt = `${langRule(engine.language)}

${fill(engine.prompts.masterPrompt, title)}

---
NHIỆM VỤ LÚC NÀY: lập DÀN Ý cho video "${title}" dài ${targetMinutes} phút (~${words} chữ).
${brief ? `Định hướng thêm: ${brief}\n` : ''}Khung phần gợi ý (tỉ lệ thời lượng): ${engine.prompts.outlineTemplate.map(p => `${p.part} ${p.sharePct}% (${p.purpose})`).join(' | ')}
Chia thành 5-9 chương; mỗi chương có tiêu đề, mục tiêu cảm xúc/kiến thức, 4-7 ý chính, và số chữ (tổng ≈ ${words}).
Bắt buộc cho từng chương:
- Ý chính phải là CHI TIẾT CỤ THỂ lấy từ tư liệu (tên, mốc thời gian, con số, sự việc), không ghi ý chung chung. Mỗi chi tiết của "kho chi tiết" chỉ được giao cho MỘT chương, không chương nào trùng chi tiết.
- Một "khoảnh khắc ồ" (sự thật bất ngờ) riêng cho chương đó, ghi trong keyPoints với tiền tố "BẤT NGỜ:".
- Một câu hỏi bỏ ngỏ cuối chương để móc sang chương sau, ghi trong keyPoints với tiền tố "MÓC:".
- Mỗi chương dùng một cách dẫn chuyện khác nhau (cảnh mở in medias res, góc nhìn nhân vật, đối thoại, so sánh với hôm nay, đếm ngược, giải mã bằng chứng...).
TƯ LIỆU:
${research.slice(0, 20000)}

Chỉ trả về JSON: {"hook":"ý tưởng hook 30 giây đầu","chapters":[{"title":"","goal":"","keyPoints":[""],"words":800}]}
${langRule(engine.language)}`;
    const j = parseJsonLoose(await callAI(ai.provider, ai.model, keyOf(ai), prompt, [], { maxTokens: 9000 }));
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
    const base = `${langRule(engine.language)}

${fill(engine.prompts.masterPrompt, draft.title)}

${SYSTEM_WRITING_RULES(engine.language)}

---
VIDEO: "${draft.title}" — tổng ${draft.targetMinutes} phút, ${draft.chapters.length} chương.
${draft.brief ? `Định hướng: ${draft.brief}\n` : ''}Hook đã chốt: ${draft.hook}
DÀN Ý: ${draft.chapters.map((c, i) => `${i + 1}. ${c.title} — ${c.goal}`).join(' | ')}
TƯ LIỆU (chỉ dùng dữ kiện có ở đây hoặc kiến thức chắc chắn):
${draft.research.slice(0, 14000)}
${prev ? `\nĐOẠN CUỐI CHƯƠNG TRƯỚC (viết tiếp liền mạch, không lặp lại):\n${prev.slice(-1500)}\n` : ''}${index > 0 ? `\nĐÃ KỂ Ở CÁC CHƯƠNG TRƯỚC (TUYỆT ĐỐI không kể lại, không dùng lại chi tiết này): ${draft.chapters.slice(0, index).map((c, i) => `chương ${i + 1}: ${c.keyPoints.join('; ')}`).join(' || ').slice(0, 3000)}\n` : ''}${usedOpeners(draft.chapters.slice(0, index).map(c => c.text)).length ? `CÁCH MỞ CÂU ĐÃ DÙNG NHIỀU (không dùng nữa): ${usedOpeners(draft.chapters.slice(0, index).map(c => c.text)).map(o => `"${o}…"`).join(', ')}\n` : ''}
NHIỆM VỤ: viết TRỌN chương ${index + 1}/${draft.chapters.length}: "${ch.title}".
Mục tiêu: ${ch.goal}
Ý chính: ${ch.keyPoints.join('; ')}
Độ dài: khoảng ${ch.targetWords} chữ (không ít hơn ${Math.round(ch.targetWords * 0.9)}).
${isFirst ? 'Đây là chương mở đầu: bắt đầu NGAY bằng hook 30 giây cực mạnh, không chào hỏi dài dòng.' : 'Không chào lại, không tóm tắt lại chương trước.'}
${isLast ? 'Đây là chương cuối: cao trào – kết lắng đọng, bài học, kêu gọi đăng ký tự nhiên, gợi mở video tiếp theo.' : 'Kết chương bằng một câu móc nối khiến người xem phải xem tiếp.'}
${extraNote ? `Yêu cầu sửa: ${extraNote}` : ''}
Chỉ xuất lời thoại của chương này.
${langRule(engine.language)}`;
    let text = (await callAI(ai.provider, ai.model, keyOf(ai), base, [], { json: false, maxTokens: 16000 })).trim();
    if (wrongLanguage(text, engine.language)) {
        // the model drifted into the wrong language: ask again, explicitly
        text = (await callAI(ai.provider, ai.model, keyOf(ai), `${base}\n\nYOUR PREVIOUS ANSWER WAS IN THE WRONG LANGUAGE. ${langRule(engine.language)} Rewrite the whole chapter now.`, [], { json: false, maxTokens: 16000 })).trim();
    }
    // one top-up if the model stopped far too short
    if (countWords(text) < ch.targetWords * 0.7) {
        const more = await callAI(ai.provider, ai.model, keyOf(ai), `${base}\n\nPHẦN ĐÃ VIẾT (quá ngắn, cần viết TIẾP thêm khoảng ${ch.targetWords - countWords(text)} chữ, nối liền mạch, không lặp):\n${text.slice(-3000)}`, [], { json: false, maxTokens: 12000 });
        text = `${text}\n${more.trim()}`;
    }
    text = cleanForTTS(cleanScript(text), engine.language);

    // quality gate: repetition, clichés, vagueness → one targeted rewrite
    const previous = draft.chapters.slice(0, index).map(c => c.text);
    const report = analyseChapter(text, previous, engine.language);
    if (needsRevision(report)) {
        const fix = `${base}

BẢN NHÁP CHƯƠNG NÀY (cần SỬA, giữ độ dài và mạch truyện):
${text}

LỖI CHẤT LƯỢNG PHÁT HIỆN TỰ ĐỘNG:
${revisionNotes(report)}

Hãy viết lại TOÀN BỘ chương đã sửa hết các lỗi trên: thay câu lặp và câu chung chung bằng chi tiết cụ thể mới từ tư liệu, đa dạng cách mở câu, bỏ sáo ngữ. Chỉ xuất lời thoại.`;
        try {
            const revised = cleanForTTS(cleanScript((await callAI(ai.provider, ai.model, keyOf(ai), fix, [], { json: false, maxTokens: 16000 })).trim()), engine.language);
            if (countWords(revised) >= ch.targetWords * 0.7 && analyseChapter(revised, previous, engine.language).score >= report.score) text = revised;
        } catch (e) { console.warn('quality rewrite failed', e); }
    }
    return text;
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
    const prompt = `Bạn là biên tập viên trưởng kiêm người kiểm chứng sử liệu. Đọc kịch bản video "${draft.title}" của kênh "${engine.myChannelName}" và liệt kê tối đa 12 vấn đề CỤ THỂ cần sửa (ghi rõ chương): sai/không chắc về dữ kiện, chỗ lặp ý hoặc lặp cách viết, đoạn chung chung thiếu chi tiết, chuyển chương gượng, đoạn nhạt cần tăng kịch tính, câu khó đọc với giọng AI, rủi ro chính sách YouTube (bạo lực chi tiết, thông tin sai lệch, nội dung nhạy cảm chính trị). Nếu ổn, ghi điểm mạnh.
TƯ LIỆU THAM CHIẾU:
${draft.research.slice(0, 8000)}
KỊCH BẢN:
${full.slice(0, 90000)}
Chỉ trả về JSON: {"issues":["Chương 2: ..."]}
(Ghi chú rà soát viết bằng tiếng Việt cho chủ kênh đọc.)`;
    const j = parseJsonLoose(await callAI(ai.provider, ai.model, keyOf(ai), prompt, [], { maxTokens: 4000 }));
    return arr(j.issues);
};

// ---- stage 5: packaging ----
export const packageScript = async (draft: ScriptDraft, engine: ScriptEngine, ai: AI): Promise<ScriptPackage> => {
    const words = draft.chapters.reduce((s, c) => s + countWords(c.text), 0);
    let minute = 0;
    const chapterTimes = draft.chapters.map(c => { const at = minute; minute += countWords(c.text) / WORDS_PER_MINUTE; return `${String(Math.floor(at)).padStart(2, '0')}:00 ${c.title}`; });
    const prompt = `${langRule(engine.language)}
Bạn là chuyên gia đóng gói YouTube cho kênh "${engine.myChannelName}".
CÔNG THỨC TIÊU ĐỀ: ${fill(engine.prompts.titlePrompt, draft.title)}
${engine.thumbStyle ? thumbStyleBrief(engine.thumbStyle) : `CÔNG THỨC THUMBNAIL: ${engine.prompts.thumbnailPrompt}`}
QUY TẮC MÔ TẢ/TAGS/HASHTAG: ${engine.prompts.packagePrompt}

Video: "${draft.title}" (~${Math.round(words / WORDS_PER_MINUTE)} phút). Mốc chương gợi ý:
${chapterTimes.join('\n')}
Mở đầu kịch bản:
${draft.chapters[0]?.text.slice(0, 2500)}

Yêu cầu:
- titles: 10 tiêu đề (≤ 70 ký tự, không giật tít sai sự thật), chọn bestTitle.
- thumbLine1/thumbLine2: chữ thumbnail ${engine.language === 'vi' ? 'tiếng Việt có dấu' : 'English'}, ${engine.thumbStyle ? `đúng công thức chữ của đối thủ (${engine.thumbStyle.text.wordsPerLine || '2-4'} từ/dòng${engine.thumbStyle.text.caps ? ', VIẾT HOA' : ''})` : 'mỗi dòng ≤ 4 từ'}; gây tò mò, không lặp nguyên tiêu đề.
- thumbnailImagePrompt: ${engine.thumbStyle
        ? 'lấy MẪU PROMPT ẢNH NỀN ở trên, thay {{SUBJECT}} và {{SCENE}} bằng chủ thể và bối cảnh CỤ THỂ, chính xác lịch sử của video này (nhân vật/đồ vật/địa điểm, trang phục, thời kỳ, đạo cụ); GIỮ NGUYÊN mọi chi tiết phong cách (thể loại ảnh, bố cục, ánh sáng, mã màu HEX, chất liệu, đồ hoạ, vùng trống cho chữ). Tiếng Anh, 180-300 từ, một đoạn hoàn chỉnh dùng được ngay không cần sửa, không còn biến {{...}}, ảnh KHÔNG có chữ/logo/watermark.'
        : 'prompt TIẾNG ANH chi tiết (≥ 120 từ) tạo ảnh nền 16:9 KHÔNG có chữ, để trống vùng đặt chữ, theo công thức thumbnail.'}
- description: ≤ 850 ký tự, 2 dòng đầu chứa từ khóa, có mốc thời gian, kêu gọi đăng ký; không chèn hashtag.
- hashtags: 3-5 (trộn ${engine.language === 'vi' ? 'tiếng Việt không dấu và tiếng Anh' : 'English'}).
- tags: 20-30 tags (~30% tiếng Anh nếu kênh tiếng Việt).
- pinnedComment: bình luận ghim gợi thảo luận.
Chỉ trả về JSON: {"titles":[{"title":"","why":""}],"bestTitle":"","thumbLine1":"","thumbLine2":"","thumbnailImagePrompt":"","description":"","hashtags":[""],"tags":[""],"pinnedComment":""}
${langRule(engine.language)}`;
    const j = parseJsonLoose(await callAI(ai.provider, ai.model, keyOf(ai), prompt, [], { maxTokens: 6000 }));
    const titles = (Array.isArray(j.titles) ? j.titles : []).map((t: any) => typeof t === 'string' ? { title: t, why: '' } : { title: str(t?.title), why: str(t?.why) }).filter((t: any) => t.title).slice(0, 10);
    const hashtags = Array.from(new Set(arr(j.hashtags).map(normalizeHashtag).filter(h => h.length > 2))).slice(0, 5);
    return {
        titles,
        bestTitle: str(j.bestTitle) || titles[0]?.title || draft.title,
        thumbLine1: str(j.thumbLine1), thumbLine2: str(j.thumbLine2),
        thumbnailImagePrompt: str(j.thumbnailImagePrompt).replace(/\{\{\s*(SUBJECT|SCENE)\s*\}\}/g, draft.title),
        thumbnailFullPrompt: thumbFullPrompt(str(j.thumbnailImagePrompt).replace(/\{\{\s*(SUBJECT|SCENE)\s*\}\}/g, draft.title), engine.thumbStyle, str(j.thumbLine1), str(j.thumbLine2)),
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
        status: ProjectStatus.Production,
        scriptEngineId: draft.engineId,
        videoTitle: pk?.bestTitle || draft.title,
        thumbnailData,
        description: pk ? `${pk.description}\n\n${pk.hashtags.join(' ')}`.trim() : '',
        tags: pk?.tags || [],
        pinnedComment: pk?.pinnedComment || '',
        communityPost: '', facebookPost: '', youtubeLink: '',
        script: '',                 // only the voiceover copy is stored (same clean text) to save space
        thumbnailPrompt: pk ? (pk.thumbnailFullPrompt || `${pk.thumbnailImagePrompt}\n\nCHỮ TRÊN THUMBNAIL: ${pk.thumbLine1} / ${pk.thumbLine2}`) : '',
        voiceoverScript: script,
        seoMetadata: pk ? `TIÊU ĐỀ GỢI Ý:\n${pk.titles.map(t => `- ${t.title}`).join('\n')}\n\nCHỮ THUMBNAIL: ${pk.thumbLine1} / ${pk.thumbLine2}${draft.review.length ? `\n\nGHI CHÚ RÀ SOÁT:\n${draft.review.map(r => `- ${r}`).join('\n')}` : ''}` : '',
        storage: 'local',
    };
};

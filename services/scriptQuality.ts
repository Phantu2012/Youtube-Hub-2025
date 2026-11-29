// Deterministic quality checks for generated narration: repetition, clichés, vagueness.

/** Filler / cliché phrases that make Vietnamese narration feel generic. */
export const VI_CLICHES = [
    'hãy cùng tìm hiểu', 'hãy cùng khám phá', 'hãy cùng nhau', 'không ai có thể ngờ', 'điều gì sẽ xảy ra tiếp theo', 'thật đáng kinh ngạc',
    'bạn có biết', 'trong bối cảnh', 'không thể phủ nhận', 'có thể nói rằng', 'đóng vai trò quan trọng', 'một cách đáng kinh ngạc',
    'đầy bí ẩn', 'bí ẩn chưa có lời giải', 'nằm ngoài sức tưởng tượng', 'cho đến tận ngày nay', 'đi vào lịch sử', 'một trang sử',
    'không chỉ là', 'mà còn là', 'chắc chắn rằng', 'thực sự là', 'vô cùng quan trọng', 'hành trình đầy', 'câu chuyện đầy',
    'và đó là lý do', 'nhưng đó chưa phải là tất cả', 'sự thật đằng sau', 'điều đáng nói là', 'như chúng ta đã biết', 'xin chào các bạn',
    'chào mừng các bạn', 'trong video hôm nay', 'đừng quên đăng ký', 'hãy để lại bình luận',
];
export const EN_CLICHES = [
    "let's dive in", 'buckle up', "you won't believe", 'little did they know', 'stood the test of time', 'in this video', 'shrouded in mystery',
    'it is worth noting', 'needless to say', 'at the end of the day', 'game changer', 'plays a crucial role', 'to this day', 'but that is not all',
];

const norm = (s: string) => s.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
export const sentences = (t: string) => (t || '').split(/\n+|(?<=[.!?…])\s+/).map(s => s.trim()).filter(s => s.split(/\s+/).length >= 4);

const opener = (s: string) => norm(s).split(' ').slice(0, 3).join(' ');
const hasConcrete = (s: string) => /\p{Lu}\p{Ll}+\s+\p{Lu}/u.test(s) || /\b(năm|ngày|tháng|thế kỷ|nghìn|triệu|tỷ|trăm|mươi|phần trăm|year|century|percent|thousand|million)\b/i.test(s);

export interface QualityReport {
    repeatedSentences: string[];     // sentences already used earlier in the script
    overusedOpeners: { opener: string; count: number }[];
    cliches: { phrase: string; count: number }[];
    vagueRatio: number;              // share of sentences without any concrete anchor (name, date, number)
    score: number;                   // 0..100 (higher = better)
}

/** Checks one chapter against itself and the chapters written before it. */
export const analyseChapter = (text: string, previous: string[], lang: 'vi' | 'en' = 'vi'): QualityReport => {
    const sents = sentences(text);
    const prevSet = new Set(previous.flatMap(sentences).map(norm));
    const repeatedSentences = sents.filter(s => prevSet.has(norm(s)));
    const seen = new Set<string>();
    sents.forEach(s => { const k = norm(s); if (seen.has(k)) repeatedSentences.push(s); seen.add(k); });

    const openerCount: Record<string, number> = {};
    sents.forEach(s => { const o = opener(s); if (o.split(' ').length === 3) openerCount[o] = (openerCount[o] || 0) + 1; });
    const limit = Math.max(3, Math.round(sents.length * 0.06));
    const overusedOpeners = Object.entries(openerCount).filter(([, n]) => n > limit).map(([o, n]) => ({ opener: o, count: n })).sort((a, b) => b.count - a.count);

    const low = norm(text);
    const list = lang === 'vi' ? VI_CLICHES : EN_CLICHES;
    const cliches = list.map(p => ({ phrase: p, count: low.split(norm(p)).length - 1 })).filter(c => c.count > 0);

    const vague = sents.filter(s => !hasConcrete(s)).length;
    const vagueRatio = sents.length ? vague / sents.length : 0;

    const penalty = repeatedSentences.length * 6 + overusedOpeners.reduce((a, o) => a + (o.count - limit) * 3, 0) + cliches.reduce((a, c) => a + c.count * 4, 0) + Math.max(0, vagueRatio - 0.6) * 100;
    return { repeatedSentences: Array.from(new Set(repeatedSentences)).slice(0, 15), overusedOpeners: overusedOpeners.slice(0, 8), cliches, vagueRatio, score: Math.max(0, Math.round(100 - penalty)) };
};

export const needsRevision = (r: QualityReport) => r.score < 75 || r.repeatedSentences.length >= 3 || r.cliches.reduce((a, c) => a + c.count, 0) >= 4;

/** Human-readable fix list fed back to the writer. */
export const revisionNotes = (r: QualityReport) => [
    r.repeatedSentences.length ? `Các câu sau bị LẶP (đã dùng trước đó) — viết lại hoàn toàn bằng thông tin mới:\n${r.repeatedSentences.map(s => `- ${s}`).join('\n')}` : '',
    r.overusedOpeners.length ? `Quá nhiều câu mở đầu giống nhau: ${r.overusedOpeners.map(o => `"${o.opener}…" (${o.count} lần)`).join(', ')}. Đổi cấu trúc câu đa dạng.` : '',
    r.cliches.length ? `Bỏ hết sáo ngữ: ${r.cliches.map(c => `"${c.phrase}"`).join(', ')}.` : '',
    r.vagueRatio > 0.6 ? `Quá nhiều câu chung chung (${Math.round(r.vagueRatio * 100)}% câu không có tên, mốc thời gian, con số hay chi tiết cụ thể). Thay bằng chi tiết thật từ tư liệu.` : '',
].filter(Boolean).join('\n');

/** Openers already overused in the script so far → told to the writer before writing the next chapter. */
export const usedOpeners = (texts: string[], top = 12) => {
    const c: Record<string, number> = {};
    texts.flatMap(sentences).forEach(s => { const o = opener(s); if (o.split(' ').length === 3) c[o] = (c[o] || 0) + 1; });
    return Object.entries(c).filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, top).map(([o]) => o);
};

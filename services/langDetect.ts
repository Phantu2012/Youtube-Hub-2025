export type Lang = 'vi' | 'en';

const VI_MARKS = /[ăâđêôơưạảãàáằắẳẵặầấẩẫậẹẻẽèéềếểễệịỉĩìíọỏõòóồốổỗộờớởỡợụủũùúừứửữựỵỷỹỳý]/gi;

const viRatio = (text: string) => {
    const letters = (text.match(/\p{L}/gu) || []).length || 1;
    return (text.match(VI_MARKS) || []).length / letters;
};

/** Language of real content (competitor titles, transcripts): Vietnamese if it carries Vietnamese diacritics. */
export const detectLanguage = (texts: (string | undefined)[], fallback: Lang = 'vi'): Lang => {
    const t = texts.filter(Boolean).join('\n');
    if ((t.match(/\p{L}/gu) || []).length < 20) return fallback;
    return viRatio(t) > 0.03 ? 'vi' : 'en';
};

/** Hard output-language rule, put at the very top and bottom of every prompt (instructions may be written in Vietnamese). */
export const langRule = (lang: Lang) => lang === 'en'
    ? '>>> OUTPUT LANGUAGE: ENGLISH ONLY. The instructions below may be written in Vietnamese, but EVERYTHING you output (narration, chapter titles, key points, titles, description, tags, hashtags, comments) must be in natural, fluent American English. Never output Vietnamese. <<<'
    : '>>> NGÔN NGỮ ĐẦU RA: TIẾNG VIỆT. Mọi nội dung xuất ra (lời thoại, tiêu đề, góc kể, hook, mô tả, câu lệnh) phải bằng tiếng Việt có dấu, tự nhiên. Không viết tiếng Anh (trừ phần tags/hashtag tiếng Anh hoặc câu lệnh tạo ảnh khi được yêu cầu). <<<';

/** True when a text is clearly in the other language. */
export const wrongLanguage = (text: string, lang: Lang) => {
    const letters = (text.match(/\p{L}/gu) || []).length;
    const vi = viRatio(text);
    return lang === 'en' ? vi > 0.08 : vi < 0.04 && letters > 80;
};

export const langLabel = (l: Lang) => (l === 'vi' ? 'Tiếng Việt' : 'English');

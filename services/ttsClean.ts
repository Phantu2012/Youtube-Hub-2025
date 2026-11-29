// Makes a script 100% clean for text-to-speech tools:
// numbers → words, no notes/annotations/markdown/symbols, one sentence per line.

// ---------------- Vietnamese numbers ----------------

const VI_DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];

/** 0..999, `full` = this group is preceded by a higher group (needs "không trăm", "linh"). */
const viTriple = (n: number, full: boolean): string => {
    const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), u = n % 10;
    const out: string[] = [];
    if (h > 0 || full) out.push(VI_DIGITS[h], 'trăm');
    if (t > 1) {
        out.push(VI_DIGITS[t], 'mươi');
        if (u === 1) out.push('mốt');
        else if (u === 4) out.push('tư');
        else if (u === 5) out.push('lăm');
        else if (u > 0) out.push(VI_DIGITS[u]);
    } else if (t === 1) {
        out.push('mười');
        if (u === 5) out.push('lăm');
        else if (u > 0) out.push(VI_DIGITS[u]);
    } else if (u > 0) {
        if (h > 0 || full) out.push('linh');
        out.push(VI_DIGITS[u]);
    }
    return out.join(' ');
};

const VI_SCALES = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'];

export const viNumber = (num: number): string => {
    if (!Number.isFinite(num)) return '';
    if (num < 0) return `âm ${viNumber(-num)}`;
    let n = Math.floor(num);
    if (n === 0) return 'không';
    const groups: number[] = [];
    while (n > 0) { groups.push(n % 1000); n = Math.floor(n / 1000); }
    const parts: string[] = [];
    for (let i = groups.length - 1; i >= 0; i--) {
        const g = groups[i];
        if (g === 0) continue;
        const higher = i < groups.length - 1;
        parts.push(`${viTriple(g, higher)}${VI_SCALES[i] ? ' ' + VI_SCALES[i] : ''}`);
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
};

/** Reads digits one by one (phone numbers, codes, long fractional parts). */
const viDigits = (s: string) => s.split('').map(d => VI_DIGITS[+d]).join(' ');

const viDecimal = (intPart: string, frac: string) => {
    const f = frac.replace(/0+$/, '');
    const fracWords = !f ? '' : (f.length <= 2 && !f.startsWith('0') ? viNumber(+f) : viDigits(f));
    return fracWords ? `${viNumber(+intPart)} phẩy ${fracWords}` : viNumber(+intPart);
};

const VI_ORDINAL: Record<number, string> = { 1: 'nhất', 4: 'tư' };

// ---------------- English numbers ----------------

const EN_SMALL = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const enTriple = (n: number) => {
    const h = Math.floor(n / 100), r = n % 100;
    const out: string[] = [];
    if (h) out.push(EN_SMALL[h], 'hundred');
    if (r) out.push(r < 20 ? EN_SMALL[r] : EN_TENS[Math.floor(r / 10)] + (r % 10 ? '-' + EN_SMALL[r % 10] : ''));
    return out.join(' ');
};
export const enNumber = (num: number): string => {
    if (num < 0) return `minus ${enNumber(-num)}`;
    let n = Math.floor(num);
    if (n === 0) return 'zero';
    const scales = ['', 'thousand', 'million', 'billion', 'trillion'];
    const parts: string[] = [];
    let i = 0;
    while (n > 0) { const g = n % 1000; if (g) parts.unshift(`${enTriple(g)}${scales[i] ? ' ' + scales[i] : ''}`); n = Math.floor(n / 1000); i++; }
    return parts.join(' ');
};
export const enOrdinal = (n: number) => {
    const w = enNumber(n);
    const irregular: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
    const m = w.match(/([a-z]+)$/);
    if (!m) return w;
    const last = m[1];
    const rep = irregular[last] || (last.endsWith('y') ? last.slice(0, -1) + 'ieth' : last + 'th');
    return w.slice(0, -last.length) + rep;
};
const enYear = (y: number) => {
    if (y >= 2000 && y < 2010) return enNumber(y);
    if (y >= 1100 && y < 2100 && y % 100 !== 0) return `${enNumber(Math.floor(y / 100))} ${y % 100 < 10 ? 'oh ' + enNumber(y % 100) : enNumber(y % 100)}`;
    if (y >= 1100 && y < 2100) return `${enNumber(y / 100)} hundred`;
    return enNumber(y);
};

// ---------------- roman numerals ----------------

const ROMAN: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
export const romanToInt = (s: string): number | null => {
    if (!/^[IVXLCDM]+$/.test(s)) return null;
    let total = 0;
    for (let i = 0; i < s.length; i++) {
        const v = ROMAN[s[i]], nx = ROMAN[s[i + 1]] || 0;
        total += v < nx ? -v : v;
    }
    return total > 0 && total < 4000 ? total : null;
};

// ---------------- cleaning ----------------

const STAGE_WORDS = /(nhạc|âm thanh|sfx|hiệu ứng|tiếng động|hình ảnh|cảnh|b-roll|broll|chèn|chú thích|ghi chú|lưu ý|dừng|ngắt|pause|music|sound|cut to|visual|image|footage|transition|chuyển cảnh|giọng|narrator|voice ?over|vo\b|cười|thở dài|im lặng)/i;
const LABEL_LINE = /^\s*(hook|mở đầu|mở bài|kết bài|kết luận|outro|intro|chương|phần|chapter|part|đoạn|cảnh|scene|người dẫn|narrator|mc|voice ?over|lời dẫn|ghi chú|lưu ý|note|tiêu đề|title)\s*[\dIVXLC]*\s*[:：\-–—.]\s*/i;

const VI_ABBR: [RegExp, string][] = [
    [/\bTP\.\s?HCM\b/g, 'Thành phố Hồ Chí Minh'], [/\bTP\s?HCM\b/g, 'Thành phố Hồ Chí Minh'], [/\bTPHCM\b/g, 'Thành phố Hồ Chí Minh'],
    [/\bTP\.\s?/g, 'thành phố '], [/\bPGS\.\s?TS\.\s?/g, 'Phó giáo sư Tiến sĩ '], [/\bGS\.\s?TS\.\s?/g, 'Giáo sư Tiến sĩ '],
    [/\bPGS\.\s?/g, 'Phó giáo sư '], [/\bGS\.\s?/g, 'Giáo sư '], [/\bTS\.\s?/g, 'Tiến sĩ '], [/\bThS\.\s?/g, 'Thạc sĩ '],
    [/\bTCN\b/g, 'trước Công nguyên'], [/\bSCN\b/g, 'sau Công nguyên'], [/\bVN\b/g, 'Việt Nam'], [/\bUBND\b/g, 'Ủy ban nhân dân'],
    [/\bv\.v\.?/g, 'vân vân'], [/\bvs\.?\b/gi, 'với'],
];
const VI_UNITS: [RegExp, string][] = [
    [/km²|km2\b/g, 'ki lô mét vuông'], [/\bkm\/h\b/g, 'ki lô mét trên giờ'], [/\bkm\b/g, 'ki lô mét'], [/\bkg\b/g, 'ki lô gam'],
    [/\bm²|\bm2\b/g, 'mét vuông'], [/\bcm\b/g, 'xen ti mét'], [/\bmm\b/g, 'mi li mét'], [/\bha\b/g, 'héc ta'], [/°C\b/g, 'độ C'], [/°/g, ' độ'],
];

const viNumbers = (t: string): string => {
    let s = t;
    // Roman numerals after context words: thế kỷ XV, vua Lê Thánh Tông thứ II…
    s = s.replace(/\b(thế kỷ|thế kỉ|kỷ|kỉ|thiên niên kỷ|chương|phần|hồi|khóa|đại hội|thứ)\s+([IVXLCDM]{1,7})\b/g, (m, w, r) => {
        const v = romanToInt(r); return v ? `${w} ${w === 'thứ' ? (VI_ORDINAL[v] || viNumber(v)) : viNumber(v)}` : m;
    });
    // dates dd/mm/yyyy, dd-mm-yyyy
    s = s.replace(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{3,4})\b/g, (_, d, m, y) => `ngày ${viNumber(+d)} tháng ${viNumber(+m)} năm ${viNumber(+y)}`);
    s = s.replace(/\bngày\s+ngày\b/gi, 'ngày');
    // month/year mm/yyyy
    s = s.replace(/\b(\d{1,2})\/(\d{4})\b/g, (_, m, y) => `tháng ${viNumber(+m)} năm ${viNumber(+y)}`);
    s = s.replace(/\btháng\s+tháng\b/gi, 'tháng');
    // day/month dd/mm
    s = s.replace(/\b(\d{1,2})\/(\d{1,2})\b/g, (_, d, m) => `ngày ${viNumber(+d)} tháng ${viNumber(+m)}`);
    s = s.replace(/\bngày\s+ngày\b/gi, 'ngày');
    // times 7h30, 19:45
    s = s.replace(/\b(\d{1,2})[h:](\d{2})\b/g, (_, h, m) => `${viNumber(+h)} giờ ${+m ? viNumber(+m) + ' phút' : ''}`.trim());
    s = s.replace(/\b(\d{1,2})h\b/g, (_, h) => `${viNumber(+h)} giờ`);
    // ranges 1945-1954, 10–20
    s = s.replace(/\b(\d+)\s*[-–—]\s*(\d+)\b/g, (_, a, b) => `${a} đến ${b}`);
    // money
    s = s.replace(/\$\s?(\d[\d.,]*)/g, (_, n) => `${n} đô la`);
    s = s.replace(/(\d[\d.,]*)\s?(USD|usd)\b/g, '$1 đô la');
    s = s.replace(/(\d[\d.,]*)\s?(đ|VND|vnđ|VNĐ)\b/g, '$1 đồng');
    s = s.replace(/\bUSD\b/g, 'đô la Mỹ').replace(/\b(VND|VNĐ|vnđ)\b/g, 'đồng').replace(/\bEUR\b/g, 'ơ rô');
    // percent
    s = s.replace(/(\d[\d.,]*)\s?%/g, '$1 phần trăm');
    // ordinals "thứ 1", "hạng 4"
    s = s.replace(/\b(thứ|hạng)\s+(\d+)\b/g, (_, w, n) => `${w} ${VI_ORDINAL[+n] && w === 'thứ' ? VI_ORDINAL[+n] : viNumber(+n)}`);
    // thousands-separated integers 1.000.000 / 1,000,000
    s = s.replace(/\b\d{1,3}(?:[.,]\d{3})+\b(?![.,]\d)/g, m => viNumber(+m.replace(/[.,]/g, '')));
    // decimals 3,5 / 3.5
    s = s.replace(/\b(\d+)[.,](\d+)\b/g, (_, a, b) => viDecimal(a, b));
    // long digit strings (phone, codes) read digit by digit
    s = s.replace(/\b\d{10,}\b/g, m => viDigits(m));
    // plain integers
    s = s.replace(/\d+/g, m => viNumber(+m));
    return s;
};

const enNumbers = (t: string): string => {
    let s = t;
    s = s.replace(/\b(century|chapter|part|world war)\s+([IVXLCDM]{1,7})\b/gi, (m, w, r) => { const v = romanToInt(r); return v ? `${w} ${enNumber(v)}` : m; });
    s = s.replace(/\b(\d+)\s*[-–—]\s*(\d+)\b/g, (_, a, b) => `${a} to ${b}`);
    s = s.replace(/\$\s?(\d[\d,]*(?:\.\d+)?)/g, (_, n) => `${n} dollars`);
    s = s.replace(/(\d[\d,]*(?:\.\d+)?)\s?%/g, '$1 percent');
    s = s.replace(/\b(\d+)(st|nd|rd|th)\b/g, (_, n) => enOrdinal(+n));
    s = s.replace(/\b(1[1-9]\d\d|20\d\d)\b(?![,.]\d)/g, (_, y) => enYear(+y));
    s = s.replace(/\b\d{1,3}(?:,\d{3})+\b/g, m => enNumber(+m.replace(/,/g, '')));
    s = s.replace(/\b(\d+)\.(\d+)\b/g, (_, a, b) => `${enNumber(+a)} point ${b.split('').map((d: string) => EN_SMALL[+d]).join(' ')}`);
    s = s.replace(/\d+/g, m => enNumber(+m));
    return s;
};

/** Splits a paragraph into one sentence per line. */
const oneSentencePerLine = (t: string) => t
    .replace(/([.!?…]+["”’»)]?)\s+(?=[A-ZÀ-Ỹ"“‘«(\p{Lu}])/gu, '$1\n')
    .split('\n').map(l => l.trim()).filter(Boolean).join('\n');

export interface CleanReport { removedLines: number; leftoverDigits: number }

/** Full TTS cleanup. Returns clean text (one sentence per line, no digits, no notes). */
export const cleanForTTS = (input: string, lang: 'vi' | 'en' = 'vi'): string => {
    let t = (input || '').replace(/\r/g, '');
    // code fences, markdown emphasis, headings, bullets, tables
    t = t.replace(/```[\s\S]*?```/g, m => m.replace(/```[a-z]*/gi, ''));
    t = t.split('\n').map(line => {
        let l = line.trim();
        if (!l) return '';
        if (/^\|.*\|$/.test(l) || /^[-=_*~]{3,}$/.test(l)) return '';
        l = l.replace(/\*\*|__/g, '').replace(/^#{1,6}\s+/, '').replace(/^\s*(?:[-*•▪►✓✔➤→]|\d+[.)])\s+/, '');
        // drop pure label lines like "Chương 2: Sụp đổ" / "[NHẠC NỀN]" / "(Cảnh chuyển)"
        if (/^[\[(（【{].*[\])）】}]$/.test(l)) return '';
        if (LABEL_LINE.test(l)) {
            const rest = l.replace(LABEL_LINE, '').trim();
            // a short heading → drop; a real sentence after the label → keep the sentence
            if (rest.split(/\s+/).length <= 8 && !/[.!?…]$/.test(rest)) return '';
            l = rest;
        }
        return l;
    }).join('\n');
    // inline annotations
    t = t.replace(/\[[^\]]*\]/g, ' ').replace(/\{[^}]*\}/g, ' ').replace(/【[^】]*】/g, ' ');
    t = t.replace(/\(([^()]*)\)/g, (_, inner) => STAGE_WORDS.test(inner) || inner.trim().length === 0 ? ' ' : `, ${inner.trim()},`);
    t = t.replace(/\*\*|__|\*|`|~~/g, '').replace(/(^|\s)#(\w+)/g, '$1$2');
    // emojis & symbols
    t = t.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '');
    if (lang === 'vi') {
        VI_ABBR.forEach(([re, rep]) => { t = t.replace(re, rep); });
        t = t.replace(/(\d)\s?(km²|km2|km\/h|km|kg|m²|m2|cm|mm|ha|°C|°)/g, '$1 $2');
        VI_UNITS.forEach(([re, rep]) => { t = t.replace(re, rep); });
        t = viNumbers(t);
    } else {
        t = enNumbers(t);
    }
    // symbols (after numbers so dates/ranges are already read)
    t = t.replace(/&/g, lang === 'vi' ? ' và ' : ' and ').replace(/\s\+\s/g, lang === 'vi' ? ' cộng ' : ' plus ');
    t = t.replace(/[\\/|<>^=_]/g, ' ').replace(/\s*[—–]\s*/g, ', ').replace(/(\S)-(\S)/g, '$1 $2').replace(/\s-\s/g, ', ');
    // whitespace & punctuation tidy
    t = t.replace(/[ \t]+/g, ' ').replace(/\s+([,.!?…;:])/g, '$1').replace(/,\s*,/g, ',').replace(/,\s*([.!?…])/g, '$1').replace(/([.!?])\s*,/g, '$1').replace(/^,\s*/gm, '').replace(/,\s*$/gm, '.');
    t = t.split('\n').map(l => l.trim()).filter(Boolean).map(oneSentencePerLine).join('\n');
    t = t.split('\n').map(l => l.charAt(0).toLocaleUpperCase(lang === 'vi' ? 'vi-VN' : 'en-US') + l.slice(1)).join('\n');
    return t.replace(/\n{2,}/g, '\n').trim();
};

export const cleanReport = (text: string): CleanReport => ({
    removedLines: 0,
    leftoverDigits: (text.match(/\d/g) || []).length,
});

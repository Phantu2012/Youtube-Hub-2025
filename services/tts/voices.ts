// Voice catalogue, per-channel voice profile and cost estimates for text-to-speech.

export type TtsProvider = 'gemini' | 'elevenlabs' | 'google';
export type TtsLang = 'vi' | 'en';

export interface VoiceProfile {
    provider: TtsProvider;
    voice: string;          // Gemini / Chirp voice name, or ElevenLabs voice_id
    voiceLabel?: string;    // display name (ElevenLabs voices)
    model?: string;         // Gemini TTS model or ElevenLabs model id
    speed: number;          // 0.8 – 1.2
    style: string;          // reading direction (Gemini) — ignored by the others
    updatedAt?: string;
}

/** The 30 prebuilt voices shared by Gemini TTS and Google Chirp 3 HD. */
export const PREBUILT_VOICES: { name: string; gender: 'nam' | 'nữ'; tone: string }[] = [
    { name: 'Charon', gender: 'nam', tone: 'rõ ràng, truyền đạt thông tin' }, { name: 'Sadaltager', gender: 'nam', tone: 'uyên bác' },
    { name: 'Rasalgethi', gender: 'nam', tone: 'truyền đạt thông tin' }, { name: 'Gacrux', gender: 'nữ', tone: 'trưởng thành, trầm' },
    { name: 'Algenib', gender: 'nam', tone: 'khàn, trầm' }, { name: 'Iapetus', gender: 'nam', tone: 'trong, rõ' },
    { name: 'Orus', gender: 'nam', tone: 'chắc, dứt khoát' }, { name: 'Alnilam', gender: 'nam', tone: 'chắc, dứt khoát' },
    { name: 'Schedar', gender: 'nam', tone: 'đều, ổn định' }, { name: 'Algieba', gender: 'nam', tone: 'mượt' },
    { name: 'Enceladus', gender: 'nam', tone: 'nhiều hơi thở' }, { name: 'Umbriel', gender: 'nam', tone: 'thoải mái' },
    { name: 'Fenrir', gender: 'nam', tone: 'hào hứng' }, { name: 'Puck', gender: 'nam', tone: 'tươi vui' },
    { name: 'Achird', gender: 'nam', tone: 'thân thiện' }, { name: 'Zubenelgenubi', gender: 'nam', tone: 'tự nhiên' },
    { name: 'Sadachbia', gender: 'nam', tone: 'sôi nổi' },
    { name: 'Kore', gender: 'nữ', tone: 'chắc, dứt khoát' }, { name: 'Sulafat', gender: 'nữ', tone: 'ấm áp' },
    { name: 'Despina', gender: 'nữ', tone: 'mượt' }, { name: 'Erinome', gender: 'nữ', tone: 'trong, rõ' },
    { name: 'Vindemiatrix', gender: 'nữ', tone: 'nhẹ nhàng' }, { name: 'Achernar', gender: 'nữ', tone: 'mềm mại' },
    { name: 'Aoede', gender: 'nữ', tone: 'thoáng, nhẹ' }, { name: 'Callirrhoe', gender: 'nữ', tone: 'thoải mái' },
    { name: 'Autonoe', gender: 'nữ', tone: 'tươi sáng' }, { name: 'Leda', gender: 'nữ', tone: 'trẻ trung' },
    { name: 'Zephyr', gender: 'nữ', tone: 'tươi sáng' }, { name: 'Laomedeia', gender: 'nữ', tone: 'tươi vui' },
    { name: 'Pulcherrima', gender: 'nữ', tone: 'mạnh mẽ' },
];

export const ELEVEN_MODELS = [
    { id: 'eleven_v4', label: 'Eleven v4 — biểu cảm nhất', pricePer1k: 0.08 },
    { id: 'eleven_v4_turbo', label: 'Eleven v4 Turbo — rẻ bằng nửa', pricePer1k: 0.04 },
    { id: 'eleven_v3', label: 'Eleven v3', pricePer1k: 0.08 },
    { id: 'eleven_multilingual_v2', label: 'Multilingual v2 — ổn định bài dài', pricePer1k: 0.08 },
];

export const PROVIDER_LABEL: Record<TtsProvider, string> = {
    gemini: 'Gemini TTS (dùng key Gemini)',
    elevenlabs: 'ElevenLabs',
    google: 'Google Chirp 3 HD',
};

export const DEFAULT_STYLE: Record<TtsLang, string> = {
    vi: 'Giọng kể chuyện tài liệu lịch sử trầm ấm, chậm rãi, rõ chữ, nhấn nhá ở chỗ kịch tính, ngắt nghỉ tự nhiên theo dấu câu',
    en: 'A warm, deep documentary narrator, calm and measured, clear diction, building tension at dramatic moments, natural pauses at punctuation',
};

export const defaultProfile = (lang: TtsLang): VoiceProfile => ({ provider: 'gemini', voice: 'Charon', speed: 1, style: DEFAULT_STYLE[lang] });

/** Rough USD cost of one narration. */
export const estimateCost = (p: VoiceProfile, chars: number): number => {
    const seconds = chars / 15;
    if (p.provider === 'gemini') return (seconds * 25 * 9) / 1e6 + ((chars / 3) * 0.5) / 1e6;
    if (p.provider === 'google') return (chars * 30) / 1e6;
    const m = ELEVEN_MODELS.find(x => x.id === p.model) || ELEVEN_MODELS[0];
    return (chars / 1000) * m.pricePer1k;
};

export const voiceDisplay = (p: VoiceProfile) =>
    `${PROVIDER_LABEL[p.provider].split(' (')[0]} · ${p.voiceLabel || p.voice}${p.speed !== 1 ? ` · ${p.speed}x` : ''}`;

// Central list of AI models (checked against the Gemini API on 29/11/2026) + automatic fallback.

export interface ModelOption { value: string; label: string; note?: string }

export const GEMINI_MODELS: ModelOption[] = [
    { value: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash', note: 'khuyên dùng · ổn định · miễn phí' },
    { value: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', note: 'mới · miễn phí' },
    { value: 'gemini-3.7-flash', label: 'Gemini 3.7 Flash', note: 'mới · hay quá tải' },
    { value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', note: 'mới nhất · hay quá tải' },
    { value: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite', note: 'nhanh, rẻ' },
    { value: 'gemini-3-flash-preview', label: 'Gemini 3 Flash Preview' },
    { value: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite' },
    { value: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro Preview', note: 'cần bật thanh toán' },
    { value: 'gemini-pro-latest', label: 'Gemini Pro (bản mới nhất)', note: 'cần bật thanh toán' },
    { value: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', note: 'thử nghiệm' },
    { value: 'gemini-4-neon', label: 'Gemini 4 Neon', note: 'thử nghiệm' },
];

export const CLAUDE_MODELS: ModelOption[] = [
    { value: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', note: 'khuyên dùng' },
    { value: 'claude-opus-5-5', label: 'Claude Opus 5.5', note: 'mạnh nhất' },
    { value: 'claude-fable-5-2', label: 'Claude Fable 5.2' },
    { value: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', note: 'nhanh, rẻ' },
];

export const OPENAI_MODELS: ModelOption[] = [
    { value: 'gpt-5.5', label: 'GPT-5.5' },
    { value: 'gpt-5', label: 'GPT-5' },
    { value: 'gpt-5-thinking', label: 'GPT-5 Thinking' },
    { value: 'gpt-4.1', label: 'GPT-4.1' },
    { value: 'gpt-4o', label: 'GPT-4o' },
    { value: 'gpt-4o-mini', label: 'GPT-4o Mini' },
];

export const MODEL_LISTS = { gemini: GEMINI_MODELS, openai: OPENAI_MODELS, claude: CLAUDE_MODELS };

/** Models Google/Anthropic have retired (or IDs that never existed) → current replacement. */
const REPLACED: Record<string, string> = {
    'gemini-1.5-flash': 'gemini-3.5-flash', 'gemini-1.5-pro': 'gemini-3.5-flash', 'gemini-2.0-flash': 'gemini-3.5-flash',
    'gemini-2.0-pro-exp-02-05': 'gemini-3.5-flash', 'gemini-2.5-flash': 'gemini-3.5-flash', 'gemini-2.5-pro': 'gemini-3.5-flash',
    'gemini-2.5-flash-lite': 'gemini-3.5-flash-lite',
    'claude-5-fable': 'claude-fable-5-2', 'claude-5-sonnet': 'claude-sonnet-5-5', 'claude-4.8-opus': 'claude-opus-5-5', 'claude-4.5-haiku': 'claude-haiku-5-5',
    'claude-3-haiku-20240307': 'claude-haiku-5-5', 'claude-3-5-haiku-20241022': 'claude-haiku-5-5', 'claude-3-sonnet-20240229': 'claude-sonnet-5-5',
    'claude-3-5-sonnet-20240620': 'claude-sonnet-5-5', 'claude-3-5-sonnet-20241022': 'claude-sonnet-5-5', 'claude-3-7-sonnet-20250219': 'claude-sonnet-5-5',
    'claude-3-opus-20240229': 'claude-opus-5-5',
    'gpt-3.5-turbo': 'gpt-4o-mini', 'gpt-4-turbo': 'gpt-4o', 'o1-preview': 'gpt-5', 'o1-mini': 'gpt-4o-mini', 'o3-mini': 'gpt-4o-mini',
};

export const DEFAULT_MODEL: Record<string, string> = { gemini: 'gemini-3.5-flash', openai: 'gpt-4o', claude: 'claude-sonnet-5-5' };

/** Current model ID for a possibly outdated one ('default'/empty → provider default). */
export const normalizeModel = (model: string | undefined, provider: string = 'gemini'): string => {
    if (!model || model === 'default') return DEFAULT_MODEL[provider] || DEFAULT_MODEL.gemini;
    return REPLACED[model] || model;
};

/** Gemini models tried in order when the chosen one is overloaded (503), retired (404) or out of free quota (429). */
export const GEMINI_FALLBACKS = ['gemini-3.5-flash', 'gemini-3.6-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];

export const geminiChain = (model: string) => {
    const first = normalizeModel(model, 'gemini');
    return [first, ...GEMINI_FALLBACKS.filter(m => m !== first)];
};

/** Errors worth retrying on another model. */
export const isRetryableModelError = (msg: string) => /\b(404|429|500|503)\b|not found|no longer available|overloaded|high demand|unavailable|quota|RESOURCE_EXHAUSTED|UNAVAILABLE|NOT_FOUND/i.test(msg);

/** Image models (Nano Banana family), newest first. Imagen is no longer offered to this account. */
export const GEMINI_IMAGE_MODELS = ['gemini-3.1-flash-image', 'gemini-3-pro-image', 'gemini-2.5-flash-image'];

/** Live list from Google: text models this key can call (generateContent), excluding TTS/image/live/embedding etc. */
export const fetchGeminiTextModels = async (apiKey: string): Promise<string[]> => {
    const out: string[] = [];
    let token = '';
    do {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200${token ? `&pageToken=${token}` : ''}&key=${apiKey}`);
        const j = await r.json();
        if (j.error) throw new Error(j.error.message);
        (j.models || []).forEach((m: any) => {
            const id = String(m.name || '').replace('models/', '');
            if (!(m.supportedGenerationMethods || []).includes('generateContent')) return;
            if (!/^gemini-/.test(id) || /tts|image|embedding|live|robotics|computer-use|transcribe|omni|native-audio|customtools/.test(id)) return;
            out.push(id);
        });
        token = j.nextPageToken;
    } while (token);
    return out;
};

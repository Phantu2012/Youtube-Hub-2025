import { AIProvider, ApiKeys, Idea, IdeaStatus } from '../types';
import { callAI, parseJsonLoose } from './aiClient';
import { ScriptEngine, decodeToText, engineLanguage } from './competitorEngine';
import { detectLanguage, langRule, wrongLanguage } from './langDetect';
import { apiGet } from './channelAnalyticsService';

// Ideas for a channel: half re-imagined from the competitor's winning topics, half brand-new topics in the niche.

type AI = { apiKeys: ApiKeys; provider: AIProvider; model: string };

export interface GeneratedIdea {
    title: string;
    angle: string;
    hook: string;
    source: 'competitor' | 'new';
    basedOn?: string;
}

const str = (x: any) => String(x ?? '').trim();
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

/** Rough similarity so near-duplicates are dropped (word overlap). */
export const isNearDuplicate = (a: string, b: string) => {
    const A = new Set(norm(a).split(' ').filter(w => w.length > 2)), B = new Set(norm(b).split(' ').filter(w => w.length > 2));
    if (!A.size || !B.size) return norm(a) === norm(b);
    let common = 0; A.forEach(w => { if (B.has(w)) common++; });
    return common / Math.min(A.size, B.size) >= 0.75;
};

/** Latest competitor titles with view counts (≈2 quota units). */
export const competitorTopTitles = async (competitorChannelId: string, ytKey: string): Promise<{ title: string; views: number }[]> => {
    try {
        const ch = await apiGet('channels', { part: 'contentDetails', id: competitorChannelId }, ytKey);
        const uploads = ch.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
        if (!uploads) return [];
        const pl = await apiGet('playlistItems', { part: 'contentDetails', playlistId: uploads, maxResults: '50' }, ytKey);
        const ids = (pl.items || []).map((x: any) => x.contentDetails?.videoId).filter(Boolean);
        if (!ids.length) return [];
        const vd = await apiGet('videos', { part: 'snippet,statistics', id: ids.join(',') }, ytKey);
        return (vd.items || []).map((v: any) => ({ title: v.snippet?.title || '', views: parseInt(v.statistics?.viewCount || '0', 10) }))
            .sort((a: any, b: any) => b.views - a.views);
    } catch (e) { console.warn('competitor titles failed', e); return []; }
};

export const generateIdeas = async (
    opts: {
        channelName: string;
        dna?: string;
        engine?: ScriptEngine | null;
        competitorTitles?: { title: string; views: number }[];
        existingTitles: string[];
        fromCompetitor: number;
        fresh: number;
        language: 'vi' | 'en';
    },
    ai: AI,
): Promise<GeneratedIdea[]> => {
    const apiKey = (ai.apiKeys as any)[ai.provider];
    if (!apiKey) throw new Error(`Chưa có API key cho ${ai.provider}. Vào Cài đặt để nhập.`);
    const comp = (opts.competitorTitles || []).slice(0, 30);
    const fromComp = comp.length ? opts.fromCompetitor : 0;
    const fresh = opts.fresh + (opts.fromCompetitor - fromComp);
    // the competitor's own language decides: their titles first, then the engine's analysed videos
    const L = comp.length ? detectLanguage(comp.map(c => c.title), opts.language) : opts.engine ? engineLanguage(opts.engine) : opts.language;
    const prompt = `${langRule(L)}
Bạn là trưởng nhóm ý tưởng của kênh YouTube "${opts.channelName}".
DNA kênh: ${(opts.dna || '(chưa có)').slice(0, 2500)}
${opts.engine ? `Công thức đã giải mã từ đối thủ "${opts.engine.competitorTitle}":\n${decodeToText(opts.engine.decode).slice(0, 2500)}\nCông thức tiêu đề: ${opts.engine.prompts.titlePrompt.slice(0, 800)}` : ''}
${comp.length ? `Các video của đối thủ (xếp theo lượt xem):\n${comp.map(c => `- ${c.title} (${c.views} views)`).join('\n')}` : ''}
Ý tưởng/video kênh đã có (KHÔNG được trùng hoặc gần trùng):
${opts.existingTitles.slice(0, 150).map(t => `- ${t}`).join('\n') || '(chưa có)'}

Hãy đưa ra:
- ${fromComp} ý tưởng source="competitor": lấy CHỦ ĐỀ đã chứng minh thắng lớn của đối thủ rồi nghĩ lại hoàn toàn theo góc kể mới, sâu hơn, của kênh mình. Không chép tiêu đề; ghi basedOn là tiêu đề video đối thủ được lấy cảm hứng.
- ${fresh} ý tưởng source="new": chủ đề MỚI trong cùng ngách mà đối thủ chưa làm nhưng khán giả này chắc chắn muốn xem.
Mỗi ý tưởng: title (tiêu đề hấp dẫn theo công thức, ≤ 70 ký tự, không giật tít sai sự thật), angle (góc kể độc đáo 1-2 câu), hook (câu mở đầu 15 giây).
title, angle, hook viết HOÀN TOÀN bằng ${L === 'vi' ? 'tiếng Việt có dấu' : 'tiếng Anh'} — cùng ngôn ngữ với kênh đối thủ. basedOn giữ nguyên tiêu đề gốc của đối thủ.
Chỉ trả về JSON: {"ideas":[{"title":"","angle":"","hook":"","source":"competitor","basedOn":""}]}
${langRule(L)}`;
    let j = parseJsonLoose(await callAI(ai.provider, ai.model, apiKey, prompt, [], { maxTokens: 8000 }));
    const sample = (x: any) => (Array.isArray(x?.ideas) ? x.ideas : []).map((i: any) => `${i?.title} ${i?.angle} ${i?.hook}`).join(' ');
    if (wrongLanguage(sample(j), L)) {
        j = parseJsonLoose(await callAI(ai.provider, ai.model, apiKey, `${prompt}\n\nCÂU TRẢ LỜI TRƯỚC SAI NGÔN NGỮ. ${langRule(L)} Viết lại toàn bộ.`, [], { maxTokens: 8000 }));
    }
    const out: GeneratedIdea[] = [];
    for (const i of (Array.isArray(j.ideas) ? j.ideas : [])) {
        const g: GeneratedIdea = { title: str(i?.title), angle: str(i?.angle), hook: str(i?.hook), source: i?.source === 'competitor' ? 'competitor' : 'new', basedOn: str(i?.basedOn) || undefined };
        if (!g.title) continue;
        if ([...opts.existingTitles, ...out.map(o => o.title)].some(t => isNearDuplicate(t, g.title))) continue;
        out.push(g);
    }
    return out;
};

export const ideaToBankItem = (g: GeneratedIdea, stamp: number, i: number): Idea => ({
    id: `idea-${stamp}-${i}`,
    title: g.title,
    status: IdeaStatus.NotStarted,
    content: [`Góc kể: ${g.angle}`, g.hook ? `Hook: ${g.hook}` : '', g.source === 'competitor' && g.basedOn ? `Cảm hứng từ chủ đề đối thủ: ${g.basedOn}` : 'Chủ đề mới trong ngách'].filter(Boolean).join('\n'),
});

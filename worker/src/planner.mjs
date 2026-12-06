// Claude làm "đạo diễn": (1) đọc toàn kịch bản → "kinh thánh" video (thời kỳ, phe, địa danh + toạ độ, chương, mốc ngày, nhạc, SEO);
// (2) phân cảnh từng lô ~30 shot: chọn mẫu cảnh + điền tham số + prompt ảnh AI; (3) sửa lại shot bị Claude kiểm tra đánh lỗi.
import { askJson } from './claude.mjs';
import { CFG } from './config.mjs';
import { TEMPLATES, VALID, BANNED_DEFAULT, catalogText, BALL_FLAGS, MOODS, ACCESSORIES, VIEWS, COUNTRY_NAMES, SFX, MUSIC, ERAS } from './catalog.mjs';
import { pool } from './util.mjs';

const ERA_ENUM = ['ancient', 'feudal', 'colonial', 'ww', 'coldwar', 'modern'];

// ---------------------------------------------------------------- 1. Kinh thánh video
const BIBLE_TOOL = {
  name: 'video_bible',
  description: 'Production bible for an animated dark-map documentary video.',
  schema: {
    type: 'object',
    required: ['title', 'language', 'era', 'defaultView', 'sides', 'places', 'chapters', 'dateTrack', 'music', 'thumbnail', 'imageStyle', 'seo'],
    properties: {
      title: { type: 'string', description: 'Video title in the script language' },
      language: { type: 'string', enum: ['vi', 'en', 'other'] },
      era: { type: 'string', enum: ERA_ENUM },
      summary: { type: 'string', description: '2–3 sentence summary' },
      defaultView: { description: 'Map region most used: a view name or [lonMin,latMin,lonMax,latMax]', anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 }] },
      sides: { type: 'array', items: { type: 'object', required: ['name', 'flag', 'side'], properties: { name: { type: 'string' }, flag: { type: 'string', description: 'countryball flag code' }, side: { type: 'string', enum: ['ally', 'enemy', 'neutral'] } } } },
      flags: { type: 'object', description: 'Custom flags for historic states not in the list. key = new code, value = {bg?, h?:[colors top→bottom], v?:[colors left→right], star?:color, circle?:color, circleR?:0.1..0.5}', additionalProperties: { type: 'object' } },
      places: { type: 'array', description: 'Every concrete place in the script with accurate coordinates (max 40)', items: { type: 'object', required: ['name', 'lon', 'lat'], properties: { name: { type: 'string' }, lon: { type: 'number' }, lat: { type: 'number' } } } },
      chapters: { type: 'array', description: 'Major parts of the story (3–10)', items: { type: 'object', required: ['fromLine', 'num', 'title'], properties: { fromLine: { type: 'string', description: 'line id where the chapter starts, e.g. L001' }, num: { type: 'string', description: 'e.g. CHƯƠNG I / CHAPTER I' }, title: { type: 'string' } } } },
      dateTrack: { type: 'array', description: 'Date label for the HUD badge as the story advances (e.g. "12.1953", "1288", "18.12.1972")', items: { type: 'object', required: ['fromLine', 'date'], properties: { fromLine: { type: 'string' }, date: { type: 'string', description: 'max 12 chars' } } } },
      music: { type: 'array', description: 'Music bed changes', items: { type: 'object', required: ['fromLine', 'bed'], properties: { fromLine: { type: 'string' }, bed: { type: 'string', enum: MUSIC.split(', ') } } } },
      thumbnail: { type: 'object', required: ['title', 'highlight', 'flag1'], properties: { title: { type: 'string', description: 'max 6 words, shocking, script language' }, highlight: { type: 'string', description: 'one word of title to color gold' }, flag1: { type: 'string' }, flag2: { type: 'string' }, imgPrompt: { type: 'string', description: 'English prompt for a dramatic background image (no text)' } } },
      imageStyle: { type: 'string', description: 'English style suffix for every AI image so they look consistent (e.g. "1950s black and white war photography, film grain, documentary realism")' },
      seo: { type: 'object', required: ['titles', 'description', 'tags'], properties: { titles: { type: 'array', items: { type: 'string' }, description: '3 YouTube title options (≤ 95 chars)' }, description: { type: 'string', description: 'YouTube description 120–250 words with 3 hashtags at end' }, tags: { type: 'array', items: { type: 'string' }, description: '10–20 tags' } } },
    },
  },
};

export async function makeBible({ title, lines }) {
  const script = lines.map((l) => `${l.id}: ${l.text}`).join('\n');
  const system = `You are the director of a YouTube history/geopolitics documentary channel (dark map + countryball motion graphics style, Vietnamese perspective).
Read the whole narration and prepare the production bible. Be historically accurate; coordinates must be real (decimal degrees).
Vietnamese sovereignty: Hoàng Sa and Trường Sa archipelagos belong to Việt Nam; never assign them to another country.
Write all on-screen text in the script's language.`;
  return askJson({
    model: CFG.directorModel,
    system,
    tool: BIBLE_TOOL,
    maxTokens: 12000,
    content: `Working title: ${title || '(none)'}\nAvailable countryball flags: ${BALL_FLAGS}\nMap views: ${VIEWS}\nEras: ${ERAS}\n\nNARRATION (line id: text):\n${script}`,
  });
}

// ---------------------------------------------------------------- 2. Phân cảnh
const SHOTS_TOOL = {
  name: 'shot_plan',
  description: 'Visual plan for each shot',
  schema: {
    type: 'object', required: ['shots'],
    properties: {
      shots: {
        type: 'array',
        items: {
          type: 'object', required: ['id', 'code', 'args'],
          properties: {
            id: { type: 'string' },
            code: { type: 'string', description: 'template code from the catalog' },
            args: { type: 'object', description: 'template args; for H1/H2 include imgPrompt' },
            sfx: { type: 'string', description: 'optional single sound effect name' },
          },
        },
      },
    },
  },
};

function rulesText(bible, images, ratio) {
  return `You storyboard narration shots for a dark-map + countryball documentary. Each shot is 2–5 s of narration.
RULES
1. The visual must show exactly what the narration says during that shot (place, side, number, event). Never decorative filler.
2. Never use the same template code twice in a row; never more than 3 shots in a row from the same group. Use wide variety across the video.
3. Every text arg must be filled, short (titles ≤ 6 words, CAPS for titles/labels), in the script language (${bible.language}). Only use numbers, names and quotes that appear in the narration or are well-established facts — never invent.
4. Maps: prefer G1/G2 with REAL coordinates (use the bible places). Use sides ally/enemy/neutral consistently with the bible. Keep arrows/markers few and clear.
5. Countryballs only for states/armies as actors; never for civilian massacres, deaths, memorials or tragedies (use F1, F6${images ? ', H1' : ''} instead).
6. Chapter starts (see bible chapters) get C1. Big year jumps get C2. A real quoted sentence gets A6.
7. Flags: ${BALL_FLAGS}. Moods: ${MOODS}. Accessories: ${ACCESSORIES}.
8. Views: ${VIEWS}. Country names for highlight: ${COUNTRY_NAMES}.
9. sfx (optional, ~1 in 4 shots, on hits/transitions/chapters only): ${SFX}.
${images ? `10. AI IMAGES: about ${Math.round(ratio * 100)}% of shots should be H1 or H2 — choose moments with people, battles, landscapes, cities, daily life, objects where a picture beats a diagram. Spread them out (never 2 in a row).
    imgPrompt rules: ENGLISH, one detailed paragraph: subject, action, setting, era-accurate clothing/weapons/architecture, lighting, camera angle. Append nothing about style (added automatically). No text, letters, captions, flags with readable details, logos or watermarks in the image. Do NOT depict real identifiable famous people's faces — describe anonymous figures ("a Vietnamese commander studying a map", seen from behind/side). No gore, no corpses, no graphic violence. Respect the dignity of Vietnamese people and soldiers.` : '10. AI images are OFF: do not use H1/H2.'}
Bible style for images: ${bible.imageStyle || '-'}`;
}

function bibleText(bible) {
  const b = { title: bible.title, era: bible.era, defaultView: bible.defaultView, sides: bible.sides, places: bible.places, chapters: bible.chapters, flags: Object.keys(bible.flags || {}) };
  return JSON.stringify(b);
}

/** shots: [{id, start, end, text, lineId}] — trả về map id → {code,args,sfx} */
export async function planShots({ bible, shots, images, ratio, onProgress }) {
  const sys = rulesText(bible, images, ratio);
  const cat = catalogText({ images });
  const SIZE = 30;
  const batches = []; for (let i = 0; i < shots.length; i += SIZE) batches.push(shots.slice(i, i + SIZE));
  const result = new Map(); let done = 0;
  await pool(batches, 3, async (batch, bi) => {
    const prevTxt = bi > 0 ? batches[bi - 1].slice(-3).map((s) => `${s.id}: ${s.text}`).join('\n') : '(start of video)';
    const list = batch.map((s) => `${s.id} [${(s.end - s.start).toFixed(1)}s, ${s.lineId}] ${s.text}`).join('\n');
    const out = await askJson({
      system: sys,
      tool: SHOTS_TOOL,
      maxTokens: 16000,
      content: `TEMPLATE CATALOG\n${cat}\n\nBIBLE\n${bibleText(bible)}\n\nPREVIOUS NARRATION\n${prevTxt}\n\nSHOTS TO PLAN (id [duration, line] narration) — return one entry per id, same order:\n${list}`,
    });
    for (const s of out.shots || []) if (s && s.id) result.set(s.id, s);
    done += batch.length; onProgress && onProgress(done / shots.length);
  });
  return result;
}

// ---------------------------------------------------------------- 3. Sửa shot bị đánh lỗi
export async function replanShots({ bible, shots, issues, images, ratio }) {
  const sys = rulesText(bible, images, ratio) + '\nThese shots were rejected by quality control. Fix each one: choose a better template and/or args that clearly match the narration. Do not reuse the rejected setup.';
  const list = shots.map((s) => `${s.id} [${(s.end - s.start).toFixed(1)}s] narration: ${s.text}\n   current: ${s.code} ${JSON.stringify(s.args || {}).slice(0, 400)}\n   problem: ${issues.get(s.id)}`).join('\n');
  const out = await askJson({ system: sys, tool: SHOTS_TOOL, maxTokens: 12000, content: `TEMPLATE CATALOG\n${catalogText({ images })}\n\nBIBLE\n${bibleText(bible)}\n\nREJECTED SHOTS\n${list}` });
  return new Map((out.shots || []).filter((s) => s && s.id).map((s) => [s.id, s]));
}

// ---------------------------------------------------------------- kiểm tra & chuẩn hoá kết quả
export function normalizePlan(code, args, { images, bible }) {
  let c = String(code || '').toUpperCase();
  let a = args && typeof args === 'object' ? { ...args } : {};
  if (!VALID.has(c) || BANNED_DEFAULT.has(c)) c = 'G1';
  if (TEMPLATES[c].ai && (!images || !a.imgPrompt)) {
    const t = a.title || a.caption || a.kicker || '';
    c = 'G1'; a = { view: bible.defaultView || 'vn', title: t };
  }
  if (c === 'G1' || c === 'G2') {
    if (!a.view) a.view = bible.defaultView || 'vn';
    if (c === 'G1') { a.markers = (Array.isArray(a.markers) ? a.markers : []).filter((m) => m && isFinite(m.lon) && isFinite(m.lat)).slice(0, 4); a.arrows = (Array.isArray(a.arrows) ? a.arrows : []).filter((x) => x && Array.isArray(x.from) && Array.isArray(x.to)).slice(0, 3); }
    if (c === 'G2' && !(isFinite(a.lon) && isFinite(a.lat))) c = 'G1';
  }
  if (c === 'D1') a.value = parseFloat(String(a.value ?? '').replace(/[^\d.]/g, '')) || 0;
  if (c === 'D2' && !Array.isArray(a.items)) a.items = [];
  if (c === 'D6' && !Array.isArray(a.milestones)) a.milestones = [];
  if (c === 'E3' && (!Array.isArray(a.nodes) || a.nodes.length < 3)) c = 'F6', a = { text: a.title || '' };
  return { code: c, args: a };
}

/** Hai bản đồ G1 liền nhau: đổi shot sau thành cảnh zoom G2 vào địa danh đầu tiên của nó (giữ nhịp hình ảnh). */
export function deRepeat(shots) {
  for (let i = 1; i < shots.length; i++) {
    const a = shots[i - 1], b = shots[i];
    if (a.tpl !== 'G1' || b.tpl !== 'G1') continue;
    const m = (b.args.markers || [])[0];
    if (!m) continue;
    b.tpl = b.code = 'G2'; b.canonical = 'geo_focus'; b.group = 'MAP';
    b.args = { era: b.args.era, view: b.args.view, lon: m.lon, lat: m.lat, label: m.label || '', title: b.args.title || '', highlight: b.args.highlight };
  }
}
export { TEMPLATES };

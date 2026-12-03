import { ApiKeys, AIProvider } from '../types';
import { callAI } from './aiClient';
import type { ChannelKit } from './channelKitService';
import { generateImageRaw, loadImg } from './channelKitService';
import { ensureFont } from './thumbnailMaker';

// Avatar + banner WITH their text, ready to upload: exact text in the prompt, text kept inside the area
// every device shows, spelling checked by AI on the crop a phone would show, and an app-drawn fallback.

// YouTube sizes (kept here so this module has no load-time dependency on channelKitService)
const AVATAR_SIZE = { w: 800, h: 800 };
const BANNER_SIZE = { w: 2560, h: 1440 };
const BANNER_SAFE = { w: 1546, h: 423 };
const SAFE_W = BANNER_SAFE.w / BANNER_SIZE.w;   // 0.604
const SAFE_H = BANNER_SAFE.h / BANNER_SIZE.h;   // 0.294

export const kitName = (k: ChannelKit) => k.names[k.chosenIndex ?? 0]?.name || k.banner.bannerText || '';

/** Short text for the round avatar: AI's pick, else initials (max 3) of the channel name. */
export const avatarText = (k: ChannelKit) => {
    const t = (k.avatar as any).text as string | undefined;
    if (t && t.trim() && t.trim().length <= 12) return t.trim();
    const words = kitName(k).replace(/[|:–-].*$/, '').split(/\s+/).filter(w => /\p{L}/u.test(w));
    if (words.length === 1) return words[0].slice(0, 10);
    return words.slice(0, 3).map(w => w[0].toUpperCase()).join('');
};

const colors = (k: ChannelKit) => k.brand.colors.map(c => `${c.name} ${c.hex}`).join(', ');
const font = (k: ChannelKit) => k.brand.fonts[0] || 'a bold, heavy sans-serif';
const langNote = (k: ChannelKit) => (k.market === 'en' ? '' : ' Vietnamese text: render every diacritic exactly (ă â đ ê ô ơ ư and all tone marks).');

/** Scene of the AI prompt, stripped of any old text/size instructions so ours are the only ones. */
const scene = (p: string) => p.replace(/--\w+\s+[\w:.]+/g, '').replace(/\s+/g, ' ').trim();

export const composeAvatarPrompt = (k: ChannelKit, target: 'general' | 'mj' = 'general') => {
    const text = avatarText(k);
    const base = `YouTube channel avatar for the channel "${kitName(k)}", square 1:1, 800x800 px. ${scene(k.avatar.promptGeneral || k.avatar.promptMidjourney)}
LAYOUT: the image will be cropped to a circle and shown as small as 48 px, so keep one simple, bold emblem centered, with nothing important outside the inner circle (central 70% of the width). Plain, high-contrast background that fills the whole square.
TEXT: write exactly "${text}" (nothing else, no other letters), large and centered inside the inner circle, in ${font(k)}, very thick strokes, with a strong outline so it reads at tiny size.${langNote(k)}
COLORS: ${colors(k)}. No watermark, no extra words, no small text, no border cut by the circle.`;
    return target === 'mj' ? `${base.replace(/\n/g, ' ')} --ar 1:1 --v 6` : base;
};

export const composeBannerPrompt = (k: ChannelKit, target: 'general' | 'mj' = 'general') => {
    const name = kitName(k), tag = k.banner.tagline;
    const base = `YouTube channel banner (channel art) for "${name}", 16:9, 2560x1440 px. ${scene(k.banner.promptGeneral || k.banner.promptMidjourney)}
LAYOUT: YouTube shows only a centered horizontal band on phones. Put ALL text inside the central safe area: the middle ${Math.round(SAFE_W * 100)}% of the width and the middle ${Math.round(SAFE_H * 100)}% of the height (1546x423 px in the centre of 2560x1440), with comfortable margins. Keep the lower-right corner of that band free. Everything outside the band is background only: extend the scene to the full 2560x1440 with no text, no faces and no key objects at the edges.
TEXT (exactly, nothing else): line 1 "${name}" — large title in ${font(k)}, about 40% of the band height;${tag ? ` line 2 "${tag}" — smaller tagline under it, about 15% of the band height;` : ''} centered, high contrast with an outline or soft shadow so it stays legible on small screens.${langNote(k)}
COLORS: ${colors(k)}. No watermark, no other words, no logos of other brands.`;
    return target === 'mj' ? `${base.replace(/\n/g, ' ')} --ar 16:9 --v 6` : base;
};

const noTextPrompt = (p: string) =>
    p.replace(/TEXT[^\n]*\n?/, 'TEXT: none. Absolutely no letters, words, numbers or logos anywhere; leave the text area as clean background.\n');

// ---------- canvas helpers ----------

const canvasOf = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')!] as const; };

const cover = async (url: string, w: number, h: number) => {
    const img = await loadImg(url);
    const [c, ctx] = canvasOf(w, h);
    ctx.imageSmoothingQuality = 'high';
    const s = Math.max(w / img.width, h / img.height);
    ctx.drawImage(img, (w - img.width * s) / 2, (h - img.height * s) / 2, img.width * s, img.height * s);
    return c;
};

/** What a phone shows of the banner (the 1546x423 centre). */
export const bannerMobileCrop = async (bannerUrl: string) => {
    const img = await loadImg(bannerUrl);
    const sx = (img.width * (1 - SAFE_W)) / 2, sy = (img.height * (1 - SAFE_H)) / 2;
    const [c, ctx] = canvasOf(BANNER_SAFE.w, BANNER_SAFE.h);
    ctx.drawImage(img, sx, sy, img.width * SAFE_W, img.height * SAFE_H, 0, 0, BANNER_SAFE.w, BANNER_SAFE.h);
    return c.toDataURL('image/jpeg', 0.9);
};

/** Avatar as YouTube shows it: circle, outside masked white. */
const avatarCircle = async (url: string) => {
    const img = await loadImg(url);
    const [c, ctx] = canvasOf(512, 512);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 512, 512);
    ctx.save(); ctx.beginPath(); ctx.arc(256, 256, 256, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(img, 0, 0, 512, 512); ctx.restore();
    return c.toDataURL('image/jpeg', 0.9);
};

const fitText = (ctx: CanvasRenderingContext2D, text: string, family: string, weight: string, maxW: number, maxH: number) => {
    let size = maxH;
    do { ctx.font = `${weight} ${size}px ${family}`; size -= 2; } while (size > 10 && ctx.measureText(text).width > maxW);
    return size + 2;
};

const drawLine = (ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, fill: string, stroke: string) => {
    ctx.lineJoin = 'round'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = size * 0.18; ctx.shadowOffsetY = size * 0.05;
    ctx.lineWidth = Math.max(4, size * 0.12); ctx.strokeStyle = stroke; ctx.strokeText(text, x, y);
    ctx.shadowColor = 'transparent'; ctx.fillStyle = fill; ctx.fillText(text, x, y);
};

const pal = (k: ChannelKit) => {
    const hx = k.brand.colors.map(c => c.hex);
    const lum = (h: string) => { const n = parseInt(h.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); };
    const light = [...hx].sort((a, b) => lum(b) - lum(a))[0] || '#FFFFFF';
    const accent = hx.find(h => lum(h) > 120 && h !== light) || '#FFD54A';
    return { main: lum(light) > 150 ? light : '#FFFFFF', accent, stroke: '#0B0B0B' };
};

/** Banner text drawn by the app inside the safe area (spelling guaranteed). Returns JPEG under 6 MB. */
export const overlayBannerText = async (bgUrl: string, k: ChannelKit) => {
    await ensureFont();
    const c = await cover(bgUrl, BANNER_SIZE.w, BANNER_SIZE.h);
    const g = c.getContext('2d')!;
    const sw = BANNER_SAFE.w * 0.9, sh = BANNER_SAFE.h, cx = BANNER_SIZE.w / 2, cy = BANNER_SIZE.h / 2;
    const p = pal(k), fam = '"Be Vietnam Pro", "Segoe UI", sans-serif';
    // soft dark band behind the text for contrast
    const grad = g.createLinearGradient(0, cy - sh / 2, 0, cy + sh / 2);
    grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(0.5, 'rgba(0,0,0,0.38)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(cx - BANNER_SAFE.w / 2, cy - sh / 2, BANNER_SAFE.w, sh);
    const tag = k.banner.tagline;
    const titleSize = fitText(g, kitName(k), fam, '900', sw, sh * (tag ? 0.42 : 0.55));
    drawLine(g, kitName(k), cx, cy - (tag ? sh * 0.12 : 0), titleSize, p.main, p.stroke);
    if (tag) {
        const ts = fitText(g, tag, fam, '800', sw * 0.9, sh * 0.15);
        g.font = `800 ${ts}px ${fam}`;
        drawLine(g, tag, cx, cy + sh * 0.24, ts, p.accent, p.stroke);
    }
    return c.toDataURL('image/jpeg', 0.92);
};

/** Avatar text drawn by the app, centered in the inner circle. */
export const overlayAvatarText = async (bgUrl: string, k: ChannelKit) => {
    await ensureFont();
    const c = await cover(bgUrl, AVATAR_SIZE.w, AVATAR_SIZE.h);
    const g = c.getContext('2d')!;
    const t = avatarText(k), p = pal(k), fam = t.length <= 4 ? '"Anton", "Be Vietnam Pro", sans-serif' : '"Be Vietnam Pro", sans-serif';
    const size = fitText(g, t, fam, t.length <= 4 ? '400' : '900', AVATAR_SIZE.w * 0.62, AVATAR_SIZE.h * 0.42);
    drawLine(g, t, AVATAR_SIZE.w / 2, AVATAR_SIZE.h / 2, size, p.main, p.stroke);
    return c.toDataURL('image/png');
};

// ---------- verification ----------

const norm = (s: string) => s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Asks Gemini to read the text on the image; ok only if every expected line is there, letter for letter. */
export const verifyImageText = async (imageUrl: string, expected: string[], apiKeys: ApiKeys): Promise<{ ok: boolean; read: string; checked: boolean }> => {
    if (!apiKeys.gemini) return { ok: true, read: '', checked: false };
    const b64 = imageUrl.split(',')[1] || '';
    const mime = (imageUrl.match(/^data:([^;]+)/) || [])[1] || 'image/png';
    try {
        const read = await callAI('gemini', 'gemini-3.5-flash', apiKeys.gemini, 'Transcribe EXACTLY all text visible in this image, character by character, keeping every diacritic. One line per text line. If there is no text, answer NONE. Output only the text.', [{ videoId: 'img', label: 'image', mime, base64: b64 }], { imageDetail: 'high' });
        const got = norm(read);
        return { ok: expected.filter(Boolean).every(e => got.includes(norm(e))), read: read.trim(), checked: true };
    } catch { return { ok: true, read: '', checked: false }; }
};

export interface BrandImageResult { url: string; mode: 'ai' | 'app'; note: string; read?: string }

/**
 * Banner/avatar ready to upload. Up to 2 AI attempts with the text inside; each is read back on the area a phone shows
 * (banner) or the circle (avatar). If the text is misspelt or cut, the AI draws only the background and the app writes the text.
 */
export const makeBrandImage = async (
    kind: 'avatar' | 'banner', k: ChannelKit, apiKeys: ApiKeys, provider: AIProvider,
    onStep?: (s: string) => void, forceAppText = false,
): Promise<BrandImageResult> => {
    const prompt = kind === 'avatar' ? composeAvatarPrompt(k) : composeBannerPrompt(k);
    const expected = kind === 'avatar' ? [avatarText(k)] : [kitName(k), k.banner.tagline];
    const size = kind === 'avatar' ? AVATAR_SIZE : BANNER_SIZE;
    const finish = async (raw: string) => {
        const c = await cover(raw, size.w, size.h);
        return kind === 'avatar' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.92);
    };
    let lastRead = '';
    if (!forceAppText) {
        for (let attempt = 1; attempt <= 2; attempt++) {
            onStep?.(`AI đang vẽ ${kind === 'avatar' ? 'ảnh đại diện' : 'ảnh bìa'} có chữ (lần ${attempt})…`);
            const url = await finish(await generateImageRaw(prompt, kind === 'avatar' ? '1:1' : '16:9', apiKeys, provider));
            onStep?.('Đang kiểm tra chính tả và vị trí chữ…');
            const v = await verifyImageText(kind === 'banner' ? await bannerMobileCrop(url) : await avatarCircle(url), expected, apiKeys);
            lastRead = v.read;
            if (v.ok) return { url, mode: 'ai', read: v.read, note: v.checked ? 'Chữ đúng chính tả và nằm trọn trong vùng hiển thị trên mọi thiết bị.' : 'Chưa kiểm tra được chữ (cần key Gemini): hãy xem lại chính tả.' };
        }
    }
    onStep?.('AI vẽ nền, app tự in chữ để đảm bảo đúng chính tả…');
    const bg = await finish(await generateImageRaw(noTextPrompt(prompt), kind === 'avatar' ? '1:1' : '16:9', apiKeys, provider));
    const url = kind === 'avatar' ? await overlayAvatarText(bg, k) : await overlayBannerText(bg, k);
    return { url, mode: 'app', read: lastRead, note: forceAppText ? 'Chữ do app in, đúng chính tả 100%.' : `AI vẽ chữ chưa đúng${lastRead ? ` (đọc được: "${lastRead.replace(/\s+/g, ' ').slice(0, 80)}")` : ''}, nên app đã tự in chữ lên nền: đúng chính tả 100%, nằm trong vùng an toàn.` };
};

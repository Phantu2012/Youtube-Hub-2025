import { fitToSize, loadImg } from './channelKitService';

// In-app YouTube thumbnail: AI background (no text) + text drawn by the app so Vietnamese diacritics are always correct.

export const THUMB_W = 1280;
export const THUMB_H = 720;
export const THUMB_MAX_BYTES = 2 * 1024 * 1024;

export type TextPosition = 'left' | 'right' | 'center' | 'bottom';

export interface ThumbTextStyle {
    line1: string;
    line2: string;
    position: TextPosition;
    color1: string;
    color2: string;
    stroke: string;
    sizePct: number;      // font size as % of height for line 1 (line 2 = 85%)
    font: string;
    shade: boolean;       // dark gradient behind text for contrast
}

export const DEFAULT_STYLE: ThumbTextStyle = {
    line1: '', line2: '', position: 'left', color1: '#FFE600', color2: '#FFFFFF', stroke: '#000000', sizePct: 15, font: 'Be Vietnam Pro', shade: true,
};

let fontReady: Promise<void> | null = null;
export const ensureFont = () => {
    if (fontReady) return fontReady;
    fontReady = (async () => {
        try {
            if (!document.querySelector('link[data-thumb-font]')) {
                const l = document.createElement('link');
                l.rel = 'stylesheet';
                l.href = 'https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@800;900&family=Anton&display=swap';
                l.setAttribute('data-thumb-font', '1');
                document.head.appendChild(l);
            }
            await Promise.race([
                Promise.all([document.fonts.load('900 80px "Be Vietnam Pro"', 'Ệ'), document.fonts.load('400 80px "Anton"', 'A')]),
                new Promise(r => setTimeout(r, 4000)),
            ]);
        } catch { /* fall back to system fonts */ }
    })();
    return fontReady;
};

/** Breaks text into lines that fit maxWidth. */
const wrap = (ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] => {
    const words = text.split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let cur = '';
    for (const w of words) {
        const test = cur ? `${cur} ${w}` : w;
        if (ctx.measureText(test).width > maxWidth && cur) { lines.push(cur); cur = w; } else cur = test;
    }
    if (cur) lines.push(cur);
    return lines;
};

/** Composes the final 1280x720 thumbnail; returns a JPEG data URL under 2 MB. */
export const composeThumbnail = async (background: string, s: ThumbTextStyle): Promise<string> => {
    await ensureFont();
    const bg = await loadImg(await fitToSize(background, THUMB_W, THUMB_H));
    const c = document.createElement('canvas');
    c.width = THUMB_W; c.height = THUMB_H;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(bg, 0, 0);

    const side = s.position === 'left' || s.position === 'right';
    const areaW = side ? THUMB_W * 0.56 : THUMB_W * 0.9;
    const pad = THUMB_W * 0.04;
    if (s.shade) {
        let g: CanvasGradient;
        if (s.position === 'left') g = ctx.createLinearGradient(0, 0, THUMB_W * 0.7, 0);
        else if (s.position === 'right') g = ctx.createLinearGradient(THUMB_W, 0, THUMB_W * 0.3, 0);
        else g = ctx.createLinearGradient(0, THUMB_H, 0, s.position === 'bottom' ? THUMB_H * 0.45 : 0);
        g.addColorStop(0, 'rgba(0,0,0,0.72)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, THUMB_W, THUMB_H);
    }

    const blocks: { text: string; size: number; color: string }[] = [];
    const font = (size: number) => `900 ${size}px "${s.font}", "Arial Black", Arial, sans-serif`;
    const mk = (text: string, pct: number, color: string) => {
        if (!text.trim()) return;
        let size = Math.round(THUMB_H * pct / 100);
        ctx.font = font(size);
        let lines = wrap(ctx, text.toUpperCase(), areaW);
        while ((lines.length > 2 || lines.some(l => ctx.measureText(l).width > areaW)) && size > 28) {
            size -= 4; ctx.font = font(size); lines = wrap(ctx, text.toUpperCase(), areaW);
        }
        lines.forEach(l => blocks.push({ text: l, size, color }));
    };
    mk(s.line1, s.sizePct, s.color1);
    mk(s.line2, s.sizePct * 0.85, s.color2);

    const lineGap = 1.08;
    const totalH = blocks.reduce((h, b) => h + b.size * lineGap, 0);
    let y = s.position === 'bottom' ? THUMB_H - pad - totalH : (THUMB_H - totalH) / 2;
    ctx.textBaseline = 'top';
    for (const b of blocks) {
        ctx.font = font(b.size);
        const w = ctx.measureText(b.text).width;
        const x = s.position === 'left' ? pad : s.position === 'right' ? THUMB_W - pad - w : (THUMB_W - w) / 2;
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(6, b.size * 0.14);
        ctx.strokeStyle = s.stroke;
        ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = b.size * 0.15; ctx.shadowOffsetY = b.size * 0.04;
        ctx.strokeText(b.text, x, y);
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = b.color;
        ctx.fillText(b.text, x, y);
        y += b.size * lineGap;
    }

    let q = 0.92;
    let out = c.toDataURL('image/jpeg', q);
    while (out.length * 0.75 > THUMB_MAX_BYTES && q > 0.5) { q -= 0.08; out = c.toDataURL('image/jpeg', q); }
    return out;
};

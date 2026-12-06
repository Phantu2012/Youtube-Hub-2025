// pack.js — Bo phong cach "bando": Dark Map Documentary + Countryball (1080p, nen toi, Countryball 2 mat).
import { E, registerShot, img, text } from '/engine/core.js';
import { loadWorld } from '../doodle/map.js';
import './templates.js';
import './hub_templates.js';
export * from './countryball.js';
export * from './hud.js';
export * from './templates.js';

export async function init(E) {
  // Mac dinh nen toi
  E.cfg.style = 'dark';
  E.cfg.bars = 'none';
  E.cfg.captionStyle = 'cinematic';
  await loadWorld().catch(() => {});
}

// Phu de kieu phim tai lieu: chia cau thanh cum <= 9 chu (ngat o dau cau/dau phay), hien ca cum, chu dang doc mau vang.
// (ban cu truyen font 'bold "Be Vietnam Pro"' -> chuoi font sai, canvas roi ve chu 10px)
const _chunks = new WeakMap();
function chunksOf(ws) {
  let c = _chunks.get(ws); if (c) return c;
  c = []; let cur = [];
  ws.forEach((w, i) => {
    cur.push(i);
    const end = /[,.;:!?…]$/.test(w.w) || /[,.;:!?…]["”]?$/.test(w.w);
    if (cur.length >= 9 || (end && cur.length >= 4)) { c.push(cur); cur = []; }
  });
  if (cur.length) { if (c.length && cur.length < 3 && c[c.length - 1].length + cur.length <= 11) c[c.length - 1].push(...cur); else c.push(cur); }
  _chunks.set(ws, c); return c;
}
export function captions(g, ws, idx, t, style) {
  const ch = chunksOf(ws).find((k) => k.includes(idx)); if (!ch) return;
  const words = ch.map((i) => ws[i].w.replace(/[“”"]/g, ''));
  const size = 50, font = '"Be Vietnam Pro", sans-serif', y = E.H * 0.885;
  g.save();
  g.font = `700 ${size}px ${font}`;
  const space = g.measureText(' ').width, widths = words.map((w) => g.measureText(w).width);
  const total = widths.reduce((a, b) => a + b, 0) + space * (words.length - 1);
  const scale = total > E.W * 0.86 ? (E.W * 0.86) / total : 1;
  g.translate(E.W / 2, y); g.scale(scale, scale);
  g.fillStyle = 'rgba(10,14,20,0.55)';
  g.beginPath(); g.roundRect(-total / 2 - 26, -size * 0.85, total + 52, size * 1.7, 14); g.fill();
  let x = -total / 2;
  words.forEach((w, k) => {
    const cur = ch[k] === idx;
    text(g, w, x, 0, { size, font, weight: 700, align: 'left', color: cur ? '#F5C443' : '#F2F2F2', stroke: 5, strokeColor: '#0E141C' });
    x += widths[k] + space;
  });
  g.restore();
}

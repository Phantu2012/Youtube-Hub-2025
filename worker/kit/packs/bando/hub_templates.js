// hub_templates.js — mau canh them cho "Xuong Video" (Youtube Hub worker):
//   ai_scene  (H1) anh AI toan khung + Ken Burns + chinh mau theo thoi ky + tieu de duoi
//   ai_photo  (H2) anh AI in kieu anh tu lieu (polaroid, sepia, bang dinh) + chu thich
//   geo_map   (G1) ban do toa do that: vung xem, to mau nuoc, ghim dia danh, mui ten tien quan
//   geo_focus (G2) ban do zoom vao 1 dia danh (toa do that) + vong quet + nhan
//   thumb          anh thumbnail (render.mjs --thumb)
// Khong co anh -> ve nen chuyen mau sach (khong in chu bao loi).
import { E, registerShot, registerTemplate, text, img, clamp, ease } from '/engine/core.js';
import { drawMap, projector, VIEWS } from '../doodle/map.js';
import { drawCountryball } from './countryball.js';
import { drawHUD } from './hud.js';

const C = { sea: '#1B2633', land: '#353B44', vn: '#B8897C', gold: '#F5C443', red: '#E0453A', text: '#F2F2F2', ally: '#F5C443', enemy: '#E0453A', neutral: '#9FB3C8' };
const FONT = '"Be Vietnam Pro", sans-serif';

function reg(code, name, def) {
  registerShot(code, def); registerTemplate(code, def);
  registerShot(name, def); registerTemplate(name, def);
}
// lay tham so giong cac mau bando: shot + hud + args
function opts(info) {
  if (typeof info === 'number') return { dur: info, o: {} };
  const sh = (info && info.shot) || {};
  return { dur: (info && info.dur) || 3.5, o: { ...sh, ...(sh.hud || {}), ...((info && info.args) || {}) } };
}
const ERA_GRADE = {
  ancient: { tint: 'rgba(196,122,78,0.20)', filter: 'sepia(0.55) contrast(1.05) saturate(0.9)' },
  feudal: { tint: 'rgba(180,120,60,0.16)', filter: 'sepia(0.45) contrast(1.05)' },
  colonial: { tint: 'rgba(150,120,80,0.18)', filter: 'sepia(0.6) contrast(1.1) saturate(0.7)' },
  ww: { tint: 'rgba(40,50,60,0.22)', filter: 'grayscale(0.75) contrast(1.15)' },
  coldwar: { tint: 'rgba(30,60,70,0.18)', filter: 'saturate(0.7) contrast(1.1)' },
  modern: { tint: 'rgba(20,30,45,0.12)', filter: 'contrast(1.05)' },
};
const grade = (o) => ERA_GRADE[o.era || E.cfg.era] || ERA_GRADE.modern;

function vignette(g, k = 0.75) {
  const r = g.createRadialGradient(E.W / 2, E.H / 2, E.H * 0.35, E.W / 2, E.H / 2, E.W * 0.75);
  r.addColorStop(0, 'rgba(0,0,0,0)'); r.addColorStop(1, `rgba(0,0,0,${k})`);
  g.fillStyle = r; g.fillRect(0, 0, E.W, E.H);
}
function fallbackBg(g, lt, o) {
  const gr = g.createLinearGradient(0, 0, E.W, E.H);
  gr.addColorStop(0, '#141B25'); gr.addColorStop(1, o.era === 'ancient' || o.era === 'feudal' ? '#3A2A1E' : '#1B2633');
  g.fillStyle = gr; g.fillRect(0, 0, E.W, E.H);
  g.save(); g.globalAlpha = 0.18; g.strokeStyle = C.gold; g.lineWidth = 1;
  for (let i = 0; i < 14; i++) { const y = ((i * 97 + lt * 22) % (E.H + 100)) - 50; g.beginPath(); g.moveTo(0, y); g.lineTo(E.W, y + 60); g.stroke(); }
  g.restore();
}
// ve anh phu kin khung voi Ken Burns
function coverImage(g, im, lt, dur, move = 'in', filter = '') {
  const p = clamp(lt / Math.max(dur, 0.1));
  const s0 = move === 'out' ? 1.14 : 1.02, s1 = move === 'out' ? 1.02 : 1.14;
  const sc = s0 + (s1 - s0) * ease.inOut(p);
  const dx = move === 'left' ? (0.5 - p) * 80 : move === 'right' ? (p - 0.5) * 80 : 0;
  const base = Math.max(E.W / im.width, E.H / im.height) * sc;
  const w = im.width * base, h = im.height * base;
  g.save(); if (filter) g.filter = filter;
  g.drawImage(im, (E.W - w) / 2 + dx, (E.H - h) / 2, w, h);
  g.restore();
}
function lowerThird(g, title, kicker, lt) {
  if (!title) return;
  const k = ease.out(clamp((lt - 0.2) / 0.5));
  g.save(); g.globalAlpha = k;
  g.font = `800 50px ${FONT}`; const w = Math.min(E.W * 0.7, g.measureText(title).width + 80);
  const x = 90, y = E.H * 0.74;
  g.fillStyle = 'rgba(14,20,28,0.82)'; g.fillRect(x, y, w * k, 84);
  g.fillStyle = C.gold; g.fillRect(x, y, 8, 84);
  text(g, title, x + 36, y + 44, { size: 46, font: FONT, weight: 800, color: C.text, align: 'left' });
  if (kicker) text(g, kicker.toUpperCase(), x + 36, y - 22, { size: 26, font: FONT, weight: 700, color: C.gold, align: 'left', spacing: 3 });
  g.restore();
}

// H1 ai_scene — args: img, title, kicker, move(in|out|left|right), era
const ai_scene = {
  draw(g, lt, info) {
    const { dur, o } = opts(info); const im = o.img ? img(o.img) : null; const gd = grade(o);
    if (im) coverImage(g, im, lt, dur, o.move || 'in', gd.filter); else fallbackBg(g, lt, o);
    g.fillStyle = gd.tint; g.fillRect(0, 0, E.W, E.H);
    vignette(g, 0.8);
    lowerThird(g, o.title, o.kicker, lt);
    if (o.hudOn) drawHUD(g, o);
  },
};
reg('H1', 'ai_scene', ai_scene);

// H2 ai_photo — args: img, caption, era
const ai_photo = {
  draw(g, lt, info) {
    const { dur, o } = opts(info); const im = o.img ? img(o.img) : null; const p = clamp(lt / dur);
    g.fillStyle = '#121820'; g.fillRect(0, 0, E.W, E.H);
    // nen giay cu mo
    g.save(); g.globalAlpha = 0.25; for (let i = 0; i < 6; i++) { g.fillStyle = i % 2 ? '#1B2633' : '#0F151F'; g.fillRect(0, i * E.H / 6, E.W, E.H / 6); } g.restore();
    const zoom = 1 + p * 0.06, rot = -0.025 + p * 0.01;
    const fw = 1180, fh = 820, iw = 1100, ih = 660;
    g.save(); g.translate(E.W / 2, E.H * 0.47); g.rotate(rot); g.scale(zoom, zoom);
    g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 40; g.shadowOffsetY = 18;
    g.fillStyle = '#E8E4D8'; g.fillRect(-fw / 2, -fh / 2, fw, fh); g.shadowColor = 'transparent';
    g.save(); g.beginPath(); g.rect(-iw / 2, -fh / 2 + 40, iw, ih); g.clip();
    if (im) {
      const s = Math.max(iw / im.width, ih / im.height) * (1.04 + p * 0.05);
      g.filter = o.color ? 'contrast(1.05)' : 'grayscale(1) sepia(0.35) contrast(1.15)';
      g.drawImage(im, -im.width * s / 2, -fh / 2 + 40 + ih / 2 - im.height * s / 2, im.width * s, im.height * s);
      g.filter = 'none';
    } else { g.fillStyle = '#2a2a2a'; g.fillRect(-iw / 2, -fh / 2 + 40, iw, ih); }
    g.restore();
    // bang dinh
    g.fillStyle = 'rgba(230,215,170,0.75)'; g.save(); g.rotate(-0.2); g.fillRect(-fw / 2 - 20, -fh / 2 - 10, 180, 46); g.restore();
    g.save(); g.rotate(0.18); g.fillRect(fw / 2 - 170, -fh / 2 - 50, 180, 46); g.restore();
    if (o.caption) text(g, o.caption, 0, fh / 2 - 60, { size: 34, font: '"Lora", serif', weight: 700, italic: true, color: '#2b2b2b' });
    g.restore();
    vignette(g, 0.6);
  },
};
reg('H2', 'ai_photo', ai_photo);

// --- ban do toa do that
const hlColors = (h) => { const out = {}; for (const [k, v] of Object.entries(h || {})) out[k] = C[v] || v; return out; };
function viewOf(v) { if (Array.isArray(v) && v.length === 4) return v; return VIEWS[v] ? v : 'vn'; }
function pin(g, x, y, label, lt, at, color = C.gold) {
  if (lt < at) return; const k = ease.outBack ? ease.outBack(clamp((lt - at) / 0.45)) : ease.out(clamp((lt - at) / 0.45));
  g.save(); g.translate(x, y);
  const r = 12 + Math.sin(lt * 5) * 3;
  g.strokeStyle = color; g.lineWidth = 3; g.globalAlpha = 0.6; g.beginPath(); g.arc(0, 0, r * 2.2, 0, Math.PI * 2); g.stroke();
  g.globalAlpha = 1; g.fillStyle = color; g.beginPath(); g.arc(0, 0, 10 * k, 0, Math.PI * 2); g.fill();
  g.lineWidth = 2; g.strokeStyle = '#0E141C'; g.stroke();
  if (label) {
    g.font = `800 34px ${FONT}`; const w = g.measureText(label).width + 30;
    g.globalAlpha = clamp((lt - at - 0.2) / 0.4);
    g.fillStyle = 'rgba(14,20,28,0.88)'; g.fillRect(18, -56, w, 48); g.fillStyle = color; g.fillRect(18, -56, 5, 48);
    text(g, label, 33, -31, { size: 30, font: FONT, weight: 800, color: C.text, align: 'left' });
  }
  g.restore();
}
function thickArrow(g, a, b, p, color, lw = 16) {
  if (p <= 0) return;
  const mx = (a[0] + b[0]) / 2 - (b[1] - a[1]) * 0.18, my = (a[1] + b[1]) / 2 + (b[0] - a[0]) * 0.18;
  const N = 40, pts = [];
  for (let i = 0; i <= N * p; i++) { const t = i / N; pts.push([(1 - t) ** 2 * a[0] + 2 * (1 - t) * t * mx + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * my + t * t * b[1]]); }
  if (pts.length < 2) return;
  g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = lw + 8; g.beginPath(); pts.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.stroke();
  g.strokeStyle = color; g.lineWidth = lw; g.beginPath(); pts.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.stroke();
  const e = pts[pts.length - 1], d = pts[pts.length - 2], ang = Math.atan2(e[1] - d[1], e[0] - d[0]);
  g.fillStyle = color; g.beginPath(); g.moveTo(e[0] + Math.cos(ang) * lw * 1.8, e[1] + Math.sin(ang) * lw * 1.8);
  g.lineTo(e[0] + Math.cos(ang + 2.4) * lw * 2, e[1] + Math.sin(ang + 2.4) * lw * 2); g.lineTo(e[0] + Math.cos(ang - 2.4) * lw * 2, e[1] + Math.sin(ang - 2.4) * lw * 2); g.closePath(); g.fill();
  g.restore();
}

// G1 geo_map — args: view (ten vung hoac [lonMin,latMin,lonMax,latMax]), highlight {ten nuoc tieng Viet: mau|ally|enemy|neutral},
//   markers [{lon,lat,label,side}], arrows [{from:[lon,lat],to:[lon,lat],side,label}], title, zoom(0..0.3)
const geo_map = {
  draw(g, lt, info) {
    const { dur, o } = opts(info); const p = clamp(lt / dur); const view = viewOf(o.view);
    const zoom = 1 + (o.zoom ?? 0.06) * ease.inOut(p);
    g.save(); g.translate(E.W / 2, E.H / 2); g.scale(zoom, zoom); g.translate(-E.W / 2, -E.H / 2);
    const hl = { 'Việt Nam': o.era === 'ancient' ? '#C47A4E' : C.vn, ...hlColors(o.highlight) };
    const P = drawMap(g, view, { sea: C.sea, land: C.land, highlight: hl, islands: true, islandLabels: true, coast: 2.5 });
    const arrows = Array.isArray(o.arrows) ? o.arrows : [];
    arrows.forEach((a, i) => {
      if (!a || !a.from || !a.to) return; const at = 0.3 + i * 0.35;
      const A = P(a.from[0], a.from[1]), B = P(a.to[0], a.to[1]);
      thickArrow(g, A, B, clamp((lt - at) / Math.max(0.8, dur * 0.45)), C[a.side] || C.enemy, 14);
      if (a.label) pin(g, (A[0] + B[0]) / 2, (A[1] + B[1]) / 2, a.label, lt, at + 0.6, C[a.side] || C.enemy);
    });
    (Array.isArray(o.markers) ? o.markers : []).forEach((m, i) => {
      if (!m || typeof m.lon !== 'number') return; const q = P(m.lon, m.lat);
      pin(g, q[0], q[1], m.label, lt, 0.15 + i * 0.3, C[m.side] || C.gold);
    });
    g.restore();
    lowerThird(g, o.title, o.kicker, lt);
    drawHUD(g, o);
  },
};
reg('G1', 'geo_map', geo_map);

// G2 geo_focus — args: view, lon, lat, label, title, zoomTo(1.5..3)
const geo_focus = {
  draw(g, lt, info) {
    const { dur, o } = opts(info); const view = viewOf(o.view);
    const P0 = projector(view); const q = typeof o.lon === 'number' ? P0(o.lon, o.lat) : [E.W / 2, E.H / 2];
    const k = ease.inOut(clamp(lt / (dur * 0.55))); const z = 1 + k * ((o.zoomTo || 2.2) - 1);
    g.save(); g.translate(E.W / 2, E.H / 2); g.scale(z, z); g.translate(-(E.W / 2 + (q[0] - E.W / 2) * k), -(E.H / 2 + (q[1] - E.H / 2) * k));
    drawMap(g, view, { sea: C.sea, land: C.land, highlight: { 'Việt Nam': C.vn, ...hlColors(o.highlight) }, islands: true, islandLabels: z < 1.6, coast: 2.5 });
    g.restore();
    // vong quet tai tam man hinh sau khi zoom
    const sx = E.W / 2 + (q[0] - E.W / 2) * (1 - k), sy = E.H / 2 + (q[1] - E.H / 2) * (1 - k);
    g.save(); g.strokeStyle = C.gold; g.lineWidth = 3;
    for (let i = 0; i < 3; i++) { const r = ((lt * 60 + i * 40) % 120) + 20; g.globalAlpha = 1 - r / 140; g.beginPath(); g.arc(sx, sy, r, 0, Math.PI * 2); g.stroke(); }
    g.globalAlpha = 1; g.fillStyle = C.red; g.beginPath(); g.arc(sx, sy, 9, 0, Math.PI * 2); g.fill(); g.restore();
    if (o.label) pin(g, sx, sy, o.label, lt, dur * 0.45, C.gold);
    lowerThird(g, o.title, o.kicker, lt);
    drawHUD(g, o);
  },
};
reg('G2', 'geo_focus', geo_focus);

// thumbnail: ban do toi + 2 countryball + tieu de lon (E.cfg.thumb = {title, highlight, flag1, flag2, img})
registerShot('thumb', {
  get images() { const t = E.cfg.thumb || {}; return t.img ? [t.img] : []; },
  draw(g) {
    const t = E.cfg.thumb || {}; const im = t.img ? img(t.img) : null;
    if (im) coverImage(g, im, 1, 2, 'in', 'contrast(1.1) saturate(1.1)');
    else drawMap(g, t.view && VIEWS[t.view] ? t.view : 'vn', { sea: C.sea, land: C.land, highlight: { 'Việt Nam': C.vn }, islands: true, islandLabels: false });
    const gr = g.createLinearGradient(0, 0, E.W, 0); gr.addColorStop(0, 'rgba(10,14,20,0.92)'); gr.addColorStop(0.6, 'rgba(10,14,20,0.35)'); gr.addColorStop(1, 'rgba(10,14,20,0)');
    g.fillStyle = gr; g.fillRect(0, 0, E.W, E.H);
    if (t.flag1) drawCountryball(g, E.W * 0.70, E.H * 0.58, 230, { flag: t.flag1, mood: t.mood1 || 'determined', t: 0, look: 1 });
    if (t.flag2) drawCountryball(g, E.W * 0.90, E.H * 0.70, 150, { flag: t.flag2, mood: t.mood2 || 'shock', t: 0, look: -1 });
    const words = String(t.title || E.cfg.title || '').toUpperCase().split(/\s+/).filter(Boolean);
    const lines = []; let cur = '';
    g.font = `900 112px ${FONT}`;
    for (const w of words) { const nx = cur ? cur + ' ' + w : w; if (g.measureText(nx).width > E.W * 0.56 && cur) { lines.push(cur); cur = w; } else cur = nx; }
    if (cur) lines.push(cur);
    const hi = String(t.highlight || '').toUpperCase();
    lines.slice(0, 4).forEach((ln, i) => text(g, ln, 90, E.H * 0.30 + i * 128, { size: 112, font: FONT, weight: 900, align: 'left', color: hi && ln.includes(hi) ? C.gold : '#FFFFFF', stroke: 10, strokeColor: '#0E141C' }));
    g.fillStyle = C.red; g.fillRect(90, E.H * 0.30 - 110, 220, 14);
  },
});

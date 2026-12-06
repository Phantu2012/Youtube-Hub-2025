// Claude xem ảnh tổng hợp (mỗi tấm 16 khung, 1 khung/shot, có ghi mã shot) và chỉ ra shot hỏng / lệch lời thoại.
import fs from 'node:fs';
import { askJson, imageBlock } from './claude.mjs';
import { CFG } from './config.mjs';

const QC_TOOL = {
  name: 'qc_report',
  description: 'Quality-control findings for the storyboard frames',
  schema: {
    type: 'object', required: ['problems'],
    properties: {
      problems: {
        type: 'array',
        items: {
          type: 'object', required: ['id', 'severity', 'issue'],
          properties: {
            id: { type: 'string', description: 'shot id printed under the frame, e.g. s0012' },
            severity: { type: 'string', enum: ['high', 'low'] },
            issue: { type: 'string', description: 'what is wrong, in one sentence' },
          },
        },
      },
    },
  },
};

const SYSTEM = `You are the quality-control editor of a dark-map + countryball documentary. Each contact-sheet tile is one shot; the label under it is "shotId time narration".
Flag a shot as HIGH only if a viewer would notice a real problem:
- the picture contradicts or is unrelated to its narration (wrong country/flag/side, wrong place, wrong year or number on screen);
- leftover placeholder or default text unrelated to this story (e.g. "B-52", "LINEBACKER", "BẠCH ĐẰNG", "18.12.1972" when the story is about something else);
- text overflowing, cut off, overlapping badly or unreadable; empty/black/broken frame;
- countryballs used for civilian tragedy; Hoàng Sa/Trường Sa shown as not Vietnamese;
- an AI image with gibberish text, distorted faces/hands, anachronisms, or gore.
Minor taste issues are LOW. Do not report shots that are fine.`;

/** sheets: đường dẫn ảnh; shots: mảng shot (id, text, tpl). Trả về Map id → issue (chỉ lỗi nặng). */
export async function reviewSheets(sheets, shots) {
  const byId = new Map(shots.map((s) => [s.id, s]));
  const issues = new Map();
  for (let i = 0; i < sheets.length; i += 3) {
    const group = sheets.slice(i, i + 3);
    const content = [];
    group.forEach((p, k) => { content.push({ type: 'text', text: `Contact sheet ${i + k + 1}:` }); content.push(imageBlock(fs.readFileSync(p))); });
    const firstIdx = i * 16, ids = shots.slice(firstIdx, firstIdx + group.length * 16);
    content.push({ type: 'text', text: `Shots on these sheets (id | template | full narration):\n${ids.map((s) => `${s.id} | ${s.tpl} | ${s.text}`).join('\n')}\n\nReport problems.` });
    try {
      const out = await askJson({ model: CFG.model, system: SYSTEM, tool: QC_TOOL, maxTokens: 6000, content });
      for (const p of out.problems || []) if (p && p.severity === 'high' && byId.has(p.id)) issues.set(p.id, p.issue);
    } catch (e) { console.warn('QC lỗi (bỏ qua lô này):', e.message); }
  }
  return issues;
}

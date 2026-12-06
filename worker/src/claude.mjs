// Gọi Claude qua API, ép trả JSON đúng khuôn bằng "tool" bắt buộc. Tự thử lại khi quá tải.
import Anthropic from '@anthropic-ai/sdk';
import { CFG } from './config.mjs';
import { sleep } from './util.mjs';

let client = null;
const cli = () => (client ||= new Anthropic({ apiKey: CFG.anthropicKey, maxRetries: 3, timeout: 15 * 60 * 1000 }));

export const usage = { input: 0, output: 0, calls: 0 };

/**
 * @param {object} o { model, system, content (string | content blocks), tool: {name, description, schema}, maxTokens }
 * @returns tool input object
 */
export async function askJson({ model, system, content, tool, maxTokens = 16000 }) {
  if (!CFG.anthropicKey) throw new Error('Thiếu ANTHROPIC_API_KEY trong .env');
  let lastErr;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const msg = await cli().messages.create({
        model: model || CFG.model,
        max_tokens: maxTokens,
        system,
        messages: [{ role: 'user', content }],
        tools: [{ name: tool.name, description: tool.description, input_schema: tool.schema }],
        tool_choice: { type: 'tool', name: tool.name },
      });
      usage.input += msg.usage?.input_tokens || 0; usage.output += msg.usage?.output_tokens || 0; usage.calls++;
      const tu = msg.content.find((c) => c.type === 'tool_use');
      if (!tu) throw new Error('Claude không trả về dữ liệu có cấu trúc');
      if (msg.stop_reason === 'max_tokens') throw new Error('Claude trả lời bị cắt (max_tokens)');
      return tu.input;
    } catch (e) {
      lastErr = e;
      const status = e?.status || 0;
      if (status === 400 || status === 401 || status === 403 || status === 404) throw e;
      await sleep(4000 * attempt * attempt);
    }
  }
  throw lastErr;
}

export const imageBlock = (buf, mediaType = 'image/jpeg') => ({ type: 'image', source: { type: 'base64', media_type: mediaType, data: buf.toString('base64') } });

// LLM adapters (plain fetch, no SDKs). Default `mock` is free + offline.
import type { Emotion } from '@grant/shared';
import type { BrainEvent, BrainSnapshot } from '../contracts';
import { PERSONA_PROMPT } from './persona';
import { mockImprov } from './mockImprov';

export type LlmProviderName = 'mock' | 'ollama' | 'anthropic' | 'openai';
export interface ImprovResult { line: string; en?: string; emotion: Emotion | string; action: string }

export function getLlmProvider(): LlmProviderName {
  const p = (process.env.LLM_PROVIDER ?? 'mock').trim().toLowerCase();
  if (p === 'anthropic' && process.env.ANTHROPIC_API_KEY) return 'anthropic';
  if (p === 'openai' && process.env.OPENAI_API_KEY) return 'openai';
  if (p === 'ollama') return 'ollama';
  return 'mock';
}

function userPayload(event: BrainEvent, snap: BrainSnapshot, recent: string[]) {
  return JSON.stringify({
    event: event.type, detail: event.detail ?? {},
    state: { phase: snap.phase, grumpiness: Math.round(snap.grumpiness), room: snap.room },
    recentLines: recent.slice(-5),
  });
}

function parseJson(text: string): ImprovResult | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]);
    if (typeof o.line !== 'string') return null;
    return { line: o.line, en: typeof o.en === 'string' ? o.en : undefined, emotion: String(o.emotion ?? 'annoyed'), action: String(o.action ?? 'none') };
  } catch {
    return null;
  }
}

export async function callLlm(
  event: BrainEvent, snap: BrainSnapshot, recent: string[], signal: AbortSignal,
): Promise<ImprovResult | null> {
  const provider = getLlmProvider();
  const model = process.env.LLM_MODEL?.trim();
  const user = userPayload(event, snap, recent);

  if (provider === 'mock') return mockImprov(event, snap, recent);

  if (provider === 'ollama') {
    const base = process.env.OLLAMA_URL?.trim() || 'http://localhost:11434';
    const res = await fetch(`${base}/api/chat`, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: model || 'llama3.2', stream: false, format: 'json',
        options: { temperature: 0.9, num_predict: 80 },
        messages: [{ role: 'system', content: PERSONA_PROMPT }, { role: 'user', content: user }],
      }),
    });
    if (!res.ok) throw new Error(`ollama ${res.status}`);
    const j = (await res.json()) as { message?: { content?: string } };
    return parseJson(j.message?.content ?? '');
  }

  if (provider === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY ?? '',
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: model || 'claude-haiku-5-5', max_tokens: 120, system: PERSONA_PROMPT,
        messages: [{ role: 'user', content: user }],
      }),
    });
    if (!res.ok) throw new Error(`anthropic ${res.status}`);
    const j = (await res.json()) as { content?: { type: string; text?: string }[] };
    return parseJson(j.content?.find((c) => c.type === 'text')?.text ?? '');
  }

  // openai
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.OPENAI_API_KEY ?? ''}` },
    body: JSON.stringify({
      model: model || 'gpt-4o-mini', max_tokens: 120, temperature: 0.9,
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: PERSONA_PROMPT }, { role: 'user', content: user }],
    }),
  });
  if (!res.ok) throw new Error(`openai ${res.status}`);
  const j = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return parseJson(j.choices?.[0]?.message?.content ?? '');
}

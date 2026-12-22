// LBC AI API client — server-side only (Base44 backend functions / shared).
//
// Replaces base44.integrations.Core.InvokeLLM so this app runs on the
// owner's own unified LBC AI API (https://lbc-ai-api.vercel.app) instead
// of Base44 AI credit.
//
// Setup (required once per app): set LBC_API_KEY as a secret in Base44
// for this app, using the same custom password configured in Vercel for
// lbc-ai-api. Never put the value in code, frontend files, or chat.
//
// Fallback: if LBC_API_KEY is not set, calls fall back to Base44
// InvokeLLM so nothing breaks before the secret is added. Once the
// secret is set, all calls go to the LBC AI API and Base44 AI credit
// is no longer used for these calls.
//
// Known differences vs Base44 InvokeLLM:
// - add_context_from_internet: the LBC API has no live-web tool yet, so
//   the model is told it has no live web access and must not invent
//   citations. Callers that already fetch pages themselves are fine.
// - file_urls: URLs are passed to the model as references in the prompt;
//   file contents are not fetched by the API yet.

const LBC_AI_API_URL = 'https://lbc-ai-api.vercel.app/v1/chat';

export interface InvokeLbcAiParams {
  prompt: string;
  model?: string;
  add_context_from_internet?: boolean;
  response_json_schema?: Record<string, unknown>;
  file_urls?: string[];
  [key: string]: unknown;
}

// Map Base44 model names to LBC API tiers. Default is the cheap/fast
// tier to preserve credit; only clearly heavy models go higher.
export function tierForModel(model?: unknown): 'fast' | 'balanced' | 'best' {
  const m = String(model || '').toLowerCase();
  if (/opus|ultra|max/.test(m)) return 'best';
  if (/sonnet|_pro\b|pro$|gpt_5$|gpt-5$/.test(m)) return 'balanced';
  return 'fast'; // flash, mini, haiku, unknown, or no model
}

function lbcApiKey(): string {
  // Deno in Base44 backend functions. Guarded so unit tests (Node) and
  // any non-Deno context simply take the fallback path.
  try {
    const deno = (globalThis as any).Deno;
    return (deno?.env?.get?.('LBC_API_KEY') || '').trim();
  } catch {
    return '';
  }
}

function parseJsonReply(text: string): unknown {
  const cleaned = text.replace(/```json\s*/gi, '').replace(/```/g, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error('LBC AI API returned non-JSON output for a JSON-schema request');
  }
}

/**
 * InvokeLLM-compatible call.
 * @param client Base44 client (or asServiceRole) — used only for the
 *               no-secret fallback to Base44 InvokeLLM.
 * @param params Same shape as Core.InvokeLLM params.
 * @returns String reply, or parsed object when response_json_schema is set.
 */
export async function invokeLbcAi(client: any, params: InvokeLbcAiParams): Promise<any> {
  const key = lbcApiKey();
  if (!key) {
    // Fallback until the owner adds the LBC_API_KEY secret in Base44.
    return client.integrations.Core.InvokeLLM(params);
  }

  let prompt = String(params.prompt || '');
  if (Array.isArray(params.file_urls) && params.file_urls.length) {
    prompt += `\n\nAttached file URLs (reference only; contents are not fetched in this call):\n${params.file_urls.join('\n')}`;
  }
  if (params.add_context_from_internet) {
    prompt += '\n\nNote: you do not have live web access in this call. Answer from your knowledge, state uncertainty plainly, and do not invent sources or citations.';
  }
  if (params.response_json_schema) {
    prompt += `\n\nRespond with ONLY a JSON object matching this JSON schema. No markdown, no code fences, no commentary:\n${JSON.stringify(params.response_json_schema)}`;
  }

  const res = await fetch(LBC_AI_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ input: prompt, tier: tierForModel(params.model) }),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `LBC AI API request failed (${res.status})`);
  }
  const text = typeof data?.text === 'string' ? data.text : '';
  return params.response_json_schema ? parseJsonReply(text) : text;
}

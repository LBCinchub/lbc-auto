import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';
import { invokeLbcAi } from '../../shared/lbcAi.ts';

// Server-side proxy for frontend AI calls. The browser never sees
// LBC_API_KEY; invokeLbcAi reads it from Base44 secrets and calls the
// owner's LBC AI API. Falls back to Base44 InvokeLLM only while the
// LBC_API_KEY secret is not set for this app.
const MAX_PROMPT_CHARS = 20000;

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const prompt = String(body.prompt || '');
    if (!prompt) return Response.json({ error: 'prompt required' }, { status: 400 });
    if (prompt.length > MAX_PROMPT_CHARS) {
      return Response.json({ error: 'prompt too large' }, { status: 413 });
    }

    const result = await invokeLbcAi(base44, {
      prompt,
      model: body.model,
      add_context_from_internet: !!body.add_context_from_internet,
      response_json_schema: body.response_json_schema,
      file_urls: Array.isArray(body.file_urls) ? body.file_urls.slice(0, 10) : undefined,
    });
    return Response.json({ result });
  } catch (error) {
    console.error('lbcAiChat error:', error?.message || error);
    return Response.json({ error: error?.message || 'AI request failed' }, { status: 500 });
  }
});

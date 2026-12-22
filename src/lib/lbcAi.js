// Frontend LBC AI helper. Never call the LBC AI API (or any AI provider)
// directly from the browser with a key. This routes through the
// server-side Base44 backend function `lbcAiChat`, which holds the
// LBC_API_KEY secret. Return shape matches the old
// base44.integrations.Core.InvokeLLM: string, or object when a
// response_json_schema is passed.
import { base44 } from '@/api/base44Client';

export async function invokeLbcAi(params) {
  const res = await base44.functions.invoke('lbcAiChat', params);
  if (res?.data?.error) throw new Error(res.data.error);
  return res?.data?.result;
}

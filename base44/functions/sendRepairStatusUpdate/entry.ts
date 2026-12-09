import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

// Retired sender. It texted "completed" / "waiting for parts" straight through Twilio with no shop
// branding, no owner preferences and no ownership checks, duplicating the message that
// notifyRepairOrderUpdate already sends for the same status change. Status messages are now sent
// ONLY by notifyRepairOrderUpdate (shared/autoNotify.ts), so this never sends anything.
Deno.serve(async (req) => {
  const base44 = createClientFromRequest(req);
  const user = await base44.auth.me().catch(() => null);
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });
  return Response.json({ success: true, sent: [], skipped: 'handled_by_notifyRepairOrderUpdate' });
});
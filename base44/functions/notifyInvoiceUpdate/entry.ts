import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

// Retired sender (owner directive, Dec 30 2026): LBC Auto must not send SMS or email
// automatically — every customer message requires an explicit click in the UI.
// This workflow used to text/email customers when an invoice was created (ready for
// pickup) or marked paid, via shared/autoNotify.ts. It now never sends anything.
// Staff can still message the customer manually from the invoice screen (Send SMS,
// email, document text/PDF — all explicit clicks). Same pattern as the retired
// sendRepairStatusUpdate function.
Deno.serve(async (req) => {
    try {
        const base44 = createClientFromRequest(req);
        const user = await base44.auth.me().catch(() => null);
        if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
        if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });

        return Response.json({ success: true, sent: [], skipped: 'automatic_notifications_disabled' });
    } catch (error) {
        return Response.json({ error: error.message }, { status: 500 });
    }
});

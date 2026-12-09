import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';
import { runAutoNotify, liveDeps } from '../../shared/autoNotify.ts';

// Invoice Notifications workflow: invoice created (ready for pickup) and invoice paid.
// Shop, preferences and customer are resolved from the saved invoice (see shared/autoNotify.ts).
Deno.serve(async (req) => {
    try {
        const base44 = createClientFromRequest(req);
        const user = await base44.auth.me().catch(() => null);
        if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
        if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });

        const payload = await req.json();
        const result = await runAutoNotify('invoice', payload, liveDeps(base44));
        return Response.json({ success: true, ...result });
    } catch (error) {
        return Response.json({ error: error.message }, { status: 500 });
    }
});
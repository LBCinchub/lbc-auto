// Retired sender (owner directive, Dec 30 2026): LBC Auto must not send SMS or email
// automatically — every customer message requires an explicit click in the UI.
// The "Daily Overdue Invoice Reminders" scheduled workflow used to text/email every
// customer with an overdue unpaid invoice. It now never sends anything. Staff can
// still message customers manually (Send SMS, email — explicit clicks). Same
// pattern as the retired sendRepairStatusUpdate function.
Deno.serve(async (req) => {
    try {
        return Response.json({ success: true, sentCount: 0, totalOverdue: 0, skipped: 'automatic_reminders_disabled' });
    } catch (error) {
        return Response.json({ error: error.message }, { status: 500 });
    }
});

// Retired sender (owner directive, Dec 30 2026): LBC Auto must not send SMS or email
// automatically — every customer message requires an explicit click in the UI.
// The "Daily Maintenance Reminders" scheduled workflow used to text every customer
// whose vehicle was due for maintenance, straight through Twilio. It now never sends
// anything (and no longer marks reminder_sent_date, since nothing is sent). Staff
// can still message customers manually (Send SMS — an explicit click). Same pattern
// as the retired sendRepairStatusUpdate function.
Deno.serve(async (req) => {
  try {
    return Response.json({ success: true, remindersSent: 0, skipped: 'automatic_reminders_disabled' });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});

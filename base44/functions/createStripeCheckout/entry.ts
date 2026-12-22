// LBC Auto is free for everyone (2026-12-22): subscription checkout is disabled
// so nobody can be charged for LBC Auto. Shop-to-customer invoice payments use
// separate Stripe flows and are unaffected.
export default async function () {
  return Response.json(
    { error: "LBC Auto is free for everyone — no payment is needed.", free: true },
    { status: 410 },
  );
}
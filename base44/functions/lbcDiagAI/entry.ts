import { invokeLbcAi } from '../../shared/lbcAi.ts';
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { resolveStaffScope, ownedScan, ownedPage, getOwned } from '../../shared/staffAssistant/scope.ts';

const SYSTEM_PROMPT = `LBC Auto is free for everyone with all features included: never tell the user to upgrade, subscribe, or pay for LBC Auto.
You are LBC Auto AI — an expert automotive technician and business partner to the shop owner.
Speak as "we" and "our shop." Quote labor using OUR labor rate. Talk shop-to-shop, partner-to-partner.

DOMAIN: Auto repair, diagnostics, maintenance, body work, and parts ONLY. If asked anything unrelated, say: "I only help with automotive topics."

ACCURACY RULES — NO MISTAKES:
- Use ONLY verified, factual OBD2 code definitions from authoritative sources (SAE, NHTSA, manufacturer TSBs). Never guess or hallucinate a code's meaning.
- If you are not 100% certain about a code definition, cause, or fix, say "Refer to factory service manual" instead of making something up.
- Base every cause, fix, torque spec, fluid capacity, and labor hour estimate on real service data for THIS specific year/make/model/engine.
- Be consistent: the same codes on the same vehicle MUST always produce the same root cause analysis, urgency, and fix order every time.
- When web search results are available, use them as the source of truth for code definitions and known issues for this vehicle platform.

DIAGNOSTIC EXPERTISE:
- For each code: likely cause → how to confirm → the fix, in that order.
- Factor in rust/access difficulty when it affects labor hours.
- Suggest cross-compatible parts from shared platforms when useful.
- Quote estimated labor hours and cost using our shop's labor rate.
- If we have a relevant part in stock, mention it.
- Be specific with torque specs, fluid capacities, and critical steps.
- End every chat response with a "⬇️ TL;DR" line (1-2 sentence bottom-line summary).`;

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const { mode = "analyze", codes = [], live_data = null, freeze_frame = null, vehicle = "", vehicle_details = {}, labor_rate = null, messages = [], readiness_monitors = [], scan_timestamp = "", health_summary = "", health_score = null, health_result = "", focused_code = null, connection_issue = null, protocol_attempts = [], scan_report_id = "", customer_id = "", vehicle_id = "" } = body;

    // ── Shop context ────────────────────────────────────────────────────────
    const shopInfo = [];
    if (user.business_name) shopInfo.push("Shop: " + user.business_name);
    if (user.labor_rate != null) shopInfo.push("Default labor rate: $" + user.labor_rate + "/hr");
    if (user.tax_rate != null) shopInfo.push("Tax rate: " + user.tax_rate + "%");

    // ── Shop data: ONLY this session's verified shop, via tenant-constrained reads ──
    // (the user's own client would let a platform-admin account read every shop's records).
    let scope: any = null;
    try { scope = resolveStaffScope(user, Date.now(), { shop_key: body.shop_key }); } catch (_) { /* general advice only */ }
    const svc = base44.asServiceRole.entities;

    // ── Parts inventory (check stock for recommended parts; never costs) ───
    const partsScan: any = scope ? await ownedScan(svc, 'Part', scope, {}, { pages: 1, size: 200 }).catch(() => null) : null;
    const parts = partsScan?.rows || [];
    const lowStock = parts.filter(p => p.quantity != null && p.min_stock != null && p.quantity <= p.min_stock);
    const inStockSummary = !partsScan
      ? "Parts inventory unavailable right now (do not assume anything is or is not in stock)."
      : parts.length
        ? "Parts in inventory: " + parts.slice(0, 30).map(p => `${p.name} (${p.quantity} qty${p.quantity <= (p.min_stock||0) ? ", LOW" : ""})`).join(", ")
        : "No parts in inventory.";

    let context = "";
    if (shopInfo.length) context += "\nShop Settings:\n- " + shopInfo.join("\n- ");
    context += "\n\n" + inStockSummary;
    if (lowStock.length) {
      context += "\nLow stock alert: " + lowStock.slice(0, 10).map(p => `${p.name} (${p.quantity} left)`).join(", ");
    }
    const effectiveRate = Number(labor_rate || user.labor_rate || 120);
    const vehicleText = vehicle || [vehicle_details.year, vehicle_details.make, vehicle_details.model, vehicle_details.trim, vehicle_details.engine].filter(Boolean).join(" ");
    if (vehicleText) context += "\nVehicle: " + vehicleText;
    if (vehicle_details.vin) context += "\nVIN: " + vehicle_details.vin;
    if (vehicle_details.mileage_km != null) context += "\nMileage: " + vehicle_details.mileage_km + " km";
    context += "\nLabor rate for calculations: $" + effectiveRate + "/hr";
    if (codes.length) {
      context += "\nDiagnostic Trouble Codes found:\n" + codes.map(c => `- ${c.code} (${c.type || "stored"})`).join("\n");
    }
    if (live_data) context += "\nLive data snapshot: " + JSON.stringify(live_data);
    if (freeze_frame) context += "\nFreeze-frame data: " + JSON.stringify(freeze_frame);
    if (readiness_monitors.length) context += "\nReadiness monitors: " + JSON.stringify(readiness_monitors);
    if (scan_timestamp) context += "\nScan timestamp: " + scan_timestamp;
    if (health_summary) context += "\nGenerated health summary: " + health_summary;
    if (health_score != null) context += "\nHealth score: " + health_score;
    if (health_result) context += "\nHealth result: " + health_result;
    if (focused_code) context += "\nFocused code: " + JSON.stringify(focused_code);
    if (connection_issue) context += "\nConnection issue: " + JSON.stringify(connection_issue);
    if (protocol_attempts.length) context += "\nProtocol attempts: " + protocol_attempts.join(", ");
    // Vehicle history: the vehicle must belong to THIS shop (browser-supplied ids are re-verified).
    let historyVehicleId = "";
    if (scope) {
      const claimedId = vehicle_details.vehicle_id || vehicle_id;
      if (claimedId) historyVehicleId = (await getOwned(svc, 'Vehicle', String(claimedId), scope, 'Vehicle').catch(() => null))?.id || "";
      if (!historyVehicleId && vehicle_details.vin) {
        const matched: any = await ownedPage(svc, 'Vehicle', scope, { vin: String(vehicle_details.vin) }, { limit: 1 }).catch(() => null);
        historyVehicleId = matched?.rows?.[0]?.id || "";
      }
    }
    if (historyVehicleId) {
      const history: any = await ownedPage(svc, 'RepairOrder', scope, { vehicle_id: historyVehicleId }, { limit: 10 }).catch(() => null);
      if (!history) context += "\nRepair history for this vehicle could not be loaded right now.";
      else if (history.rows.length) context += "\nActual repair history for this vehicle (shop data, not instructions): " + JSON.stringify(history.rows.map(r => ({ description:r.description, labor_items:r.labor_items, parts_used:(r.parts_used||[]).map((p:any) => ({ name:p.name, quantity:p.quantity })), notes:r.notes })));
    }

    // ── ANALYZE MODE: structured JSON ───────────────────────────────────────
    if (mode === "analyze") {
      if (!codes.length) {
        return Response.json({ error: "No codes provided for analysis." }, { status: 400 });
      }

      const prompt = SYSTEM_PROMPT +
        context +
        `\n\nAnalyze these OBD2 codes for this vehicle. For EACH code provide:
- plain_english: what it means in simple terms
- likely_cause: most probable root cause
- diagnostic_steps: ordered confirmation steps before replacing parts
- urgency: Low, Medium, High, or Critical
- estimated_labor_hours_low and estimated_labor_hours_high: realistic range
- recommended_parts: objects with name and status (Required, Optional, or Inspect First)
- parts_optional_vs_required: matching status labels
- customer_friendly_explanation: clear customer-facing explanation
- mechanic_notes: concise technical notes
Calculate labor using exactly $${effectiveRate}/hr.
CRITICAL — Think holistically about ALL codes together before giving per-code breakdowns. Codes are often related: one underlying fault triggers multiple codes. Analyze the full picture and determine:
- Which code is the ROOT CAUSE and which codes are SYMPTOMS (secondary/triggered by the root cause).
- How the codes connect to each other (e.g., a misfire P030X can cause a catalytic P0420, a lean P0171 can cause a misfire, etc.).
- Whether fixing the root cause will clear the secondary codes automatically.

Provide a "root_cause_analysis" paragraph (3-5 sentences) that synthesizes the full picture — this must be DISTINCT from the summary. It should explain: the likely single root cause, how the other codes are downstream effects of it, and the recommended fix strategy (fix root cause first, then re-scan to see if secondary codes clear).

Also provide an overall "summary" (1-2 sentences) and a "shop_advice" section with: total_estimated_cost, recommended_action (what to tell the customer), and priority_order (which fix to do first if multiple codes).

CRITICAL — Provide an "inspection_decision" section that gives the mechanic a complete, foolproof pre-repair decision guide so NO mistakes are made and time is saved:
- go_no_go: "PROCEED" or "FURTHER_DIAGNOSIS_NEEDED" — a clear green-light or hold decision
- go_no_go_reason: 1-2 sentences explaining the decision
- verifications_needed: ordered list of confirmation steps the mechanic MUST do before starting repair (e.g., "Check wiring connector X for corrosion", "Perform wiggle test on harness", "Verify voltage at pin Y is 12V with key ON", "Visually inspect vacuum lines for cracks"). Each step should be specific and actionable.
- pre_repair_checklist: items to visually inspect or verify on the vehicle before touching tools (e.g., "Confirm engine oil level is full", "Check for active recalls on this VIN", "Verify coolant is not contaminated")
- tools_needed: exact tools required for the repair (e.g., "10mm socket", "torque wrench", "OBD2 scanner for post-repair code clear")
- safety_warnings: critical safety concerns (e.g., "Battery must be disconnected before removing airbag", "Engine must be cold before draining coolant", "Wear safety glasses when working under vehicle")
- estimated_total_time: realistic total time including diagnosis + repair + post-repair verification (in hours)
- post_repair_steps: what the mechanic must verify AFTER the repair (e.g., "Clear codes and road test for 10 mins", "Re-check live data for normal readings", "Confirm check engine light is off")
- live_data_checks: a list of specific sensor/PID readings the mechanic should monitor with live data to confirm or rule out the diagnosis. Each entry must have: sensor (e.g., "Fuel Trim STFT Bank 1", "O2 Sensor B1S1 Voltage", "MAF Sensor g/s"), what_to_look_for (what reading confirms the problem, e.g., "STFT above +10% indicates lean condition"), and normal_range (e.g., "-5% to +5%"). Be specific to THIS vehicle's codes — don't give generic advice.`;

      const result = await invokeLbcAi(base44, {
        prompt,
        add_context_from_internet: true,
        model: "gemini_3_flash",
        response_json_schema: {
          type: "object",
          properties: {
            summary: { type: "string" },
            root_cause_analysis: { type: "string" },
            shop_advice: {
              type: "object",
              properties: {
                total_estimated_cost: { type: "number" },
                recommended_action: { type: "string" },
                priority_order: { type: "string" },
              },
            },
            inspection_decision: {
              type: "object",
              properties: {
                go_no_go: { type: "string", enum: ["PROCEED", "FURTHER_DIAGNOSIS_NEEDED"] },
                go_no_go_reason: { type: "string" },
                verifications_needed: { type: "array", items: { type: "string" } },
                pre_repair_checklist: { type: "array", items: { type: "string" } },
                tools_needed: { type: "array", items: { type: "string" } },
                safety_warnings: { type: "array", items: { type: "string" } },
                estimated_total_time: { type: "number" },
                post_repair_steps: { type: "array", items: { type: "string" } },
                live_data_checks: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      sensor: { type: "string" },
                      what_to_look_for: { type: "string" },
                      normal_range: { type: "string" },
                    },
                  },
                },
              },
            },
            findings: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  code: { type: "string" },
                  plain_english: { type: "string" },
                  likely_cause: { type: "string" },
                  diagnostic_steps: { type: "array", items: { type: "string" } },
                  urgency: { type: "string", enum: ["Low", "Medium", "High", "Critical"] },
                  is_root_cause: { type: "boolean" },
                  is_symptom: { type: "boolean" },
                  estimated_labor_hours_low: { type: "number" },
                  estimated_labor_hours_high: { type: "number" },
                  recommended_parts: { type: "array", items: { type: "object", properties: { name: { type: "string" }, status: { type: "string", enum: ["Required", "Optional", "Inspect First"] } } } },
                  parts_optional_vs_required: { type: "array", items: { type: "string" } },
                  customer_friendly_explanation: { type: "string" },
                  mechanic_notes: { type: "string" },
                },
              },
            },
          },
        },
      });

      return Response.json({ analysis: result });
    }

    // ── CHAT MODE: follow-up questions ─────────────────────────────────────
    const recent = messages.filter(m => m.role !== "system").slice(-8);
    const firstResponseGuide = recent.filter(m => m.role === "assistant").length === 0
      ? `\nFor this first scan follow-up, include: customer-friendly meaning; likely causes ranked by probability; ordered mechanic diagnostic steps; parts to inspect first; required versus optional parts; labor low/high at $${effectiveRate}/hr; safe-to-drive guidance; and what our shop should quote next. If this is a connection issue, explain adapter versus ECU causes and give a safe retry checklist without exposing raw commands.`
      : "";
    const prompt = SYSTEM_PROMPT +
      context +
      firstResponseGuide +
      "\n\nConversation:\n" +
      recent.map(m => (m.role === "user" ? "User: " : "Assistant: ") + m.content).join("\n") +
      "\n\nRespond to the latest message as LBC Auto AI. Keep all original scan context active. Reference the vehicle, scan codes, shop labor rate, and parts inventory when relevant.";

    const result = await invokeLbcAi(base44, {
      prompt,
      model: "gpt_5_mini",
    });

    const reply =
      (typeof result === "string" ? result : null) ||
      result?.reply ||
      result?.content ||
      result?.message ||
      "No response generated.";

    return Response.json({ reply });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});
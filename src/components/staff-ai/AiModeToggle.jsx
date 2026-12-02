import React from "react";
import { Globe } from "lucide-react";

// Explicit "Online Market Price Range" mode: answers come from current online pricing only,
// never from the shop's invoices, history, estimates or prices.
export default function AiModeToggle({ on, onChange, disabled }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px 0", background: "#110a05", flexWrap: "wrap" }}>
      <button type="button" aria-pressed={on} disabled={disabled} onClick={() => onChange(!on)}
        style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 36, padding: "6px 12px", borderRadius: 999, cursor: "pointer", fontSize: 13, fontWeight: 600,
          border: on ? "1px solid #38bdf8" : "1px solid #f9731655", background: on ? "#0c2a3a" : "#1a0f06", color: on ? "#bae6fd" : "#fdba74" }}>
        <Globe style={{ width: 15, height: 15 }} />
        Online Market Price Range{on ? ": On" : ""}
      </button>
      {on && <span style={{ fontSize: 12, color: "#a8a29e" }}>Online Pricing Only. Not Your Shop Quote.</span>}
    </div>
  );
}
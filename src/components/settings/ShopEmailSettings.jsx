import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Mail, ShieldCheck } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/lib/ThemeContext";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/ui/use-toast";

const errorOf = (e) => e?.response?.data?.error || e?.message || "Something went wrong. Please try again.";

// Optional: each shop connects its own Gmail so customer emails come from the shop's own
// address instead of the app's central one. Saves on its own, not with "Save Settings".
// Connecting leaves for Google's sign-in page and returns through the shopMailCallback function.
export default function ShopEmailSettings() {
  const { theme } = useTheme();
  const { user } = useAuth();
  const { toast } = useToast();
  const light = theme === "light";
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = () => {
    base44.functions.invoke("shopMail", { action: "status" })
      .then((res) => setStatus(res.data))
      .catch((e) => { setStatus({ connected: false }); setError(errorOf(e)); });
  };

  useEffect(() => {
    // Back from Google? The callback function bounces the browser here with the outcome.
    const params = new URLSearchParams(window.location.search);
    const mail = params.get("mail");
    if (mail === "connected") {
      toast({ title: "Gmail connected", description: "Your customer emails will now be sent from your own address." });
      params.delete("mail");
      const qs = params.toString();
      window.history.replaceState(null, "", window.location.pathname + (qs ? `?${qs}` : ""));
    } else if (mail === "error") {
      setError("Gmail wasn't connected. You can try again — nothing was changed.");
      params.delete("mail");
      const qs = params.toString();
      window.history.replaceState(null, "", window.location.pathname + (qs ? `?${qs}` : ""));
    }
    load();
  }, []);

  const connect = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await base44.functions.invoke("shopMail", { action: "connect_start" });
      if (!res.data?.auth_url) throw new Error("The server didn't return a Google sign-in link.");
      window.location.href = res.data.auth_url; // off to Google; the callback brings the browser back
    } catch (e) {
      setError(errorOf(e));
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!window.confirm("Disconnect your Gmail? Customer emails will be sent from the LBC Auto address again until you reconnect.")) return;
    setBusy(true);
    setError("");
    try {
      const res = await base44.functions.invoke("shopMail", { action: "disconnect" });
      setStatus({ ...res.data, available: status?.available });
      toast({ title: "Gmail disconnected", description: "Customer emails will use the LBC Auto address again." });
    } catch (e) {
      setError(errorOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`${light ? "bg-white border-gray-200" : "bg-gray-900 border-gray-800"} border rounded-lg p-6`}>
      <div className="flex flex-wrap items-center gap-2 mb-1">
        <Mail className="w-5 h-5 text-sky-400" />
        <h2 className={`text-xl font-semibold ${light ? "text-gray-900" : "text-white"}`}>Shop Email (Gmail)</h2>
        <span className={`rounded-full px-2 py-0.5 text-xs ${light ? "bg-gray-100 text-gray-600" : "bg-gray-800 text-gray-400"}`}>Optional</span>
      </div>
      <p className={`${light ? "text-gray-600" : "text-gray-500"} text-sm mb-5`}>
        Connect your own Gmail and your estimates, invoices and reports are emailed to customers from your shop's address. Until you connect, they are sent from the LBC Auto address as today.
      </p>
      {!status ? <Loader2 className="w-5 h-5 animate-spin text-gray-500" aria-label="Loading" />
        : status.connected ? (
          <div className={`${light ? "bg-gray-50 border-gray-200" : "bg-gray-800/50 border-gray-700/50"} border rounded-lg p-4 space-y-3`}>
            <div className="flex flex-wrap items-center gap-2">
              <CheckCircle2 className={`w-5 h-5 ${light ? "text-emerald-600" : "text-emerald-400"}`} />
              <span className={`font-semibold ${light ? "text-gray-900" : "text-white"}`}>{status.email}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${light ? "bg-emerald-100 text-emerald-700" : "bg-emerald-500/15 text-emerald-400"}`}>Sending</span>
            </div>
            <p className={`${light ? "text-gray-600" : "text-gray-400"} text-sm`}>
              Customer emails are sent from this address. Only this shop can send from it.
            </p>
            <Button type="button" variant="outline" size="sm" onClick={disconnect} disabled={busy} className={`gap-2 border-rose-500/40 ${light ? "text-rose-600" : "text-rose-400 hover:text-rose-300"}`}>
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Disconnect Gmail
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {status.available === false && (
              <div role="status" className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${light ? "border-amber-300 bg-amber-50 text-amber-800" : "border-amber-500/30 bg-amber-500/10 text-amber-300"}`}>
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <p>
                  {user?.role === "admin"
                    ? "Setup needed: Gmail connect turns on once the app owner sets GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET (and the SHOP_KEYS_ENCRYPTION_SECRET key) in the app's Secrets."
                    : "Shop email isn't available yet. Please check back soon."}
                </p>
              </div>
            )}
            <Button type="button" disabled={busy || status.available === false} onClick={connect} className="bg-sky-500 hover:bg-sky-600 gap-2">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
              {busy ? "Opening Google…" : "Connect Gmail"}
            </Button>
            <p className={`${light ? "text-gray-600" : "text-gray-500"} flex items-center gap-1.5 text-xs`}>
              <ShieldCheck className="w-4 h-4 shrink-0" /> Google asks only for permission to send email. Your sign-in stays with Google — LBC Auto stores an encrypted permission token on the server, never your password, and it is never shown again.
            </p>
          </div>
        )}
      {error && <p role="alert" className="mt-3 text-sm text-rose-400">{error}</p>}
    </div>
  );
}

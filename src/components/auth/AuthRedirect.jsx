import React, { useEffect, useState } from "react";
import LbcAutoLogo from "@/components/brand/LbcAutoLogo";
import SessionNotice from "@/components/auth/SessionNotice";
import { startLogin, recentlyRedirectedToLogin } from "@/lib/AuthContext";

// Sends a signed-out visitor to login once (after render, not during it). If we were just
// sent to login and came back still signed out, show a manual Sign In instead of looping.
export default function AuthRedirect() {
  const [loop] = useState(() => recentlyRedirectedToLogin());
  useEffect(() => { if (!loop) startLogin(); }, [loop]);
  if (loop) return <SessionNotice type="login_loop" />;
  return (
    <div className="fixed inset-0 flex flex-col gap-4 items-center justify-center">
      <LbcAutoLogo size="md" />
      <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin"></div>
    </div>
  );
}
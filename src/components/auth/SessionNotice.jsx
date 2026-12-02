import React from "react";
import { Button } from "@/components/ui/button";
import LbcAutoLogo from "@/components/brand/LbcAutoLogo";
import { useAuth, startLogin } from "@/lib/AuthContext";

const COPY = {
  session_expired: ["Your Session Has Expired", "For your security, please sign in again. You'll come right back to this page.", "Sign In Again"],
  login_loop: ["We Couldn't Confirm Your Sign-In", "Please try signing in once more. If this keeps happening, contact LBC Support.", "Sign In"],
  network: ["Can't Reach LBC Auto Right Now", "You're still signed in. Check your connection and try again.", "Retry"],
};

export default function SessionNotice({ type }) {
  const { checkAppState } = useAuth();
  const [title, text, action] = COPY[type] || COPY.session_expired;
  const onClick = type === "network" ? checkAppState : startLogin;
  return (
    <div className="fixed inset-0 flex items-center justify-center p-6">
      <div className="max-w-sm w-full text-center space-y-4" role="alert">
        <div className="flex justify-center"><LbcAutoLogo size="md" /></div>
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{text}</p>
        <Button onClick={onClick} className="w-full">{action}</Button>
      </div>
    </div>
  );
}
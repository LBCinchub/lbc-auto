import React, { useState, useRef, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { shouldAnimate } from "@/lib/typewriter";
import { X, Pin } from "lucide-react";
import { base44 } from "@/api/base44Client";
import SavePhotoToProfile from "@/components/photo/SavePhotoToProfile";
import AiMessageBody from "@/components/shared/AiMessageBody";
import StaffEstimateResult from "@/components/shared/StaffEstimateResult";
import AiOverlayLayer from "@/components/shared/AiOverlayLayer";
import { FocusScope } from "@radix-ui/react-focus-scope";
import useFinancialShellOpen from "@/hooks/useFinancialShellOpen";
import useDialogOpen from "@/hooks/useDialogOpen";
import useKeyboardInset from "@/hooks/useKeyboardInset";
import { useQueryClient } from "@tanstack/react-query";
import StaffToolResults from "@/components/staff-ai/StaffToolResults";
import AiRetryButton from "@/components/staff-ai/AiRetryButton";
import AiLauncher from "@/components/staff-ai/AiLauncher";
import AiChatHeader from "@/components/staff-ai/AiChatHeader";
import AiComposer from "@/components/staff-ai/AiComposer";
import AiEmptyState from "@/components/staff-ai/AiEmptyState";
import AiAppointmentOffer from "@/components/staff-ai/AiAppointmentOffer";
import { BotOrb } from "@/components/staff-ai/BotOrb";
import { injectAiChatStyles } from "@/components/staff-ai/aiChatStyles";
import { requestAiReply } from "@/lib/aiChatRequest";

// Detail pages with a sticky bottom financial action bar: the bubble must clear it.
const DETAIL_PATTERN = /\/(EstimateDetail|RepairOrderDetail|InvoiceDetail)/i;
const DETAIL_BOTTOM = 108;
// One fixed height so a 1px mismatch cannot flip the scroll into the composer.
const HEADER_HEIGHT = 56;
// Reserve space above the keyboard only when it is taller than the bubble itself.
const KBD_RESERVE = 36;
const HISTORY_WINDOW = 6;
// Open on a user tap, not on a hover or on focus.
const LAUNCHER_ONLY = true;
const MAX_STORED_MESSAGES = 50;

// Chat history is restored from localStorage after a navigation or reload — images are stored as
// thumbnails so a photo never breaks the storage quota.
function loadStoredMessages(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((m) => m && typeof m.content === "string")
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => ({ ...m, animate: false }))
      .slice(-MAX_STORED_MESSAGES);
  } catch {
    return [];
  }
}

function toStorableMessage(m) {
  if (!m || typeof m !== "object") return null;
  const { image, imagePreview, ...rest } = m;
  return rest;
}

function toHistory(messages) {
  return messages
    .filter((m) => m && typeof m.content === "string" && m.content.trim())
    .slice(-HISTORY_WINDOW)
    .map((m) => ({ role: m.role, content: m.content }));
}

function pickEstimateToolResult(results) {
  if (!Array.isArray(results)) return null;
  const match = results.find((r) =>
    r?.tool === "estimates.create" ||
    r?.tool === "estimates.draft" ||
    r?.tool === "estimate_request" ||
    r?.tool === "estimate"
  );
  return match?.data ?? match?.result ?? null;
}

export default function AutoAIBubble({ vehicle = "", description = "", storageKey = "lbc-auto-ai-chat" }) {
  injectAiChatStyles();
  const location = useLocation();
  const [open, setOpen]       = useState(false);
  const [messages, setMessages] = useState(() => loadStoredMessages(storageKey));
  const [input, setInput]     = useState("");
  const [loading, setLoading] = useState(false);
  const [pendingImage, setPendingImage] = useState(null);
  const [pinned, setPinned]   = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  const [financialOpen, setFinancialOpen] = useState(false);
  const [keyboardOpen, setKeyboardOpen]   = useState(false);
  const [dialogOpen, setDialogOpen]       = useState(false);
  const [sheetHeight, setSheetHeight]     = useState(0);
  const [isNarrow, setIsNarrow]           = useState(false);
  const [launchHidden, setLaunchHidden]   = useState(false);
  const [aiBlocked, setAiBlocked]         = useState(false);
  const [retryPayload, setRetryPayload]   = useState(null);
  const [replyCount, setReplyCount]       = useState(0);
  const [lastAiError, setLastAiError]     = useState(null);
  const [sheetReady, setSheetReady]       = useState(false);
  const [savePhoto, setSavePhoto]         = useState(null);
  const [draftEstimate, setDraftEstimate] = useState(null);
  const detailMode = DETAIL_PATTERN.test(location.pathname);
  const shellOpen = financialOpen || detailMode;
  const [decisions, setDecisions] = useState({});
  const [shop, setShop] = useState(null);
  const [user, setUser] = useState(null);
  const shopKeyRef = useRef("");
  const scrollRef = useRef(null);
  const launcherRef = useRef(null);
  const inputRef = useRef(null);
  const sheetRef = useRef(null);
  const rootRef = useRef(null);
  const openRef = useRef(open);
  const listRef = useRef(null);
  const nearBottomRef = useRef(true);
  const msgIdRef = useRef(0);
  const requestSeqRef = useRef(0);
  const animatedIdsRef = useRef(new Set());
  const fileInputRef = useRef(null);
  const cameraInputRef = useRef(null);
  const queryClient = useQueryClient();
  const [financialShellOpen] = useFinancialShellOpen();
  const dialog = useDialogOpen();
  const keyboard = useKeyboardInset(open);
  const bottomOffset = keyboard > 0 ? KBD_RESERVE : 0;
  const returnFocusRef = useRef(null);

  useEffect(() => { openRef.current = open; }, [open]);

  useEffect(() => {
    const isD = window.matchMedia("(min-width: 1024px)").matches;
    const isN = window.matchMedia("(max-width: 767px)").matches;
    setIsDesktop(isD);
    setIsNarrow(isN);
    const onResize = () => {
      setIsDesktop(window.matchMedia("(min-width: 1024px)").matches);
      setIsNarrow(window.matchMedia("(max-width: 767px)").matches);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const hidden = financialShellOpen || dialog;
    setLaunchHidden(hidden);
    setFinancialOpen(financialShellOpen);
    setDialogOpen(dialog);
  }, [financialShellOpen, dialog]);

  useEffect(() => { setKeyboardOpen(keyboard > 0); }, [keyboard]);

  useEffect(() => {
    injectAiChatStyles();
    setSheetReady(true);
  }, []);

  useEffect(() => {
    if (open) return;
    const t = setTimeout(() => {
      setSavePhoto(null);
      setDraftEstimate(null);
    }, 300);
    return () => clearTimeout(t);
  }, [open]);

  // Keep the sheet open while the keyboard is up, so the composer stays visible — the sheet is
  // pinned to the bottom of the viewport and the messages area shrinks instead.
  useEffect(() => {
    if (!keyboardOpen || !sheetRef.current) return;
    const el = sheetRef.current;
    const update = () => setSheetHeight(el.getBoundingClientRect().height);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [keyboardOpen]);

  // Minimizing the chat finishes any in-progress reveal (no retype on reopen).
  useEffect(() => {
    if (!open) messages.forEach(m => m.id && animatedIdsRef.current.add(m.id));
  }, [open, messages]);

  // Persist the thread so a navigation or reload does not lose the vehicle/customer context.
  useEffect(() => {
    try {
      const stored = messages.slice(-MAX_STORED_MESSAGES).map(toStorableMessage).filter(Boolean);
      localStorage.setItem(storageKey, JSON.stringify(stored));
    } catch {}
  }, [messages, storageKey]);

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [open]);

  useEffect(() => {
    if (!open || !sheetRef.current) return;
    const el = sheetRef.current;
    const update = () => setSheetHeight(el.getBoundingClientRect().height);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, isDesktop]);

  // A message is shown as a photo until the chat is reset: it carries its own image.
  const handlePhoto = (preview) => {
    const image = preview?.preview || preview;
    if (!image) return;
    const assistantMsg = { role: "assistant", content: "", image, isPhoto: true };
    setMessages((prev) => [...prev, assistantMsg]);
  };

  const sendMessage = async (text, retryOf = null) => {
    const q = (text ?? "").trim();
    if (!q && !pendingImage?.preview) return;
    if (loading) return;
    const requestSeq = ++requestSeqRef.current;
    const requestId = String(requestSeq);
    let userMsg;
    if (retryOf) {
      userMsg = { ...retryOf };
      setMessages((prev) => [...prev, userMsg]);
    } else {
      userMsg = { role: "user", content: q || "Please analyze this image.", image: pendingImage?.preview || null };
      setMessages((prev) => [...prev, userMsg]);
      setInput("");
      setPendingImage(null);
    }
    setLoading(true);
    setAiBlocked(false);
    setRetryPayload(null);
    setLastAiError(null);
    try {
      const payload = {
        mode: "owner",
        page: location.pathname,
        vehicle,
        description,
        shop_key: shopKeyRef.current || undefined,
        read_only: false,
        request_id: requestId,
        messages: toHistory([...messages, userMsg]),
      };
      const res = await requestAiReply((name, p) => base44.functions.invoke(name, p), payload);
      const reply = typeof res?.reply === "string" ? res.reply : "";
      const assistantMsg = { role: "assistant", content: reply, offerApt: res?.staff?.appointment_offer ?? null, estimateCapability: res?.staff?.confirmation?.capability ?? null, staff: res?.staff ?? null, retry: null };
      if (res?.staff?.shop?.key && res.staff.shop.key !== shopKeyRef.current) {
        shopKeyRef.current = res.staff.shop.key;
        setShop(res.staff.shop);
      }
      if (res?.staff?.user) setUser(res.staff.user);
      setMessages((prev) => [...prev, assistantMsg]);
      const toolResults = Array.isArray(res?.staff?.tool_results) ? res.staff.tool_results : [];
      const links = Array.isArray(res?.staff?.links) ? res.staff.links : [];
      const estimateData = pickEstimateToolResult(toolResults);
      if (estimateData) {
        const estimateMsg = { role: "assistant", content: "", tool_results: toolResults, links, estimate: estimateData, isEstimate: true };
        setMessages((prev) => [...prev, estimateMsg]);
        setDraftEstimate(estimateData);
      }
      const confirmation = res?.staff?.confirmation;
      if (confirmation) {
        const confirmMsg = { role: "assistant", content: "", tool_results: toolResults, links, confirmation, isConfirmation: true };
        setMessages((prev) => [...prev, confirmMsg]);
      }
      if (res?.staff?.tool_results) {
        const toolMsg = { role: "assistant", content: "", tool_results: toolResults, links, isToolResults: true };
        setMessages((prev) => [...prev, toolMsg]);
      }
      if (res?.staff?.appointment_offer) {
        const offer = res.staff.appointment_offer;
        const offerMsg = { role: "assistant", content: "", appointment_offer: offer, isAppointmentOffer: true };
        setMessages((prev) => [...prev, offerMsg]);
      }
      if (res?.staff?.options) {
        const optionsMsg = { role: "assistant", content: "", options: res.staff.options, isOptions: true };
        setMessages((prev) => [...prev, optionsMsg]);
      }
      setReplyCount((c) => c + 1);
      if (res?.staff?.tool_results) {
        queryClient.invalidateQueries({ queryKey: ["staff-ai"] });
      }
    } catch (e) {
      console.error("AI request failed", e);
      const assistantMsg = { role: "assistant", content: "", retry: { payload: { page: location.pathname, vehicle, description, request_id: requestId, messages: toHistory([...messages, userMsg]) }, attempt: 0 } };
      setMessages((prev) => [...prev, assistantMsg]);
      setLastAiError(e);
      setRetryPayload({ page: location.pathname, vehicle, description, request_id: requestId, messages: toHistory([...messages, userMsg]) });
      if (e?.status === 403) setAiBlocked(true);
    } finally {
      setLoading(false);
    }
  };

  const retryLast = async () => {
    const attempt = (retryPayload?.attempt ?? 0) + 1;
    if (!retryPayload) return;
    if (loading) return;
    const payload = retryPayload;
    setLoading(true);
    setRetryPayload(null);
    setLastAiError(null);
    try {
      const res = await requestAiReply((name, p) => base44.functions.invoke(name, p), payload);
      const reply = typeof res?.reply === "string" ? res.reply : "";
      setMessages((prev) => [...prev, { role: "assistant", content: reply }]);
      const toolResults = Array.isArray(res?.staff?.tool_results) ? res.staff.tool_results : [];
      const links = Array.isArray(res?.staff?.links) ? res.staff.links : [];
      if (res?.staff?.tool_results) {
        const toolMsg = { role: "assistant", content: "", tool_results: toolResults, links, isToolResults: true };
        setMessages((prev) => [...prev, toolMsg]);
      }
      setReplyCount((c) => c + 1);
    } catch (e) {
      console.error("AI retry failed", e);
      setRetryPayload({ ...payload, attempt });
      setLastAiError(e);
    } finally {
      setLoading(false);
    }
  };

  // Nothing is sent to the model until the owner taps Send or presses Enter.
  const handleSend = () => sendMessage(input);

  // A pasted or dropped image is a message attachment; the chat stays on the same thread.
  const handleFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPendingImage({ preview: reader.result, name: file.name });
    reader.readAsDataURL(file);
  };

  const handlePin = () => {
    const first = messages.find((m) => m?.isPhoto);
    if (first?.image) setSavePhoto({ preview: first.image });
  };

  const handleSavePhoto = () => setSavePhoto(null);

  // Closing the chat clears the thread, so a later visit starts fresh.
  const handleClose = () => {
    setOpen(false);
    setMessages([]);
    setInput("");
    setPendingImage(null);
    setDraftEstimate(null);
    setSavePhoto(null);
    setRetryPayload(null);
    setLastAiError(null);
  };

  const placeholder = pendingImage ? "Add A Note (Optional)…" : (vehicle ? `Ask About ${vehicle}…` : "Ask About Parts, Labor Time, Codes…");
  const hasPhoto = messages.some((m) => m?.isPhoto);
  const showPin = hasPhoto && !savePhoto;

  const isDetail = DETAIL_PATTERN.test(location.pathname);
  const launcherVisible = !launchHidden && !open;

  if (!open && !launcherVisible) return null;

  return (
    <div ref={rootRef} className="ai-bubble-root" data-ai-bubble>
      {launcherVisible && (
        <AiLauncher open={open} compact={dialogOpen} onToggle={() => setOpen((v) => !v)} />
      )}
      {open && sheetReady && (
        <FocusScope trapped={false} asChild>
          <div ref={sheetRef} className="ai-sheet" data-ai-sheet role="dialog" aria-modal="false" aria-label="LBC Auto AI chat">
            <AiChatHeader
              title="LBC Auto AI"
              onClose={handleClose}
              pinned={pinned}
              onPin={handlePin}
              showPin={showPin}
            />
            {messages.length === 0 && (
              <AiEmptyState
                vehicle={vehicle}
                onSuggestion={(s) => sendMessage(s, null)}
              />
            )}
            <div ref={scrollRef} className="ai-messages" data-ai-messages style={{ paddingBottom: 8 }}>
              {messages.map((m, i) => (
                <div key={i} className={`ai-message ${m.role === "user" ? "ai-user" : "ai-assistant"}`}>
                  <AiMessageBody message={m} />
                  {m.isToolResults && <StaffToolResults results={m.tool_results} links={m.links} />}
                  {m.isEstimate && <StaffEstimateResult estimate={m.estimate} />}
                  {m.isConfirmation && <StaffToolResults results={m.tool_results} links={m.links} />}
                  {m.isAppointmentOffer && <AiAppointmentOffer offer={m.appointment_offer} />}
                  {m.isOptions && (
                    <div className="ai-options">
                      {m.options.map((opt, j) => (
                        <button key={j} type="button" className="ai-option" onClick={() => sendMessage(opt, null)}>
                          {opt}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {loading && (
                <div className="ai-message ai-assistant">
                  <div className="ai-typing"><span /><span /><span /></div>
                </div>
              )}
              {lastAiError && !loading && (
                <AiRetryButton onRetry={retryLast} />
              )}
            </div>
            <AiComposer
              input={input}
              onInputChange={setInput}
              onSend={handleSend}
              onFile={handleFile}
              placeholder={placeholder}
              inputRef={inputRef}
              pendingImage={pendingImage}
              onClearImage={() => setPendingImage(null)}
              disabled={loading}
              onClose={handleClose}
            />
          </div>
        </FocusScope>
      )}
      {savePhoto && (
        <SavePhotoToProfile
          photo={savePhoto}
          vehicle={vehicle}
          onClose={handleSavePhoto}
          onSaved={() => setSavePhoto(null)}
        />
      )}
    </div>
  );
}

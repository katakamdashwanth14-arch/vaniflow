import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  IndianRupee,
  Loader2,
  MessageSquareShare,
  Mic,
  Package,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Undo2,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  fetchHealth,
  fetchStoreState,
  resetDemoState,
  sendTextCommand,
  sendVoiceCommand,
  undoLastTransaction,
} from "./api";
import { WhatsAppModal } from "./components/WhatsAppModal";
import {
  CatalogItem,
  Customer,
  LanguageCode,
  PendingContext,
  TransactionRecord,
  VoiceCommandResponse,
} from "./types";

const DEMO_CHIPS = [
  {
    label: "Compound + Self-Correction (EN)",
    text: "Add 2 kilos of basmati rice—no, make it 3 kilos—to Priya's account, record 500 rupees cash received, and send the remaining balance link on WhatsApp.",
  },
  {
    label: "Hinglish Rush Order",
    text: "Suresh ke account mein dedh kilo aata aur ek litre tel daal do.",
  },
  {
    label: "Teluglish Order",
    text: "Priya khata lo rendu kilo biyyam veyi, 200 rupees cash vachindi.",
  },
  {
    label: "Ambiguous Name Test",
    text: "Add paav kilo toor dal to Ramesh's account.",
  },
];

function LanguageBadge({ lang }: { lang: LanguageCode }) {
  const styles: Record<LanguageCode, string> = {
    "en-IN": "border-sky-500/40 bg-sky-500/15 text-sky-300",
    "hi-IN": "border-amber-500/40 bg-amber-500/15 text-amber-300",
    "te-IN": "border-violet-500/40 bg-violet-500/15 text-violet-300",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider ${
        styles[lang] || styles["en-IN"]
      }`}
    >
      {lang.toUpperCase()}
    </span>
  );
}

export default function App() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [storeUpiId, setStoreUpiId] = useState("vaniflow.kirana@okaxis");
  const [storeName, setStoreName] = useState("Sri Lakshmi Kirana Store");
  const [geminiReady, setGeminiReady] = useState<boolean | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(true);

  const [lastResponse, setLastResponse] = useState<VoiceCommandResponse | null>(null);
  const [pendingContext, setPendingContext] = useState<PendingContext | null>(null);
  const [ambiguousIds, setAmbiguousIds] = useState<string[]>([]);
  const [missingPriceInput, setMissingPriceInput] = useState("");
  const [simulatorText, setSimulatorText] = useState("");
  const [demoBarOpen, setDemoBarOpen] = useState(true);

  const [undoExpiresAt, setUndoExpiresAt] = useState<number | null>(null);
  const [undoSecondsLeft, setUndoSecondsLeft] = useState<number>(0);

  const [activeReceipt, setActiveReceipt] = useState<TransactionRecord | null>(null);
  const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    void loadInitialState();
  }, []);

  useEffect(() => {
    if (!undoExpiresAt) {
      setUndoSecondsLeft(0);
      return;
    }
    const updateTimer = () => {
      const remaining = Math.max(0, Math.ceil(undoExpiresAt - Date.now() / 1000));
      setUndoSecondsLeft(remaining);
      if (remaining <= 0) {
        setUndoExpiresAt(null);
      }
    };
    updateTimer();
    const interval = setInterval(updateTimer, 250);
    return () => clearInterval(interval);
  }, [undoExpiresAt]);

  async function loadInitialState() {
    try {
      const [state, health] = await Promise.all([fetchStoreState(), fetchHealth()]);
      setCustomers(state.customers);
      setCatalog(state.catalog);
      setTransactions(state.recent_transactions);
      setStoreUpiId(state.store_upi_id);
      setStoreName(state.store_name);
      setGeminiReady(health.gemini_configured);
      if (state.undo_available && state.undo_expires_at) {
        setUndoExpiresAt(state.undo_expires_at);
      }
    } catch (err) {
      console.error(err);
    }
  }

  function speak(text: string, lang: LanguageCode = "en-IN") {
    if (!ttsEnabled || typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const matchedVoice =
      voices.find((v) => v.lang === lang) ||
      voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase());
    const fallbackVoice =
      voices.find((v) => v.lang === "en-IN") ||
      voices.find((v) => v.lang.toLowerCase() === "en-in") ||
      voices.find((v) => v.lang.toLowerCase().startsWith("en"));

    if (matchedVoice) {
      utterance.voice = matchedVoice;
      utterance.lang = matchedVoice.lang;
    } else if (fallbackVoice) {
      utterance.voice = fallbackVoice;
      utterance.lang = "en-IN";
    } else {
      utterance.lang = "en-IN";
    }
    utterance.rate = 1.05;
    window.speechSynthesis.speak(utterance);
  }

  function applyCommandResponse(res: VoiceCommandResponse) {
    setLastResponse(res);
    setCustomers(res.customers);
    setCatalog(res.catalog);
    setTransactions(res.recent_transactions);
    setPendingContext(res.pending_context ?? null);
    setAmbiguousIds(res.ambiguous_customer_ids ?? []);

    if (res.undo_available && res.undo_expires_at) {
      setUndoExpiresAt(res.undo_expires_at);
    } else {
      setUndoExpiresAt(null);
    }

    if (res.transaction) {
      setActiveReceipt(res.transaction);
      if (res.transaction.send_whatsapp) {
        setShowWhatsAppModal(true);
      }
    }

    if (res.speech_text) {
      speak(res.speech_text, res.language);
    }
  }

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "audio/mp4";
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        await handleSendVoice({ audioBlob: blob });
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch (err) {
      setLastResponse({
        status: "ERROR",
        speech_text:
          "Microphone access denied or unavailable. Use the Quick Voice/Text Simulator below.",
        language: "en-IN",
        transcript: "",
        ambiguous_customer_ids: [],
        undo_available: undoSecondsLeft > 0,
        customers,
        catalog,
        recent_transactions: transactions,
      });
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  }

  async function handleSendVoice(params: {
    audioBlob?: Blob;
    transcript?: string;
    selectedCustomerId?: string;
    providedPrice?: number;
  }) {
    setIsProcessing(true);
    try {
      const res = params.audioBlob
        ? await sendVoiceCommand({
            ...params,
            pendingContext,
          })
        : await sendTextCommand({
            transcript: params.transcript,
            selectedCustomerId: params.selectedCustomerId,
            providedPrice: params.providedPrice,
            pendingContext,
          });
      applyCommandResponse(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Request failed";
      setLastResponse({
        status: "ERROR",
        speech_text: msg,
        language: "en-IN",
        transcript: params.transcript || "",
        ambiguous_customer_ids: [],
        undo_available: undoSecondsLeft > 0,
        customers,
        catalog,
        recent_transactions: transactions,
      });
    } finally {
      setIsProcessing(false);
    }
  }

  async function handleUndo() {
    setIsProcessing(true);
    try {
      const res = await undoLastTransaction();
      setActiveReceipt(null);
      setShowWhatsAppModal(false);
      applyCommandResponse(res);
    } finally {
      setIsProcessing(false);
    }
  }

  async function handleResetDemo() {
    setIsProcessing(true);
    try {
      const state = await resetDemoState();
      setCustomers(state.customers);
      setCatalog(state.catalog);
      setTransactions(state.recent_transactions);
      setLastResponse(null);
      setPendingContext(null);
      setAmbiguousIds([]);
      setActiveReceipt(null);
      setShowWhatsAppModal(false);
      setUndoExpiresAt(null);
      setMissingPriceInput("");
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    } finally {
      setIsProcessing(false);
    }
  }

  function handleSimulatorSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!simulatorText.trim() || isProcessing) return;
    const text = simulatorText.trim();
    setSimulatorText("");
    void handleSendVoice({ transcript: text });
  }

  function handlePriceSubmit(e: React.FormEvent) {
    e.preventDefault();
    const val = parseFloat(missingPriceInput);
    if (isNaN(val) || val <= 0) return;
    setMissingPriceInput("");
    void handleSendVoice({ providedPrice: val });
  }

  const activeReceiptCustomer = activeReceipt
    ? customers.find((c) => c.id === activeReceipt.customer_id)
    : undefined;

  return (
    <div className="min-h-screen bg-[#020617] pb-44 text-slate-100">
      {/* Top Counter Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-[#020617]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/40">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight text-white">VaniFlow</h1>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                    geminiReady
                      ? "bg-emerald-500/15 text-emerald-400"
                      : "bg-amber-500/15 text-amber-400"
                  }`}
                >
                  {geminiReady ? "Gemini 2.5 Flash" : "Check API Key"}
                </span>
              </div>
              <p className="text-xs text-slate-400">{storeName} • Hands-Free Counter</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setTtsEnabled((v) => !v)}
              className="rounded-xl border border-slate-800 bg-[#0f172a] p-2 text-slate-300 hover:border-slate-700 hover:text-white"
              title={ttsEnabled ? "Mute voice read-back" : "Enable voice read-back"}
            >
              {ttsEnabled ? (
                <Volume2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <VolumeX className="h-4 w-4 text-slate-500" />
              )}
            </button>
            <button
              onClick={handleResetDemo}
              disabled={isProcessing}
              className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0f172a] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-slate-600 hover:bg-slate-800 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Demo
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-5 px-4 pt-4">
        {/* 15-Second Persistent Undo Bar */}
        {undoSecondsLeft > 0 && (
          <div className="flex items-center justify-between rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3">
            <div className="flex items-center gap-2.5 text-sm">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
              <span className="font-medium text-emerald-100">
                Transaction saved. Say <span className="font-bold">"Undo"</span> /{" "}
                <span className="font-bold">"Wapas karo"</span> or tap:
              </span>
            </div>
            <button
              onClick={handleUndo}
              disabled={isProcessing}
              className="flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 shadow-lg hover:bg-amber-400"
            >
              <Undo2 className="h-4 w-4" />
              Undo ({undoSecondsLeft}s)
            </button>
          </div>
        )}

        {/* Guardrail Alert Banner: Disambiguation / Missing Price / Error */}
        {lastResponse &&
          (lastResponse.status === "NEEDS_DISAMBIGUATION" ||
            lastResponse.status === "NEEDS_PRICE" ||
            lastResponse.status === "ERROR") && (
            <div className="rounded-2xl border border-amber-500/60 bg-amber-500/10 p-4 shadow-lg">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                <div className="flex-1">
                  <div className="text-xs font-bold uppercase tracking-wider text-amber-400">
                    {lastResponse.status === "NEEDS_DISAMBIGUATION"
                      ? "Customer Disambiguation Required"
                      : lastResponse.status === "NEEDS_PRICE"
                      ? "Missing Item Price Guardrail"
                      : "Notice"}
                  </div>
                  <p className="mt-1 text-base font-semibold text-white">
                    {lastResponse.speech_text}
                  </p>
                  {lastResponse.transcript && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-300">
                      <LanguageBadge lang={lastResponse.language} />
                      <span>Heard: &ldquo;{lastResponse.transcript}&rdquo;</span>
                    </div>
                  )}

                  {lastResponse.status === "NEEDS_DISAMBIGUATION" && ambiguousIds.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {customers
                        .filter((c) => ambiguousIds.includes(c.id))
                        .map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => void handleSendVoice({ selectedCustomerId: c.id })}
                            disabled={isProcessing}
                            className="rounded-xl border border-amber-400/60 bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 shadow hover:bg-amber-400 disabled:opacity-50"
                          >
                            Tap: {c.name} (₹{c.balance})
                          </button>
                        ))}
                    </div>
                  )}

                  {lastResponse.status === "NEEDS_PRICE" && (
                    <form onSubmit={handlePriceSubmit} className="mt-3 flex flex-wrap items-center gap-2">
                      <div className="relative flex items-center">
                        <input
                          type="number"
                          step="0.5"
                          min="1"
                          value={missingPriceInput}
                          onChange={(e) => setMissingPriceInput(e.target.value)}
                          placeholder={`₹ / unit (${lastResponse.missing_item_name || "item"})`}
                          className="w-52 rounded-xl border border-amber-500/40 bg-[#020617] px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={isProcessing}
                        className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                      >
                        Confirm Price
                      </button>
                    </form>
                  )}
                </div>
              </div>
            </div>
          )}

        {/* Spoken Confirmation Banner */}
        {lastResponse &&
          (lastResponse.status === "EXECUTED" ||
            lastResponse.status === "UNDONE" ||
            lastResponse.status === "QUERIED") && (
            <div className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  VaniFlow Confirmation
                </span>
                <div className="flex min-w-0 items-center gap-2">
                  <LanguageBadge lang={lastResponse.language} />
                  {lastResponse.transcript && (
                    <span className="truncate text-xs text-slate-300">
                      &ldquo;{lastResponse.transcript}&rdquo;
                    </span>
                  )}
                </div>
              </div>
              <p className="mt-2 text-base font-semibold text-white">
                {lastResponse.speech_text}
              </p>
            </div>
          )}

        {/* Visual Receipt Card */}
        {activeReceipt && (
          <section className="rounded-2xl border border-emerald-500/30 bg-[#0f172a] p-4 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  Digital Khata Receipt
                </span>
                <h2 className="text-lg font-bold text-white">
                  {activeReceipt.customer_name}
                </h2>
              </div>
              <button
                onClick={() => setShowWhatsAppModal(true)}
                className="flex items-center gap-2 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                <MessageSquareShare className="h-4 w-4" />
                Send WhatsApp UPI Reminder
              </button>
            </div>

            <div className="mt-3 space-y-2">
              {activeReceipt.items.map((item, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between text-sm text-slate-200"
                >
                  <span>
                    {item.name}{" "}
                    <span className="text-xs text-slate-400">
                      ({item.quantity} {item.unit} × ₹{item.unit_price})
                    </span>
                  </span>
                  <span className="font-semibold text-white">₹{item.total}</span>
                </div>
              ))}
              {activeReceipt.cash_received > 0 && (
                <div className="flex items-center justify-between text-sm text-emerald-400">
                  <span>Cash Received</span>
                  <span className="font-semibold">-₹{activeReceipt.cash_received}</span>
                </div>
              )}
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-slate-800 pt-3">
              <span className="text-xs text-slate-400">
                Prev Balance: ₹{activeReceipt.previous_balance}
              </span>
              <div className="text-right">
                <span className="text-xs text-slate-400">Updated Net Balance</span>
                <div className="text-xl font-extrabold text-emerald-400">
                  ₹{activeReceipt.new_balance}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Two-Column Counter Dashboard: Customer Khata + Inventory */}
        <div className="grid gap-5 md:grid-cols-2">
          {/* Customer Khata Ledger */}
          <section className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">
                  Customer Khata
                </h2>
              </div>
              <span className="text-xs text-slate-400">{customers.length} accounts</span>
            </div>

            <div className="space-y-2.5">
              {customers.map((c) => {
                const isAmbiguous = ambiguousIds.includes(c.id);
                return (
                  <div
                    key={c.id}
                    onClick={() => {
                      if (isAmbiguous && !isProcessing) {
                        void handleSendVoice({ selectedCustomerId: c.id });
                      }
                    }}
                    className={`flex items-center justify-between rounded-xl border p-3 transition ${
                      isAmbiguous
                        ? "cursor-pointer border-amber-500 bg-amber-500/15 ring-2 ring-amber-500/40 hover:bg-amber-500/25"
                        : "border-slate-800 bg-[#020617]"
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white">{c.name}</span>
                        {isAmbiguous && (
                          <span className="rounded-md bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-slate-950">
                            Tap to Select
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-slate-400">{c.last_updated}</span>
                    </div>
                    <div className="flex items-center gap-0.5 text-lg font-extrabold text-emerald-400">
                      <IndianRupee className="h-4 w-4" />
                      {c.balance}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Live Inventory Catalog */}
          <section className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Package className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">
                  Live Inventory
                </h2>
              </div>
              <span className="text-xs text-slate-400">{catalog.length} items</span>
            </div>

            <div className="space-y-2.5">
              {catalog.map((item) => {
                const isLowStock = item.stock < 10;
                const isCriticalStock = item.stock <= 3;
                return (
                  <div
                    key={item.id}
                    className={`flex items-center justify-between rounded-xl border p-3 transition ${
                      isCriticalStock
                        ? "border-rose-500/60 bg-rose-500/10"
                        : isLowStock
                        ? "border-amber-500/60 bg-amber-500/10"
                        : "border-slate-800 bg-[#020617]"
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white">{item.name}</span>
                        {isLowStock && (
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                              isCriticalStock
                                ? "bg-rose-500 text-white"
                                : "bg-amber-500 text-slate-950"
                            }`}
                          >
                            Low Stock
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-400">
                        ₹{item.price}/{item.unit}
                      </div>
                    </div>
                    <div className="text-right">
                      <span
                        className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                          isCriticalStock
                            ? "bg-rose-500/20 text-rose-300"
                            : isLowStock
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-emerald-500/15 text-emerald-400"
                        }`}
                      >
                        {item.stock} {item.unit} left
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Collapsible Demo Test Commands Bar (Above Mic Button) */}
        <section className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4">
          <button
            type="button"
            onClick={() => setDemoBarOpen((v) => !v)}
            className="flex w-full items-center justify-between text-left"
          >
            <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Demo Test Commands (1-Tap &amp; Text Fallback)
            </span>
            <span className="flex items-center gap-1 text-xs text-slate-400">
              {demoBarOpen ? (
                <>
                  Hide <ChevronUp className="h-4 w-4" />
                </>
              ) : (
                <>
                  Show 4 Chips <ChevronDown className="h-4 w-4" />
                </>
              )}
            </span>
          </button>

          {demoBarOpen && (
            <div className="mt-3 space-y-3">
              <div className="grid gap-2 sm:grid-cols-2">
                {DEMO_CHIPS.map((chip) => (
                  <button
                    key={chip.label}
                    onClick={() => void handleSendVoice({ transcript: chip.text })}
                    disabled={isProcessing}
                    className="rounded-xl border border-slate-700 bg-[#020617] px-3 py-2.5 text-left transition hover:border-emerald-500/50 disabled:opacity-50"
                  >
                    <div className="text-xs font-bold text-emerald-400">{chip.label}</div>
                    <div className="mt-0.5 line-clamp-2 text-[11px] text-slate-300">
                      &ldquo;{chip.text}&rdquo;
                    </div>
                  </button>
                ))}
              </div>

              <form onSubmit={handleSimulatorSubmit} className="flex gap-2">
                <input
                  type="text"
                  value={simulatorText}
                  onChange={(e) => setSimulatorText(e.target.value)}
                  placeholder='Type Hinglish/Teluglish/English (e.g. "Priya ko 1 kilo atta do" or "Colony")'
                  className="flex-1 rounded-xl border border-slate-700 bg-[#020617] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isProcessing || !simulatorText.trim()}
                  className="flex items-center gap-1.5 rounded-xl bg-slate-800 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-700 disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  Send
                </button>
              </form>
            </div>
          )}
        </section>

        {/* Recent Voice Entries Audit Trail */}
        <section className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-emerald-400" />
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">
                Recent Voice Entries
              </h2>
            </div>
            <span className="text-xs text-slate-400">
              Last {Math.min(transactions.length, 5)} entries
            </span>
          </div>

          {transactions.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-800 bg-[#020617] px-3.5 py-4 text-center text-xs text-slate-500">
              No voice transactions recorded yet. Tap a demo chip or speak an order.
            </p>
          ) : (
            <div className="space-y-2">
              {transactions.slice(0, 5).map((tx) => {
                const netChange = Math.round((tx.new_balance - tx.previous_balance) * 100) / 100;
                const isReverted = tx.status === "Reverted via Undo";
                return (
                  <div
                    key={tx.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                      isReverted
                        ? "border-slate-800/80 bg-[#020617]/60 opacity-65"
                        : "border-slate-800 bg-[#020617]"
                    }`}
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="text-[11px] text-slate-400">{tx.timestamp}</span>
                      <LanguageBadge lang={tx.language || "en-IN"} />
                      <span className="font-semibold text-white">{tx.customer_name}</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`font-bold ${
                          netChange >= 0 ? "text-amber-300" : "text-emerald-400"
                        }`}
                      >
                        {netChange >= 0 ? `+₹${netChange}` : `-₹${Math.abs(netChange)}`}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          isReverted
                            ? "bg-rose-500/15 text-rose-300"
                            : "bg-emerald-500/15 text-emerald-400"
                        }`}
                      >
                        {tx.status || "Active"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Fixed Bottom Pulsing Voice CTA */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-800/80 bg-[#020617]/95 px-4 py-4 backdrop-blur-md">
        <div className="mx-auto flex max-w-md justify-center">
          <button
            onClick={isRecording ? stopRecording : startRecording}
            disabled={isProcessing}
            className={`flex w-full items-center justify-center gap-3 rounded-2xl px-6 py-4 text-base font-extrabold shadow-2xl transition active:scale-[0.98] disabled:opacity-60 ${
              isRecording
                ? "bg-amber-500 text-slate-950 ring-4 ring-amber-500/30"
                : "mic-pulse bg-emerald-500 text-slate-950 hover:bg-emerald-400"
            }`}
          >
            {isProcessing ? (
              <>
                <Loader2 className="h-6 w-6 animate-spin" />
                Processing with Gemini 2.5 Flash...
              </>
            ) : isRecording ? (
              <>
                <Square className="h-5 w-5 fill-current" />
                Tap to Finish Speaking
              </>
            ) : (
              <>
                <Mic className="h-6 w-6" />
                Tap &amp; Speak Order
              </>
            )}
          </button>
        </div>
      </div>

      {showWhatsAppModal && activeReceipt && (
        <WhatsAppModal
          transaction={activeReceipt}
          customer={activeReceiptCustomer}
          storeUpiId={storeUpiId}
          storeName={storeName}
          onClose={() => setShowWhatsAppModal(false)}
        />
      )}
    </div>
  );
}

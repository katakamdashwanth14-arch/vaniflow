import { PendingContext, StoreStateResponse, VoiceCommandResponse } from "./types";

const API_ORIGIN = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/+$/, "");
const API_BASE = `${API_ORIGIN}/api`;

export async function fetchStoreState(): Promise<StoreStateResponse> {
  const res = await fetch(`${API_BASE}/state`);
  if (!res.ok) throw new Error("Failed to load store state");
  return res.json();
}

export async function fetchHealth(): Promise<{ ok: boolean; gemini_configured: boolean }> {
  const res = await fetch(`${API_BASE}/health`);
  if (!res.ok) return { ok: false, gemini_configured: false };
  return res.json();
}

export async function resetDemoState(): Promise<StoreStateResponse> {
  const res = await fetch(`${API_BASE}/reset`, { method: "POST" });
  if (!res.ok) throw new Error("Failed to reset demo");
  return res.json();
}

export async function undoLastTransaction(): Promise<VoiceCommandResponse> {
  const res = await fetch(`${API_BASE}/undo`, { method: "POST" });
  if (!res.ok) throw new Error("Failed to undo transaction");
  return res.json();
}

export async function sendVoiceCommand(params: {
  audioBlob?: Blob;
  transcript?: string;
  pendingContext?: PendingContext | null;
  selectedCustomerId?: string;
  providedPrice?: number;
}): Promise<VoiceCommandResponse> {
  const form = new FormData();
  if (params.audioBlob) {
    form.append("audio", params.audioBlob, "command.webm");
  }
  if (params.transcript) {
    form.append("transcript", params.transcript);
  }
  if (params.pendingContext) {
    form.append("pending_context", JSON.stringify(params.pendingContext));
  }
  if (params.selectedCustomerId) {
    form.append("selected_customer_id", params.selectedCustomerId);
  }
  if (params.providedPrice !== undefined) {
    form.append("provided_price", String(params.providedPrice));
  }

  const res = await fetch(`${API_BASE}/voice-command`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || "Voice command failed");
  }
  return res.json();
}

export async function sendTextCommand(params: {
  transcript?: string;
  pendingContext?: PendingContext | null;
  selectedCustomerId?: string;
  providedPrice?: number;
}): Promise<VoiceCommandResponse> {
  const res = await fetch(`${API_BASE}/text-command`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      transcript: params.transcript,
      pending_context: params.pendingContext ?? null,
      selected_customer_id: params.selectedCustomerId,
      provided_price: params.providedPrice,
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || "Text command failed");
  }
  return res.json();
}

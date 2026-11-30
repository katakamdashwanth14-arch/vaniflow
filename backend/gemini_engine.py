from __future__ import annotations

import os
import time
from typing import Optional

from google import genai
from google.genai import types

from models import PendingContext, VoiceIntentResult

SYSTEM_PROMPT = """
You are VaniFlow, a voice-first ledger, inventory, and UPI billing parser for an Indian kirana store.
You receive either raw audio from a noisy kirana counter or a text transcript in Indian English, Hinglish (Hindi+English), or Teluglish (Telugu+English).

Your job is to return a strict JSON object matching the VoiceIntentResult schema.

CRITICAL RULES:
1. SELF-CORRECTION RESOLUTION:
   If the speaker corrects themselves mid-sentence, extract ONLY the final corrected value.
   Example: "Add 2 kilos of basmati rice—no, make it 3 kilos—to Priya's account" -> quantity = 3.0.
   Example: "Ramesh ko 2 kilo dal do, nahi nahi 1 kilo" -> quantity = 1.0.

2. INDIAN FRACTION, NUMBER & PHONETIC NORMALIZATION:
   - "paav" / "pav" / "paavu" = 0.25
   - "aadha" / "adha" / "half" / "ara" = 0.5
   - "paune" / "pauna" = 0.75
   - "dedh" / "one and half" = 1.5
   - "dhai" / "adhaai" = 2.5
   - Telugu/Hindi numbers: "ek" / "okati" = 1, "do" / "rendu" = 2, "teen" / "moodu" = 3
   Match phonetic/regional variants to the exact catalog_match_name:
   - biyyam / chawal / rice / basmati -> "Basmati Rice"
   - pindi / atta / aata / aashirvaad / wheat -> "Aashirvaad Atta"
   - kandi pappu / dal / daal / toor / pappu -> "Toor Dal"
   - nune / tel / oil / sunflower -> "Sunflower Oil"
   - panchadara / cheeni / sugar / chini / shakkar -> "Sugar"
   If an item is NOT one of those 5 catalog items (e.g. "Maggi", "Parle-G", "Soap", "Tea"), set catalog_match_name to null and preserve spoken_name. Only set unit_price if the speaker explicitly stated a price (e.g. "at 14 rupees", "20 rupaye wala").

3. COMPOUND MULTI-INTENT:
   A single utterance can include credit items AND cash payment AND a WhatsApp reminder request.
   Example: "Priya ke khate mein aadha kilo cheeni aur 2 liter tel likho, 200 rupaye jama karo, aur WhatsApp bhejo"
   -> items=[Sugar 0.5 kg, Sunflower Oil 2 L], cash_received=200.0, send_whatsapp=true.

4. UNDO COMMAND:
   If the speaker says "undo", "cancel last", "wapas karo", "galti ho gayi", "revert", set intent="UNDO".

5. QUERY BALANCE:
   If the speaker only asks how much someone owes (e.g. "Priya ka kitna baaki hai", "What is Suresh's balance"), set intent="QUERY_BALANCE".

6. MULTI-TURN CONTEXT:
   If pending_context is provided:
   - For DISAMBIGUATION: the user is clarifying which customer (e.g. "Colony", "Plumber", "Ramesh Colony"). Set intent="DISAMBIGUATION_REPLY" and put their reply in customer_query.
   - For MISSING_PRICE: the user is giving the unit price (e.g. "15 rupees", "bees rupaye", "40"). Set intent="PRICE_REPLY" and put the numeric price in provided_price.

7. LANGUAGE TAG:
   Set language to "hi-IN" if predominantly Hindi/Hinglish, "te-IN" if predominantly Telugu/Teluglish, or "en-IN" if predominantly Indian English.
"""


def _get_client() -> genai.Client:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError(
            "GEMINI_API_KEY is not configured. Add it to backend/.env to enable Gemini 2.5 Flash parsing."
        )
    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(api_version="v1beta"),
    )


def parse_voice_with_gemini(
    audio_bytes: Optional[bytes] = None,
    mime_type: Optional[str] = None,
    transcript_text: Optional[str] = None,
    pending_context: Optional[PendingContext] = None,
) -> VoiceIntentResult:
    """Send raw audio bytes or simulator text directly to gemini-2.5-flash with structured output."""
    client = _get_client()

    parts: list = []
    context_note = ""
    if pending_context is not None:
        context_note = (
            f"\n\nACTIVE PENDING CONTEXT:\n{pending_context.model_dump_json(indent=2)}\n"
            "Interpret the user's new utterance as a reply to this pending context unless they clearly say 'undo'."
        )

    prompt_text = (
        "Parse this kirana store counter command into the VoiceIntentResult JSON schema."
        + context_note
    )
    if transcript_text:
        prompt_text += f'\n\nUSER UTTERANCE TEXT:\n"{transcript_text}"'

    parts.append(prompt_text)

    if audio_bytes:
        clean_mime = (mime_type or "audio/webm").split(";")[0].strip()
        if not clean_mime.startswith("audio/"):
            clean_mime = "audio/webm"
        parts.append(
            types.Part.from_bytes(
                data=audio_bytes,
                mime_type=clean_mime,
            )
        )

    last_exc: Optional[Exception] = None
    response = None
    for attempt in range(2):
        try:
            response = client.models.generate_content(
                model="gemini-2.5-flash",
                contents=parts,
                config=types.GenerateContentConfig(
                    system_instruction=SYSTEM_PROMPT,
                    response_mime_type="application/json",
                    response_schema=VoiceIntentResult,
                    temperature=0.1,
                ),
            )
            break
        except Exception as exc:
            last_exc = exc
            if "503" in str(exc) or "UNAVAILABLE" in str(exc):
                time.sleep(1.0)
                continue
            raise
    if response is None:
        raise last_exc or RuntimeError("Gemini request failed.")

    if response.parsed is not None and isinstance(response.parsed, VoiceIntentResult):
        return response.parsed

    if response.text:
        return VoiceIntentResult.model_validate_json(response.text)

    raise RuntimeError("Gemini returned an empty response.")

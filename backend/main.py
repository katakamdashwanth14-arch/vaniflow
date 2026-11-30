from __future__ import annotations

import json
import os
import uuid
from typing import Optional

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from gemini_engine import parse_voice_with_gemini
from models import (
    CatalogItem,
    Customer,
    ParsedItem,
    PendingContext,
    ReceiptLineItem,
    StoreStateResponse,
    TextCommandRequest,
    TransactionRecord,
    VoiceCommandResponse,
    VoiceIntentResult,
)
from store import db

load_dotenv()

app = FastAPI(title="VaniFlow Kirana Assistant API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

STORE_UPI_ID = os.getenv("STORE_UPI_ID", "vaniflow.kirana@okaxis")
STORE_NAME = os.getenv("STORE_NAME", "Sri Lakshmi Kirana Store")


def _build_state_response() -> StoreStateResponse:
    undo_ok = db.is_undo_available()
    return StoreStateResponse(
        customers=db.customers,
        catalog=db.catalog,
        recent_transactions=db.recent_transactions,
        undo_available=undo_ok,
        undo_expires_at=db._undo_expires_at if undo_ok else None,
        store_upi_id=STORE_UPI_ID,
        store_name=STORE_NAME,
    )


def _match_catalog_item(item: ParsedItem) -> Optional[CatalogItem]:
    if item.catalog_match_name:
        for cat in db.catalog:
            if cat.name.lower() == item.catalog_match_name.lower():
                return cat
    spoken_lower = item.spoken_name.lower().strip()
    for cat in db.catalog:
        if cat.name.lower() == spoken_lower:
            return cat
        for alias in cat.aliases:
            if alias in spoken_lower or spoken_lower in alias:
                return cat
    return None


def _match_customers(query: Optional[str]) -> list[Customer]:
    if not query:
        return []
    q = query.lower().strip()
    # Exact full-name match first
    exact = [c for c in db.customers if c.name.lower() == q]
    if exact:
        return exact

    # Check tag + base name match (e.g., "ramesh colony" or "colony" or "plumber")
    tokens = [t for t in q.replace("-", " ").split() if t]
    scored: list[tuple[int, Customer]] = []
    for c in db.customers:
        haystack = f"{c.name} {c.tag or ''}".lower()
        score = sum(1 for t in tokens if t in haystack)
        if score > 0:
            scored.append((score, c))

    if not scored:
        return []
    max_score = max(s for s, _ in scored)
    return [c for s, c in scored if s == max_score]


def _format_items_summary(line_items: list[ReceiptLineItem], conj: str = "and") -> str:
    if not line_items:
        return ""
    if len(line_items) == 1:
        li = line_items[0]
        return f"{li.quantity:g} {li.unit} {li.name}"
    if len(line_items) == 2:
        a, b = line_items[0], line_items[1]
        return f"{a.quantity:g} {a.unit} {a.name} {conj} {b.quantity:g} {b.unit} {b.name}"
    first = line_items[0]
    return f"{first.quantity:g} {first.unit} {first.name} {conj} {len(line_items) - 1} more"


def _format_speech(
    customer: Customer,
    line_items: list[ReceiptLineItem],
    cash_received: float,
    language: str,
    low_stock_items: Optional[list[str]] = None,
) -> str:
    new_bal = f"{customer.balance:g}"
    cash_str = f"{cash_received:g}"

    if language == "hi-IN":
        sentences = ["Ho gaya."]
        if line_items:
            items_text = _format_items_summary(line_items, conj="aur")
            sentences.append(f"{customer.name} ke khaate mein {items_text} joda.")
        if cash_received > 0:
            sentences.append(f"{cash_str} rupaye cash jama kiya.")
        sentences.append(f"Ab kul baaki {new_bal} rupaye hai.")
        if low_stock_items:
            sentences.append(f"Low stock alert: {', '.join(low_stock_items)}.")
        return " ".join(sentences)

    if language == "te-IN":
        sentences = ["Aypoyindi."]
        if line_items:
            items_text = _format_items_summary(line_items, conj="mariyu")
            sentences.append(f"{customer.name} khata lo {items_text} vesanu.")
        if cash_received > 0:
            sentences.append(f"{cash_str} rupayalu cash jama ayindi.")
        sentences.append(f"Motham baaki {new_bal} rupayalu.")
        if low_stock_items:
            sentences.append(f"Low stock alert: {', '.join(low_stock_items)}.")
        return " ".join(sentences)

    sentences = [f"Done. Updated {customer.name}."]
    if line_items:
        items_text = _format_items_summary(line_items, conj="and")
        sentences.append(f"Added {items_text}.")
    if cash_received > 0:
        sentences.append(f"Recorded {cash_str} rupees cash.")
    sentences.append(f"Net balance is now {new_bal} rupees.")
    if low_stock_items:
        sentences.append(f"Low stock alert: {', '.join(low_stock_items)}.")
    return " ".join(sentences)


def _execute_transaction(
    customer: Customer,
    items: list[ParsedItem],
    cash_received: float,
    send_whatsapp: bool,
    transcript: str,
    language: str,
) -> VoiceCommandResponse:
    # First check if any item is missing a price (unknown item without unit_price)
    for idx, item in enumerate(items):
        cat = _match_catalog_item(item)
        if cat is None and (item.unit_price is None or item.unit_price <= 0):
            pending = PendingContext(
                type="MISSING_PRICE",
                customer_query=customer.name,
                candidate_customer_ids=[customer.id],
                items=items,
                missing_item_index=idx,
                cash_received=cash_received,
                send_whatsapp=send_whatsapp,
                transcript=transcript,
                language=language,
            )
            return VoiceCommandResponse(
                status="NEEDS_PRICE",
                speech_text=f"What is the unit price for {item.spoken_name}?",
                language=language,  # type: ignore[arg-type]
                transcript=transcript,
                pending_context=pending,
                missing_item_name=item.spoken_name,
                undo_available=db.is_undo_available(),
                undo_expires_at=db._undo_expires_at if db.is_undo_available() else None,
                customers=db.customers,
                catalog=db.catalog,
                recent_transactions=db.recent_transactions,
            )

    # Save 15-second undo snapshot before mutating
    expires_at = db.save_undo_snapshot()

    line_items: list[ReceiptLineItem] = []
    items_total = 0.0
    low_stock_items: list[str] = []
    for item in items:
        cat = _match_catalog_item(item)
        if cat is not None:
            unit_price = item.unit_price if (item.unit_price and item.unit_price > 0) else cat.price
            line_total = round(unit_price * item.quantity, 2)
            cat.stock = max(0.0, round(cat.stock - item.quantity, 2))
            if cat.stock < 10 and cat.name not in low_stock_items:
                low_stock_items.append(cat.name)
            line_items.append(
                ReceiptLineItem(
                    name=cat.name,
                    quantity=item.quantity,
                    unit=cat.unit,
                    unit_price=unit_price,
                    total=line_total,
                    in_catalog=True,
                )
            )
            items_total += line_total
        else:
            unit_price = float(item.unit_price or 0.0)
            line_total = round(unit_price * item.quantity, 2)
            line_items.append(
                ReceiptLineItem(
                    name=item.spoken_name,
                    quantity=item.quantity,
                    unit=item.unit or "pcs",
                    unit_price=unit_price,
                    total=line_total,
                    in_catalog=False,
                )
            )
            items_total += line_total

    previous_balance = customer.balance
    new_balance = round(previous_balance + items_total - cash_received, 2)
    customer.balance = new_balance
    customer.last_updated = db.now_label()

    tx = TransactionRecord(
        id=f"tx_{uuid.uuid4().hex[:8]}",
        timestamp=db.now_label(),
        customer_id=customer.id,
        customer_name=customer.name,
        items=line_items,
        items_total=round(items_total, 2),
        cash_received=round(cash_received, 2),
        previous_balance=round(previous_balance, 2),
        new_balance=new_balance,
        send_whatsapp=send_whatsapp,
        transcript=transcript,
        language=language,  # type: ignore[arg-type]
        status="Active",
    )
    db.recent_transactions.insert(0, tx)
    db.recent_transactions = db.recent_transactions[:15]

    speech = _format_speech(customer, line_items, cash_received, language, low_stock_items)

    return VoiceCommandResponse(
        status="EXECUTED",
        speech_text=speech,
        language=language,  # type: ignore[arg-type]
        transcript=transcript,
        transaction=tx,
        undo_available=True,
        undo_expires_at=expires_at,
        customers=db.customers,
        catalog=db.catalog,
        recent_transactions=db.recent_transactions,
    )


@app.get("/api/health")
def health() -> dict:
    return {
        "ok": True,
        "gemini_configured": bool(os.getenv("GEMINI_API_KEY", "").strip()),
    }


@app.get("/api/state", response_model=StoreStateResponse)
def get_state() -> StoreStateResponse:
    return _build_state_response()


@app.post("/api/reset", response_model=StoreStateResponse)
def reset_state() -> StoreStateResponse:
    db.reset()
    return _build_state_response()


@app.post("/api/undo", response_model=VoiceCommandResponse)
def undo_transaction() -> VoiceCommandResponse:
    success = db.undo_last()
    if not success:
        return VoiceCommandResponse(
            status="ERROR",
            speech_text="Undo window expired or no recent transaction to revert.",
            language="en-IN",
            customers=db.customers,
            catalog=db.catalog,
            recent_transactions=db.recent_transactions,
        )
    return VoiceCommandResponse(
        status="UNDONE",
        speech_text="Last transaction reverted. Customer balance and stock restored.",
        language="en-IN",
        undo_available=False,
        customers=db.customers,
        catalog=db.catalog,
        recent_transactions=db.recent_transactions,
    )


def _process_command(
    audio_bytes: Optional[bytes] = None,
    mime_type: Optional[str] = None,
    transcript: Optional[str] = None,
    parsed_pending: Optional[PendingContext] = None,
    selected_customer_id: Optional[str] = None,
    provided_price: Optional[float] = None,
) -> VoiceCommandResponse:
    # Direct UI tap resolution for disambiguation
    if selected_customer_id and parsed_pending and parsed_pending.type == "DISAMBIGUATION":
        target = next((c for c in db.customers if c.id == selected_customer_id), None)
        if not target:
            raise HTTPException(status_code=404, detail="Selected customer not found")
        return _execute_transaction(
            customer=target,
            items=parsed_pending.items,
            cash_received=parsed_pending.cash_received,
            send_whatsapp=parsed_pending.send_whatsapp,
            transcript=parsed_pending.transcript,
            language=parsed_pending.language,
        )

    # Direct UI input resolution for missing price
    if (
        provided_price is not None
        and parsed_pending
        and parsed_pending.type == "MISSING_PRICE"
        and parsed_pending.missing_item_index is not None
    ):
        idx = parsed_pending.missing_item_index
        if 0 <= idx < len(parsed_pending.items):
            parsed_pending.items[idx].unit_price = float(provided_price)
        target = next(
            (c for c in db.customers if c.id in parsed_pending.candidate_customer_ids),
            None,
        )
        if target:
            return _execute_transaction(
                customer=target,
                items=parsed_pending.items,
                cash_received=parsed_pending.cash_received,
                send_whatsapp=parsed_pending.send_whatsapp,
                transcript=parsed_pending.transcript,
                language=parsed_pending.language,
            )

    if not audio_bytes and not (transcript and transcript.strip()):
        raise HTTPException(status_code=400, detail="Provide either audio file or transcript text.")

    try:
        intent_res: VoiceIntentResult = parse_voice_with_gemini(
            audio_bytes=audio_bytes,
            mime_type=mime_type,
            transcript_text=transcript.strip() if transcript else None,
            pending_context=parsed_pending,
        )
    except Exception as exc:
        return VoiceCommandResponse(
            status="ERROR",
            speech_text=str(exc),
            language="en-IN",
            transcript=transcript or "",
            undo_available=db.is_undo_available(),
            undo_expires_at=db._undo_expires_at if db.is_undo_available() else None,
            customers=db.customers,
            catalog=db.catalog,
            recent_transactions=db.recent_transactions,
        )

    # 1. Handle UNDO
    if intent_res.intent == "UNDO":
        return undo_transaction()

    # 2. Handle pending DISAMBIGUATION reply
    if parsed_pending and parsed_pending.type == "DISAMBIGUATION":
        candidates = [c for c in db.customers if c.id in parsed_pending.candidate_customer_ids]
        q = (intent_res.customer_query or intent_res.transcript or "").lower()
        matched = [
            c
            for c in candidates
            if any(tok in f"{c.name} {c.tag or ''}".lower() for tok in q.replace("-", " ").split() if tok)
        ]
        if len(matched) == 1:
            return _execute_transaction(
                customer=matched[0],
                items=parsed_pending.items,
                cash_received=parsed_pending.cash_received,
                send_whatsapp=parsed_pending.send_whatsapp,
                transcript=f"{parsed_pending.transcript} -> {intent_res.transcript}",
                language=intent_res.language,
            )
        return VoiceCommandResponse(
            status="NEEDS_DISAMBIGUATION",
            speech_text="Which Ramesh—Colony or Plumber?",
            language=intent_res.language,
            transcript=intent_res.transcript,
            pending_context=parsed_pending,
            ambiguous_customer_ids=[c.id for c in candidates],
            undo_available=db.is_undo_available(),
            undo_expires_at=db._undo_expires_at if db.is_undo_available() else None,
            customers=db.customers,
            catalog=db.catalog,
            recent_transactions=db.recent_transactions,
        )

    # 3. Handle pending MISSING_PRICE reply
    if parsed_pending and parsed_pending.type == "MISSING_PRICE":
        price_val = intent_res.provided_price
        if price_val is None:
            # Check if Gemini put a number in items
            for it in intent_res.items:
                if it.unit_price and it.unit_price > 0:
                    price_val = it.unit_price
                    break
        if price_val and price_val > 0 and parsed_pending.missing_item_index is not None:
            parsed_pending.items[parsed_pending.missing_item_index].unit_price = float(price_val)
            target = next(
                (c for c in db.customers if c.id in parsed_pending.candidate_customer_ids),
                None,
            )
            if target:
                return _execute_transaction(
                    customer=target,
                    items=parsed_pending.items,
                    cash_received=parsed_pending.cash_received,
                    send_whatsapp=parsed_pending.send_whatsapp,
                    transcript=f"{parsed_pending.transcript} -> ₹{price_val:g}",
                    language=intent_res.language,
                )
        idx = parsed_pending.missing_item_index or 0
        missing_name = parsed_pending.items[idx].spoken_name if idx < len(parsed_pending.items) else "this item"
        return VoiceCommandResponse(
            status="NEEDS_PRICE",
            speech_text=f"Please tell me the unit price in rupees for {missing_name}.",
            language=intent_res.language,
            transcript=intent_res.transcript,
            pending_context=parsed_pending,
            missing_item_name=missing_name,
            undo_available=db.is_undo_available(),
            undo_expires_at=db._undo_expires_at if db.is_undo_available() else None,
            customers=db.customers,
            catalog=db.catalog,
            recent_transactions=db.recent_transactions,
        )

    # 4. Match Customer
    matched_customers = _match_customers(intent_res.customer_query)

    if intent_res.intent == "QUERY_BALANCE":
        if len(matched_customers) == 1:
            c = matched_customers[0]
            return VoiceCommandResponse(
                status="QUERIED",
                speech_text=f"{c.name} has a balance of ₹{c.balance:g}.",
                language=intent_res.language,
                transcript=intent_res.transcript,
                undo_available=db.is_undo_available(),
                undo_expires_at=db._undo_expires_at if db.is_undo_available() else None,
                customers=db.customers,
                catalog=db.catalog,
                recent_transactions=db.recent_transactions,
            )

    if len(matched_customers) > 1:
        names = " or ".join(c.tag or c.name for c in matched_customers)
        pending = PendingContext(
            type="DISAMBIGUATION",
            customer_query=intent_res.customer_query,
            candidate_customer_ids=[c.id for c in matched_customers],
            items=intent_res.items,
            cash_received=intent_res.cash_received,
            send_whatsapp=intent_res.send_whatsapp,
            transcript=intent_res.transcript,
            language=intent_res.language,
        )
        return VoiceCommandResponse(
            status="NEEDS_DISAMBIGUATION",
            speech_text=f"Which {intent_res.customer_query}—{names}?",
            language=intent_res.language,
            transcript=intent_res.transcript,
            pending_context=pending,
            ambiguous_customer_ids=[c.id for c in matched_customers],
            undo_available=db.is_undo_available(),
            undo_expires_at=db._undo_expires_at if db.is_undo_available() else None,
            customers=db.customers,
            catalog=db.catalog,
            recent_transactions=db.recent_transactions,
        )

    if len(matched_customers) == 0:
        return VoiceCommandResponse(
            status="ERROR",
            speech_text="Could not identify the customer. Please mention Ramesh Colony, Ramesh Plumber, Priya Rao, or Suresh Kirana.",
            language=intent_res.language,
            transcript=intent_res.transcript,
            undo_available=db.is_undo_available(),
            undo_expires_at=db._undo_expires_at if db.is_undo_available() else None,
            customers=db.customers,
            catalog=db.catalog,
            recent_transactions=db.recent_transactions,
        )

    if not intent_res.items and intent_res.cash_received <= 0:
        return VoiceCommandResponse(
            status="ERROR",
            speech_text="No items or cash amount detected. Please repeat the order.",
            language=intent_res.language,
            transcript=intent_res.transcript,
            undo_available=db.is_undo_available(),
            undo_expires_at=db._undo_expires_at if db.is_undo_available() else None,
            customers=db.customers,
            catalog=db.catalog,
            recent_transactions=db.recent_transactions,
        )

    return _execute_transaction(
        customer=matched_customers[0],
        items=intent_res.items,
        cash_received=intent_res.cash_received,
        send_whatsapp=intent_res.send_whatsapp,
        transcript=intent_res.transcript,
        language=intent_res.language,
    )


@app.post("/api/voice-command", response_model=VoiceCommandResponse)
async def voice_command(
    audio: Optional[UploadFile] = File(default=None),
    transcript: Optional[str] = Form(default=None),
    pending_context: Optional[str] = Form(default=None),
    selected_customer_id: Optional[str] = Form(default=None),
    provided_price: Optional[float] = Form(default=None),
) -> VoiceCommandResponse:
    parsed_pending: Optional[PendingContext] = None
    if pending_context:
        try:
            parsed_pending = PendingContext.model_validate_json(pending_context)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid pending_context: {exc}")

    audio_bytes: Optional[bytes] = None
    mime_type: Optional[str] = None
    if audio is not None:
        audio_bytes = await audio.read()
        mime_type = audio.content_type

    return _process_command(
        audio_bytes=audio_bytes,
        mime_type=mime_type,
        transcript=transcript,
        parsed_pending=parsed_pending,
        selected_customer_id=selected_customer_id,
        provided_price=provided_price,
    )


@app.post("/api/text-command", response_model=VoiceCommandResponse)
async def text_command(payload: TextCommandRequest) -> VoiceCommandResponse:
    return _process_command(
        transcript=payload.transcript,
        parsed_pending=payload.pending_context,
        selected_customer_id=payload.selected_customer_id,
        provided_price=payload.provided_price,
    )


if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("PORT", "8000"))
    uvicorn.run("main:app", host="0.0.0.0", port=port)

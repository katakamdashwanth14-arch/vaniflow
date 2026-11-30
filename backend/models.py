from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field


class ParsedItem(BaseModel):
    spoken_name: str = Field(
        description="Item name as spoken or normalized in English."
    )
    catalog_match_name: Optional[str] = Field(
        description=(
            "Exact matching catalog item name if matched: "
            "'Basmati Rice', 'Aashirvaad Atta', 'Toor Dal', 'Sunflower Oil', or 'Sugar'. "
            "Set to null if the item is not in the catalog."
        ),
    )
    quantity: float = Field(
        description="Final corrected numeric quantity after resolving self-corrections and Indian fractions (paav=0.25, aadha=0.5, paune=0.75, dedh=1.5, dhai=2.5). Use 1.0 if omitted.",
    )
    unit: str = Field(
        description="Unit such as 'kg', 'L', 'pcs', 'packet'. Use 'kg' if omitted.",
    )
    unit_price: Optional[float] = Field(
        description="Spoken unit price in INR if explicitly provided by the speaker, otherwise null.",
    )


class VoiceIntentResult(BaseModel):
    intent: Literal[
        "ADD_TRANSACTION",
        "DISAMBIGUATION_REPLY",
        "PRICE_REPLY",
        "UNDO",
        "QUERY_BALANCE",
        "UNKNOWN",
    ] = Field(
        description="Primary intent of the voice command."
    )
    transcript: str = Field(
        description="Clean verbatim transcript of what the user said."
    )
    language: Literal["en-IN", "hi-IN", "te-IN"] = Field(
        description="Primary spoken language/accent code for TTS read-back. Default to 'en-IN' if unclear.",
    )
    customer_query: Optional[str] = Field(
        description="Customer name or disambiguating descriptor mentioned (e.g., 'Priya', 'Ramesh', 'Ramesh Colony', 'Plumber'), or null if none.",
    )
    items: list[ParsedItem] = Field(
        description="List of items to add to credit/bill after resolving any self-corrections. Return [] if none.",
    )
    cash_received: float = Field(
        description="Cash payment received from customer in INR (e.g., '500 rupaye jama karo' -> 500). Return 0.0 if none.",
    )
    send_whatsapp: bool = Field(
        description="True if user asked to send a WhatsApp reminder or bill, otherwise false.",
    )
    provided_price: Optional[float] = Field(
        description="If intent is PRICE_REPLY, the numeric INR unit price provided by the user, otherwise null.",
    )
    confidence: float = Field(
        description="Confidence score between 0.0 and 1.0.",
    )


class Customer(BaseModel):
    id: str
    name: str
    tag: Optional[str] = None
    phone: str
    balance: float
    last_updated: str


class CatalogItem(BaseModel):
    id: str
    name: str
    unit: str
    price: float
    stock: float
    aliases: list[str]


class ReceiptLineItem(BaseModel):
    name: str
    quantity: float
    unit: str
    unit_price: float
    total: float
    in_catalog: bool = True


class TransactionRecord(BaseModel):
    id: str
    timestamp: str
    customer_id: str
    customer_name: str
    items: list[ReceiptLineItem]
    items_total: float
    cash_received: float
    previous_balance: float
    new_balance: float
    send_whatsapp: bool = False
    transcript: str = ""
    language: Literal["en-IN", "hi-IN", "te-IN"] = "en-IN"
    status: Literal["Active", "Reverted via Undo"] = "Active"


class TextCommandRequest(BaseModel):
    transcript: Optional[str] = None
    pending_context: Optional[PendingContext] = None
    selected_customer_id: Optional[str] = None
    provided_price: Optional[float] = None


class PendingContext(BaseModel):
    type: Literal["DISAMBIGUATION", "MISSING_PRICE"]
    customer_query: Optional[str] = None
    candidate_customer_ids: list[str] = Field(default_factory=list)
    items: list[ParsedItem] = Field(default_factory=list)
    missing_item_index: Optional[int] = None
    cash_received: float = 0.0
    send_whatsapp: bool = False
    transcript: str = ""
    language: Literal["en-IN", "hi-IN", "te-IN"] = "en-IN"


class VoiceCommandResponse(BaseModel):
    status: Literal[
        "EXECUTED",
        "NEEDS_DISAMBIGUATION",
        "NEEDS_PRICE",
        "UNDONE",
        "QUERIED",
        "ERROR",
    ]
    speech_text: str
    language: Literal["en-IN", "hi-IN", "te-IN"] = "en-IN"
    transcript: str = ""
    transaction: Optional[TransactionRecord] = None
    pending_context: Optional[PendingContext] = None
    ambiguous_customer_ids: list[str] = Field(default_factory=list)
    missing_item_name: Optional[str] = None
    undo_available: bool = False
    undo_expires_at: Optional[float] = None
    customers: list[Customer]
    catalog: list[CatalogItem]
    recent_transactions: list[TransactionRecord]


class StoreStateResponse(BaseModel):
    customers: list[Customer]
    catalog: list[CatalogItem]
    recent_transactions: list[TransactionRecord]
    undo_available: bool
    undo_expires_at: Optional[float] = None
    store_upi_id: str
    store_name: str

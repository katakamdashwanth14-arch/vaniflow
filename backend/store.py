from __future__ import annotations

import copy
import time
from datetime import datetime, timezone
from typing import Optional

from models import CatalogItem, Customer, TransactionRecord

INITIAL_CUSTOMERS: list[dict] = [
    {
        "id": "cust_ramesh_colony",
        "name": "Ramesh - Colony",
        "tag": "Colony",
        "phone": "919876543210",
        "balance": 1000.0,
        "last_updated": "Today, 09:15 AM",
    },
    {
        "id": "cust_ramesh_plumber",
        "name": "Ramesh - Plumber",
        "tag": "Plumber",
        "phone": "919876543211",
        "balance": 450.0,
        "last_updated": "Yesterday, 06:40 PM",
    },
    {
        "id": "cust_priya_rao",
        "name": "Priya Rao",
        "tag": "Regular",
        "phone": "919876543212",
        "balance": 320.0,
        "last_updated": "Today, 10:30 AM",
    },
    {
        "id": "cust_suresh_kirana",
        "name": "Suresh Kirana",
        "tag": "Wholesale",
        "phone": "919876543213",
        "balance": 2400.0,
        "last_updated": "2 days ago",
    },
]

INITIAL_CATALOG: list[dict] = [
    {
        "id": "item_basmati_rice",
        "name": "Basmati Rice",
        "unit": "kg",
        "price": 120.0,
        "stock": 50.0,
        "aliases": ["basmati", "rice", "chawal", "biyyam", "basmati rice"],
    },
    {
        "id": "item_aashirvaad_atta",
        "name": "Aashirvaad Atta",
        "unit": "kg",
        "price": 55.0,
        "stock": 40.0,
        "aliases": ["atta", "aata", "aashirvaad", "ashirwad", "wheat", "pindi", "godhuma pindi"],
    },
    {
        "id": "item_toor_dal",
        "name": "Toor Dal",
        "unit": "kg",
        "price": 160.0,
        "stock": 30.0,
        "aliases": ["dal", "daal", "toor", "tuar", "pappu", "kandi pappu", "toor dal"],
    },
    {
        "id": "item_sunflower_oil",
        "name": "Sunflower Oil",
        "unit": "L",
        "price": 135.0,
        "stock": 25.0,
        "aliases": ["oil", "tel", "nune", "sunflower", "sunflower oil", "cooking oil"],
    },
    {
        "id": "item_sugar",
        "name": "Sugar",
        "unit": "kg",
        "price": 44.0,
        "stock": 60.0,
        "aliases": ["sugar", "cheeni", "chini", "shakkar", "panchadara"],
    },
]


class StoreDatabase:
    """In-memory kirana store ledger & inventory with 15-second undo snapshots."""

    def __init__(self) -> None:
        self.customers: list[Customer] = []
        self.catalog: list[CatalogItem] = []
        self.recent_transactions: list[TransactionRecord] = []
        self._undo_snapshot: Optional[dict] = None
        self._undo_expires_at: Optional[float] = None
        self.reset()

    def reset(self) -> None:
        self.customers = [Customer(**copy.deepcopy(c)) for c in INITIAL_CUSTOMERS]
        self.catalog = [CatalogItem(**copy.deepcopy(i)) for i in INITIAL_CATALOG]
        self.recent_transactions = []
        self._undo_snapshot = None
        self._undo_expires_at = None

    def save_undo_snapshot(self) -> float:
        self._undo_snapshot = {
            "customers": copy.deepcopy(self.customers),
            "catalog": copy.deepcopy(self.catalog),
            "recent_transactions": copy.deepcopy(self.recent_transactions),
        }
        self._undo_expires_at = time.time() + 15.0
        return self._undo_expires_at

    def is_undo_available(self) -> bool:
        if self._undo_snapshot is None or self._undo_expires_at is None:
            return False
        if time.time() > self._undo_expires_at:
            self._undo_snapshot = None
            self._undo_expires_at = None
            return False
        return True

    def undo_last(self) -> bool:
        if not self.is_undo_available() or self._undo_snapshot is None:
            return False
        self.customers = self._undo_snapshot["customers"]
        self.catalog = self._undo_snapshot["catalog"]
        for tx in self.recent_transactions:
            if tx.status == "Active":
                tx.status = "Reverted via Undo"
                break
        self._undo_snapshot = None
        self._undo_expires_at = None
        return True

    @staticmethod
    def now_label() -> str:
        return datetime.now(timezone.utc).astimezone().strftime("Today, %I:%M %p")


db = StoreDatabase()

export type LanguageCode = "en-IN" | "hi-IN" | "te-IN";

export interface Customer {
  id: string;
  name: string;
  tag?: string | null;
  phone: string;
  balance: number;
  last_updated: string;
}

export interface CatalogItem {
  id: string;
  name: string;
  unit: string;
  price: number;
  stock: number;
  aliases: string[];
}

export interface ReceiptLineItem {
  name: string;
  quantity: number;
  unit: string;
  unit_price: number;
  total: number;
  in_catalog: boolean;
}

export interface TransactionRecord {
  id: string;
  timestamp: string;
  customer_id: string;
  customer_name: string;
  items: ReceiptLineItem[];
  items_total: number;
  cash_received: number;
  previous_balance: number;
  new_balance: number;
  send_whatsapp: boolean;
  transcript: string;
  language: LanguageCode;
  status: "Active" | "Reverted via Undo";
}

export interface PendingContext {
  type: "DISAMBIGUATION" | "MISSING_PRICE";
  customer_query?: string | null;
  candidate_customer_ids: string[];
  items: Array<{
    spoken_name: string;
    catalog_match_name?: string | null;
    quantity: number;
    unit: string;
    unit_price?: number | null;
  }>;
  missing_item_index?: number | null;
  cash_received: number;
  send_whatsapp: boolean;
  transcript: string;
  language: LanguageCode;
}

export interface VoiceCommandResponse {
  status:
    | "EXECUTED"
    | "NEEDS_DISAMBIGUATION"
    | "NEEDS_PRICE"
    | "UNDONE"
    | "QUERIED"
    | "ERROR";
  speech_text: string;
  language: LanguageCode;
  transcript: string;
  transaction?: TransactionRecord | null;
  pending_context?: PendingContext | null;
  ambiguous_customer_ids: string[];
  missing_item_name?: string | null;
  undo_available: boolean;
  undo_expires_at?: number | null;
  customers: Customer[];
  catalog: CatalogItem[];
  recent_transactions: TransactionRecord[];
}

export interface StoreStateResponse {
  customers: Customer[];
  catalog: CatalogItem[];
  recent_transactions: TransactionRecord[];
  undo_available: boolean;
  undo_expires_at?: number | null;
  store_upi_id: string;
  store_name: string;
}

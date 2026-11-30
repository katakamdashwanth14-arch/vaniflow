import React, { useState } from "react";
import { Check, Copy, ExternalLink, QrCode, X } from "lucide-react";
import { Customer, TransactionRecord } from "../types";

interface WhatsAppModalProps {
  transaction: TransactionRecord;
  customer?: Customer;
  storeUpiId: string;
  storeName: string;
  onClose: () => void;
}

export const WhatsAppModal: React.FC<WhatsAppModalProps> = ({
  transaction,
  customer,
  storeUpiId,
  storeName,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  const payableAmount = Math.max(0, transaction.new_balance);
  const upiUri = `upi://pay?pa=${encodeURIComponent(storeUpiId)}&pn=${encodeURIComponent(
    storeName
  )}&am=${payableAmount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(
    `Kirana Bill - ${transaction.customer_name}`
  )}`;

  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(
    upiUri
  )}`;

  const itemLines =
    transaction.items.length > 0
      ? transaction.items
          .map(
            (i) =>
              `• ${i.name} (${i.quantity} ${i.unit} × ₹${i.unit_price}) = ₹${i.total}`
          )
          .join("\n")
      : "• Cash payment / balance update";

  const billText = [
    `*${storeName} — Khata Receipt*`,
    `Customer: ${transaction.customer_name}`,
    `Date: ${transaction.timestamp}`,
    ``,
    `*Items Added:*`,
    itemLines,
    ``,
    `Items Total: ₹${transaction.items_total}`,
    `Cash Received: -₹${transaction.cash_received}`,
    `Previous Balance: ₹${transaction.previous_balance}`,
    `*Net Balance Due: ₹${transaction.new_balance}*`,
    ``,
    payableAmount > 0 ? `Pay via UPI (${storeUpiId}):\n${upiUri}` : `Thank you! Account settled.`,
  ].join("\n");

  const phone = customer?.phone?.replace(/\D/g, "") || "";
  const waUrl = `https://wa.me/${phone}?text=${encodeURIComponent(billText)}`;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(billText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0f172a] p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-emerald-400" />
            <h3 className="text-lg font-bold text-white">WhatsApp UPI Reminder</h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 flex flex-col items-center">
          {payableAmount > 0 ? (
            <div className="rounded-xl bg-white p-3 shadow-lg">
              <img
                src={qrUrl}
                alt="UPI Payment QR Code"
                className="h-44 w-44 object-contain"
              />
            </div>
          ) : (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-center text-sm text-emerald-300">
              Account settled! No pending UPI due.
            </div>
          )}
          <p className="mt-2 text-xs text-slate-400">
            UPI ID: <span className="font-mono text-emerald-400">{storeUpiId}</span> • Due:{" "}
            <span className="font-bold text-white">₹{payableAmount}</span>
          </p>
        </div>

        <div className="mt-4 rounded-xl border border-slate-800 bg-[#020617] p-3">
          <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-300">
            {billText}
          </pre>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <button
            onClick={handleCopy}
            className="flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-3 text-sm font-semibold text-slate-200 hover:bg-slate-700"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4 text-emerald-400" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" />
                Copy Bill
              </>
            )}
          </button>
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-400"
          >
            <ExternalLink className="h-4 w-4" />
            Send WhatsApp
          </a>
        </div>
      </div>
    </div>
  );
};

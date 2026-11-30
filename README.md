# VaniFlow — Voice-First Kirana Ledger & UPI Billing Assistant

Built for the **Build for Bharat** hackathon, **VaniFlow** is a hands-free, voice-first khata (credit ledger), live inventory, and UPI billing assistant designed for Indian kirana store owners and micro-retailers.

## Architecture Overview

- **`backend/` (Python 3.11 + FastAPI + `google-genai`)**
  - `POST /api/voice-command`: Single-pass multimodal engine that sends raw recorded browser audio (`audio/webm`) directly to `gemini-2.5-flash` with `response_mime_type="application/json"` and a strict Pydantic `VoiceIntentResult` schema.
  - `POST /api/text-command`: JSON endpoint sharing the exact same Gemini structured-output parser and multi-turn state machine for one-click demo chips, text fallback, tap-to-disambiguate, and inline price resolution.
  - **Multilingual Support (`en-IN`, `hi-IN`, `te-IN`)**:
    - Handles **Indian accents, Hinglish, and Teluglish**, **mid-sentence self-corrections**, **Indian fractions** (`paav = 0.25`, `aadha = 0.5`, `paune = 0.75`, `dedh = 1.5`, `dhai = 2.5`, `rendu = 2`), and **expanded regional grocery aliases** (`biyyam / chawal` -> Basmati Rice, `pindi / atta / aata` -> Aashirvaad Atta, `kandi pappu / dal` -> Toor Dal, `nune / tel` -> Sunflower Oil, `panchadara / cheeni` -> Sugar).
    - Replies in the speaker's detected language using natural Romanized phrasing for reliable browser TTS.
  - **Edge-Case Guardrails & Audit Trail**:
    - *Duplicate Name Disambiguation* (`Ramesh - Colony` vs `Ramesh - Plumber`): pauses mutation (`NEEDS_DISAMBIGUATION`), highlights both customer cards in amber, and supports both voice reply and 1-tap resolution.
    - *Missing Price Guardrail*: pauses mutation (`NEEDS_PRICE`) for non-catalog items without a spoken price and provides an inline `₹ / unit` input alongside voice reply.
    - *Low-Stock Alerts*: flags catalog items below `10` units with a `"Low Stock"` badge and brief spoken alert.
    - *15-Second Persistent Undo & Audit Trail*: saves pre-transaction snapshots (`POST /api/undo` or voice `"Undo"` / `"Wapas karo"`) and marks reverted entries as `Reverted via Undo` in **Recent Voice Entries**.
  - `GET /api/state`, `POST /api/reset`, `GET /api/health`: Pre-populated kirana ledger and inventory with instant demo reset.

- **`frontend/` (React + TypeScript + Vite + Tailwind CSS + `lucide-react`)**
  - High-contrast dark counter UI (`#020617` / `#0f172a` surfaces, `#10b981` emerald accents, `#f59e0b` amber alerts).
  - Prominent **Detected Language Pill** (`EN-IN`, `HI-IN`, `TE-IN`) next to the live transcript.
  - Browser audio capture via `navigator.mediaDevices.getUserMedia` + `MediaRecorder` (`audio/webm`), plus a collapsible **Demo Test Commands** bar with 4 one-click chips and text fallback.
  - Spoken confirmation read-back via `window.speechSynthesis` with automatic `en-IN` voice fallback when `hi-IN` or `te-IN` voices are unavailable on the device.
  - Actionable **Digital Khata Receipt**, **WhatsApp UPI Reminder** modal with `upi://pay?...` QR code and `https://wa.me/...` deep link, and **Recent Voice Entries** feed.

---

## Setup Instructions

### 1. Backend Setup

```bash
cd backend
python3.11 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Open `backend/.env` and set your Gemini API key:

```env
GEMINI_API_KEY=your_gemini_api_key_here
STORE_UPI_ID=vaniflow.kirana@okaxis
STORE_NAME=Sri Lakshmi Kirana Store
PORT=8000
```

Start the FastAPI server:

```bash
uvicorn main:app --reload --port 8000
```

*(For Render deployment, `backend/main.py` reads `PORT` from the environment automatically when launched via `python main.py` or `uvicorn main:app --host 0.0.0.0 --port $PORT`.)*

### 2. Frontend Setup

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

*(For production builds, set `VITE_API_URL=https://your-backend-url` in `frontend/.env`; defaults to `http://localhost:8000`.)*

Open **http://localhost:5173** in Chrome/Edge/Safari, grant microphone permission, and tap **"Tap & Speak Order"**.

---

## 4 Demo Test Commands

1. **Compound + Self-Correction (EN):**
   `"Add 2 kilos of basmati rice—no, make it 3 kilos—to Priya's account, record 500 rupees cash received, and send the remaining balance link on WhatsApp."`
2. **Hinglish Rush Order:**
   `"Suresh ke account mein dedh kilo aata aur ek litre tel daal do."`
3. **Teluglish Order:**
   `"Priya khata lo rendu kilo biyyam veyi, 200 rupees cash vachindi."`
4. **Ambiguous Name Test:**
   `"Add paav kilo toor dal to Ramesh's account."`

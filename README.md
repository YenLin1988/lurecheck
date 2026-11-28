# Scam Shield

**Hybrid AI Suspicious Message Checker powered by Firebase AI Logic (Chrome Gemini Nano + Cloud Gemini), Firebase App Check, and Firebase Remote Config.**

> Built for **#BuildHybridAI 2026** (Web / Chrome track). Licensed under **Apache-2.0**.

---

## Why Hybrid Inference?

Suspicious SMS messages, direct messages, and emails often contain **both** scam tactics and sensitive personal details (names, phone numbers, package or bank account IDs, home addresses, and 6-digit OTP verification codes). Sending every everyday message straight to a cloud LLM wastes quota and exposes private messages unnecessarily—yet high-risk or novel scam scripts benefit from cloud-scale reasoning to explain the social-engineering playbook and safe next steps.

**Scam Shield** uses **Firebase AI Logic** so on-device and cloud models each do the job only they should do:

```
┌─────────────────────────────────────────────────────────────────────────┐
│ STAGE 1 — ON-DEVICE (Chrome Gemini Nano · ONLY_ON_DEVICE · $0 Cloud)    │
│                                                                         │
│  [Suspicious Message] ──► Instant Local Triage (Structured JSON):       │
│                           • risk: "safe" | "suspicious" | "high"        │
│                           • confidence: 0.0 – 1.0                       │
│                           • matchedSignals (urgency, OTP, link, etc.)   │
│                                                                         │
│  Decision Gate (threshold controlled via Firebase Remote Config):       │
│  ├─ SAFE & confidence ≥ threshold ──► Resolved 100% On-Device (0 B sent)│
│  └─ HIGH RISK or confidence < threshold:                                │
│       └─► Local PII Redaction (ONLY_ON_DEVICE Nano + Pattern Guard)     │
│           Strips names, phones, emails, accounts, addresses & OTPs      │
│           into ephemeral RAM vault ([PERSON_1], [OTP_CODE_1], ...)      │
│           + "Inspect exact cloud payload (0 raw PII)" audit panel       │
└──────────────────────────────┼──────────────────────────────────────────┘
                               │ Sanitized Tokenized Text Only
                               ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ STAGE 2 — CLOUD (Firebase AI Logic · ONLY_IN_CLOUD + App Check)         │
│                                                                         │
│  Cloud Gemini (model & threshold managed via Firebase Remote Config)    │
│  → Scam archetype, tactic breakdown, why it is suspicious, and safe     │
│    next steps (do not click, how to verify independently, where to      │
│    report) — preserving exact [TOKEN_N] placeholders verbatim.          │
└──────────────────────────────┼──────────────────────────────────────────┘
                               │ Sanitized Structured JSON
                               ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ STAGE 3 — LOCAL RE-HYDRATION (Browser RAM Only)                         │
│                                                                         │
│  Restores [TOKEN_N] → original values strictly in local browser memory  │
│  with one-click toggle: "On-Device View" vs "Raw Cloud Response"      │
│  + Live Telemetry Table recording response.inferenceSource              │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## How Firebase AI Logic & Firebase Products Are Used

| Firebase Product | Source Files | Runtime Usage |
| --- | --- | --- |
| **Firebase AI Logic (`firebase/ai`)** | `src/lib/firebaseClient.ts`, `src/lib/hybridRelay.ts` | Calls `getAI(app, { backend: new GoogleAIBackend() })` and `getGenerativeModel()` with **`InferenceMode.ONLY_ON_DEVICE`** for Stage 1 instant scam triage (JSON `responseConstraint`) and on-device PII extraction, **`InferenceMode.ONLY_IN_CLOUD`** for Stage 2 Cloud Gemini deep scam analysis (structured `responseSchema`), **`InferenceMode.PREFER_ON_DEVICE`** for adaptive hybrid helper support, and `model.initializeDeviceModel()` for user-triggered Gemini Nano downloads. Logs `result.response.inferenceSource` (`on_device` / `in_cloud`) live in the UI. |
| **Firebase App Check (`firebase/app-check`)** | `src/lib/firebaseClient.ts` | Enforces client attestation for Cloud Gemini calls as required by Firebase AI Logic. Supports **App Check Debug Tokens** (`self.FIREBASE_APPCHECK_DEBUG_TOKEN`) for local development and hackathon judging, plus **reCAPTCHA Enterprise / v3** for production Firebase Hosting deployments. |
| **Firebase Remote Config (`firebase/remote-config`)** | `src/lib/firebaseClient.ts` | Dynamically controls `cloud_escalation_confidence_threshold` (default `0.78`), `cloud_model_name` (default `gemini-3.5-flash-lite`), `max_input_chars`, `use_limited_use_app_check`, and `prompt_version` without redeploying, backed by offline-safe defaults. |
| **Firebase Hosting (`firebase.json`)** | `firebase.json` | Delivers the app over HTTPS (required Secure Context for Chrome Built-in AI) with strict security headers (`HSTS`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`). |

---

## Graceful Degradation (When Gemini Nano Is Unavailable)

Chrome's built-in Gemini Nano requires **Chrome Desktop 139+** in a **Secure Context** (`https://` or `http://localhost`).

When Gemini Nano is unavailable (or when testing via `?demo_fallback=1`), Scam Shield **fails closed** and never silently sends unredacted text to the cloud:

1. Detects `checking` / `available` / `downloadable` / `downloading` / `unavailable` via `LanguageModel.availability()`.
2. When `downloadable`, surfaces an **Initialize Gemini Nano** button calling `model.initializeDeviceModel()`.
3. When `unavailable`, displays a clear degradation panel with two explicit options:
   - **Local Pattern Guard + Consent-Gated Cloud (Recommended):** Runs deterministic local scam-signal screening and PII redaction first, requires explicit checkbox consent before escalating sanitized tokens to Cloud Gemini.
   - **Strict Local-Only (Disable Cloud Analysis):** Blocks all outbound Cloud Gemini calls.

---

## Setup & Local Development

### Prerequisites

- **Node.js 20+** and **npm 10+**
- **Chrome Desktop 139+** (for on-device Gemini Nano)
- A **Firebase project** (free Spark plan works) with **Firebase AI Logic** (Gemini Developer API), **App Check** (Debug Token or reCAPTCHA), and **Remote Config** enabled.

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Firebase Environment Variables

Copy `.env.example` to `.env.local` (never commit `.env.local` or real keys):

```bash
cp .env.example .env.local
```

```env
VITE_FIREBASE_API_KEY=your-firebase-api-key
VITE_FIREBASE_AUTH_DOMAIN=your-project-id.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project-id
VITE_FIREBASE_STORAGE_BUCKET=your-project-id.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=000000000000
VITE_FIREBASE_APP_ID=1:000000000000:web:0000000000000000000000

# Enable App Check Debug Token for local dev / judging:
# Set to "true" to log a UUIDv4 token in Chrome DevTools, then register it under
# Firebase Console > Build > App Check > Apps > Manage debug tokens.
VITE_FIREBASE_APPCHECK_DEBUG_TOKEN=true
```

> **Quick Judging Option:** You can also open the app without `.env.local` and click **Firebase Setup** in the top bar to supply a Firebase Web App config and App Check debug token stored strictly in `sessionStorage` for the current browser tab.

### 3. Enable Chrome Built-in Gemini Nano (If Not Already Active)

1. Open Chrome Desktop (v139+).
2. Enable `chrome://flags/#prompt-api-for-gemini-nano`.
3. Enable `chrome://flags/#optimization-guide-on-device-model` (`Enabled BypassPerfRequirement`).
4. Relaunch Chrome, check `chrome://on-device-internals`, and open `http://localhost:5173`.

### 4. Run Dev Server, Verification & Smoke Test

```bash
npm run dev
npm run verify   # no-purple check, secret/isolation check, tsc, vitest unit tests, production build
npm run smoke    # serves dist/ via vite preview and verifies HTTP 200 + Firebase AI Logic bundle
```

### 5. Deploy to Firebase Hosting (HTTPS)

```bash
cp .firebaserc.example .firebaserc
# Update .firebaserc with your Firebase project ID
npm run build
npx firebase-tools login
npx firebase-tools deploy --only hosting
```

---

## Disclaimer & Privacy Notice

- AI assessments are for informational purposes only and do not constitute legal, financial, or security advice.
- All built-in demo messages are 100% fictional placeholders (`555-01xx` phones, `.example` / `.example.test` domains, synthetic IDs).
- Vaulted PII mappings live exclusively in browser RAM and are wiped on tab close or via **Wipe Local Vault**.

## License

Apache License 2.0 — see [LICENSE](./LICENSE) and [NOTICE](./NOTICE).

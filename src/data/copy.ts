/**
 * Centralized English UI copy dictionary for Scam Shield.
 * Decoupled from business logic so Product Design can update final messaging
 * without touching Firebase AI Logic or hybrid pipeline code.
 */
export const UI_COPY = {
  brandName: "Scam Shield",
  brandTagline:
    "Hybrid AI Suspicious Message Checker · On-Device Chrome Gemini Nano + Cloud Gemini via Firebase AI Logic",
  onDeviceGuarantee: "On-device, never leaves your browser",
  steps: {
    step1Title: "Paste Suspicious Message",
    step1Subtitle:
      "Paste an SMS, DM, email, or link. Stage 1 screens it locally with Chrome Gemini Nano at zero cloud cost.",
    step2Title: "Local Triage & Privacy Redaction",
    step2Subtitle:
      "Review on-device risk signals, confidence score, and inspect the exact tokenized payload before any cloud call.",
    step3Title: "Cloud Deep Analysis & Local Re-Hydration",
    step3Subtitle:
      "Only high-risk or low-confidence messages escalate to Cloud Gemini (with PII redacted first) for tactic breakdown and next steps.",
  },
  inspectPayloadLabel: "Inspect exact cloud payload",
  footerDisclaimer:
    "AI assessments are for informational purposes only and do not constitute legal, financial, or security advice. All built-in samples are 100% fictional placeholders.",
} as const;

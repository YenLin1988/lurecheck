import type { InferenceMode, InferenceSource } from "firebase/ai";

export type RiskLevel = "safe" | "suspicious" | "high";

export type PiiCategory =
  | "PERSON"
  | "PHONE"
  | "EMAIL"
  | "ID_NUMBER"
  | "ACCOUNT"
  | "OTP_CODE"
  | "ADDRESS"
  | "DOB"
  | "ORG";

export type DetectionEngine =
  | "gemini_nano_on_device"
  | "local_pattern_guard"
  | "user_manual";

export interface ScamSignal {
  code: string;
  label: string;
  evidence: string;
}

export interface LocalTriageResult {
  risk: RiskLevel;
  confidence: number; // 0.0 - 1.0
  matchedSignals: ScamSignal[];
  localSummary: string;
  shouldEscalateToCloud: boolean;
  escalationReason: string;
  thresholdUsed: number;
  engineUsed: "gemini_nano_on_device" | "local_heuristic_fallback";
  inferenceSource: InferenceSource | "local_deterministic";
  durationMs: number;
}

export interface VaultEntry {
  token: string;
  original: string;
  category: PiiCategory;
  detectedBy: DetectionEngine;
  occurrences: number;
}

export interface RedactionResult {
  originalText: string;
  redactedText: string;
  vault: VaultEntry[];
  engineUsed: "gemini_nano_plus_guard" | "local_pattern_guard_fallback";
  leakedCount: number;
  verifiedZeroLeak: boolean;
  nanoExtractedCount: number;
  guardExtractedCount: number;
  durationMs: number;
  rawNanoNotes?: string;
}

export interface SuspicionDetail {
  title: string;
  severity: "info" | "caution" | "high_risk";
  explanation: string;
}

export interface RecommendedStep {
  step: string;
  category: "do_not_click" | "verify_independently" | "report" | "protect_account";
  urgency: "immediate" | "today" | "optional";
}

export interface CloudDeepAnalysis {
  scamArchetype: string;
  verdict: "likely_scam" | "suspicious_verify" | "likely_safe";
  tacticExplanation: string;
  whySuspicious: SuspicionDetail[];
  recommendedNextSteps: RecommendedStep[];
  verificationChecklist: string[];
  modelUsed: string;
  inferenceSource: InferenceSource;
  durationMs: number;
}

export type NanoAvailability =
  | "checking"
  | "available"
  | "downloadable"
  | "downloading"
  | "unavailable";

export type DegradationPolicy =
  | "local_guard_with_cloud_consent"
  | "strict_local_only";

export interface TelemetryEvent {
  id: string;
  timestamp: string;
  stage:
    | "local_triage"
    | "on_device_redaction"
    | "cloud_deep_analysis"
    | "local_rehydration";
  mode: InferenceMode | "local_deterministic";
  inferenceSource: InferenceSource | "local_deterministic" | "error";
  model: string;
  durationMs: number;
  bytesSentToCloud: number;
  rawPiiInCloudPayload: number;
  status: "success" | "fallback" | "blocked" | "resolved_locally" | "error";
  detail: string;
}

export interface RuntimeFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  appCheckDebugToken?: string;
  recaptchaEnterpriseSiteKey?: string;
  recaptchaV3SiteKey?: string;
}

export interface RemoteConfigSnapshot {
  source: "remote" | "default" | "static";
  cloudModelName: string;
  cloudEscalationConfidenceThreshold: number;
  maxInputChars: number;
  useLimitedUseAppCheck: boolean;
  promptVersion: string;
}

export interface SampleMessage {
  id: string;
  label: string;
  channel: string;
  expectedOutcome: "high_risk_escalate" | "suspicious_local_only" | "safe_local_only";
  description: string;
  text: string;
}

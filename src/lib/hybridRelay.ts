import { InferenceMode, InferenceSource } from "firebase/ai";
import {
  createCloudScamAnalysisModel,
  createOnDeviceRedactionModel,
  createOnDeviceTriageModel,
  type FirebaseRuntime,
} from "./firebaseClient";
import {
  applyVaultRedaction,
  parseNanoEntityResponse,
  rehydrateText,
  runDeterministicScamTriage,
  type DetectedEntity,
} from "./redactionEngine";
import type {
  CloudDeepAnalysis,
  LocalTriageResult,
  NanoAvailability,
  RedactionResult,
  RiskLevel,
  ScamSignal,
  TelemetryEvent,
} from "../types";

function nowIso(): string {
  return new Date().toISOString();
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function evaluateEscalationDecision(
  risk: RiskLevel,
  confidence: number,
  threshold: number
): { shouldEscalateToCloud: boolean; escalationReason: string } {
  if (risk === "high") {
    return {
      shouldEscalateToCloud: true,
      escalationReason: `Local triage flagged HIGH RISK (confidence ${Math.round(
        confidence * 100
      )}%). Escalating sanitized message to Cloud Gemini for tactic breakdown and action plan.`,
    };
  }
  if (confidence < threshold) {
    return {
      shouldEscalateToCloud: true,
      escalationReason: `Local confidence (${Math.round(
        confidence * 100
      )}%) is below Remote Config threshold (${Math.round(
        threshold * 100
      )}%). Escalating sanitized message to Cloud Gemini for deeper verification.`,
    };
  }
  if (risk === "suspicious") {
    return {
      shouldEscalateToCloud: false,
      escalationReason: `Local triage flagged SUSPICIOUS with sufficient confidence (${Math.round(
        confidence * 100
      )}% ≥ ${Math.round(
        threshold * 100
      )}% threshold). Resolved 100% on-device with 0 bytes sent to cloud.`,
    };
  }
  return {
    shouldEscalateToCloud: false,
    escalationReason: `Local triage confirmed SAFE with high confidence (${Math.round(
      confidence * 100
    )}% ≥ ${Math.round(
      threshold * 100
    )}% threshold). Resolved 100% on-device with 0 bytes sent to cloud.`,
  };
}

function parseNanoTriageJson(rawText: string): {
  risk: RiskLevel;
  confidence: number;
  matchedSignals: ScamSignal[];
  localSummary: string;
} | null {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;

  try {
    const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
    const rawRisk = String(parsed.risk ?? "").toLowerCase();
    const risk: RiskLevel =
      rawRisk === "high" || rawRisk === "suspicious" || rawRisk === "safe"
        ? rawRisk
        : "suspicious";

    const rawConfidence = Number(parsed.confidence);
    const confidence =
      Number.isFinite(rawConfidence) && rawConfidence >= 0 && rawConfidence <= 1
        ? Number(rawConfidence.toFixed(2))
        : 0.65;

    const rawSignals = Array.isArray(parsed.matchedSignals) ? parsed.matchedSignals : [];
    const matchedSignals: ScamSignal[] = rawSignals
      .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === "object"))
      .map((s) => ({
        code: String(s.code ?? "signal"),
        label: String(s.label ?? "Suspicious Pattern"),
        evidence: String(s.evidence ?? "").slice(0, 120),
      }));

    const localSummary =
      typeof parsed.localSummary === "string" && parsed.localSummary.trim().length > 0
        ? parsed.localSummary.trim()
        : `On-device triage classified message as ${risk}.`;

    return { risk, confidence, matchedSignals, localSummary };
  } catch {
    return null;
  }
}

export interface Stage1TriageOutput {
  triage: LocalTriageResult;
  telemetry: TelemetryEvent;
}

/**
 * Stage 1A: On-Device Instant Scam Triage.
 * Calls Chrome Gemini Nano strictly via InferenceMode.ONLY_ON_DEVICE.
 * Falls back cleanly to deterministic local signal detection if Nano is unavailable.
 */
export async function runStage1LocalTriage(
  rawText: string,
  runtime: FirebaseRuntime,
  nanoStatus: NanoAvailability
): Promise<Stage1TriageOutput> {
  const started = performance.now();
  const threshold = runtime.remoteConfigSnapshot.cloudEscalationConfidenceThreshold;
  let usedNano = false;
  let actualSource: LocalTriageResult["inferenceSource"] = "local_deterministic";
  let parsed: {
    risk: RiskLevel;
    confidence: number;
    matchedSignals: ScamSignal[];
    localSummary: string;
  } | null = null;

  if (nanoStatus === "available") {
    try {
      const triageModel = createOnDeviceTriageModel(runtime.ai);
      const prompt = `Screen this incoming message locally for scam indicators and return JSON only:\n\n${rawText}`;
      const result = await triageModel.generateContent(prompt);
      const candidate = parseNanoTriageJson(result.response.text());
      if (candidate) {
        parsed = candidate;
        usedNano = true;
        actualSource = result.response.inferenceSource ?? InferenceSource.ON_DEVICE;
      }
    } catch {
      // Fallback transparently to local deterministic screener
    }
  }

  if (!parsed) {
    parsed = runDeterministicScamTriage(rawText);
  }

  const durationMs = Math.max(1, Math.round(performance.now() - started));
  const decision = evaluateEscalationDecision(parsed.risk, parsed.confidence, threshold);

  const triage: LocalTriageResult = {
    risk: parsed.risk,
    confidence: parsed.confidence,
    matchedSignals: parsed.matchedSignals,
    localSummary: parsed.localSummary,
    shouldEscalateToCloud: decision.shouldEscalateToCloud,
    escalationReason: decision.escalationReason,
    thresholdUsed: threshold,
    engineUsed: usedNano ? "gemini_nano_on_device" : "local_heuristic_fallback",
    inferenceSource: actualSource,
    durationMs,
  };

  const telemetry: TelemetryEvent = {
    id: makeId("triage"),
    timestamp: nowIso(),
    stage: "local_triage",
    mode: usedNano ? InferenceMode.ONLY_ON_DEVICE : "local_deterministic",
    inferenceSource: actualSource,
    model: usedNano ? "gemini-nano (Chrome Built-in AI)" : "local-scam-signal-guard-v1",
    durationMs,
    bytesSentToCloud: 0,
    rawPiiInCloudPayload: 0,
    status: decision.shouldEscalateToCloud
      ? usedNano
        ? "success"
        : "fallback"
      : "resolved_locally",
    detail: `Risk=${triage.risk.toUpperCase()} · Confidence=${Math.round(
      triage.confidence * 100
    )}% (threshold ${Math.round(threshold * 100)}%) · ${triage.matchedSignals.length} signal(s). ${
      decision.shouldEscalateToCloud ? "Escalation queued." : "Resolved 100% locally."
    }`,
  };

  return { triage, telemetry };
}

export interface Stage1RedactionOutput {
  redaction: RedactionResult;
  telemetry: TelemetryEvent;
}

/**
 * Stage 1B: On-Device PII Redaction before Cloud Escalation.
 * Uses Chrome Gemini Nano (ONLY_ON_DEVICE) + Local Deterministic Pattern Guard.
 */
export async function runStage1bLocalRedaction(
  rawText: string,
  manualTerms: string[],
  runtime: FirebaseRuntime,
  nanoStatus: NanoAvailability
): Promise<Stage1RedactionOutput> {
  const started = performance.now();
  let nanoEntities: DetectedEntity[] = [];
  let usedNano = false;
  let actualSource: TelemetryEvent["inferenceSource"] = "local_deterministic";
  let nanoNote = "";

  if (nanoStatus === "available") {
    try {
      const nanoModel = createOnDeviceRedactionModel(runtime.ai);
      const prompt = `Extract all personally identifiable items (names, phones, emails, account/package IDs, OTP verification codes, addresses) verbatim from this message so they can be redacted locally:\n\n${rawText}`;
      const result = await nanoModel.generateContent(prompt);
      nanoEntities = parseNanoEntityResponse(result.response.text());
      usedNano = true;
      actualSource = result.response.inferenceSource ?? InferenceSource.ON_DEVICE;
      nanoNote = `Gemini Nano extracted ${nanoEntities.length} PII candidate(s) (inferenceSource=${actualSource}).`;
    } catch (err) {
      nanoNote = `Gemini Nano PII redaction fell back to Local Pattern Guard (${
        err instanceof Error ? err.message : String(err)
      }).`;
    }
  } else {
    nanoNote = `Gemini Nano status is "${nanoStatus}"; Local Deterministic Pattern Guard redacted PII locally.`;
  }

  const durationMs = Math.max(1, Math.round(performance.now() - started));
  const redaction = applyVaultRedaction(
    rawText,
    nanoEntities,
    manualTerms,
    usedNano ? "gemini_nano_plus_guard" : "local_pattern_guard_fallback",
    durationMs,
    nanoNote
  );

  const telemetry: TelemetryEvent = {
    id: makeId("redact"),
    timestamp: nowIso(),
    stage: "on_device_redaction",
    mode: usedNano ? InferenceMode.ONLY_ON_DEVICE : "local_deterministic",
    inferenceSource: usedNano ? actualSource : "local_deterministic",
    model: usedNano ? "gemini-nano (Chrome Built-in AI)" : "local-pattern-guard-v1",
    durationMs,
    bytesSentToCloud: 0,
    rawPiiInCloudPayload: 0,
    status: usedNano ? "success" : "fallback",
    detail: `Vaulted ${redaction.vault.length} PII item(s) locally (${redaction.nanoExtractedCount} Gemini Nano + ${redaction.guardExtractedCount} Pattern Guard). Verified 0 raw PII in outbound payload.`,
  };

  return { redaction, telemetry };
}

export interface Stage2CloudOutput {
  cloudAnalysis: CloudDeepAnalysis;
  telemetry: TelemetryEvent;
}

/**
 * Stage 2: Cloud Gemini Deep Scam Analysis (InferenceMode.ONLY_IN_CLOUD via Firebase AI Logic + App Check).
 * Strictly transmits ONLY redaction.redactedText after verifying zero raw PII remains.
 */
export async function runStage2CloudDeepAnalysis(
  redaction: RedactionResult,
  triage: LocalTriageResult,
  runtime: FirebaseRuntime
): Promise<Stage2CloudOutput> {
  if (!redaction.verifiedZeroLeak || redaction.leakedCount > 0) {
    throw new Error(
      "Zero-leak pre-flight check failed: raw PII detected in outbound payload. Cloud call aborted."
    );
  }
  if (!runtime.isCloudConfigured) {
    throw new Error(
      "Firebase cloud project is not connected yet. Click 'Firebase Setup' in the top bar to attach a Firebase Web App config and App Check debug token."
    );
  }

  const started = performance.now();
  const cloudModel = createCloudScamAnalysisModel(runtime.ai, runtime.remoteConfigSnapshot);
  const localSignalsSummary =
    triage.matchedSignals.map((s) => `${s.label} (${s.code})`).join(", ") || "None";

  const prompt = `Local on-device triage context: risk=${triage.risk}, confidence=${triage.confidence}, signals=[${localSignalsSummary}].

Analyze this privacy-redacted suspicious message. Keep all placeholders like [PERSON_1], [PHONE_1], [ACCOUNT_1], [OTP_CODE_1], [ADDRESS_1] intact verbatim:

${redaction.redactedText}`;

  const payloadBytes = byteLength(prompt);
  const result = await cloudModel.generateContent(prompt);
  const rawJson = result.response.text();
  const durationMs = Math.max(1, Math.round(performance.now() - started));
  const inferenceSource = result.response.inferenceSource ?? InferenceSource.IN_CLOUD;

  const cleaned = rawJson
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<CloudDeepAnalysis>;

  const cloudAnalysis: CloudDeepAnalysis = {
    scamArchetype: parsed.scamArchetype?.trim() || "Suspicious Social Engineering Message",
    verdict:
      parsed.verdict === "likely_scam" ||
      parsed.verdict === "suspicious_verify" ||
      parsed.verdict === "likely_safe"
        ? parsed.verdict
        : "suspicious_verify",
    tacticExplanation:
      parsed.tacticExplanation?.trim() || "Deep analysis completed over redacted payload.",
    whySuspicious: Array.isArray(parsed.whySuspicious) ? parsed.whySuspicious : [],
    recommendedNextSteps: Array.isArray(parsed.recommendedNextSteps)
      ? parsed.recommendedNextSteps
      : [],
    verificationChecklist: Array.isArray(parsed.verificationChecklist)
      ? parsed.verificationChecklist
      : [],
    modelUsed: runtime.remoteConfigSnapshot.cloudModelName,
    inferenceSource,
    durationMs,
  };

  const telemetry: TelemetryEvent = {
    id: makeId("cloud"),
    timestamp: nowIso(),
    stage: "cloud_deep_analysis",
    mode: InferenceMode.ONLY_IN_CLOUD,
    inferenceSource,
    model: runtime.remoteConfigSnapshot.cloudModelName,
    durationMs,
    bytesSentToCloud: payloadBytes,
    rawPiiInCloudPayload: 0,
    status: "success",
    detail: `Cloud Gemini analyzed ${payloadBytes} sanitized bytes with 0 raw PII transmitted (App Check: ${runtime.appCheckMode}, Remote Config: ${runtime.remoteConfigSnapshot.source}).`,
  };

  return { cloudAnalysis, telemetry };
}

export interface Stage3RehydrationOutput {
  restoredAnalysis: CloudDeepAnalysis;
  telemetry: TelemetryEvent;
}

/**
 * Stage 3: Local-Only Re-Hydration inside browser RAM.
 */
export function runStage3LocalRehydration(
  cloudAnalysis: CloudDeepAnalysis,
  redaction: RedactionResult
): Stage3RehydrationOutput {
  const started = performance.now();
  const restore = (text: string) => rehydrateText(text, redaction.vault);

  const restoredAnalysis: CloudDeepAnalysis = {
    ...cloudAnalysis,
    scamArchetype: restore(cloudAnalysis.scamArchetype),
    tacticExplanation: restore(cloudAnalysis.tacticExplanation),
    whySuspicious: cloudAnalysis.whySuspicious.map((item) => ({
      ...item,
      title: restore(item.title),
      explanation: restore(item.explanation),
    })),
    recommendedNextSteps: cloudAnalysis.recommendedNextSteps.map((item) => ({
      ...item,
      step: restore(item.step),
    })),
    verificationChecklist: cloudAnalysis.verificationChecklist.map((q) => restore(q)),
  };

  const durationMs = Math.max(1, Math.round(performance.now() - started));

  const telemetry: TelemetryEvent = {
    id: makeId("rehydrate"),
    timestamp: nowIso(),
    stage: "local_rehydration",
    mode: "local_deterministic",
    inferenceSource: "local_deterministic",
    model: "in-memory-vault-rehydrator",
    durationMs,
    bytesSentToCloud: 0,
    rawPiiInCloudPayload: 0,
    status: "success",
    detail: `Restored ${redaction.vault.length} vaulted PII token(s) privately in browser RAM.`,
  };

  return { restoredAnalysis, telemetry };
}

/**
 * Explicit user-triggered download / warm-up of Chrome's built-in Gemini Nano via Firebase AI Logic.
 */
export async function triggerOnDeviceModelDownload(
  runtime: FirebaseRuntime,
  onProgress: (ratio: number) => void
): Promise<void> {
  const triageModel = createOnDeviceTriageModel(runtime.ai);
  await triageModel.initializeDeviceModel((progressValue) => {
    onProgress(progressValue);
  });
}

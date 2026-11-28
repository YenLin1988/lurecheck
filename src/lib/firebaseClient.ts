import { initializeApp, deleteApp, type FirebaseApp } from "firebase/app";
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  ReCaptchaV3Provider,
  type AppCheck,
} from "firebase/app-check";
import {
  getRemoteConfig,
  fetchAndActivate,
  getValue,
  type RemoteConfig,
} from "firebase/remote-config";
import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  InferenceMode,
  Schema,
  type AI,
  type GenerativeModel,
} from "firebase/ai";
import type {
  NanoAvailability,
  RemoteConfigSnapshot,
  RuntimeFirebaseConfig,
} from "../types";

const SESSION_CONFIG_KEY = "scam_shield_runtime_firebase_config_v1";

export const DEFAULT_REMOTE_CONFIG: RemoteConfigSnapshot = {
  source: "default",
  cloudModelName: "gemini-3.5-flash-lite",
  cloudEscalationConfidenceThreshold: 0.78,
  maxInputChars: 6000,
  useLimitedUseAppCheck: false,
  promptVersion: "scam-shield-v1.0-en",
};

declare global {
  interface Window {
    FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean | string;
    LanguageModel?: {
      availability?: (options?: Record<string, unknown>) => Promise<string>;
    };
  }
}

export interface FirebaseRuntime {
  app: FirebaseApp;
  ai: AI;
  appCheck: AppCheck | null;
  remoteConfig: RemoteConfig | null;
  remoteConfigSnapshot: RemoteConfigSnapshot;
  isCloudConfigured: boolean;
  appCheckMode: "debug_token" | "recaptcha_enterprise" | "recaptcha_v3" | "unconfigured";
  projectId: string;
}

let activeApp: FirebaseApp | null = null;
let activeRuntime: FirebaseRuntime | null = null;

function isPlaceholder(value: string | undefined): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  return (
    trimmed.length === 0 ||
    trimmed.startsWith("your-") ||
    trimmed === "000000000000" ||
    trimmed.includes("0000000000000000000000")
  );
}

export function loadEnvFirebaseConfig(): RuntimeFirebaseConfig | null {
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY as string | undefined;
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined;
  const appId = import.meta.env.VITE_FIREBASE_APP_ID as string | undefined;

  if (isPlaceholder(apiKey) || isPlaceholder(projectId) || isPlaceholder(appId)) {
    return null;
  }

  return {
    apiKey: apiKey!.trim(),
    authDomain:
      (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined)?.trim() ||
      `${projectId!.trim()}.firebaseapp.com`,
    projectId: projectId!.trim(),
    storageBucket:
      (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined)?.trim() ||
      `${projectId!.trim()}.firebasestorage.app`,
    messagingSenderId:
      (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined)?.trim() || "",
    appId: appId!.trim(),
    appCheckDebugToken: (
      import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN as string | undefined
    )?.trim(),
    recaptchaEnterpriseSiteKey: (
      import.meta.env.VITE_FIREBASE_RECAPTCHA_ENTERPRISE_SITE_KEY as string | undefined
    )?.trim(),
    recaptchaV3SiteKey: (
      import.meta.env.VITE_FIREBASE_RECAPTCHA_V3_SITE_KEY as string | undefined
    )?.trim(),
  };
}

export function loadSessionFirebaseConfig(): RuntimeFirebaseConfig | null {
  try {
    const raw = sessionStorage.getItem(SESSION_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RuntimeFirebaseConfig>;
    if (!parsed.apiKey || !parsed.projectId || !parsed.appId) return null;
    return {
      apiKey: parsed.apiKey.trim(),
      authDomain: parsed.authDomain?.trim() || `${parsed.projectId.trim()}.firebaseapp.com`,
      projectId: parsed.projectId.trim(),
      storageBucket:
        parsed.storageBucket?.trim() || `${parsed.projectId.trim()}.firebasestorage.app`,
      messagingSenderId: parsed.messagingSenderId?.trim() || "",
      appId: parsed.appId.trim(),
      appCheckDebugToken: parsed.appCheckDebugToken?.trim(),
      recaptchaEnterpriseSiteKey: parsed.recaptchaEnterpriseSiteKey?.trim(),
      recaptchaV3SiteKey: parsed.recaptchaV3SiteKey?.trim(),
    };
  } catch {
    return null;
  }
}

export function saveSessionFirebaseConfig(config: RuntimeFirebaseConfig | null): void {
  if (!config) {
    sessionStorage.removeItem(SESSION_CONFIG_KEY);
    return;
  }
  sessionStorage.setItem(SESSION_CONFIG_KEY, JSON.stringify(config));
}

export function getEffectiveFirebaseConfig(): RuntimeFirebaseConfig | null {
  return loadSessionFirebaseConfig() ?? loadEnvFirebaseConfig();
}

export function isDemoFallbackForced(): boolean {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  return params.get("demo_fallback") === "1";
}

/**
 * Probes Chrome's built-in Prompt API (Gemini Nano) availability without triggering downloads.
 * Supports ?demo_fallback=1 for deterministic QA & demo video capture of the degradation screen.
 */
export async function checkChromeNanoAvailability(): Promise<{
  status: NanoAvailability;
  reason: string;
}> {
  if (typeof window === "undefined") {
    return { status: "unavailable", reason: "Non-browser environment." };
  }

  if (isDemoFallbackForced()) {
    return {
      status: "unavailable",
      reason:
        "Simulated unavailable state (?demo_fallback=1) for QA and graceful degradation verification.",
    };
  }

  const lm = (globalThis as unknown as { LanguageModel?: Window["LanguageModel"] }).LanguageModel;
  if (!lm || typeof lm.availability !== "function") {
    return {
      status: "unavailable",
      reason:
        "Chrome Prompt API (LanguageModel) not detected. Requires Chrome Desktop 139+ in a secure context (HTTPS or localhost) with Gemini Nano enabled.",
    };
  }

  try {
    const PROBE_TIMEOUT_MS = 3000;
    const state = await Promise.race([
      lm.availability({
        expectedInputs: [{ type: "text", languages: ["en"] }],
        expectedOutputs: [{ type: "text", languages: ["en"] }],
      }),
      new Promise<string>((_, reject) =>
        setTimeout(
          () =>
            reject(
              new Error(
                "Chrome Prompt API availability probe timed out after 3s (on-device model service inactive in this browser session)."
              )
            ),
          PROBE_TIMEOUT_MS
        )
      ),
    ]);

    if (state === "available" || state === "readily") {
      return {
        status: "available",
        reason: "Chrome built-in Gemini Nano is ready for instant on-device scam triage and PII redaction.",
      };
    }
    if (state === "downloadable" || state === "after-download") {
      return {
        status: "downloadable",
        reason:
          "Chrome supports Gemini Nano on this device. Click Initialize Gemini Nano to download on-device weights.",
      };
    }
    if (state === "downloading") {
      return {
        status: "downloading",
        reason: "Gemini Nano weights are currently downloading inside Chrome.",
      };
    }
    return {
      status: "unavailable",
      reason: `Chrome reported on-device model status: "${state}". Hardware, disk space, or Chrome flags may not meet Gemini Nano requirements.`,
    };
  } catch (err) {
    return {
      status: "unavailable",
      reason: `On-device model probe failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * Initializes Firebase App, App Check (debug token or reCAPTCHA), Remote Config, and Firebase AI Logic.
 * When cloud credentials are not yet bound, initializes a local-only FirebaseApp instance so
 * Firebase AI Logic ONLY_ON_DEVICE (Chrome Gemini Nano) can still run locally.
 */
export async function initFirebaseRuntime(forceReinit = false): Promise<FirebaseRuntime> {
  if (activeRuntime && !forceReinit) {
    return activeRuntime;
  }

  if (activeApp) {
    try {
      await deleteApp(activeApp);
    } catch {
      // ignore teardown errors
    }
    activeApp = null;
    activeRuntime = null;
  }

  const config = getEffectiveFirebaseConfig();
  const isCloudConfigured = config !== null;

  const appName = `scam-shield-${Date.now()}`;
  const app = initializeApp(
    config
      ? {
          apiKey: config.apiKey,
          authDomain: config.authDomain,
          projectId: config.projectId,
          storageBucket: config.storageBucket,
          messagingSenderId: config.messagingSenderId,
          appId: config.appId,
        }
      : {
          apiKey: "local-only-on-device-placeholder",
          authDomain: "local-only.firebaseapp.com",
          projectId: "local-only-scam-shield",
          appId: "1:000000000000:web:localonly000000000000",
        },
    appName
  );
  activeApp = app;

  let appCheck: AppCheck | null = null;
  let appCheckMode: FirebaseRuntime["appCheckMode"] = "unconfigured";

  if (config) {
    const debugToken = config.appCheckDebugToken;
    const hasDebugToken = Boolean(debugToken && debugToken.toLowerCase() !== "false");

    if (hasDebugToken && typeof self !== "undefined") {
      (self as unknown as Window).FIREBASE_APPCHECK_DEBUG_TOKEN =
        debugToken!.toLowerCase() === "true" ? true : debugToken;
      appCheckMode = "debug_token";
    }

    try {
      if (config.recaptchaEnterpriseSiteKey) {
        appCheck = initializeAppCheck(app, {
          provider: new ReCaptchaEnterpriseProvider(config.recaptchaEnterpriseSiteKey),
          isTokenAutoRefreshEnabled: true,
        });
        if (!hasDebugToken) appCheckMode = "recaptcha_enterprise";
      } else if (config.recaptchaV3SiteKey) {
        appCheck = initializeAppCheck(app, {
          provider: new ReCaptchaV3Provider(config.recaptchaV3SiteKey),
          isTokenAutoRefreshEnabled: true,
        });
        if (!hasDebugToken) appCheckMode = "recaptcha_v3";
      } else if (hasDebugToken) {
        appCheck = initializeAppCheck(app, {
          provider: new ReCaptchaV3Provider("debug-token-mode-placeholder-site-key"),
          isTokenAutoRefreshEnabled: true,
        });
      }
    } catch (err) {
      console.warn("[Scam Shield] App Check initialization warning:", err);
    }
  }

  let remoteConfig: RemoteConfig | null = null;
  let remoteConfigSnapshot: RemoteConfigSnapshot = { ...DEFAULT_REMOTE_CONFIG };

  if (config) {
    try {
      remoteConfig = getRemoteConfig(app);
      remoteConfig.settings.minimumFetchIntervalMillis = import.meta.env.DEV ? 0 : 600_000;
      remoteConfig.defaultConfig = {
        cloud_model_name: DEFAULT_REMOTE_CONFIG.cloudModelName,
        cloud_escalation_confidence_threshold:
          DEFAULT_REMOTE_CONFIG.cloudEscalationConfidenceThreshold,
        max_input_chars: DEFAULT_REMOTE_CONFIG.maxInputChars,
        use_limited_use_app_check: DEFAULT_REMOTE_CONFIG.useLimitedUseAppCheck,
        prompt_version: DEFAULT_REMOTE_CONFIG.promptVersion,
      };

      const activated = await fetchAndActivate(remoteConfig).catch(() => false);
      const modelVal = getValue(remoteConfig, "cloud_model_name");
      const thresholdVal = getValue(remoteConfig, "cloud_escalation_confidence_threshold");
      const maxCharsVal = getValue(remoteConfig, "max_input_chars");
      const limitedUseVal = getValue(remoteConfig, "use_limited_use_app_check");
      const promptVersionVal = getValue(remoteConfig, "prompt_version");

      const parsedThreshold = thresholdVal.asNumber();

      remoteConfigSnapshot = {
        source:
          activated || modelVal.getSource() === "remote"
            ? "remote"
            : modelVal.getSource() === "default"
            ? "default"
            : "static",
        cloudModelName: modelVal.asString() || DEFAULT_REMOTE_CONFIG.cloudModelName,
        cloudEscalationConfidenceThreshold:
          parsedThreshold >= 0.3 && parsedThreshold <= 0.99
            ? parsedThreshold
            : DEFAULT_REMOTE_CONFIG.cloudEscalationConfidenceThreshold,
        maxInputChars: Math.max(
          1000,
          Math.min(20000, maxCharsVal.asNumber() || DEFAULT_REMOTE_CONFIG.maxInputChars)
        ),
        useLimitedUseAppCheck: limitedUseVal.asBoolean(),
        promptVersion: promptVersionVal.asString() || DEFAULT_REMOTE_CONFIG.promptVersion,
      };
    } catch (err) {
      console.warn("[Scam Shield] Remote Config fallback to offline defaults:", err);
    }
  }

  const ai = getAI(app, {
    backend: new GoogleAIBackend(),
    useLimitedUseAppCheckTokens: remoteConfigSnapshot.useLimitedUseAppCheck,
  });

  activeRuntime = {
    app,
    ai,
    appCheck,
    remoteConfig,
    remoteConfigSnapshot,
    isCloudConfigured,
    appCheckMode,
    projectId: config?.projectId ?? "local-only",
  };

  return activeRuntime;
}

/**
 * Stage 1A Model: On-Device Gemini Nano Instant Scam Triage via Firebase AI Logic.
 * Uses InferenceMode.ONLY_ON_DEVICE so raw user messages are screened locally at $0 cloud cost.
 */
export function createOnDeviceTriageModel(ai: AI): GenerativeModel {
  const triageSchema = {
    type: "object",
    properties: {
      risk: { type: "string", enum: ["safe", "suspicious", "high"] },
      confidence: { type: "number" },
      matchedSignals: {
        type: "array",
        items: {
          type: "object",
          properties: {
            code: { type: "string" },
            label: { type: "string" },
            evidence: { type: "string" },
          },
          required: ["code", "label", "evidence"],
        },
      },
      localSummary: { type: "string" },
    },
    required: ["risk", "confidence", "matchedSignals", "localSummary"],
  };

  return getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: {
      createOptions: {
        expectedInputs: [{ type: "text", languages: ["en"] }],
        expectedOutputs: [{ type: "text", languages: ["en"] }],
        initialPrompts: [
          {
            role: "system",
            content: [
              {
                type: "text",
                value:
                  "You are an on-device anti-scam triage model running locally in Chrome. Classify the message risk as 'safe', 'suspicious', or 'high', provide a confidence score between 0.0 and 1.0, list matched scam signals (urgency_pressure, authority_impersonation, otp_or_credential_request, suspicious_link, payment_or_transfer_demand, unrealistic_return), and give a 1-sentence localSummary. Return strict JSON only.",
              },
            ],
          },
        ],
      },
      promptOptions: {
        responseConstraint: triageSchema,
      },
    },
  });
}

/**
 * Stage 1B Model: On-Device Gemini Nano PII Redaction via Firebase AI Logic.
 * Strictly ONLY_ON_DEVICE so raw PII is stripped before any escalated message touches the cloud.
 */
export function createOnDeviceRedactionModel(ai: AI): GenerativeModel {
  const redactionSchema = {
    type: "object",
    properties: {
      entities: {
        type: "array",
        items: {
          type: "object",
          properties: {
            value: { type: "string" },
            category: {
              type: "string",
              enum: [
                "PERSON",
                "PHONE",
                "EMAIL",
                "ID_NUMBER",
                "ACCOUNT",
                "OTP_CODE",
                "ADDRESS",
                "DOB",
                "ORG",
              ],
            },
          },
          required: ["value", "category"],
        },
      },
    },
    required: ["entities"],
  };

  return getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: {
      createOptions: {
        expectedInputs: [{ type: "text", languages: ["en"] }],
        expectedOutputs: [{ type: "text", languages: ["en"] }],
        initialPrompts: [
          {
            role: "system",
            content: [
              {
                type: "text",
                value:
                  "You are a strict local PII extractor. Extract personally identifiable spans verbatim (person names, phone numbers, email addresses, account/card/package numbers, 6-digit OTP verification codes, street addresses). Do NOT redact URLs or scam phrasing so the cloud analyst can inspect the scam tactic. Return JSON only.",
              },
            ],
          },
        ],
      },
      promptOptions: {
        responseConstraint: redactionSchema,
      },
    },
  });
}

/**
 * Stage 2 Model: Cloud Gemini Deep Scam Analyst via Firebase AI Logic (GoogleAIBackend + App Check).
 * Receives ONLY sanitized [TOKEN_N] text for high-risk or low-confidence escalations.
 */
export function createCloudScamAnalysisModel(
  ai: AI,
  remoteConfig: RemoteConfigSnapshot
): GenerativeModel {
  const deepAnalysisSchema = Schema.object({
    properties: {
      scamArchetype: Schema.string({
        description: "Name of the scam pattern (e.g., Fake Parcel Redelivery Smishing, Bank OTP Takeover).",
      }),
      verdict: Schema.enumString({
        enum: ["likely_scam", "suspicious_verify", "likely_safe"],
      }),
      tacticExplanation: Schema.string({
        description: "Clear plain-English breakdown of how this scam tactic operates, preserving exact [TOKEN_N] placeholders.",
      }),
      whySuspicious: Schema.array({
        items: Schema.object({
          properties: {
            title: Schema.string(),
            severity: Schema.enumString({ enum: ["info", "caution", "high_risk"] }),
            explanation: Schema.string(),
          },
          optionalProperties: [],
        }),
      }),
      recommendedNextSteps: Schema.array({
        items: Schema.object({
          properties: {
            step: Schema.string(),
            category: Schema.enumString({
              enum: ["do_not_click", "verify_independently", "report", "protect_account"],
            }),
            urgency: Schema.enumString({ enum: ["immediate", "today", "optional"] }),
          },
          optionalProperties: [],
        }),
      }),
      verificationChecklist: Schema.array({
        items: Schema.string(),
      }),
    },
    optionalProperties: [],
  });

  return getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_IN_CLOUD,
    inCloudParams: {
      model: remoteConfig.cloudModelName,
      systemInstruction:
        "You are Scam Shield's Cloud Deep Scam Analyst. You ONLY receive privacy-redacted suspicious messages containing placeholders like [PERSON_1], [PHONE_1], [ACCOUNT_1], [OTP_CODE_1], [ADDRESS_1]. NEVER invent personal information. Preserve placeholders verbatim whenever referencing redacted items so the browser can restore them locally. Explain the scam tactic in plain English, list concrete reasons why it is suspicious, and give actionable safe next steps (do not click links, verify via official channels, report to FTC/carrier/bank). Do not provide legal advice.",
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 1200,
        responseMimeType: "application/json",
        responseSchema: deepAnalysisSchema,
      },
    },
  });
}

/**
 * Adaptive Hybrid Model demonstrating Firebase AI Logic's InferenceMode.PREFER_ON_DEVICE
 * (on-device first with automatic cloud fallback) for quick follow-up classification on sanitized text.
 */
export function createAdaptiveHybridModel(
  ai: AI,
  remoteConfig: RemoteConfigSnapshot
): GenerativeModel {
  return getGenerativeModel(ai, {
    mode: InferenceMode.PREFER_ON_DEVICE,
    inCloudParams: {
      model: remoteConfig.cloudModelName,
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 200,
      },
    },
    onDeviceParams: {
      createOptions: {
        expectedInputs: [{ type: "text", languages: ["en"] }],
        expectedOutputs: [{ type: "text", languages: ["en"] }],
      },
    },
  });
}

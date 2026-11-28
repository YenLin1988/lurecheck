import type {
  DetectionEngine,
  PiiCategory,
  RedactionResult,
  RiskLevel,
  ScamSignal,
  VaultEntry,
} from "../types";

export interface DetectedEntity {
  original: string;
  category: PiiCategory;
  detectedBy: DetectionEngine;
}

interface PatternRule {
  category: PiiCategory;
  regex: RegExp;
  groupIndex?: number;
}

const VALID_CATEGORIES = new Set<PiiCategory>([
  "PERSON",
  "PHONE",
  "EMAIL",
  "ID_NUMBER",
  "ACCOUNT",
  "OTP_CODE",
  "ADDRESS",
  "DOB",
  "ORG",
]);

/**
 * Linear-time deterministic PII patterns (ReDoS-safe) used both as:
 * 1. A post-Nano verification safety net so numeric/structured PII and OTP codes never slip through;
 * 2. A transparent privacy-safe fallback when Chrome Gemini Nano is unavailable.
 */
const DETERMINISTIC_RULES: PatternRule[] = [
  // Email addresses
  {
    category: "EMAIL",
    regex: /\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,128}\.[A-Za-z]{2,12}\b/g,
  },
  // Credit / debit card-like 16-digit sequences
  {
    category: "ACCOUNT",
    regex: /\b(?:\d{4}[-\s]?){3}\d{4}\b/g,
  },
  // SSN / Tax ID patterns
  {
    category: "ID_NUMBER",
    regex: /\b(?:\d{3}|\*{3})-(?:\d{2}|\*{2})-\d{4}\b/g,
  },
  // OTP / Verification codes (labeled 4-8 digit codes)
  {
    category: "OTP_CODE",
    regex: /(?:OTP|verification code|security code|passcode|pin)\s*[:#-]?\s*(\d{4,8})\b/gi,
    groupIndex: 1,
  },
  // Labeled IDs / Accounts / Packages / Case references
  {
    category: "ACCOUNT",
    regex: /\b(?:MRN|EMP|DSP|ACCT|ACC|POLICY|CASE|NS|MP)-[A-Z0-9-]{4,24}\b/g,
  },
  {
    category: "ACCOUNT",
    regex: /(?:Account(?:\s+Number)?|Bank\s+Routing|Routing)\s*[:#]\s*([A-Z0-9-]{6,24})/gi,
    groupIndex: 1,
  },
  // US / International phone numbers
  {
    category: "PHONE",
    regex: /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\b\d{3})[\s.-]\d{3}[\s.-]\d{4}\b/g,
  },
  // Dates of Birth (explicitly labeled)
  {
    category: "DOB",
    regex: /(?:Date of Birth|DOB|Born)\s*[:#]?\s*(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2})/gi,
    groupIndex: 1,
  },
  // Street addresses (labeled or inline US-style street + city/state/zip)
  {
    category: "ADDRESS",
    regex: /(?:Billing Address|Mailing Address|Address|Premises)\s*:\s*([^\n\r]{8,120})/gi,
    groupIndex: 1,
  },
  {
    category: "ADDRESS",
    regex: /\b\d{1,5}\s+[A-Z][A-Za-z0-9.\s]{2,40}(?:Way|St|Street|Ave|Avenue|Rd|Road|Blvd|Drive|Dr|Ln|Lane|Terrace|Ct|Court)(?:,\s*(?:Apt|Suite|Unit)\s*[A-Za-z0-9-]+)?(?:,\s*[A-Za-z\s]{2,25},\s*[A-Z]{2}\s+\d{5})?/g,
  },
  // Person names (labeled, greeting, or intro patterns like "for Jordan Avery:" / "Hi Taylor Brooks,")
  {
    category: "PERSON",
    regex: /(?:Patient Name|Tenant|Candidate|Cardholder|Member Name|Name|Prepared for)\s*:\s*([A-Z][a-z]+(?:[\s'-][A-Z][a-z]+){1,3})/g,
    groupIndex: 1,
  },
  {
    category: "PERSON",
    regex: /\b(?:Hi|Hello|Dear|for)\s+([A-Z][a-z]+(?:[\s-][A-Z][a-z]+){1,2})(?=[,\.\s—:-])/g,
    groupIndex: 1,
  },
  {
    category: "PERSON",
    regex: /—\s*([A-Z][a-z]+\s+[A-Z][a-z]+)\s+from\b/g,
    groupIndex: 1,
  },
  // Generic prefixed document / pass IDs
  {
    category: "ID_NUMBER",
    regex: /\b(?:ID|PASS|DOC)-[A-Z0-9-]{4,20}\b/g,
  },
];

export function normalizeCategory(raw: string): PiiCategory {
  const upper = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (VALID_CATEGORIES.has(upper as PiiCategory)) {
    return upper as PiiCategory;
  }
  if (upper.includes("OTP") || upper.includes("CODE") || upper.includes("PIN")) {
    return "OTP_CODE";
  }
  if (upper.includes("NAME") || upper.includes("PERSON") || upper.includes("RECIPIENT")) {
    return "PERSON";
  }
  if (upper.includes("PHONE") || upper.includes("TEL") || upper.includes("MOBILE")) {
    return "PHONE";
  }
  if (upper.includes("MAIL")) return "EMAIL";
  if (upper.includes("SSN") || upper.includes("ID") || upper.includes("MRN")) {
    return "ID_NUMBER";
  }
  if (
    upper.includes("ACCT") ||
    upper.includes("ACCOUNT") ||
    upper.includes("CARD") ||
    upper.includes("BANK") ||
    upper.includes("TRACKING") ||
    upper.includes("PACKAGE")
  ) {
    return "ACCOUNT";
  }
  if (upper.includes("ADDR") || upper.includes("LOCATION") || upper.includes("STREET")) {
    return "ADDRESS";
  }
  if (upper.includes("BIRTH") || upper.includes("DOB")) return "DOB";
  return "ORG";
}

export function scanDeterministicPii(text: string): DetectedEntity[] {
  const found: DetectedEntity[] = [];

  for (const rule of DETERMINISTIC_RULES) {
    const regex = new RegExp(rule.regex.source, rule.regex.flags);
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const value = (rule.groupIndex ? match[rule.groupIndex] : match[0])?.trim();
      if (value && value.length >= 3) {
        found.push({
          original: value,
          category: rule.category,
          detectedBy: "local_pattern_guard",
        });
      }
      if (match[0].length === 0) {
        regex.lastIndex += 1;
      }
    }
  }

  return found;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Builds an ephemeral in-memory redaction vault and deterministically replaces
 * all detected PII spans (longest match first) with typed tokens such as [PERSON_1], [OTP_CODE_1].
 * Verifies that 0 raw vault values remain in the sanitized cloud payload.
 */
export function applyVaultRedaction(
  originalText: string,
  nanoEntities: DetectedEntity[],
  manualTerms: string[],
  engineUsed: RedactionResult["engineUsed"],
  durationMs: number,
  rawNanoNotes?: string
): RedactionResult {
  const guardEntities = scanDeterministicPii(originalText);

  const manualEntities: DetectedEntity[] = manualTerms
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .map((original) => ({
      original,
      category: "ID_NUMBER" as PiiCategory,
      detectedBy: "user_manual" as DetectionEngine,
    }));

  const mergedMap = new Map<string, DetectedEntity>();
  const addCandidate = (entity: DetectedEntity) => {
    const clean = entity.original.trim();
    if (clean.length < 3) return;
    if (!originalText.includes(clean)) return;
    if (/^\[[A-Z_]+_\d+\]$/.test(clean)) return;
    // Never redact URLs themselves so Cloud Gemini can inspect suspicious link patterns!
    if (/^https?:\/\//i.test(clean)) return;
    if (!mergedMap.has(clean)) {
      mergedMap.set(clean, { ...entity, original: clean });
    }
  };

  for (const e of nanoEntities) addCandidate(e);
  for (const e of manualEntities) addCandidate(e);
  for (const e of guardEntities) addCandidate(e);

  const ordered = Array.from(mergedMap.values()).sort(
    (a, b) => b.original.length - a.original.length
  );

  const counters: Record<PiiCategory, number> = {
    PERSON: 0,
    PHONE: 0,
    EMAIL: 0,
    ID_NUMBER: 0,
    ACCOUNT: 0,
    OTP_CODE: 0,
    ADDRESS: 0,
    DOB: 0,
    ORG: 0,
  };

  let redactedText = originalText;
  const vault: VaultEntry[] = [];

  for (const entity of ordered) {
    const re = new RegExp(escapeRegExp(entity.original), "g");
    const matches = redactedText.match(re);
    if (!matches || matches.length === 0) continue;

    counters[entity.category] += 1;
    const token = `[${entity.category}_${counters[entity.category]}]`;
    redactedText = redactedText.replace(re, token);

    vault.push({
      token,
      original: entity.original,
      category: entity.category,
      detectedBy: entity.detectedBy,
      occurrences: matches.length,
    });
  }

  let leakedCount = 0;
  for (const entry of vault) {
    if (redactedText.includes(entry.original)) {
      leakedCount += 1;
    }
  }

  const nanoExtractedCount = vault.filter(
    (v) => v.detectedBy === "gemini_nano_on_device"
  ).length;
  const guardExtractedCount = vault.filter(
    (v) => v.detectedBy === "local_pattern_guard"
  ).length;

  return {
    originalText,
    redactedText,
    vault,
    engineUsed,
    leakedCount,
    verifiedZeroLeak: leakedCount === 0,
    nanoExtractedCount,
    guardExtractedCount,
    durationMs,
    rawNanoNotes,
  };
}

/**
 * Local-only Re-Hydration: restores [CATEGORY_N] tokens returned by Cloud Gemini
 * back into the user's original values strictly inside browser memory.
 */
export function rehydrateText(redactedOutput: string, vault: VaultEntry[]): string {
  let restored = redactedOutput;
  for (const entry of vault) {
    const re = new RegExp(escapeRegExp(entry.token), "g");
    restored = restored.replace(re, entry.original);
  }
  return restored;
}

/**
 * Splits text into safe React segments (plain text vs highlighted restored vault value),
 * rendering strictly via escaped React elements (no raw HTML injection).
 */
export function segmentRestoredText(
  redactedOutput: string,
  vault: VaultEntry[]
): Array<{ text: string; isRestored: boolean; token?: string }> {
  if (vault.length === 0) {
    return [{ text: redactedOutput, isRestored: false }];
  }
  const tokenMap = new Map(vault.map((v) => [v.token, v]));
  const pattern = new RegExp(
    `(${vault.map((v) => escapeRegExp(v.token)).join("|")})`,
    "g"
  );
  const parts = redactedOutput.split(pattern);
  return parts
    .filter((p) => p.length > 0)
    .map((part) => {
      const hit = tokenMap.get(part);
      if (hit) {
        return { text: hit.original, isRestored: true, token: hit.token };
      }
      return { text: part, isRestored: false };
    });
}

export function parseNanoEntityResponse(rawText: string): DetectedEntity[] {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const jsonMatch = cleaned.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  if (!jsonMatch) return [];

  try {
    const parsed = JSON.parse(jsonMatch[0]) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : typeof parsed === "object" &&
        parsed !== null &&
        Array.isArray((parsed as { entities?: unknown }).entities)
      ? (parsed as { entities: unknown[] }).entities
      : [];

    const entities: DetectedEntity[] = [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      const original =
        typeof record.value === "string"
          ? record.value
          : typeof record.text === "string"
          ? record.text
          : "";
      const category =
        typeof record.category === "string"
          ? normalizeCategory(record.category)
          : typeof record.type === "string"
          ? normalizeCategory(record.type)
          : "ID_NUMBER";

      if (original.trim().length >= 3) {
        entities.push({
          original: original.trim(),
          category,
          detectedBy: "gemini_nano_on_device",
        });
      }
    }
    return entities;
  } catch {
    return [];
  }
}

/**
 * Deterministic local scam-signal screener used ONLY as a transparent fallback
 * when Chrome Gemini Nano is unavailable on the user's browser.
 */
export function runDeterministicScamTriage(text: string): {
  risk: RiskLevel;
  confidence: number;
  matchedSignals: ScamSignal[];
  localSummary: string;
} {
  const signals: ScamSignal[] = [];

  const checks: Array<{
    code: string;
    label: string;
    regex: RegExp;
    weight: number;
  }> = [
    {
      code: "otp_or_credential_request",
      label: "OTP / Verification Code Request",
      regex: /(?:verification code|security code|6-digit|OTP|passcode|reply.{0,20}code)/i,
      weight: 4,
    },
    {
      code: "urgency_pressure",
      label: "Artificial Urgency / Deadline Threat",
      regex: /(?:URGENT|Final Notice|immediately|within \d+ (?:minutes|hours)|permanently locked|penalty applied)/i,
      weight: 3,
    },
    {
      code: "payment_or_transfer_demand",
      label: "Fee / Wire / Deposit Request",
      regex: /(?:redelivery fee|wire transfer|starter deposit|confirm your address and card|confirm card details|transfer.{0,25}\$\d+)/i,
      weight: 2,
    },
    {
      code: "unrealistic_return",
      label: "Guaranteed High-Yield Return Claim",
      regex: /(?:\d+(?:\.\d+)?%\s*(?:weekly|daily|monthly)|zero losing weeks|guaranteed.{0,20}(?:return|profit|zero downside)|arbitrage pool)/i,
      weight: 2,
    },
    {
      code: "authority_impersonation",
      label: "Bank / Carrier / Security Desk Impersonation",
      regex: /(?:Fraud Alert|SECURITY DESK|PARCEL ALERT|Logistics\]|Credit Union Fraud|Fraud Helpline)/i,
      weight: 2,
    },
    {
      code: "suspicious_link",
      label: "Suspicious Action Link",
      regex: /https?:\/\/[^\s)]*(?:redeliver|verify|unlock|cancel|pay|vip|join|login|alert|fee)[^\s)]*/i,
      weight: 1,
    },
  ];

  let score = 0;
  for (const check of checks) {
    const match = text.match(check.regex);
    if (match) {
      score += check.weight;
      signals.push({
        code: check.code,
        label: check.label,
        evidence: match[0].slice(0, 80),
      });
    }
  }

  if (score >= 7) {
    return {
      risk: "high",
      confidence: 0.91,
      matchedSignals: signals,
      localSummary: `Detected ${signals.length} high-risk scam indicators locally (fallback pattern engine). Cloud deep analysis recommended after local PII redaction.`,
    };
  }
  if (score >= 3) {
    return {
      risk: "suspicious",
      confidence: 0.84,
      matchedSignals: signals,
      localSummary: `Detected ${signals.length} suspicious indicator(s) with sufficient local confidence (84%). Resolved 100% on-device with 0 bytes sent to cloud.`,
    };
  }
  return {
    risk: "safe",
    confidence: 0.92,
    matchedSignals: [],
    localSummary:
      "No common scam pressure, credential theft, or suspicious link indicators found locally. Safe to keep 100% on-device.",
  };
}

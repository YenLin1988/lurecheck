import { describe, expect, it } from "vitest";
import {
  applyVaultRedaction,
  parseNanoEntityResponse,
  rehydrateText,
  runDeterministicScamTriage,
  scanDeterministicPii,
  segmentRestoredText,
} from "../redactionEngine";
import { evaluateEscalationDecision } from "../hybridRelay";
import { SAMPLE_MESSAGES } from "../../data/sampleMessages";

describe("Scam Shield Local Triage, Redaction & Re-Hydration Engine", () => {
  it("flags Fake Bank OTP as high risk and redacts OTP, account, name, and phone with 0 leaks", () => {
    const sample = SAMPLE_MESSAGES[1].text; // Fake Bank OTP
    const triage = runDeterministicScamTriage(sample);
    expect(triage.risk).toBe("high");
    expect(triage.matchedSignals.length).toBeGreaterThanOrEqual(4);

    const decision = evaluateEscalationDecision(triage.risk, triage.confidence, 0.78);
    expect(decision.shouldEscalateToCloud).toBe(true);

    const redaction = applyVaultRedaction(
      sample,
      [{ original: "Taylor Brooks", category: "PERSON", detectedBy: "gemini_nano_on_device" }],
      [],
      "gemini_nano_plus_guard",
      10
    );

    expect(redaction.verifiedZeroLeak).toBe(true);
    expect(redaction.leakedCount).toBe(0);
    expect(redaction.redactedText).not.toContain("Taylor Brooks");
    expect(redaction.redactedText).not.toContain("4000-0000-0018-4920");
    expect(redaction.redactedText).not.toContain("849201");
    expect(redaction.redactedText).not.toContain("(800) 555-0194");
    // Preserves suspicious URL so cloud Gemini can explain the phishing domain tactic
    expect(redaction.redactedText).toContain("https://verify-harborline.test/cancel");
  });

  it("flags Fake Package SMS as high risk and redacts recipient, address, and phone with 0 leaks", () => {
    const sample = SAMPLE_MESSAGES[0].text; // Fake Package SMS
    const triage = runDeterministicScamTriage(sample);
    expect(triage.risk).toBe("high");

    const decision = evaluateEscalationDecision(triage.risk, triage.confidence, 0.78);
    expect(decision.shouldEscalateToCloud).toBe(true);

    const redaction = applyVaultRedaction(sample, [], [], "local_pattern_guard_fallback", 5);
    expect(redaction.verifiedZeroLeak).toBe(true);
    expect(redaction.leakedCount).toBe(0);
    expect(redaction.redactedText).not.toContain("Jordan Avery");
    expect(redaction.redactedText).not.toContain("418 Alderbrook Ave, Apt 4B");
    expect(redaction.redactedText).not.toContain("(555) 014-8821");
    expect(redaction.redactedText).toContain("https://metroparcel-redelivery.example.com/fee");
  });

  it("keeps high-confidence Suspicious sample (Fake Investment Group) 100% on-device per selective cloud routing rule", () => {
    const sample = SAMPLE_MESSAGES[2].text; // Fake Investment Group
    const triage = runDeterministicScamTriage(sample);
    expect(triage.risk).toBe("suspicious");
    expect(triage.confidence).toBeGreaterThanOrEqual(0.78);

    const decision = evaluateEscalationDecision(triage.risk, triage.confidence, 0.78);
    expect(decision.shouldEscalateToCloud).toBe(false);

    const redaction = applyVaultRedaction(sample, [], [], "local_pattern_guard_fallback", 5);
    expect(redaction.verifiedZeroLeak).toBe(true);
    expect(redaction.redactedText).not.toContain("Alex Rivera");
    expect(redaction.redactedText).not.toContain("Elena Vance");
    expect(redaction.redactedText).not.toContain("ACCT-00091827");
    expect(redaction.redactedText).not.toContain("elena.vance@example.com");
    expect(redaction.redactedText).not.toContain("(555) 017-3309");
  });

  it("resolves Normal Message (Control) 100% on-device even when a benign appointment link is present", () => {
    const sample = SAMPLE_MESSAGES[3].text; // Normal Message (Control)
    const triage = runDeterministicScamTriage(sample);
    expect(triage.risk).toBe("safe");
    expect(triage.confidence).toBeGreaterThanOrEqual(0.78);

    const decision = evaluateEscalationDecision(triage.risk, triage.confidence, 0.78);
    expect(decision.shouldEscalateToCloud).toBe(false);
  });

  it("escalates when local confidence drops below Remote Config threshold for safe or suspicious messages", () => {
    const safeLow = evaluateEscalationDecision("safe", 0.62, 0.78);
    expect(safeLow.shouldEscalateToCloud).toBe(true);
    expect(safeLow.escalationReason).toContain("below Remote Config threshold");

    const suspiciousLow = evaluateEscalationDecision("suspicious", 0.65, 0.78);
    expect(suspiciousLow.shouldEscalateToCloud).toBe(true);
  });

  it("re-hydrates tokenized cloud output cleanly via safe React segments (no HTML injection)", () => {
    const sample = SAMPLE_MESSAGES[0].text; // Fake Package SMS
    const redaction = applyVaultRedaction(sample, [], [], "local_pattern_guard_fallback", 5);
    const person = redaction.vault.find((v) => v.original === "Jordan Avery");
    const phone = redaction.vault.find((v) => v.original === "(555) 014-8821");
    expect(person).toBeDefined();
    expect(phone).toBeDefined();

    const cloudOutput = `Do not call ${phone!.token}. This text targets ${person!.token} with a fake delivery fee.`;
    expect(rehydrateText(cloudOutput, redaction.vault)).toBe(
      "Do not call (555) 014-8821. This text targets Jordan Avery with a fake delivery fee."
    );

    const segments = segmentRestoredText(cloudOutput, redaction.vault);
    const restoredValues = segments.filter((s) => s.isRestored).map((s) => s.text);
    expect(restoredValues).toEqual(["(555) 014-8821", "Jordan Avery"]);
  });

  it("parses Gemini Nano JSON output safely and detects OTP/email/phone/synthetic IDs", () => {
    const raw =
      '```json\n{"entities":[{"value":"Taylor Brooks","category":"name"},{"value":"849201","category":"otp"}]}\n```';
    const entities = parseNanoEntityResponse(raw);
    expect(entities).toHaveLength(2);
    expect(entities[1]).toMatchObject({ original: "849201", category: "OTP_CODE" });

    const det = scanDeterministicPii(
      "OTP: 849201 for demo@example.test at (555) 010-2026 Ref PASS-0000-DEMO"
    );
    const vals = det.map((d) => d.original);
    expect(vals).toContain("849201");
    expect(vals).toContain("demo@example.test");
    expect(vals).toContain("(555) 010-2026");
    expect(vals).toContain("PASS-0000-DEMO");
  });
});

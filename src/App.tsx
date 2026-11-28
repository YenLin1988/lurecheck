import { useEffect, useState, useCallback } from "react";
import {
  Shield,
  Send,
  Trash2,
  Sun,
  Moon,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Loader2,
  Cpu,
  Cloud,
  Lock,
} from "lucide-react";
import { UI_COPY } from "./data/copy";
import { SAMPLE_MESSAGES } from "./data/sampleMessages";
import {
  checkChromeNanoAvailability,
  DEFAULT_REMOTE_CONFIG,
  initFirebaseRuntime,
  type FirebaseRuntime,
} from "./lib/firebaseClient";
import {
  runStage1LocalTriage,
  runStage1bLocalRedaction,
  runStage2CloudDeepAnalysis,
  runStage3LocalRehydration,
  triggerOnDeviceModelDownload,
} from "./lib/hybridRelay";
import { segmentRestoredText } from "./lib/redactionEngine";
import type {
  CloudDeepAnalysis,
  DegradationPolicy,
  LocalTriageResult,
  NanoAvailability,
  RedactionResult,
  TelemetryEvent,
  VaultEntry,
} from "./types";
import { BrandMark } from "./components/BrandMark";
import { DeviceReadinessBar } from "./components/DeviceReadinessBar";
import { PayloadInspector } from "./components/PayloadInspector";
import { TelemetryPanel } from "./components/TelemetryPanel";
import { FirebaseConfigDrawer } from "./components/FirebaseConfigDrawer";

function RestoredText({
  rawCloudText,
  vault,
  showRestored,
}: {
  rawCloudText: string;
  vault: VaultEntry[];
  showRestored: boolean;
}) {
  if (!showRestored || vault.length === 0) {
    return <>{rawCloudText}</>;
  }
  const segments = segmentRestoredText(rawCloudText, vault);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.isRestored ? (
          <mark
            key={idx}
            className="restored-mark"
            title={`Re-hydrated on-device from cloud token ${seg.token}`}
          >
            {seg.text}
          </mark>
        ) : (
          <span key={idx}>{seg.text}</span>
        )
      )}
    </>
  );
}

export function App() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [runtime, setRuntime] = useState<FirebaseRuntime | null>(null);
  const [nanoStatus, setNanoStatus] = useState<NanoAvailability>("checking");
  const [nanoReason, setNanoReason] = useState("Checking Chrome Prompt API availability...");
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [degradationPolicy, setDegradationPolicy] = useState<DegradationPolicy>(
    "local_guard_with_cloud_consent"
  );
  const [cloudFallbackConsent, setCloudFallbackConsent] = useState(false);

  const [selectedSampleId, setSelectedSampleId] = useState(SAMPLE_MESSAGES[0].id);
  const [inputText, setInputText] = useState(SAMPLE_MESSAGES[0].text);
  const [customTermsInput, setCustomTermsInput] = useState("");

  const [triage, setTriage] = useState<LocalTriageResult | null>(null);
  const [redaction, setRedaction] = useState<RedactionResult | null>(null);
  const [cloudAnalysis, setCloudAnalysis] = useState<CloudDeepAnalysis | null>(null);
  const [restoredAnalysis, setRestoredAnalysis] = useState<CloudDeepAnalysis | null>(null);
  const [viewMode, setViewMode] = useState<"restored" | "redacted">("restored");
  const [checkedSteps, setCheckedSteps] = useState<Record<number, boolean>>({});
  const [copiedChecklist, setCopiedChecklist] = useState(false);

  const [telemetry, setTelemetry] = useState<TelemetryEvent[]>([]);
  const [busyStage, setBusyStage] = useState<null | "stage1" | "stage2">(null);
  const [pipelineError, setPipelineError] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const probeNano = useCallback(async () => {
    setNanoStatus("checking");
    const probe = await checkChromeNanoAvailability();
    setNanoStatus(probe.status);
    setNanoReason(probe.reason);
  }, []);

  const bootFirebase = useCallback(async (forceReinit = false) => {
    const rt = await initFirebaseRuntime(forceReinit);
    setRuntime(rt);
    return rt;
  }, []);

  useEffect(() => {
    void bootFirebase(false);
    void probeNano();
  }, [bootFirebase, probeNano]);

  const remoteConfig = runtime?.remoteConfigSnapshot ?? DEFAULT_REMOTE_CONFIG;
  const maxChars = remoteConfig.maxInputChars;

  const parseManualTerms = () =>
    customTermsInput
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);

  const handleLoadSample = (id: string) => {
    const sample = SAMPLE_MESSAGES.find((s) => s.id === id);
    if (!sample) return;
    setSelectedSampleId(sample.id);
    setInputText(sample.text);
    setTriage(null);
    setRedaction(null);
    setCloudAnalysis(null);
    setRestoredAnalysis(null);
    setPipelineError(null);
    setCheckedSteps({});
  };

  const handleWipeVault = () => {
    setInputText("");
    setCustomTermsInput("");
    setTriage(null);
    setRedaction(null);
    setCloudAnalysis(null);
    setRestoredAnalysis(null);
    setPipelineError(null);
    setCheckedSteps({});
  };

  const handleInitializeNano = async () => {
    try {
      const rt = runtime ?? (await bootFirebase(false));
      setNanoStatus("downloading");
      setDownloadProgress(0);
      await triggerOnDeviceModelDownload(rt, (ratio) => {
        setDownloadProgress(ratio);
      });
      await probeNano();
      setDownloadProgress(null);
    } catch (err) {
      setDownloadProgress(null);
      setNanoStatus("unavailable");
      setNanoReason(
        `Gemini Nano initialization failed: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const executeLocalStage1 = async (): Promise<{
    rt: FirebaseRuntime;
    triageResult: LocalTriageResult;
    redactionResult: RedactionResult;
  } | null> => {
    const trimmed = inputText.trim();
    if (!trimmed) {
      setPipelineError("Paste a suspicious message or load a fictional sample first.");
      return null;
    }
    if (trimmed.length > maxChars) {
      setPipelineError(
        `Message exceeds Remote Config limit (${trimmed.length} / ${maxChars} characters).`
      );
      return null;
    }

    setPipelineError(null);
    setBusyStage("stage1");
    try {
      const rt = runtime ?? (await bootFirebase(false));
      const stage1a = await runStage1LocalTriage(trimmed, rt, nanoStatus);
      setTriage(stage1a.triage);
      setCloudAnalysis(null);
      setRestoredAnalysis(null);
      setTelemetry((prev) => [stage1a.telemetry, ...prev]);

      // Always prepare local PII redaction locally so the user can inspect zero-leak payload
      const stage1b = await runStage1bLocalRedaction(
        trimmed,
        parseManualTerms(),
        rt,
        nanoStatus
      );
      setRedaction(stage1b.redaction);
      setTelemetry((prev) => [stage1b.telemetry, ...prev]);

      return {
        rt,
        triageResult: stage1a.triage,
        redactionResult: stage1b.redaction,
      };
    } catch (err) {
      setPipelineError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setBusyStage(null);
    }
  };

  const executeCloudStage2And3 = async (
    rt: FirebaseRuntime,
    triageResult: LocalTriageResult,
    redactionResult: RedactionResult
  ) => {
    if (nanoStatus === "unavailable") {
      if (degradationPolicy === "strict_local_only") {
        setPipelineError(
          "Cloud escalation is disabled by your Strict Local-Only fallback policy. Review the local screening results above or switch fallback policy."
        );
        setTelemetry((prev) => [
          {
            id: `blocked-${Date.now()}`,
            timestamp: new Date().toISOString(),
            stage: "cloud_deep_analysis",
            mode: "only_in_cloud",
            inferenceSource: "local_deterministic",
            model: rt.remoteConfigSnapshot.cloudModelName,
            durationMs: 0,
            bytesSentToCloud: 0,
            rawPiiInCloudPayload: 0,
            status: "blocked",
            detail: "Blocked outbound cloud call per Strict Local-Only degradation policy.",
          },
          ...prev,
        ]);
        return;
      }

      if (!cloudFallbackConsent) {
        setPipelineError(
          "Gemini Nano is unavailable on this browser. Please check the consent box in the Graceful Degradation panel above before sending PII-redacted text to Cloud Gemini."
        );
        setTelemetry((prev) => [
          {
            id: `consent-wait-${Date.now()}`,
            timestamp: new Date().toISOString(),
            stage: "cloud_deep_analysis",
            mode: "only_in_cloud",
            inferenceSource: "local_deterministic",
            model: rt.remoteConfigSnapshot.cloudModelName,
            durationMs: 0,
            bytesSentToCloud: 0,
            rawPiiInCloudPayload: 0,
            status: "blocked",
            detail: "Paused cloud call pending explicit user fallback consent (fail-closed).",
          },
          ...prev,
        ]);
        return;
      }
    }

    setPipelineError(null);
    setBusyStage("stage2");
    try {
      const stage2 = await runStage2CloudDeepAnalysis(redactionResult, triageResult, rt);
      setCloudAnalysis(stage2.cloudAnalysis);
      setTelemetry((prev) => [stage2.telemetry, ...prev]);

      const stage3 = runStage3LocalRehydration(stage2.cloudAnalysis, redactionResult);
      setRestoredAnalysis(stage3.restoredAnalysis);
      setViewMode("restored");
      setCheckedSteps({});
      setTelemetry((prev) => [stage3.telemetry, ...prev]);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setPipelineError(message);
      setTelemetry((prev) => [
        {
          id: `err-${Date.now()}`,
          timestamp: new Date().toISOString(),
          stage: "cloud_deep_analysis",
          mode: "only_in_cloud",
          inferenceSource: "error",
          model: rt.remoteConfigSnapshot.cloudModelName,
          durationMs: 0,
          bytesSentToCloud: 0,
          rawPiiInCloudPayload: 0,
          status: "error",
          detail: message,
        },
        ...prev,
      ]);
    } finally {
      setBusyStage(null);
    }
  };

  const handleRunSmartHybridCheck = async () => {
    const res = await executeLocalStage1();
    if (!res) return;
    if (res.triageResult.shouldEscalateToCloud) {
      await executeCloudStage2And3(res.rt, res.triageResult, res.redactionResult);
    }
  };

  const handleManualCloudEscalation = async () => {
    if (!triage || !redaction) return;
    const rt = runtime ?? (await bootFirebase(false));
    await executeCloudStage2And3(rt, triage, redaction);
  };

  const handleCopyChecklist = async () => {
    const source = viewMode === "restored" ? restoredAnalysis : cloudAnalysis;
    if (!source?.verificationChecklist.length) return;
    const text = source.verificationChecklist.map((q, i) => `${i + 1}. ${q}`).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedChecklist(true);
      setTimeout(() => setCopiedChecklist(false), 1800);
    } catch {
      // Clipboard may be restricted
    }
  };

  const activeVault = redaction?.vault ?? [];
  const showRestored = viewMode === "restored";

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <BrandMark size={32} />
          <div>
            <h1>{UI_COPY.brandName}</h1>
            <p className="brand-subtitle">{UI_COPY.brandTagline}</p>
          </div>
        </div>

        <div className="topbar-actions">
          <span className="pill tone-device">
            <Cpu size={13} />
            <span>On-Device</span>
          </span>
          <span className="pill tone-cloud">
            <Cloud size={13} />
            <span>Cloud Gemini</span>
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
            aria-label="Toggle color theme"
          >
            {theme === "light" ? <Moon size={14} /> : <Sun size={14} />}
            <span>{theme === "light" ? "Obsidian" : "Paper"}</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleWipeVault}
            title="Clear message input and in-memory redaction vault"
          >
            <Trash2 size={14} />
            <span>Wipe Local Vault</span>
          </button>
        </div>
      </header>

      {/* Hybrid Execution Trace Strip */}
      <section className="trace-strip" aria-label="Hybrid Execution Trace Strip">
        <div className={`trace-node ${triage ? "is-active" : ""}`}>
          <div className="trace-head">
            <strong>1. Local Instant Triage</strong>
            <span className="pill tone-device">On-Device</span>
          </div>
          <span className="trace-meta tabular">
            {triage
              ? `${triage.risk.toUpperCase()} (${Math.round(
                  triage.confidence * 100
                )}% conf.) · ${triage.durationMs} ms · 0 B cloud`
              : "Chrome Gemini Nano (ONLY_ON_DEVICE) · Free & private"}
          </span>
        </div>

        <div className={`trace-node ${redaction ? "is-active" : ""}`}>
          <div className="trace-head">
            <strong>2. Local PII Redaction</strong>
            <span className="pill tone-device">On-Device</span>
          </div>
          <span className="trace-meta tabular">
            {redaction
              ? `${redaction.vault.length} PII vaulted · 0 raw PII · ${redaction.durationMs} ms`
              : "Strips names, phones, accounts & OTPs before any escalation"}
          </span>
        </div>

        <div className={`trace-node ${cloudAnalysis ? "is-cloud-active" : ""}`}>
          <div className="trace-head">
            <strong>3. Cloud Deep Analysis + Restore</strong>
            <span className="pill tone-cloud">Cloud → Local</span>
          </div>
          <span className="trace-meta tabular">
            {cloudAnalysis
              ? `${cloudAnalysis.modelUsed} (${cloudAnalysis.inferenceSource}) · ${cloudAnalysis.durationMs} ms`
              : triage && !triage.shouldEscalateToCloud
              ? "Skipped — Resolved 100% On-Device (0 B sent)"
              : "Escalates only high-risk or low-confidence messages"}
          </span>
        </div>
      </section>

      <DeviceReadinessBar
        nanoStatus={nanoStatus}
        nanoReason={nanoReason}
        downloadProgress={downloadProgress}
        degradationPolicy={degradationPolicy}
        cloudFallbackConsent={cloudFallbackConsent}
        onChangePolicy={setDegradationPolicy}
        onChangeFallbackConsent={setCloudFallbackConsent}
        onInitializeNano={() => void handleInitializeNano()}
        onRefreshProbe={() => void probeNano()}
        isCloudConfigured={runtime?.isCloudConfigured ?? false}
        appCheckMode={runtime?.appCheckMode ?? "unconfigured"}
        remoteConfig={remoteConfig}
        onOpenSetup={() => setSetupOpen(true)}
      />

      <main className="workbench-grid">
        {/* Stage 1 Input */}
        <section className="panel-card" aria-label="Stage 1 Suspicious Message Input">
          <div className="card-header">
            <span className="step-index">01</span>
            <div className="header-grow">
              <h2>{UI_COPY.steps.step1Title}</h2>
              <p className="muted">{UI_COPY.steps.step1Subtitle}</p>
            </div>
          </div>

          <div className="sample-row" role="group" aria-label="Fictional sample messages">
            <span className="sample-label">Fictional Samples:</span>
            {SAMPLE_MESSAGES.map((msg) => (
              <button
                key={msg.id}
                type="button"
                className={`sample-chip ${selectedSampleId === msg.id ? "is-active" : ""}`}
                onClick={() => handleLoadSample(msg.id)}
              >
                {msg.label}
              </button>
            ))}
          </div>

          <textarea
            className="doc-textarea"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Paste a suspicious SMS, DM, email, or link here..."
            aria-label="Suspicious message input"
          />

          <div className="meta-row">
            <span className="trust-microcopy">
              <Lock size={13} />
              <span>{UI_COPY.onDeviceGuarantee}</span>
            </span>
            <span className="tabular">
              {inputText.length} / {maxChars} chars
            </span>
          </div>

          <div className="custom-terms-box">
            <label htmlFor="custom-terms">
              Optional Extra Sensitive Terms to Vault Locally (comma-separated)
            </label>
            <input
              id="custom-terms"
              type="text"
              className="text-input"
              value={customTermsInput}
              onChange={(e) => setCustomTermsInput(e.target.value)}
              placeholder="e.g., personal nickname, custom account code"
            />
          </div>

          <div className="action-row">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleRunSmartHybridCheck()}
              disabled={busyStage !== null || !inputText.trim()}
              data-testid="run-hybrid-btn"
            >
              {busyStage !== null ? <Loader2 size={16} /> : <Sparkles size={16} />}
              <span>
                {busyStage === "stage1"
                  ? "Screening On-Device..."
                  : busyStage === "stage2"
                  ? "Analyzing Sanitized Text in Cloud..."
                  : "Check Message (Hybrid AI)"}
              </span>
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void executeLocalStage1()}
              disabled={busyStage !== null || !inputText.trim()}
              data-testid="run-local-only-btn"
            >
              <Shield size={16} />
              <span>Stage 1 Local Triage Only</span>
            </button>

            {triage && redaction && (
              <button
                type="button"
                className="btn btn-cloud"
                onClick={() => void handleManualCloudEscalation()}
                disabled={busyStage !== null || !redaction.verifiedZeroLeak}
                data-testid="escalate-cloud-btn"
              >
                <Send size={15} />
                <span>Escalate Sanitized Payload to Cloud</span>
              </button>
            )}
          </div>
        </section>

        {/* Stage 2 Inspector */}
        <PayloadInspector triage={triage} redaction={redaction} />
      </main>

      {/* Stage 3 Cloud Deep Analysis & Local Re-Hydration */}
      <section className="panel-card" aria-label="Stage 3 Cloud Deep Analysis">
        <div className="card-header">
          <span className="step-index">03</span>
          <div className="header-grow">
            <h2>{UI_COPY.steps.step3Title}</h2>
            <p className="muted">{UI_COPY.steps.step3Subtitle}</p>
          </div>

          {cloudAnalysis && restoredAnalysis && (
            <div className="segmented" role="tablist" aria-label="Output view mode">
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "restored"}
                className={`seg-btn ${viewMode === "restored" ? "is-active" : ""}`}
                onClick={() => setViewMode("restored")}
              >
                On-Device View
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "redacted"}
                className={`seg-btn ${viewMode === "redacted" ? "is-active" : ""}`}
                onClick={() => setViewMode("redacted")}
              >
                Raw Cloud Response
              </button>
            </div>
          )}
        </div>

        {pipelineError && (
          <div className="notice-box notice-error" role="alert">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <AlertTriangle size={16} className="icon-danger" />
              <span>{pipelineError}</span>
            </div>
            {!runtime?.isCloudConfigured && (
              <button
                type="button"
                className="btn btn-primary btn-xs"
                onClick={() => setSetupOpen(true)}
              >
                Open Firebase Setup
              </button>
            )}
          </div>
        )}

        {triage && !triage.shouldEscalateToCloud && !cloudAnalysis && (
          <div className="resolved-local-banner" data-testid="resolved-locally-banner">
            <div>
              <strong>Resolved 100% On-Device — Cloud Call Skipped ($0 Cloud Cost)</strong>
              <p className="muted small" style={{ marginTop: 4 }}>
                Local triage rated this message <strong>SAFE</strong> with{" "}
                <strong className="tabular">{Math.round(triage.confidence * 100)}%</strong>{" "}
                confidence (above the Remote Config threshold of{" "}
                <strong className="tabular">{Math.round(triage.thresholdUsed * 100)}%</strong>). 0
                bytes were sent to the cloud.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void handleManualCloudEscalation()}
              disabled={busyStage !== null}
            >
              <Cloud size={14} />
              <span>Request Cloud Second Opinion Anyway</span>
            </button>
          </div>
        )}

        {!cloudAnalysis ? (
          !(triage && !triage.shouldEscalateToCloud) && (
            <div className="empty-placeholder">
              <CheckCircle2 size={20} />
              <p>
                When a message is flagged <strong>HIGH RISK</strong> or below the Remote Config
                confidence threshold, Scam Shield redacts all PII on-device and escalates the
                tokenized message to Cloud Gemini for a tactic breakdown and safe next steps.
              </p>
            </div>
          )
        ) : (
          <>
            <div className="status-group">
              <span
                className={`pill ${
                  cloudAnalysis.verdict === "likely_scam"
                    ? "tone-danger"
                    : cloudAnalysis.verdict === "suspicious_verify"
                    ? "tone-amber"
                    : "tone-device"
                }`}
              >
                Verdict: {cloudAnalysis.verdict.replace(/_/g, " ").toUpperCase()}
              </span>
              <span className="pill tone-cloud">
                <Cloud size={13} />
                <span>{cloudAnalysis.scamArchetype}</span>
              </span>
              <span className="pill tone-muted">
                Model: {cloudAnalysis.modelUsed} ({cloudAnalysis.inferenceSource}) ·{" "}
                <span className="tabular">{cloudAnalysis.durationMs} ms</span>
              </span>
              <span className="pill tone-device">
                Viewing: {showRestored ? "Locally Re-Hydrated" : "Raw Redacted Cloud Output"}
              </span>
            </div>

            <div className="summary-callout">
              <RestoredText
                rawCloudText={cloudAnalysis.tacticExplanation}
                vault={activeVault}
                showRestored={showRestored}
              />
            </div>

            <div className="brief-columns">
              <div className="inspector-block">
                <div className="subhead-row">
                  <h3>Why This Message Is Suspicious</h3>
                </div>
                <ul className="finding-list">
                  {cloudAnalysis.whySuspicious.map((item, idx) => (
                    <li key={`${item.title}-${idx}`} className="finding-item">
                      <div className="finding-top">
                        <strong>
                          <RestoredText
                            rawCloudText={item.title}
                            vault={activeVault}
                            showRestored={showRestored}
                          />
                        </strong>
                        <span
                          className={`pill ${
                            item.severity === "high_risk"
                              ? "tone-danger"
                              : item.severity === "caution"
                              ? "tone-amber"
                              : "tone-cloud"
                          }`}
                        >
                          {item.severity.replace("_", " ")}
                        </span>
                      </div>
                      <p>
                        <RestoredText
                          rawCloudText={item.explanation}
                          vault={activeVault}
                          showRestored={showRestored}
                        />
                      </p>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="inspector-block">
                <div className="subhead-row">
                  <h3>Recommended Next Steps</h3>
                </div>
                <ul className="checklist-list">
                  {cloudAnalysis.recommendedNextSteps.map((item, idx) => (
                    <li key={`${item.step}-${idx}`} className="check-item">
                      <input
                        type="checkbox"
                        checked={Boolean(checkedSteps[idx])}
                        onChange={() =>
                          setCheckedSteps((prev) => ({ ...prev, [idx]: !prev[idx] }))
                        }
                      />
                      <div>
                        <div
                          style={{
                            textDecoration: checkedSteps[idx] ? "line-through" : "none",
                            fontWeight: 600,
                          }}
                        >
                          <RestoredText
                            rawCloudText={item.step}
                            vault={activeVault}
                            showRestored={showRestored}
                          />
                        </div>
                        <div className="muted tiny">
                          Action: {item.category.replace(/_/g, " ")} · Urgency: {item.urgency}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>

                {cloudAnalysis.verificationChecklist.length > 0 && (
                  <>
                    <div className="subhead-row" style={{ marginTop: 8 }}>
                      <h3>Safe Verification &amp; Reporting Checklist</h3>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => void handleCopyChecklist()}
                      >
                        {copiedChecklist ? <Check size={13} /> : <Copy size={13} />}
                        <span>{copiedChecklist ? "Copied" : "Copy"}</span>
                      </button>
                    </div>
                    <ul className="question-list">
                      {cloudAnalysis.verificationChecklist.map((q, idx) => (
                        <li key={idx} className="question-item">
                          <RestoredText
                            rawCloudText={q}
                            vault={activeVault}
                            showRestored={showRestored}
                          />
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </section>

      <TelemetryPanel events={telemetry} />

      <footer className="footer-note">
        <div>
          <strong>Scam Shield</strong> · Apache-2.0 Open Source · Built with Firebase AI Logic, App
          Check &amp; Remote Config for #BuildHybridAI 2026.
        </div>
        <div style={{ marginTop: 4 }}>{UI_COPY.footerDisclaimer}</div>
      </footer>

      <FirebaseConfigDrawer
        isOpen={setupOpen}
        onClose={() => setSetupOpen(false)}
        onApplied={() => void bootFirebase(true)}
      />
    </div>
  );
}

export default App;

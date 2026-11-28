import { Lock, CheckCircle2, AlertTriangle, Eye, EyeOff, Cpu, ShieldCheck } from "lucide-react";
import { useState } from "react";
import type { LocalTriageResult, RedactionResult } from "../types";
import { UI_COPY } from "../data/copy";

interface Props {
  triage: LocalTriageResult | null;
  redaction: RedactionResult | null;
}

export function PayloadInspector({ triage, redaction }: Props) {
  const [revealVaultValues, setRevealVaultValues] = useState(false);
  const [payloadExpanded, setPayloadExpanded] = useState(true);

  if (!triage) {
    return (
      <div className="panel-card empty-card">
        <div className="card-header">
          <span className="step-index">02</span>
          <div className="header-grow">
            <h2>{UI_COPY.steps.step2Title}</h2>
            <p className="muted">{UI_COPY.steps.step2Subtitle}</p>
          </div>
          <span className="pill tone-device">
            <Cpu size={13} />
            <span>On-Device</span>
          </span>
        </div>
        <div className="empty-placeholder">
          <Lock size={20} />
          <p>
            Run Stage 1 to screen the message locally (<strong>{UI_COPY.onDeviceGuarantee}</strong>)
            and inspect the exact cloud payload before anything leaves Chrome.
          </p>
        </div>
      </div>
    );
  }

  const riskTone =
    triage.risk === "high"
      ? "tone-danger"
      : triage.risk === "suspicious"
      ? "tone-amber"
      : "tone-device";

  const riskLabel =
    triage.risk === "high"
      ? "HIGH RISK"
      : triage.risk === "suspicious"
      ? "SUSPICIOUS"
      : "SAFE";

  const payloadBytes = redaction
    ? new TextEncoder().encode(redaction.redactedText).length
    : 0;

  return (
    <div className="panel-card">
      <div className="card-header">
        <span className="step-index">02</span>
        <div className="header-grow">
          <h2>{UI_COPY.steps.step2Title}</h2>
          <p className="muted">
            Engine:{" "}
            <strong>
              {triage.engineUsed === "gemini_nano_on_device"
                ? "Chrome Gemini Nano (ONLY_ON_DEVICE)"
                : "Local Deterministic Signal Guard (Nano Fallback)"}
            </strong>{" "}
            · <span className="tabular">{triage.durationMs} ms</span>
          </p>
        </div>

        <span className={`pill ${riskTone}`} data-testid="local-risk-badge">
          {riskLabel} · <span className="tabular">{Math.round(triage.confidence * 100)}% conf.</span>
        </span>
      </div>

      {/* Stage 1 Local Triage JSON Verdict */}
      <div className="triage-box">
        <div className="triage-top">
          <span className="pill tone-device">
            <ShieldCheck size={13} />
            <span>{UI_COPY.onDeviceGuarantee}</span>
          </span>
          <span className="muted tiny tabular">
            Escalation gate: risk=high OR conf &lt; {Math.round(triage.thresholdUsed * 100)}%
          </span>
        </div>

        <p className="triage-summary">{triage.localSummary}</p>
        <p className="escalation-note">{triage.escalationReason}</p>

        {triage.matchedSignals.length > 0 ? (
          <div className="signal-chips">
            {triage.matchedSignals.map((sig, i) => (
              <div key={`${sig.code}-${i}`} className="signal-chip">
                <strong>{sig.label}</strong>
                {sig.evidence && <span className="mono-cell">“{sig.evidence}”</span>}
              </div>
            ))}
          </div>
        ) : (
          <p className="muted small">
            No scam pressure, OTP request, or suspicious link signals triggered locally.
          </p>
        )}
      </div>

      {/* Privacy Firewall & Exact Cloud Payload Inspection */}
      {redaction && (
        <>
          <div className="audit-metrics">
            <div className="metric-box">
              <span className="metric-label">Vaulted PII</span>
              <strong className="metric-value tabular">{redaction.vault.length}</strong>
            </div>
            <div className="metric-box">
              <span className="metric-label">By Gemini Nano</span>
              <strong className="metric-value tabular">{redaction.nanoExtractedCount}</strong>
            </div>
            <div className="metric-box">
              <span className="metric-label">By Pattern Guard</span>
              <strong className="metric-value tabular">{redaction.guardExtractedCount}</strong>
            </div>
            <div className="metric-box">
              <span className="metric-label">Cloud Payload</span>
              <strong className="metric-value tabular">{payloadBytes} B</strong>
            </div>
          </div>

          <div className="inspector-block">
            <div className="subhead-row">
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => setPayloadExpanded((v) => !v)}
                aria-expanded={payloadExpanded}
                data-testid="inspect-payload-toggle"
              >
                <Lock size={13} />
                <span>
                  {UI_COPY.inspectPayloadLabel} (
                  {redaction.verifiedZeroLeak ? "0 raw PII" : `${redaction.leakedCount} leaked`})
                </span>
              </button>

              <span
                className={`pill ${redaction.verifiedZeroLeak ? "tone-device" : "tone-danger"}`}
                data-testid="zero-leak-badge"
              >
                {redaction.verifiedZeroLeak ? (
                  <>
                    <CheckCircle2 size={13} />
                    <span>0 Raw PII Verified</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle size={13} />
                    <span>{redaction.leakedCount} Residual PII</span>
                  </>
                )}
              </span>
            </div>

            {payloadExpanded && (
              <pre className="code-surface" data-testid="redacted-payload">
                {redaction.redactedText}
              </pre>
            )}
          </div>

          <div className="inspector-block">
            <div className="subhead-row">
              <h3>Local PII Vault (RAM Only — Never Transmitted)</h3>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => setRevealVaultValues((v) => !v)}
              >
                {revealVaultValues ? <EyeOff size={13} /> : <Eye size={13} />}
                <span>{revealVaultValues ? "Mask Values" : "Reveal Local Values"}</span>
              </button>
            </div>

            {redaction.vault.length === 0 ? (
              <p className="muted small">
                No personal identifiers detected in this message. Add custom terms in Stage 1 if
                needed.
              </p>
            ) : (
              <div className="vault-table-wrap">
                <table className="vault-table">
                  <thead>
                    <tr>
                      <th>Token Sent to Cloud</th>
                      <th>Category</th>
                      <th>Kept in Local RAM</th>
                      <th>Detector</th>
                    </tr>
                  </thead>
                  <tbody>
                    {redaction.vault.map((entry) => (
                      <tr key={entry.token}>
                        <td>
                          <code className="token-chip">{entry.token}</code>
                        </td>
                        <td>{entry.category}</td>
                        <td className="mono-cell">
                          {revealVaultValues
                            ? entry.original
                            : `${entry.original.slice(0, 2)}${"•".repeat(
                                Math.min(10, Math.max(3, entry.original.length - 2))
                              )}`}
                        </td>
                        <td>
                          <span
                            className={`detector-tag ${
                              entry.detectedBy === "gemini_nano_on_device"
                                ? "tag-nano"
                                : entry.detectedBy === "user_manual"
                                ? "tag-manual"
                                : "tag-guard"
                            }`}
                          >
                            {entry.detectedBy === "gemini_nano_on_device"
                              ? "Gemini Nano"
                              : entry.detectedBy === "user_manual"
                              ? "Manual"
                              : "Pattern Guard"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

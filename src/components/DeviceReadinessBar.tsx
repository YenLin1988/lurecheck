import { Cpu, Cloud, Download, ShieldAlert, ShieldCheck, RefreshCw } from "lucide-react";
import type {
  DegradationPolicy,
  NanoAvailability,
  RemoteConfigSnapshot,
} from "../types";

interface Props {
  nanoStatus: NanoAvailability;
  nanoReason: string;
  downloadProgress: number | null;
  degradationPolicy: DegradationPolicy;
  cloudFallbackConsent: boolean;
  onChangePolicy: (policy: DegradationPolicy) => void;
  onChangeFallbackConsent: (checked: boolean) => void;
  onInitializeNano: () => void;
  onRefreshProbe: () => void;
  isCloudConfigured: boolean;
  appCheckMode: string;
  remoteConfig: RemoteConfigSnapshot;
  onOpenSetup: () => void;
}

export function DeviceReadinessBar({
  nanoStatus,
  nanoReason,
  downloadProgress,
  degradationPolicy,
  cloudFallbackConsent,
  onChangePolicy,
  onChangeFallbackConsent,
  onInitializeNano,
  onRefreshProbe,
  isCloudConfigured,
  appCheckMode,
  remoteConfig,
  onOpenSetup,
}: Props) {
  const nanoTone =
    nanoStatus === "available"
      ? "tone-device"
      : nanoStatus === "downloadable" || nanoStatus === "downloading"
      ? "tone-amber"
      : "tone-danger";

  const nanoLabel =
    nanoStatus === "available"
      ? "On-Device: Gemini Nano Ready"
      : nanoStatus === "downloadable"
      ? "On-Device: Gemini Nano Downloadable"
      : nanoStatus === "downloading"
      ? `Downloading Gemini Nano${
          downloadProgress !== null ? ` (${Math.round(downloadProgress * 100)}%)` : "..."
        }`
      : nanoStatus === "checking"
      ? "Probing Chrome Built-in AI..."
      : "On-Device Nano Unavailable — Fallback Mode";

  return (
    <section className="readiness-strip" aria-label="Hybrid Runtime Status">
      <div className="readiness-row">
        <div className="status-group">
          <span className={`pill ${nanoTone}`} data-testid="nano-status-pill">
            <Cpu size={14} />
            <span>{nanoLabel}</span>
          </span>

          <span className={`pill ${isCloudConfigured ? "tone-cloud" : "tone-muted"}`}>
            <Cloud size={14} />
            <span>
              {isCloudConfigured
                ? `Cloud: ${remoteConfig.cloudModelName} · App Check (${appCheckMode.replace(
                    "_",
                    " "
                  )})`
                : "Cloud Gemini: Connect Firebase Project"}
            </span>
          </span>

          <span className="pill tone-muted tabular">
            <span>
              Remote Config ({remoteConfig.source}): escalate &lt;{" "}
              {Math.round(remoteConfig.cloudEscalationConfidenceThreshold * 100)}% conf.
            </span>
          </span>
        </div>

        <div className="status-actions">
          {(nanoStatus === "downloadable" || nanoStatus === "downloading") && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onInitializeNano}
              disabled={nanoStatus === "downloading"}
            >
              <Download size={14} />
              <span>Initialize Gemini Nano</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onRefreshProbe}
            title="Re-check Chrome Built-in AI availability"
          >
            <RefreshCw size={14} />
            <span>Re-probe</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onOpenSetup}
          >
            <span>Firebase Setup</span>
          </button>
        </div>
      </div>

      {nanoStatus === "unavailable" && (
        <div className="degradation-banner" role="status" data-testid="nano-fallback-banner">
          <div className="degradation-copy">
            <ShieldAlert size={18} className="icon-amber" />
            <div>
              <strong>Graceful Degradation Active:</strong> {nanoReason} Scam Shield never
              silently sends raw messages to the cloud. Choose your fallback mode:
            </div>
          </div>

          <div className="degradation-controls">
            <label
              className={`policy-option ${
                degradationPolicy === "local_guard_with_cloud_consent" ? "is-selected" : ""
              }`}
            >
              <input
                type="radio"
                name="degradation-policy"
                checked={degradationPolicy === "local_guard_with_cloud_consent"}
                onChange={() => onChangePolicy("local_guard_with_cloud_consent")}
              />
              <span>
                <ShieldCheck size={14} />
                <strong>Local Pattern Guard + Consent-Gated Cloud (Recommended)</strong> — Run
                deterministic local triage &amp; PII redaction first; send sanitized tokens to Cloud
                Gemini only after explicit consent.
              </span>
            </label>

            <label
              className={`policy-option ${
                degradationPolicy === "strict_local_only" ? "is-selected" : ""
              }`}
            >
              <input
                type="radio"
                name="degradation-policy"
                checked={degradationPolicy === "strict_local_only"}
                onChange={() => onChangePolicy("strict_local_only")}
              />
              <span>
                <ShieldAlert size={14} />
                <strong>Strict Local-Only (Disable Cloud Analysis)</strong> — Screen messages and
                inspect redacted payloads locally; block all outbound Cloud Gemini calls.
              </span>
            </label>
          </div>

          {degradationPolicy === "local_guard_with_cloud_consent" && (
            <label className="consent-row">
              <input
                type="checkbox"
                checked={cloudFallbackConsent}
                onChange={(e) => onChangeFallbackConsent(e.target.checked)}
                data-testid="fallback-cloud-consent"
              />
              <span>
                I understand Gemini Nano is unavailable on this browser and consent to sending{" "}
                <strong>PII-redacted text only</strong> to Cloud Gemini when escalated.
              </span>
            </label>
          )}

          <details className="chrome-guide">
            <summary>How to enable Chrome built-in Gemini Nano (3 steps)</summary>
            <ol>
              <li>
                Open <code>chrome://flags/#prompt-api-for-gemini-nano</code> in Chrome Desktop
                (v139+) and set to <strong>Enabled</strong>.
              </li>
              <li>
                Open <code>chrome://flags/#optimization-guide-on-device-model</code> and set to{" "}
                <strong>Enabled BypassPerfRequirement</strong>, then relaunch Chrome.
              </li>
              <li>
                Check <code>chrome://on-device-internals</code> for model status and click{" "}
                <strong>Re-probe</strong> above.
              </li>
            </ol>
          </details>
        </div>
      )}
    </section>
  );
}

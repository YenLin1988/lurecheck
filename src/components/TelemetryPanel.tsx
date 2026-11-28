import { Activity } from "lucide-react";
import type { TelemetryEvent } from "../types";

interface Props {
  events: TelemetryEvent[];
}

export function TelemetryPanel({ events }: Props) {
  return (
    <section className="panel-card telemetry-card" aria-label="Hybrid Inference Audit Log">
      <div className="card-header">
        <Activity size={18} className="icon-device" />
        <div className="header-grow">
          <h2>Firebase AI Logic Hybrid Inference Proof</h2>
          <p className="muted">
            Live runtime record of every on-device and cloud call, including{" "}
            <code>response.inferenceSource</code>, outbound cloud bytes, and raw PII count.
          </p>
        </div>
        <span className="pill tone-muted tabular">{events.length} events</span>
      </div>

      {events.length === 0 ? (
        <p className="muted small">
          Scan a message to capture live on-device and cloud inference telemetry.
        </p>
      ) : (
        <div className="vault-table-wrap">
          <table className="vault-table">
            <thead>
              <tr>
                <th>Stage</th>
                <th>Firebase Mode</th>
                <th>Inference Source</th>
                <th>Model</th>
                <th>Latency</th>
                <th>Cloud Bytes / Raw PII</th>
              </tr>
            </thead>
            <tbody>
              {events.map((ev) => (
                <tr key={ev.id}>
                  <td>
                    <strong>{ev.stage}</strong>
                    <div className="muted tiny">{ev.detail}</div>
                  </td>
                  <td>
                    <code>{ev.mode}</code>
                  </td>
                  <td>
                    <span
                      className={`pill ${
                        ev.inferenceSource === "on_device"
                          ? "tone-device"
                          : ev.inferenceSource === "in_cloud"
                          ? "tone-cloud"
                          : ev.inferenceSource === "error"
                          ? "tone-danger"
                          : "tone-amber"
                      }`}
                    >
                      {ev.inferenceSource}
                    </span>
                  </td>
                  <td className="mono-cell">{ev.model}</td>
                  <td className="tabular">{ev.durationMs} ms</td>
                  <td className="tabular">
                    {ev.bytesSentToCloud} B / <strong>{ev.rawPiiInCloudPayload} PII</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

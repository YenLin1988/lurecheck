import { useState } from "react";
import { X, KeyRound, Trash2, CheckCircle2 } from "lucide-react";
import {
  getEffectiveFirebaseConfig,
  saveSessionFirebaseConfig,
} from "../lib/firebaseClient";
import type { RuntimeFirebaseConfig } from "../types";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onApplied: () => void;
}

export function FirebaseConfigDrawer({ isOpen, onClose, onApplied }: Props) {
  const existing = getEffectiveFirebaseConfig();
  const [apiKey, setApiKey] = useState(existing?.apiKey ?? "");
  const [projectId, setProjectId] = useState(existing?.projectId ?? "");
  const [appId, setAppId] = useState(existing?.appId ?? "");
  const [authDomain, setAuthDomain] = useState(existing?.authDomain ?? "");
  const [storageBucket, setStorageBucket] = useState(existing?.storageBucket ?? "");
  const [messagingSenderId, setMessagingSenderId] = useState(
    existing?.messagingSenderId ?? ""
  );
  const [appCheckDebugToken, setAppCheckDebugToken] = useState(
    existing?.appCheckDebugToken ?? "true"
  );
  const [recaptchaEnterpriseSiteKey, setRecaptchaEnterpriseSiteKey] = useState(
    existing?.recaptchaEnterpriseSiteKey ?? ""
  );
  const [error, setError] = useState("");

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim() || !projectId.trim() || !appId.trim()) {
      setError("API Key, Project ID, and App ID are required to enable Cloud Gemini calls.");
      return;
    }
    const config: RuntimeFirebaseConfig = {
      apiKey: apiKey.trim(),
      projectId: projectId.trim(),
      appId: appId.trim(),
      authDomain: authDomain.trim() || `${projectId.trim()}.firebaseapp.com`,
      storageBucket: storageBucket.trim() || `${projectId.trim()}.firebasestorage.app`,
      messagingSenderId: messagingSenderId.trim(),
      appCheckDebugToken: appCheckDebugToken.trim() || "true",
      recaptchaEnterpriseSiteKey: recaptchaEnterpriseSiteKey.trim() || undefined,
    };
    saveSessionFirebaseConfig(config);
    setError("");
    onApplied();
    onClose();
  };

  const handleClear = () => {
    saveSessionFirebaseConfig(null);
    setApiKey("");
    setProjectId("");
    setAppId("");
    setAuthDomain("");
    setStorageBucket("");
    setMessagingSenderId("");
    setAppCheckDebugToken("true");
    setRecaptchaEnterpriseSiteKey("");
    onApplied();
    onClose();
  };

  return (
    <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-label="Firebase Setup">
      <div className="drawer-card">
        <div className="drawer-header">
          <div className="drawer-title">
            <KeyRound size={18} />
            <h2>Connect Firebase Project (Session Only)</h2>
          </div>
          <button type="button" className="btn btn-ghost btn-xs" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <p className="muted small">
          Paste your Firebase Web App config and App Check debug token here to test live Cloud
          Gemini + Remote Config without modifying source files. Values stay strictly in{" "}
          <code>sessionStorage</code> for this browser tab and are never committed to Git.
        </p>

        <form className="config-form" onSubmit={handleSave}>
          <label>
            <span>Firebase Project ID *</span>
            <input
              type="text"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              placeholder="my-hybrid-scam-checker"
              required
            />
          </label>
          <label>
            <span>Web API Key *</span>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="AIza..."
              required
            />
          </label>
          <label>
            <span>Web App ID *</span>
            <input
              type="text"
              value={appId}
              onChange={(e) => setAppId(e.target.value)}
              placeholder="1:1234567890:web:abcdef..."
              required
            />
          </label>
          <label>
            <span>App Check Debug Token (UUIDv4 or &quot;true&quot; to auto-log)</span>
            <input
              type="text"
              value={appCheckDebugToken}
              onChange={(e) => setAppCheckDebugToken(e.target.value)}
              placeholder="true or registered UUIDv4 debug token"
            />
          </label>
          <label>
            <span>reCAPTCHA Enterprise Site Key (optional, production)</span>
            <input
              type="text"
              value={recaptchaEnterpriseSiteKey}
              onChange={(e) => setRecaptchaEnterpriseSiteKey(e.target.value)}
              placeholder="Optional for production Hosting"
            />
          </label>
          <div className="two-col-inputs">
            <label>
              <span>Auth Domain (optional)</span>
              <input
                type="text"
                value={authDomain}
                onChange={(e) => setAuthDomain(e.target.value)}
                placeholder="project-id.firebaseapp.com"
              />
            </label>
            <label>
              <span>Messaging Sender ID (optional)</span>
              <input
                type="text"
                value={messagingSenderId}
                onChange={(e) => setMessagingSenderId(e.target.value)}
                placeholder="1234567890"
              />
            </label>
          </div>

          {error && <p className="error-text">{error}</p>}

          <div className="drawer-footer">
            <button type="button" className="btn btn-ghost btn-sm" onClick={handleClear}>
              <Trash2 size={14} />
              <span>Clear Session Config</span>
            </button>
            <button type="submit" className="btn btn-primary btn-sm">
              <CheckCircle2 size={14} />
              <span>Apply &amp; Re-initialize Firebase</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const IGNORE_DIRS = new Set(["node_modules", ".git", ".firebase"]);
const SCAN_EXT_RE = /\.(?:ts|tsx|js|mjs|json|css|html|md|example|txt)$/;
const SCAN_EXACT_NAMES = new Set(["NOTICE", "LICENSE"]);

// Patterns are assembled without embedding literal secret tokens or sensitive terms
// so this script can scan itself and the full Git history with zero exclusions.
const FORBIDDEN_PATTERNS = [
  {
    id: "SEC-GCP-APIKEY",
    label: "Live Google/Firebase API key",
    regex: new RegExp("AI" + "za[0-9A-Za-z_-]{35}"),
  },
  {
    id: "SEC-PRIVATE-KEY",
    label: "Private key PEM header",
    regex: new RegExp("-----BEGIN " + "[A-Z ]*PRIVATE KEY-----"),
  },
  {
    id: "SEC-LOCAL-PATH",
    label: "Hardcoded local user directory path",
    regex: new RegExp("\\/Us" + "ers\\/[a-zA-Z0-9._-]+\\/"),
  },
  {
    id: "SEC-XSS-SINK",
    label: "Raw HTML injection sink",
    regex: new RegExp("dangerously" + "SetInnerHTML"),
    skipInDist: true,
  },
  {
    id: "PII-GOV-ID",
    label: "National ID test pattern",
    regex: /\b[A-Z][12]\d{8}\b/,
  },
];

const violations = [];

function scanContent(relPath, content) {
  const isDist = relPath.startsWith("dist/") || relPath.startsWith("dist\\");
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.skipInDist && isDist) continue;
    if (rule.regex.test(content)) {
      violations.push(`[${rule.id}] ${relPath}: matched ${rule.label}`);
    }
  }
}

function walk(dir) {
  for (const entry of fs.readdirSync(dir)) {
    if (IGNORE_DIRS.has(entry)) continue;
    if (entry === ".env" || entry === ".env.local" || entry.startsWith(".env.production")) {
      violations.push(`[SEC-DOTENV] ${path.relative(ROOT, path.join(dir, entry))}: local env file must not be committed`);
      continue;
    }
    const full = path.join(dir, entry);
    const rel = path.relative(ROOT, full);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      walk(full);
    } else if (SCAN_EXT_RE.test(entry) || SCAN_EXACT_NAMES.has(entry)) {
      const content = fs.readFileSync(full, "utf8");
      scanContent(rel, content);
    }
  }
}

walk(ROOT);

// Scan full Git history with zero path exclusions
if (fs.existsSync(path.join(ROOT, ".git"))) {
  try {
    const gitHistory = execFileSync("git", ["log", "--all", "-p"], {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
    });
    scanContent("<git-history>", gitHistory);
  } catch (err) {
    violations.push(`[GIT-SCAN-ERR] Failed to inspect git history: ${err instanceof Error ? err.message : String(err)}`);
  }
}

if (violations.length > 0) {
  console.error("check:secrets FAILED (" + violations.length + " violation(s)):\n" + violations.join("\n"));
  process.exit(1);
}
console.log(
  "check:secrets PASSED (0 live keys, 0 local paths, 0 raw HTML sinks, 0 .env/git-history leaks; zero self-exclusions)."
);

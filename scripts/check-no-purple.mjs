import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const TARGET_DIRS = ["src", "index.html"];
const FORBIDDEN_PATTERNS = [
  /#(?:8b5cf6|7c3aed|6d28d9|6366f1|4f46e5|a855f7|9333ea|c084fc|d946ef)/i,
  /\b(?:purple|violet|indigo|fuchsia|lavender|magenta)\b/i,
];

const violations = [];

function scanFile(filePath) {
  const content = fs.readFileSync(filePath, "utf8");
  const lines = content.split(/\r?\n/);
  lines.forEach((line, idx) => {
    for (const pattern of FORBIDDEN_PATTERNS) {
      if (pattern.test(line)) {
        violations.push(`${path.relative(ROOT, filePath)}:${idx + 1}: ${line.trim()}`);
      }
    }
  });
}

function walk(target) {
  const full = path.join(ROOT, target);
  if (!fs.existsSync(full)) return;
  const stat = fs.statSync(full);
  if (stat.isFile()) {
    scanFile(full);
    return;
  }
  for (const entry of fs.readdirSync(full)) {
    const next = path.join(target, entry);
    const nextFull = path.join(ROOT, next);
    if (fs.statSync(nextFull).isDirectory()) {
      walk(next);
    } else if (/\.(?:ts|tsx|css|html|svg)$/.test(entry)) {
      scanFile(nextFull);
    }
  }
}

for (const t of TARGET_DIRS) walk(t);

if (violations.length > 0) {
  console.error("check:no-purple FAILED:\n" + violations.join("\n"));
  process.exit(1);
}
console.log("check:no-purple PASSED (0 purple/indigo/violet violations).");

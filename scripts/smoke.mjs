import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const PORT = 4179;
const URL = `http://127.0.0.1:${PORT}/`;

const distDir = path.join(process.cwd(), "dist");
if (!fs.existsSync(distDir)) {
  console.error("dist/ missing; run npm run build first.");
  process.exit(1);
}

const server = spawn(
  "npx",
  ["vite", "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
  { stdio: "pipe" }
);

async function waitForServer(timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(URL);
      if (res.ok) return res;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Preview server did not become ready in time.");
}

try {
  const res = await waitForServer();
  const html = await res.text();
  if (res.status !== 200) throw new Error(`Expected HTTP 200, got ${res.status}`);
  if (!html.includes("Scam Shield")) {
    throw new Error("Expected HTML to include 'Scam Shield'");
  }
  const assetsDir = path.join(distDir, "assets");
  const jsFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith(".js"));
  if (jsFiles.length === 0) throw new Error("No built JS assets found in dist/assets.");
  const combinedJs = jsFiles
    .map((f) => fs.readFileSync(path.join(assetsDir, f), "utf8"))
    .join("\n");
  if (!combinedJs.includes("only_on_device") || !combinedJs.includes("only_in_cloud")) {
    throw new Error("Built bundle missing Firebase AI Logic hybrid InferenceMode constants.");
  }
  if (/AIza[0-9A-Za-z_-]{35}/.test(combinedJs)) {
    throw new Error("Live API key pattern detected in production bundle!");
  }
  console.log(
    `smoke PASSED: HTTP 200 at ${URL}, Scam Shield + Firebase AI Logic hybrid modes verified in bundle (${jsFiles.length} JS asset(s)).`
  );
} finally {
  server.kill("SIGTERM");
}

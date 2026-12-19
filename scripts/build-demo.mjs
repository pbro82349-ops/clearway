// Builds the static GitHub Pages demo into ./out.
// The server routes in app/api can't be exported, so they're moved aside during the build
// (lib/demoApi.ts answers those requests in the browser instead), then put back.
import { execSync } from "node:child_process";
import { existsSync, renameSync, writeFileSync } from "node:fs";

const api = "app/api";
const parked = "api-parked";
if (existsSync(api)) renameSync(api, parked);
try {
  execSync("next build", { stdio: "inherit", env: { ...process.env, STATIC_DEMO: "1" } });
  writeFileSync("out/.nojekyll", "");
} finally {
  if (existsSync(parked)) renameSync(parked, api);
}

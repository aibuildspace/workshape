import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";

if (Number(process.versions.node.split(".")[0]) < 24) throw new Error("Browser tests require Node 24 or later.");
const directory = await mkdtemp(join(tmpdir(), "workshape-browser-"));
const port = await new Promise<number>((resolve, reject) => {
  const server = createServer();
  server.on("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const address = server.address();
    if (!address || typeof address === "string") return reject(new Error("No test port"));
    server.close(() => resolve(address.port));
  });
});
// Next reads .env files too: explicit empty values prevent fallback to live credentials.
const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
  WORKSHAPE_DB: join(directory, "fixture.sqlite"), WORKSHAPE_E2E_DIRECTORY: directory,
  WORKSHAPE_E2E_PORT: String(port), WORKSHAPE_PUBLIC_URL: "", WORKSHAPE_DEV_LAUNCHER: "",
  OPENAI_API_KEY: "", WORKSHAPE_JEV_API_KEY: "", WORKSHAPE_CREDENTIAL_KEY: randomBytes(32).toString("base64") };
let child: ReturnType<typeof spawn> | undefined;
const stop = () => child?.kill("SIGTERM");
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
function run(command: string, args: string[]) {
  return new Promise<number>((resolve, reject) => {
    const running = spawn(command, args, { env, stdio: "inherit" });
    child = running;
    running.once("error", reject);
    running.once("exit", (code) => resolve(code ?? 1));
  });
}
try {
  const build = await run("npm", ["run", "build"]);
  process.exitCode = build || await run(process.execPath, ["node_modules/@playwright/test/cli.js", "test", ...process.argv.slice(2)]);
} finally {
  await rm(directory, { recursive: true, force: true });
}

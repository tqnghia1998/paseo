#!/usr/bin/env node
import path from "node:path";
import module from "node:module";
import { prepareCommunityPlugins } from "./paseo-web-plugins.mjs";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import { execFileSync } from "node:child_process";

// Keep the host-only capability out of extraction tools, providers and PTYs.
// Capture before importing the daemon: imports can snapshot process.env.
const worktreeCleanupToken = process.env.PASEO_WORKTREE_CLEANUP_TOKEN;
delete process.env.PASEO_WORKTREE_CLEANUP_TOKEN;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function parseArgs(args) {
  let port = 6768;
  let host = "127.0.0.1";
  let home = null;
  let cleanupWorktrees = null;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--port" || arg === "-p") {
      port = parseInt(args[++i], 10);
    } else if (arg.startsWith("--port=")) {
      port = parseInt(arg.slice("--port=".length), 10);
    } else if (arg === "--host" || arg === "-h") {
      host = args[++i];
    } else if (arg.startsWith("--host=")) {
      host = arg.slice("--host=".length);
    } else if (arg === "--home" || arg === "--data-dir") {
      home = args[++i];
    } else if (arg.startsWith("--home=")) {
      home = arg.slice("--home=".length);
    } else if (arg.startsWith("--cleanup-worktrees=")) {
      cleanupWorktrees = JSON.parse(arg.slice("--cleanup-worktrees=".length));
    }
  }

  if (
    cleanupWorktrees !== null &&
    (!Array.isArray(cleanupWorktrees) ||
      cleanupWorktrees.some(
        (targetPath) => typeof targetPath !== "string" || !path.isAbsolute(targetPath),
      ))
  ) {
    throw new Error("--cleanup-worktrees must be a JSON array of absolute paths");
  }
  return { port, host, home, cleanupWorktrees };
}

function resolveHomePath(raw) {
  if (raw === "~") return path.resolve(os.homedir());
  const expanded = raw.startsWith("~/") ? path.join(os.homedir(), raw.slice(2)) : raw;
  return path.resolve(expanded);
}

const { port, host, home: customHome, cleanupWorktrees } = parseArgs(process.argv.slice(2));
const home = resolveHomePath(customHome || path.join(os.homedir(), ".paseo-web"));

// Keep process.env.PASEO_HOME aligned with --home before importing server.mjs so
// daemon modules that read resolvePaseoHome() (e.g. provider-image-output's
// paseo-attachments dir) match config.paseoHome and plugin workers.
process.env.PASEO_HOME = home;

// Enable persistent V8 bytecode cache before loading the 24 MB daemon bundle so
// both server.mjs and forked worker/plugin processes skip cold JS parsing.
if (!cleanupWorktrees || fs.existsSync(home)) {
  const compileCacheDir = process.env.NODE_COMPILE_CACHE || path.join(home, ".compile-cache");
  process.env.NODE_COMPILE_CACHE = compileCacheDir;
  try {
    fs.mkdirSync(compileCacheDir, { recursive: true });
    module.enableCompileCache?.(compileCacheDir);
  } catch {}
}

// Embedded Vibing mode: loopback-only, no relay, no local speech/voice runtime.
process.env.PASEO_DICTATION_ENABLED = "false";
process.env.PASEO_VOICE_MODE_ENABLED = "false";
process.env.PASEO_AUTH_REQUIRED = "false";
process.env.PASEO_RELAY_ENABLED = "false";

// Auto-extract runtime native modules if bundled as runtime-node-modules.tgz.
const bundledNodeModulesRoot = path.join(__dirname, "node_modules");
const bundledArchive = path.join(__dirname, "runtime-node-modules.tgz");
const requiredRuntimePackages = [
  "node-pty",
  "typescript",
  "esbuild",
  `@esbuild/${process.platform}-${process.arch}`,
];

if (
  fs.existsSync(bundledArchive) &&
  requiredRuntimePackages.some(
    (packageName) => !fs.existsSync(path.join(bundledNodeModulesRoot, packageName)),
  )
) {
  fs.mkdirSync(bundledNodeModulesRoot, { recursive: true });
  execFileSync("tar", ["-xzf", bundledArchive, "-C", bundledNodeModulesRoot], {
    stdio: "ignore",
  });
}

// Point web UI directory to bundled web-ui
const webUiDist = path.join(__dirname, "web-ui");
if (fs.existsSync(webUiDist)) {
  process.env.PASEO_WEB_UI_DIST_DIR = webUiDist;
}

// Import server entrypoint
const serverModulePath = path.join(__dirname, "server.mjs");
const {
  createPaseoDaemon,
  loadConfig,
  createRootLogger,
  readPersistedConfig,
  savePersistedConfig,
} = await import(`file://${serverModulePath}`);

if (!cleanupWorktrees)
  prepareCommunityPlugins({
    home,
    sourceRoot: path.join(__dirname, "community-plugins"),
    readPersistedConfig,
    savePersistedConfig,
  });

const config = loadConfig(home, {
  cli: {
    listen: `${host}:${port}`,
    webUiEnabled: true,
  },
  env: {
    PASEO_AUTH_REQUIRED: "false",
    PASEO_DICTATION_ENABLED: "false",
    PASEO_RELAY_ENABLED: "false",
    PASEO_VOICE_MODE_ENABLED: "false",
    ...(fs.existsSync(webUiDist) ? { PASEO_WEB_UI_DIST_DIR: webUiDist } : {}),
  },
});

const logger = createRootLogger({ level: "info", format: "pretty" });
const daemon = await createPaseoDaemon({ ...config, worktreeCleanupToken }, logger, {
  lazyTerminalWorker: true,
  disableSpeech: true,
  disableScriptHealthMonitor: true,
  disableHubRelationships: true,
  disableBackgroundGitPolling: true,
  managedMissingWorkspaceRoot:
    process.env.PASEO_MANAGED_WORKSPACES_DIR ?? process.env.PASEO_CHIEF_WORKDIR,
});
if (cleanupWorktrees) {
  await daemon.cleanupWorktrees(cleanupWorktrees);
  await daemon.stop().catch(() => undefined);
  process.exit(0);
}

await daemon.start();

const listenTarget = daemon.getListenTarget() || { host, port };
console.log(`[Paseo] Paseo Web UI is running at http://${listenTarget.host}:${listenTarget.port}`);

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  console.log("[Paseo] Shutting down Paseo Web UI server...");
  try {
    await daemon.stop();
  } catch (err) {
    console.error("[Paseo] Error during shutdown:", err);
  }
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

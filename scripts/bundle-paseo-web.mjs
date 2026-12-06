import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { execSync } from "node:child_process";
import esbuild from "esbuild";
import { communityPluginIds } from "./paseo-web-plugins.mjs";

const ROOT_DIR = process.cwd();
const SHERPA_PLATFORM = process.platform === "win32" ? "win" : process.platform;
const DEST_DIR = path.resolve(
  process.env.PASEO_WEB_DEST_DIR ??
    path.join(ROOT_DIR, "..", "space-app-vibing", "scripts", "paseo-web"),
);

async function copyRunner() {
  for (const file of ["paseo-web.js", "paseo-web-plugins.mjs"])
    fs.copyFileSync(path.join(ROOT_DIR, "scripts", file), path.join(DEST_DIR, file));
  // The planner runs beside the flattened daemon; bundle ws so it does not
  // depend on a consumer checkout's node_modules or the native runtime archive.
  await esbuild.build({
    entryPoints: ["scripts/mock-planner.mjs"],
    bundle: true,
    platform: "node",
    target: "node20",
    format: "esm",
    outfile: path.join(DEST_DIR, "mock-planner.mjs"),
    external: ["bufferutil", "utf-8-validate"],
    banner: {
      js: "import { createRequire as __plannerRequire } from 'node:module'; const require = __plannerRequire(import.meta.url);",
    },
  });
}

function copyCommunityPlugins() {
  const destination = path.join(DEST_DIR, "community-plugins");
  fs.rmSync(destination, { recursive: true, force: true });
  for (const id of communityPluginIds) {
    fs.cpSync(path.join(ROOT_DIR, "plugins", id), path.join(destination, id), {
      recursive: true,
      filter: (source) =>
        path.basename(source) !== "tsconfig.json" && !/\.test\.[cm]?[jt]sx?$/.test(source),
    });
  }
}

// Addon-only refreshes reuse the daemon, embedded UI, and native runtime.
if (process.argv.includes("--addons-only")) {
  if (!fs.existsSync(path.join(DEST_DIR, "server.mjs"))) {
    throw new Error("--addons-only requires an existing standalone bundle");
  }
  copyCommunityPlugins();
  fs.copyFileSync(
    path.join(ROOT_DIR, "scripts", "paseo-web-plugins.mjs"),
    path.join(DEST_DIR, "paseo-web-plugins.mjs"),
  );
  console.log("Updated Paseo Web addons in", DEST_DIR);
  process.exit(0);
}

// Runner-only fixes do not need to rebuild or replace the daemon and embedded UI.
if (process.argv.includes("--runner-only")) {
  if (!fs.existsSync(path.join(DEST_DIR, "server.mjs"))) {
    throw new Error("--runner-only requires an existing standalone bundle");
  }
  await copyRunner();
  console.log("Updated paseo-web runner in", DEST_DIR);
  process.exit(0);
}

// Packaging-only repairs can reuse the already-compiled server without rebuilding the UI.
const serverOnly = process.argv.includes("--server-only");
if (!serverOnly) {
  console.log("1. Building frontend web UI...");
  execSync("node scripts/build-daemon-web-ui.mjs", {
    cwd: ROOT_DIR,
    stdio: "inherit",
    env: { ...process.env, EXPO_PUBLIC_PASEO_EMBEDDED_FOCUS: "true" },
  });

  console.log("2. Building server TypeScript...");
  execSync("npm run build:server", { cwd: ROOT_DIR, stdio: "inherit" });
}

console.log("3. Bundling server backend with esbuild...");
fs.mkdirSync(DEST_DIR, { recursive: true });
await copyRunner();

const serverPackageJson = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, "packages/server/package.json"), "utf8"),
);
fs.writeFileSync(
  path.join(DEST_DIR, "package.json"),
  JSON.stringify(
    {
      name: serverPackageJson.name,
      version: serverPackageJson.version,
      type: "module",
      private: true,
    },
    null,
    2,
  ) + "\n",
);

// Bundle server entrypoint
await esbuild.build({
  entryPoints: ["packages/server/dist/server/server/exports.js"],
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  outfile: path.join(DEST_DIR, "server.mjs"),
  plugins: [
    {
      name: "standalone-terminal-worker-location",
      setup(build) {
        build.onLoad({ filter: /[/\\]terminal-worker-runtime\.js$/ }, ({ path: modulePath }) => {
          const source = fs.readFileSync(modulePath, "utf8");
          const original = 'new URL("../terminal-worker/", import.meta.url)';
          if (!source.includes(original)) {
            throw new Error("Terminal worker location changed; update standalone packaging");
          }
          return {
            contents: source.replace(original, 'new URL("./terminal-worker/", import.meta.url)'),
            loader: "js",
          };
        });
      },
    },
  ],
  banner: {
    js: `
import { createRequire as __createRequire } from 'node:module';
import { fileURLToPath as __fileURLToPath } from 'node:url';
import { dirname as __dirnameFn } from 'node:path';
const require = __createRequire(import.meta.url);
const __filename = __fileURLToPath(import.meta.url);
const __dirname = __dirnameFn(__filename);
`,
  },
  external: [
    "node-pty",
    "fsevents",
    "classic-level",
    "bufferutil",
    "utf-8-validate",
    "sherpa-onnx-node",
  ],
});

// The inlined Photon loader reads its WASM from the flattened daemon's directory.
const serverRequire = createRequire(path.join(ROOT_DIR, "packages/server/package.json"));
const photonDirectory = path.dirname(serverRequire.resolve("@silvia-odwyer/photon-node"));
fs.copyFileSync(
  path.join(photonDirectory, "photon_rs_bg.wasm"),
  path.join(DEST_DIR, "photon_rs_bg.wasm"),
);
fs.copyFileSync(path.join(photonDirectory, "LICENSE.md"), path.join(DEST_DIR, "photon-LICENSE.md"));

// The upstream worker is self-contained and is copied into each home's private runtime.
const terminalWorkerDest = path.join(DEST_DIR, "terminal-worker");
fs.rmSync(terminalWorkerDest, { recursive: true, force: true });
fs.cpSync(path.join(ROOT_DIR, "packages/server/dist/server/terminal-worker"), terminalWorkerDest, {
  recursive: true,
});
fs.rmSync(path.join(DEST_DIR, "terminal-worker-process.js"), { force: true });
// Plugin runtime and compiler workers both resolve beside the flattened server.
for (const [entry, output] of [
  ["packages/server/dist/server/server/plugins/plugin-process.js", "plugin-process.js"],
  ["packages/server/dist/server/server/plugins/compiler-worker.js", "compiler-worker.js"],
]) {
  await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    platform: "node",
    target: "node20",
    format: "esm",
    outfile: path.join(DEST_DIR, output),
    banner: {
      js: `
import { createRequire as __createRequire } from 'node:module';
import { fileURLToPath as __fileURLToPath } from 'node:url';
import { dirname as __dirnameFn } from 'node:path';
const require = __createRequire(import.meta.url);
const __filename = __fileURLToPath(import.meta.url);
const __dirname = __dirnameFn(__filename);
`,
    },
    external: [
      "node-pty",
      "fsevents",
      "classic-level",
      "bufferutil",
      "utf-8-validate",
      "sherpa-onnx-node",
    ],
  });
}

console.log("4. Copying bundled OpenCode bridge plugins...");
// The flattened daemon resolves both bridge versions beside server.mjs.
for (const artifact of [
  "bridge-plugin.bundle.mjs",
  "v2/bridge-plugin.bundle.mjs",
  "v2/state.mjs",
]) {
  const destination = path.join(DEST_DIR, artifact);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(
    path.join(ROOT_DIR, "packages/server/dist/server/server/agent/providers/opencode", artifact),
    destination,
  );
}

const builtinPluginsDest = path.join(DEST_DIR, "builtin-plugins");
const builtinPluginsSrc = path.join(ROOT_DIR, "packages/server/dist/server/builtin-plugins");
// Ship only the daemon's built-in list; other plugins/ entries stay checkout-only.
const { builtinPlugins } = await import(
  pathToFileURL(path.join(ROOT_DIR, "packages/server/dist/server/server/plugins/builtin/index.js"))
    .href
);
const shippedBuiltinEntries = new Set(["", "package.json", ...builtinPlugins]);
fs.rmSync(builtinPluginsDest, { recursive: true, force: true });
fs.cpSync(builtinPluginsSrc, builtinPluginsDest, {
  recursive: true,
  filter: (source) =>
    path.basename(source) !== "tsconfig.json" &&
    shippedBuiltinEntries.has(path.relative(builtinPluginsSrc, source).split(path.sep)[0]),
});

if (serverOnly) {
  console.log("Updated standalone server, workers, and built-in plugins in", DEST_DIR);
  process.exit(0);
}

await esbuild.build({
  entryPoints: ["packages/server/dist/server/server/speech/providers/local/worker-process.js"],
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  outfile: path.join(DEST_DIR, "worker-process.js"),
  banner: {
    js: `
import { createRequire as __createRequire } from 'node:module';
import { fileURLToPath as __fileURLToPath } from 'node:url';
import { dirname as __dirnameFn } from 'node:path';
const require = __createRequire(import.meta.url);
const __filename = __fileURLToPath(import.meta.url);
const __dirname = __dirnameFn(__filename);
`,
  },
  external: ["sherpa-onnx-node"],
});
fs.writeFileSync(
  path.join(DEST_DIR, "worker-process.js"),
  fs.readFileSync(path.join(DEST_DIR, "worker-process.js"), "utf8").replace(/[\t ]+$/gm, ""),
);

console.log("5. Copying static web-ui assets...");
// Bundled terminal modules resolve these files beside server.mjs and the terminal worker.
const shellIntegrationDest = path.join(DEST_DIR, "shell-integration");
fs.rmSync(shellIntegrationDest, { recursive: true, force: true });
fs.cpSync(
  path.join(ROOT_DIR, "packages/server/dist/server/terminal/shell-integration"),
  shellIntegrationDest,
  { recursive: true },
);
copyCommunityPlugins();
const webUiSrc = path.join(ROOT_DIR, "packages/server/dist/server/web-ui");
const webUiDest = path.join(DEST_DIR, "web-ui");
fs.rmSync(webUiDest, { recursive: true, force: true });
// Standalone Vibing serves web-ui only over loopback; raw files avoid shipping .br/.gz duplicates.
fs.cpSync(webUiSrc, webUiDest, {
  recursive: true,
  filter: (source) => !source.endsWith(".br") && !source.endsWith(".gz"),
});

console.log("6. Packaging runtime native modules...");
const runtimeNmTmp = path.join(DEST_DIR, "runtime-nm-temp");
fs.rmSync(runtimeNmTmp, { recursive: true, force: true });
fs.mkdirSync(runtimeNmTmp, { recursive: true });

const nodePtySrc = [
  path.join(ROOT_DIR, "node_modules/node-pty"),
  path.join(ROOT_DIR, "packages/server/node_modules/node-pty"),
].find((candidate) => fs.existsSync(candidate));
if (!nodePtySrc) {
  throw new Error("Could not find the node-pty runtime package");
}
const hostPrebuildDir = `${process.platform}-${process.arch}`;
fs.cpSync(nodePtySrc, path.join(runtimeNmTmp, "node-pty"), {
  recursive: true,
  filter: (source) => {
    const rel = path.relative(nodePtySrc, source);
    if (!rel) return true;
    const parts = rel.split(path.sep);
    if (source.endsWith(".pdb") || source.endsWith(".map")) return false;
    if (parts[0] === "src" || parts[0] === "deps" || parts[0] === "scripts") return false;
    if (parts[0] === "binding.gyp" || parts[0] === "README.md") return false;
    if (process.platform !== "win32" && parts[0] === "third_party") return false;
    if (parts[0] === "prebuilds" && parts.length >= 2 && parts[1] !== hostPrebuildDir) return false;
    return true;
  },
});

const TS_PRUNED_LOCALES = new Set([
  "cs",
  "de",
  "es",
  "fr",
  "it",
  "ja",
  "ko",
  "pl",
  "pt-br",
  "ru",
  "tr",
  "zh-cn",
  "zh-tw",
]);
const TS_PRUNED_LIB_FILES = new Set([
  "_tsc.js",
  "tsc.js",
  "tsserver.js",
  "_tsserver.js",
  "tsserverlibrary.js",
  "tsserverlibrary.d.ts",
  "typingsInstaller.js",
  "watchGuard.js",
  "cancellationToken.js",
  "protocol.d.ts",
]);

const sherpaPackage = "sherpa-onnx-node";
const sherpaPlatformPackage = `sherpa-onnx-${SHERPA_PLATFORM}-${process.arch}`;
for (const packageName of [
  sherpaPackage,
  sherpaPlatformPackage,
  "typescript",
  "esbuild",
  `@esbuild/${process.platform}-${process.arch}`,
]) {
  const source = path.join(ROOT_DIR, "node_modules", packageName);
  if (!fs.existsSync(source)) {
    throw new Error(`Could not find the ${packageName} runtime package`);
  }
  fs.cpSync(source, path.join(runtimeNmTmp, packageName), {
    recursive: true,
    filter:
      packageName === "typescript"
        ? (entryPath) => {
            const rel = path.relative(source, entryPath);
            if (!rel) return true;
            const parts = rel.split(path.sep);
            if (parts[0] === "bin") return false;
            if (parts[0] === "lib" && parts.length >= 2) {
              if (TS_PRUNED_LOCALES.has(parts[1]) || TS_PRUNED_LIB_FILES.has(parts[1])) {
                return false;
              }
            }
            return true;
          }
        : (entryPath) => !entryPath.endsWith(".map"),
  });
}

// sherpa-onnx ships libonnxruntime.dylib and libonnxruntime.<ver>.dylib as byte-identical copies
// (~35 MB each); replace the unversioned duplicate with a symlink so tar stores it once.
const sherpaPlatformDir = path.join(runtimeNmTmp, sherpaPlatformPackage);
if (fs.existsSync(sherpaPlatformDir)) {
  const unversioned = path.join(sherpaPlatformDir, "libonnxruntime.dylib");
  const versionedName = fs
    .readdirSync(sherpaPlatformDir)
    .find((name) => /^libonnxruntime\.\d+.*\.dylib$/.test(name));
  if (versionedName && fs.existsSync(unversioned)) {
    const versioned = path.join(sherpaPlatformDir, versionedName);
    const hashFile = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
    if (
      !fs.lstatSync(unversioned).isSymbolicLink() &&
      fs.statSync(unversioned).size === fs.statSync(versioned).size &&
      hashFile(unversioned) === hashFile(versioned)
    ) {
      fs.rmSync(unversioned);
      fs.symlinkSync(versionedName, unversioned);
    }
  }
}

// Zero mtimes so repeated builds produce a byte-identical archive (cpSync stamps copies with
// "now", which tar bakes in and made every rebuild churn the committed tgz). lutimes so symlink
// entries are stamped without following them.
const ZERO_TIME = new Date(0);
const zeroMtimes = (dir) => {
  fs.utimesSync(dir, ZERO_TIME, ZERO_TIME);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) zeroMtimes(entryPath);
    else fs.lutimesSync(entryPath, ZERO_TIME, ZERO_TIME);
  }
};
zeroMtimes(runtimeNmTmp);
// gzip:!timestamp drops the current time from the gzip header, which bsdtar stamps in and
// which made even mtime-zeroed rebuilds produce different bytes.
execSync(
  `tar --options='gzip:!timestamp' -czf "${path.join(
    DEST_DIR,
    "runtime-node-modules.tgz",
  )}" -C "${runtimeNmTmp}" .`,
);
fs.rmSync(runtimeNmTmp, { recursive: true, force: true });
// Drop any stale unpacked node_modules beside the bundle so the next launch extracts the fresh archive.
fs.rmSync(path.join(DEST_DIR, "node_modules"), { recursive: true, force: true });

console.log("Done bundling paseo-web into", DEST_DIR);

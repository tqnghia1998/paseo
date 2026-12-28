import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import {
  copyFileSync,
  cpSync,
  readdirSync,
  renameSync,
  lstatSync,
  statSync,
  symlinkSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createTestPaseoDaemon } from "../packages/server/dist/server/server/test-utils/paseo-daemon.js";
import { readMockPlannerCatalog } from "./mock-planner.mjs";
import {
  createTestAgentClient,
  createTestAgentClients,
} from "../packages/server/dist/server/server/test-utils/fake-agent-client.js";
import {
  readPersistedConfig,
  savePersistedConfig,
} from "../packages/server/dist/server/server/persisted-config.js";

test("mock planner catalog includes configured providers over the daemon connection", async () => {
  const providerOverrides = {
    "mock-codex": {
      extends: "codex",
      label: "Mock Codex",
    },
  };
  const daemon = await createTestPaseoDaemon({
    providerOverrides,
    agentClients: {
      ...createTestAgentClients(),
      pi: createTestAgentClient("pi"),
      copilot: createTestAgentClient("copilot"),
      omp: createTestAgentClient("omp"),
      "mock-codex": createTestAgentClient("mock-codex"),
    },
  });
  try {
    const entries = await readMockPlannerCatalog(daemon.port, providerOverrides);
    assert.deepEqual(
      entries
        .filter((entry) => entry.provider === "mock-codex")
        .map((entry) => ({
          provider: entry.provider,
          status: entry.status,
          models: entry.models.map((model) => model.id),
        })),
      [{ provider: "mock-codex", status: "ready", models: ["test-model", "test-model-alt"] }],
    );
  } finally {
    await daemon.close();
  }
});

test("runner keeps cleanup capability out of external commands and Bash sessions", () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "paseo-runner-token-"));
  const token = "cleanup-regression-canary";
  const require = createRequire(new URL("../packages/server/package.json", import.meta.url));
  try {
    copyFileSync(
      path.join(import.meta.dirname, "paseo-web.js"),
      path.join(directory, "paseo-web.mjs"),
    );
    copyFileSync(
      path.join(import.meta.dirname, "paseo-web-plugins.mjs"),
      path.join(directory, "paseo-web-plugins.mjs"),
    );
    // This adapter probes import-time inheritance, before daemon construction.
    writeFileSync(
      path.join(directory, "server.mjs"),
      `
import { execFileSync } from "node:child_process";
import pty from ${JSON.stringify(require.resolve("node-pty"))};
const external = execFileSync(process.execPath, ["-e",
  "process.stdout.write(process.env.PASEO_WORKTREE_CLEANUP_TOKEN ?? 'absent')"
], { encoding: "utf8" });
const bash = execFileSync("bash", ["--noprofile", "--norc", "-c",
  'printf "%s" "\${PASEO_WORKTREE_CLEANUP_TOKEN-absent}"'
], { encoding: "utf8" });
const bashSession = await new Promise((resolve, reject) => {
  const terminal = pty.spawn("bash", ["--noprofile", "--norc", "-i"], {
    cwd: ${JSON.stringify(directory)}, env: { ...process.env, PS1: "" },
    cols: 200, rows: 24,
  });
  let output = "";
  const timer = setTimeout(() => {
    terminal.kill();
    reject(new Error("Bash PTY timed out"));
  }, 5000);
  terminal.onData(data => { output += data; });
  terminal.onExit(() => {
    clearTimeout(timer);
    resolve(output);
  });
  terminal.write('printf "TOKEN_RESULT=%s\\\\n" "\${PASEO_WORKTREE_CLEANUP_TOKEN-absent}"; exit\\r');
});
export const loadConfig = () => ({});
export const createRootLogger = () => ({});
export async function createPaseoDaemon(config) {
  console.log(JSON.stringify({
    external, bash, bashSession, token: config.worktreeCleanupToken,
    inherited: process.env.PASEO_WORKTREE_CLEANUP_TOKEN ?? "absent",
  }));
  return {
    start: async () => {},
    getListenTarget: () => ({ host: "127.0.0.1", port: 0 }),
  };
}
`,
    );
    const output = execFileSync(process.execPath, [path.join(directory, "paseo-web.mjs")], {
      env: { ...process.env, PASEO_WORKTREE_CLEANUP_TOKEN: token },
      encoding: "utf8",
      timeout: 10_000,
    });
    const { bashSession, ...result } = JSON.parse(output.split("\n")[0]);
    assert.match(bashSession, /TOKEN_RESULT=absent\r?\n/);
    assert.ok(!bashSession.includes(token));
    assert.deepEqual(result, {
      external: "absent",
      bash: "absent",
      token,
      inherited: "absent",
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("runner-only bundling preserves existing backend and UI artifacts", () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "paseo-runner-build-"));
  try {
    writeFileSync(path.join(directory, "server.mjs"), "existing backend");
    writeFileSync(path.join(directory, "ui-canary"), "existing UI");
    execFileSync(process.execPath, ["scripts/bundle-paseo-web.mjs", "--runner-only"], {
      cwd: path.join(import.meta.dirname, ".."),
      env: { ...process.env, PASEO_WEB_DEST_DIR: directory },
      timeout: 10_000,
    });
    assert.equal(readFileSync(path.join(directory, "server.mjs"), "utf8"), "existing backend");
    assert.equal(readFileSync(path.join(directory, "ui-canary"), "utf8"), "existing UI");
    assert.equal(
      readFileSync(path.join(directory, "paseo-web.js"), "utf8"),
      readFileSync(path.join(import.meta.dirname, "paseo-web.js"), "utf8"),
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("server-only packaging refreshes built-ins and workers without replacing the UI", () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "paseo-server-package-"));
  try {
    writeFileSync(path.join(directory, "server.mjs"), "old backend");
    writeFileSync(path.join(directory, "terminal-worker-process.js"), "obsolete worker");
    writeFileSync(path.join(directory, "ui-canary"), "existing UI");
    const builtinPluginsDir = path.join(directory, "builtin-plugins");
    mkdirSync(path.join(builtinPluginsDir, "obsolete-plugin"), { recursive: true });
    execFileSync(process.execPath, ["scripts/bundle-paseo-web.mjs", "--server-only"], {
      cwd: path.join(import.meta.dirname, ".."),
      env: { ...process.env, PASEO_WEB_DEST_DIR: directory },
      timeout: 30_000,
    });
    assert.match(
      readFileSync(path.join(directory, "server.mjs"), "utf8"),
      /new URL\("\.\/terminal-worker\/", import\.meta\.url\)/,
    );
    assert.ok(existsSync(path.join(directory, "terminal-worker", "terminal-worker.mjs")));
    assert.ok(existsSync(path.join(directory, "plugin-process.js")));
    assert.ok(existsSync(path.join(directory, "compiler-worker.js")));
    assert.deepEqual(readdirSync(builtinPluginsDir).sort(), [
      "ais-switch-usage-source",
      "antigravity-provider",
      "codex-usage-source",
      "package.json",
      "paseo-bots",
      "reply-followups",
      "space-app-vibing-theme",
    ]);
    for (const artifact of [
      "bridge-plugin.bundle.mjs",
      "v2/bridge-plugin.bundle.mjs",
      "v2/state.mjs",
    ]) {
      assert.deepEqual(
        readFileSync(path.join(directory, artifact)),
        readFileSync(
          path.join(
            import.meta.dirname,
            "../packages/server/dist/server/server/agent/providers/opencode",
            artifact,
          ),
        ),
      );
    }
    assert.ok(
      existsSync(path.join(directory, "terminal-worker", "shell-integration", "zsh", ".zshenv")),
    );
    assert.ok(!existsSync(path.join(directory, "terminal-worker-process.js")));
    assert.equal(readFileSync(path.join(directory, "ui-canary"), "utf8"), "existing UI");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("community plugins install once as ordinary directory sources and respect removal and disablement", async () => {
  const { prepareCommunityPlugins } = await import("./paseo-web-plugins.mjs");
  const root = mkdtempSync(path.join(os.tmpdir(), "paseo-installed-plugins-"));
  try {
    const home = path.join(root, "home");
    const sourceRoot = path.join(root, "sources");
    mkdirSync(home);
    for (const id of ["better-paseo", "shell-yeah"]) {
      mkdirSync(path.join(sourceRoot, id), { recursive: true });
      writeFileSync(path.join(sourceRoot, id, "paseo-plugin.json"), JSON.stringify({ id }));
    }
    writeFileSync(
      path.join(home, "config.json"),
      JSON.stringify({
        version: 1,
        pluginsEnabled: false,
        log: { level: "warn" },
      }),
    );
    prepareCommunityPlugins({
      home,
      sourceRoot,
      readPersistedConfig,
      savePersistedConfig,
    });
    const configPath = path.join(home, "config.json");
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    assert.equal(config.pluginsEnabled, false);
    assert.equal(config.log.level, "warn");
    for (const id of ["better-paseo", "shell-yeah"]) {
      assert.equal(config.plugins[id].source, "directory");
      assert.equal(config.plugins[id].enabled, true);
      assert.ok(existsSync(path.join(config.plugins[id].path, "paseo-plugin.json")));
    }
    delete config.plugins["better-paseo"];
    config.plugins["shell-yeah"].enabled = false;
    writeFileSync(configPath, JSON.stringify(config));
    prepareCommunityPlugins({
      home,
      sourceRoot,
      readPersistedConfig,
      savePersistedConfig,
    });
    assert.deepEqual(JSON.parse(readFileSync(configPath, "utf8")), config);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("homes bootstrapped by the legacy marker receive only newly bundled community plugins", async () => {
  const { prepareCommunityPlugins } = await import("./paseo-web-plugins.mjs");
  const root = mkdtempSync(path.join(os.tmpdir(), "paseo-installed-plugins-"));
  try {
    const home = path.join(root, "home");
    const sourceRoot = path.join(root, "sources");
    mkdirSync(home);
    for (const id of ["better-paseo", "annotations", "genui", "paseo-recap"]) {
      mkdirSync(path.join(sourceRoot, id), { recursive: true });
      writeFileSync(path.join(sourceRoot, id, "paseo-plugin.json"), JSON.stringify({ id }));
    }
    const configPath = path.join(home, "config.json");
    // Beautiful Chat was removed and Recap was installed separately before the upgrade.
    const recap = {
      source: "directory",
      path: "/elsewhere/paseo-recap",
      enabled: false,
    };
    writeFileSync(
      configPath,
      JSON.stringify({
        version: 1,
        plugins: {
          annotations: { source: "directory", path: "/a", enabled: false },
          "paseo-recap": recap,
        },
      }),
    );
    writeFileSync(path.join(home, ".vibing-community-plugins-v1"), "1\n");
    prepareCommunityPlugins({
      home,
      sourceRoot,
      readPersistedConfig,
      savePersistedConfig,
    });
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    assert.equal(config.plugins["beautiful-chat"], undefined);
    assert.equal(config.plugins.annotations.enabled, false);
    assert.deepEqual(config.plugins["paseo-recap"], recap);
    assert.equal(config.plugins.genui.source, "directory");
    assert.equal(config.plugins.genui.enabled, true);
    // Without Beautiful Chat, its replacement is offered.
    assert.equal(config.plugins["better-paseo"].enabled, true);

    delete config.plugins.genui;
    writeFileSync(configPath, JSON.stringify(config));
    prepareCommunityPlugins({
      home,
      sourceRoot,
      readPersistedConfig,
      savePersistedConfig,
    });
    assert.deepEqual(JSON.parse(readFileSync(configPath, "utf8")), config);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

function communityHome(root, ids) {
  const home = path.join(root, "home");
  const sourceRoot = path.join(root, "sources");
  mkdirSync(home);
  for (const id of ids) {
    mkdirSync(path.join(sourceRoot, id), { recursive: true });
    writeFileSync(path.join(sourceRoot, id, "paseo-plugin.json"), JSON.stringify({ id }));
  }
  return { home, sourceRoot, configPath: path.join(home, "config.json") };
}

function installRetiredPlugin(home, id, location = "installed-plugins") {
  const directory =
    location === "plugin-upgrades"
      ? path.join(home, "plugin-upgrades", id, "rev-hash")
      : path.join(home, "installed-plugins", id);
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, "paseo-plugin.json"), JSON.stringify({ id }));
  return directory;
}

for (const [retiredId, location, offered] of [
  ["beautiful-chat", "installed-plugins", ["beautiful-chat"]],
  ["paseo-chat-polish", "installed-plugins", ["paseo-chat-polish"]],
  ["paseo-chat-polish", "plugin-upgrades", ["paseo-chat-polish", "better-paseo"]],
]) {
  test(`the bundled ${retiredId} (${location}) is replaced by Better Paseo, keeping its state: ${offered}`, async () => {
    const { prepareCommunityPlugins } = await import("./paseo-web-plugins.mjs");
    const root = mkdtempSync(path.join(os.tmpdir(), "paseo-installed-plugins-"));
    try {
      const { home, sourceRoot, configPath } = communityHome(root, ["better-paseo", "genui"]);
      const retired = installRetiredPlugin(home, retiredId, location);
      writeFileSync(
        configPath,
        JSON.stringify({
          version: 1,
          pluginsEnabled: false,
          plugins: {
            [retiredId]: {
              source: "directory",
              path: retired,
              enabled: false,
            },
          },
        }),
      );
      writeFileSync(path.join(home, ".vibing-community-plugins.json"), JSON.stringify(offered));
      prepareCommunityPlugins({
        home,
        sourceRoot,
        readPersistedConfig,
        savePersistedConfig,
      });
      const config = JSON.parse(readFileSync(configPath, "utf8"));
      assert.equal(config.pluginsEnabled, false);
      assert.equal(config.plugins[retiredId], undefined);
      assert.ok(!existsSync(retired));
      assert.equal(config.plugins["better-paseo"].source, "directory");
      assert.equal(config.plugins["better-paseo"].enabled, false);
      assert.ok(existsSync(path.join(config.plugins["better-paseo"].path, "paseo-plugin.json")));
      assert.equal(config.plugins.genui.enabled, true);

      prepareCommunityPlugins({
        home,
        sourceRoot,
        readPersistedConfig,
        savePersistedConfig,
      });
      assert.deepEqual(JSON.parse(readFileSync(configPath, "utf8")), config);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}

for (const retired of [
  "paseo-quick-prompts",
  "paseo-doc-viewer",
  "paseo-sidechat",
  "paseo-recap",
  "annotations",
])
  test(`the retired ${retired} copy Vibing installed is removed once; one from elsewhere stays`, async () => {
    const { prepareCommunityPlugins } = await import("./paseo-web-plugins.mjs");
    const root = mkdtempSync(path.join(os.tmpdir(), "paseo-installed-plugins-"));
    try {
      const { home, sourceRoot, configPath } = communityHome(root, ["genui"]);
      const ours = path.join(home, "installed-plugins", retired);
      mkdirSync(ours, { recursive: true });
      writeFileSync(path.join(ours, "paseo-plugin.json"), JSON.stringify({ id: retired }));
      writeFileSync(
        configPath,
        JSON.stringify({
          version: 1,
          plugins: {
            [retired]: {
              source: "directory",
              path: ours,
              enabled: true,
            },
          },
        }),
      );
      writeFileSync(
        path.join(home, ".vibing-community-plugins.json"),
        JSON.stringify(["genui", retired]),
      );
      prepareCommunityPlugins({
        home,
        sourceRoot,
        readPersistedConfig,
        savePersistedConfig,
      });
      const config = JSON.parse(readFileSync(configPath, "utf8"));
      assert.equal(config.plugins[retired], undefined);
      assert.ok(!existsSync(ours));

      // A copy the user installed from elsewhere is theirs; Vibing's folder is still dropped.
      const own = {
        source: "directory",
        path: `/elsewhere/${retired}`,
        enabled: true,
      };
      mkdirSync(ours, { recursive: true });
      writeFileSync(
        configPath,
        JSON.stringify({
          version: 1,
          plugins: { ...config.plugins, [retired]: own },
        }),
      );
      prepareCommunityPlugins({
        home,
        sourceRoot,
        readPersistedConfig,
        savePersistedConfig,
      });
      assert.deepEqual(JSON.parse(readFileSync(configPath, "utf8")).plugins[retired], own);
      assert.ok(existsSync(ours));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

test("a Chat Polish or Beautiful Chat installed from elsewhere is left alone", async () => {
  const { prepareCommunityPlugins } = await import("./paseo-web-plugins.mjs");
  const root = mkdtempSync(path.join(os.tmpdir(), "paseo-installed-plugins-"));
  try {
    const { home, sourceRoot, configPath } = communityHome(root, ["better-paseo"]);
    const own = {
      source: "directory",
      path: "/elsewhere/paseo-chat-polish",
      enabled: true,
    };
    writeFileSync(
      configPath,
      JSON.stringify({ version: 1, plugins: { "paseo-chat-polish": own } }),
    );
    writeFileSync(path.join(home, ".vibing-community-plugins.json"), '["better-paseo"]\n');
    prepareCommunityPlugins({
      home,
      sourceRoot,
      readPersistedConfig,
      savePersistedConfig,
    });
    assert.deepEqual(JSON.parse(readFileSync(configPath, "utf8")).plugins, {
      "paseo-chat-polish": own,
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("orphaned retired plugin folders left after user removal are cleaned up once without reinstalling", async () => {
  const { prepareCommunityPlugins } = await import("./paseo-web-plugins.mjs");
  const root = mkdtempSync(path.join(os.tmpdir(), "paseo-installed-plugins-"));
  try {
    const { home, sourceRoot, configPath } = communityHome(root, ["better-paseo", "genui"]);
    const orphanedInstall = installRetiredPlugin(home, "paseo-chat-polish", "installed-plugins");
    const orphanedUpgrade = installRetiredPlugin(home, "paseo-chat-polish", "plugin-upgrades");
    writeFileSync(configPath, JSON.stringify({ version: 1, plugins: {} }), { mode: 0o600 });
    writeFileSync(
      path.join(home, ".vibing-community-plugins.json"),
      JSON.stringify(["paseo-chat-polish", "better-paseo", "genui"]),
    );
    prepareCommunityPlugins({
      home,
      sourceRoot,
      readPersistedConfig,
      savePersistedConfig,
    });
    assert.ok(!existsSync(orphanedInstall));
    assert.ok(!existsSync(orphanedUpgrade));
    assert.ok(!existsSync(path.join(home, "plugin-upgrades", "paseo-chat-polish")));
    assert.deepEqual(JSON.parse(readFileSync(configPath, "utf8")).plugins, {});
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

for (const marker of ['["beautiful-chat","annot', '{"offered":true}']) {
  test(`an unreadable community plugin marker neither blocks startup nor reinstalls: ${marker}`, async () => {
    const { prepareCommunityPlugins } = await import("./paseo-web-plugins.mjs");
    const root = mkdtempSync(path.join(os.tmpdir(), "paseo-installed-plugins-"));
    try {
      const home = path.join(root, "home");
      const sourceRoot = path.join(root, "sources");
      mkdirSync(home);
      for (const id of ["better-paseo", "genui"]) {
        mkdirSync(path.join(sourceRoot, id), { recursive: true });
        writeFileSync(path.join(sourceRoot, id, "paseo-plugin.json"), JSON.stringify({ id }));
      }
      // A crash mid-write leaves a truncated marker; the user had removed Beautiful Chat.
      writeFileSync(path.join(home, ".vibing-community-plugins.json"), marker);
      const configPath = path.join(home, "config.json");
      writeFileSync(configPath, JSON.stringify({ version: 1, plugins: {} }));
      prepareCommunityPlugins({
        home,
        sourceRoot,
        readPersistedConfig,
        savePersistedConfig,
      });
      assert.deepEqual(JSON.parse(readFileSync(configPath, "utf8")).plugins, {});
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}

for (const kind of ["bom", "permissions", "symlink"]) {
  test(
    `community installation preserves native config handling: ${kind}`,
    { skip: process.platform === "win32" && kind !== "bom" },
    async () => {
      const { prepareCommunityPlugins } = await import("./paseo-web-plugins.mjs");
      const root = mkdtempSync(path.join(os.tmpdir(), "paseo-config-bootstrap-"));
      try {
        const home = path.join(root, "home");
        const sourceRoot = path.join(root, "sources");
        mkdirSync(home, { mode: 0o755 });
        for (const id of ["better-paseo", "shell-yeah"]) {
          mkdirSync(path.join(sourceRoot, id), { recursive: true });
          writeFileSync(path.join(sourceRoot, id, "paseo-plugin.json"), JSON.stringify({ id }));
        }
        const configPath = path.join(home, "config.json");
        const target = path.join(root, "linked-config.json");
        const content = JSON.stringify({
          version: 1,
          features: {
            dictation: { stt: { provider: "openai", apiKey: "test-only-key" } },
          },
        });
        if (kind === "symlink") {
          writeFileSync(target, content, { mode: 0o600 });
          symlinkSync(target, configPath);
        } else {
          writeFileSync(configPath, (kind === "bom" ? "\uFEFF" : "") + content, { mode: 0o600 });
        }
        prepareCommunityPlugins({
          home,
          sourceRoot,
          readPersistedConfig,
          savePersistedConfig,
        });
        const config = JSON.parse(readFileSync(configPath, "utf8"));
        assert.equal(config.features.dictation.stt.apiKey, "test-only-key");
        assert.equal(config.plugins["shell-yeah"].source, "directory");
        if (kind === "permissions") {
          assert.equal(statSync(configPath).mode & 0o777, 0o600);
          assert.equal(statSync(home).mode & 0o777, 0o700);
        }
        if (kind === "symlink") {
          assert.ok(lstatSync(configPath).isSymbolicLink());
          assert.equal(
            JSON.parse(readFileSync(target, "utf8")).plugins["shell-yeah"].source,
            "directory",
          );
          assert.equal(statSync(target).mode & 0o777, 0o600);
        }
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
  );
}

function writeBundle(sourceRoot, id, code) {
  const directory = path.join(sourceRoot, id);
  mkdirSync(path.join(directory, "client"), { recursive: true });
  writeFileSync(path.join(directory, "paseo-plugin.json"), JSON.stringify({ id }));
  writeFileSync(
    path.join(directory, "README.md"),
    `# ${id}\n\nRegenerate with \`node scripts/vendor-community-plugins.mjs ${id}\` in the Paseo fork.\n`,
  );
  writeFileSync(path.join(directory, "client", `${id}.gen.ts`), code);
}

function installedCode(home, id) {
  return readFileSync(path.join(home, "installed-plugins", id, "client", `${id}.gen.ts`), "utf8");
}

test("Vibing-installed community plugins follow the bundle, keeping their state", async () => {
  const { prepareCommunityPlugins } = await import("./paseo-web-plugins.mjs");
  const root = mkdtempSync(path.join(os.tmpdir(), "paseo-installed-plugins-"));
  try {
    const { home, sourceRoot, configPath } = communityHome(root, []);
    writeBundle(sourceRoot, "genui", "v1");
    writeBundle(sourceRoot, "shell-yeah", "v1");
    prepareCommunityPlugins({
      home,
      sourceRoot,
      readPersistedConfig,
      savePersistedConfig,
    });
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    config.plugins.genui.enabled = false;
    writeFileSync(configPath, JSON.stringify(config));

    writeBundle(sourceRoot, "genui", "v2");
    prepareCommunityPlugins({
      home,
      sourceRoot,
      readPersistedConfig,
      savePersistedConfig,
    });
    assert.equal(installedCode(home, "genui"), "v2");
    assert.equal(installedCode(home, "shell-yeah"), "v1");
    assert.deepEqual(JSON.parse(readFileSync(configPath, "utf8")), config);
    assert.deepEqual(readdirSync(path.join(home, "installed-plugins")).sort(), [
      "genui",
      "shell-yeah",
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("community plugins that were edited, removed or installed elsewhere are not updated", async () => {
  const { prepareCommunityPlugins } = await import("./paseo-web-plugins.mjs");
  const root = mkdtempSync(path.join(os.tmpdir(), "paseo-installed-plugins-"));
  try {
    const { home, sourceRoot, configPath } = communityHome(root, []);
    for (const id of ["genui", "better-paseo", "shell-yeah"]) writeBundle(sourceRoot, id, "v1");
    prepareCommunityPlugins({
      home,
      sourceRoot,
      readPersistedConfig,
      savePersistedConfig,
    });
    const genui = path.join(home, "installed-plugins", "genui", "client", "genui.gen.ts");
    writeFileSync(genui, "edited");
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    delete config.plugins["better-paseo"];
    config.plugins["shell-yeah"].path = path.join(root, "elsewhere");
    writeFileSync(configPath, JSON.stringify(config));

    for (const id of ["genui", "better-paseo", "shell-yeah"]) writeBundle(sourceRoot, id, "v2");
    prepareCommunityPlugins({
      home,
      sourceRoot,
      readPersistedConfig,
      savePersistedConfig,
    });
    assert.equal(readFileSync(genui, "utf8"), "edited");
    assert.equal(installedCode(home, "better-paseo"), "v1");
    assert.equal(installedCode(home, "shell-yeah"), "v1");
    assert.deepEqual(JSON.parse(readFileSync(configPath, "utf8")), config);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("copies installed before fingerprints update once; clones are left alone", async () => {
  const { prepareCommunityPlugins } = await import("./paseo-web-plugins.mjs");
  const root = mkdtempSync(path.join(os.tmpdir(), "paseo-installed-plugins-"));
  try {
    const { home, sourceRoot, configPath } = communityHome(root, []);
    writeBundle(sourceRoot, "genui", "old");
    writeBundle(sourceRoot, "better-paseo", "old");
    const installed = path.join(home, "installed-plugins");
    mkdirSync(installed);
    for (const id of ["genui", "better-paseo"]) {
      cpSync(path.join(sourceRoot, id), path.join(installed, id), {
        recursive: true,
      });
    }
    mkdirSync(path.join(installed, "better-paseo", ".git"));
    const plugins = Object.fromEntries(
      ["genui", "better-paseo"].map((id) => [
        id,
        { source: "directory", path: path.join(installed, id), enabled: true },
      ]),
    );
    writeFileSync(configPath, JSON.stringify({ version: 1, plugins }));
    writeFileSync(
      path.join(home, ".vibing-community-plugins.json"),
      JSON.stringify(["genui", "better-paseo"]),
    );

    writeBundle(sourceRoot, "genui", "new");
    writeBundle(sourceRoot, "better-paseo", "new");
    prepareCommunityPlugins({
      home,
      sourceRoot,
      readPersistedConfig,
      savePersistedConfig,
    });
    assert.equal(installedCode(home, "genui"), "new");
    assert.equal(installedCode(home, "better-paseo"), "old");

    // Now fingerprinted, a later edit protects it like any other copy.
    writeFileSync(path.join(installed, "genui", "client", "genui.gen.ts"), "edited");
    writeBundle(sourceRoot, "genui", "newer");
    prepareCommunityPlugins({
      home,
      sourceRoot,
      readPersistedConfig,
      savePersistedConfig,
    });
    assert.equal(installedCode(home, "genui"), "edited");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an update interrupted mid-swap restores the previous copy", async () => {
  const { prepareCommunityPlugins } = await import("./paseo-web-plugins.mjs");
  const root = mkdtempSync(path.join(os.tmpdir(), "paseo-installed-plugins-"));
  try {
    const { home, sourceRoot } = communityHome(root, []);
    writeBundle(sourceRoot, "genui", "v1");
    prepareCommunityPlugins({
      home,
      sourceRoot,
      readPersistedConfig,
      savePersistedConfig,
    });
    const directory = path.join(home, "installed-plugins", "genui");
    // A crash between moving the old copy aside and moving the new one in.
    renameSync(directory, `${directory}.vibing-previous`);
    mkdirSync(`${directory}.vibing-update`);
    prepareCommunityPlugins({
      home,
      sourceRoot,
      readPersistedConfig,
      savePersistedConfig,
    });
    assert.equal(installedCode(home, "genui"), "v1");
    assert.deepEqual(readdirSync(path.join(home, "installed-plugins")), ["genui"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the bundled community list excludes retired addons", async () => {
  const { communityPluginIds } = await import("./paseo-web-plugins.mjs");
  assert.deepEqual(communityPluginIds, ["better-paseo", "shell-yeah", "genui"]);
});

test("runner exports resolved --home as PASEO_HOME before importing server.mjs", () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "paseo-runner-home-"));
  const customHome = path.join(directory, "custom-home");
  try {
    copyFileSync(
      path.join(import.meta.dirname, "paseo-web.js"),
      path.join(directory, "paseo-web.mjs"),
    );
    copyFileSync(
      path.join(import.meta.dirname, "paseo-web-plugins.mjs"),
      path.join(directory, "paseo-web-plugins.mjs"),
    );
    writeFileSync(
      path.join(directory, "server.mjs"),
      `
const envAtImport = process.env.PASEO_HOME ?? null;
export const readPersistedConfig = () => ({});
export const savePersistedConfig = () => {};
export const loadConfig = (home) => ({ paseoHome: home });
export const createRootLogger = () => ({});
export async function createPaseoDaemon(config) {
  console.log(JSON.stringify({ envAtImport, configHome: config.paseoHome }));
  return {
    start: async () => {},
    getListenTarget: () => ({ host: "127.0.0.1", port: 0 }),
  };
}
`,
    );
    const env = { ...process.env };
    delete env.PASEO_HOME;
    const output = execFileSync(
      process.execPath,
      [path.join(directory, "paseo-web.mjs"), "--home", customHome],
      { env, encoding: "utf8", timeout: 10_000 },
    );
    const result = JSON.parse(output.split("\n")[0]);
    assert.deepEqual(result, {
      envAtImport: path.resolve(customHome),
      configHome: path.resolve(customHome),
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("better-paseo file.image allows materialized provider images in PASEO_HOME and default ~/.paseo while rejecting non-hashes and symlinks", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "paseo-better-paseo-images-"));
  const fakeUserHome = path.join(root, "user-home");
  const customPaseoHome = path.join(root, "vibing-paseo-home");
  const workspace = path.join(root, "workspace");
  const outside = path.join(root, "outside");
  try {
    const customAttachments = path.join(customPaseoHome, "paseo-attachments");
    const defaultAttachments = path.join(fakeUserHome, ".paseo", "paseo-attachments");
    mkdirSync(customAttachments, { recursive: true });
    mkdirSync(defaultAttachments, { recursive: true });
    mkdirSync(workspace, { recursive: true });
    mkdirSync(outside, { recursive: true });

    const png1px = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK1cAAAAASUVORK5CYII=",
      "base64",
    );
    const customImg = path.join(customAttachments, `${"a".repeat(64)}.png`);
    const legacyDefaultImg = path.join(defaultAttachments, `${"b".repeat(64)}.png`);
    const nonHashImg = path.join(defaultAttachments, "not-a-hash.png");
    const secretImg = path.join(outside, "secret.png");
    const symlinkImg = path.join(defaultAttachments, `${"c".repeat(64)}.png`);
    writeFileSync(customImg, png1px);
    writeFileSync(legacyDefaultImg, png1px);
    writeFileSync(nonHashImg, png1px);
    writeFileSync(secretImg, png1px);
    symlinkSync(secretImg, symlinkImg);

    const serverEntry = path.resolve(
      import.meta.dirname,
      "../plugins/better-paseo/server/better-paseo.gen.ts",
    );
    const probe = `
import contribute from ${JSON.stringify(`file://${serverEntry}`)};
const handlers = new Map();
const server = {
  registerSettings: () => ({ read: async () => ({ status: "ready", values: {} }) }),
  handle: (rpc, fn) => handlers.set(rpc.name ?? rpc.id ?? String(rpc), fn),
  on: () => () => {},
    addHook: () => () => {},
};
contribute(server);
const imageHandler = handlers.get("file.image");
if (!imageHandler) throw new Error("missing file.image handler");
const cwd = ${JSON.stringify(workspace)};
const results = {
  custom: await imageHandler({ cwd, path: ${JSON.stringify(customImg)} }),
  legacyDefault: await imageHandler({ cwd, path: ${JSON.stringify(legacyDefaultImg)} }),
  nonHash: await imageHandler({ cwd, path: ${JSON.stringify(nonHashImg)} }),
  symlink: await imageHandler({ cwd, path: ${JSON.stringify(symlinkImg)} }),
};
console.log(JSON.stringify(results));
`;
    const output = execFileSync(process.execPath, ["--input-type=module", "-e", probe], {
      cwd: path.resolve(import.meta.dirname, ".."),
      env: { ...process.env, HOME: fakeUserHome, PASEO_HOME: customPaseoHome },
      encoding: "utf8",
      timeout: 15_000,
    });
    const results = JSON.parse(output.trim().split("\n").at(-1));
    assert.equal(results.custom.error, null);
    assert.match(results.custom.dataUri, /^data:image\/png;base64,/);
    assert.equal(results.legacyDefault.error, null);
    assert.match(results.legacyDefault.dataUri, /^data:image\/png;base64,/);
    assert.equal(results.nonHash.dataUri, null);
    assert.equal(results.nonHash.error, "Image is outside the workspace");
    assert.equal(results.symlink.dataUri, null);
    assert.equal(results.symlink.error, "Image is outside the workspace");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("better-paseo file.image waits for in-flight Codex exec ImageView output to flush to rollout", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "paseo-codex-live-image-"));
  const codexHome = path.join(root, "codex-home");
  const workspace = path.join(root, "workspace");
  const externalDir = path.join(root, "external");
  try {
    const now = new Date();
    const yyyy = String(now.getFullYear());
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    const sessionDir = path.join(codexHome, "sessions", yyyy, mm, dd);
    mkdirSync(sessionDir, { recursive: true });
    mkdirSync(workspace, { recursive: true });
    mkdirSync(externalDir, { recursive: true });

    const pngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK1cAAAAASUVORK5CYII=";
    const imgPath = path.join(externalDir, "skills.png");
    writeFileSync(imgPath, Buffer.from(pngBase64, "base64"));

    const sessionId = "01a282e7-73fc-7523-8685-81682bc5323c";
    const rolloutPath = path.join(sessionDir, `rollout-2026-12-17T15-28-56-${sessionId}.jsonl`);
    const callId = "call_live_view_1";
    const replyAt = Date.now();
    const initialLines = [
      JSON.stringify({
        timestamp: new Date(replyAt - 20).toISOString(),
        type: "response_item",
        payload: { type: "custom_tool_call", name: "exec", call_id: callId },
      }),
      JSON.stringify({
        timestamp: new Date(replyAt - 5).toISOString(),
        type: "event_msg",
        payload: {
          type: "item_completed",
          thread_id: sessionId,
          item: { type: "ImageView", path: `file://${imgPath}` },
        },
      }),
    ];
    writeFileSync(rolloutPath, `${initialLines.join("\n")}\n`);

    const serverEntry = path.resolve(
      import.meta.dirname,
      "../plugins/better-paseo/server/better-paseo.gen.ts",
    );
    const probe = `
import { appendFileSync } from "node:fs";
import contribute from ${JSON.stringify(`file://${serverEntry}`)};
const handlers = new Map();
contribute({
  registerSettings: () => ({ read: async () => ({ status: "ready", values: {} }) }),
  handle: (rpc, fn) => handlers.set(rpc.name ?? rpc.id ?? String(rpc), fn),
  on: () => () => {},
    addHook: () => () => {},
});
const imageHandler = handlers.get("file.image");
const context = {
  paseo: {
    config: { get: async () => ({ config: { providers: { "codex-custom": { extends: "codex" } } } }) },
    agents: {
      ref: () => ({
        refresh: async () => ({
          agent: {
            id: "agent-1",
            provider: "codex-custom",
            status: "running",
            cwd: ${JSON.stringify(workspace)},
            createdAt: ${JSON.stringify(now.toISOString())},
            persistence: { sessionId: ${JSON.stringify(sessionId)} },
          },
        }),
        timeline: { refetch: async () => ({ error: "unused" }) },
      }),
    },
  },
};
const outputLine = JSON.stringify({
  timestamp: new Date().toISOString(),
  type: "response_item",
  payload: {
    type: "custom_tool_call_output",
    call_id: ${JSON.stringify(callId)},
    output: [
      { type: "input_text", text: "ok" },
      { type: "input_image", image_url: "data:image/png;base64," + ${JSON.stringify(pngBase64)} },
    ],
  },
});
setTimeout(() => {
  appendFileSync(${JSON.stringify(rolloutPath)}, outputLine + "\\n");
}, 260);
const res = await imageHandler(
  {
    cwd: ${JSON.stringify(workspace)},
    path: ${JSON.stringify(imgPath)},
    agentId: "agent-1",
    imageBatch: [${JSON.stringify(imgPath)}],
    imageReplyAt: ${replyAt},
  },
  context,
);
console.log(JSON.stringify({ error: res.error, importPath: res.importPath ?? null, hasDataUri: Boolean(res.dataUri) }));
`;
    const output = execFileSync(process.execPath, ["--input-type=module", "-e", probe], {
      cwd: path.resolve(import.meta.dirname, ".."),
      env: { ...process.env, CODEX_HOME: codexHome },
      encoding: "utf8",
      timeout: 15_000,
    });
    const result = JSON.parse(output.trim().split("\n").at(-1));
    assert.deepEqual(result, {
      error: null,
      importPath: null,
      hasDataUri: true,
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

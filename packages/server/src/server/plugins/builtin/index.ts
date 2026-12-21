import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

import { compileDirectoryPlugin } from "../compiler.js";
import { readDaemonPluginManifest } from "../manifest.js";
import { startInPublishOrder } from "../publish-order.js";

// Vibing ships only these built-ins; the standalone bundler uses the same list.
export const builtinPlugins = [
  "antigravity-provider",
  "codex-usage-source",
  "ais-switch-usage-source",
  "paseo-bots",
  "space-app-vibing-theme",
  "reply-followups",
] as const;

export function resolveBuiltinPluginsRoot(moduleUrl: string | URL = import.meta.url): string {
  const moduleDir = path.dirname(fileURLToPath(moduleUrl));
  const archiveSegment = `${path.sep}app.asar${path.sep}`;
  const archiveIndex = moduleDir.indexOf(archiveSegment);
  if (archiveIndex !== -1) {
    // esbuild runs outside Electron's filesystem shim and cannot read archive entries.
    return path.join(moduleDir.slice(0, archiveIndex), "builtin-plugins");
  }
  const candidates = [
    path.join(moduleDir, "builtin-plugins"),
    path.resolve(moduleDir, "..", "..", "..", "builtin-plugins"),
    path.resolve(moduleDir, "..", "..", "..", "..", "..", "..", "plugins"),
  ];
  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[0]!;
}

export interface BuiltinPlugin {
  id: string;
  directory: string;
  isolated?: boolean;
}

// Stateful community plugins read PASEO_HOME and own timers or local servers.
const isolatedBuiltins = new Set(["paseo-bots"]);

export class BuiltinPluginLoader {
  readonly ids: ReadonlySet<string>;

  constructor(
    private readonly root = resolveBuiltinPluginsRoot(),
    private readonly list: readonly string[] = builtinPlugins,
  ) {
    this.ids = new Set(list);
  }

  async load(
    start: (plugin: BuiltinPlugin, publishTurn: Promise<unknown>) => Promise<void>,
  ): Promise<void> {
    await startInPublishOrder({
      items: this.list,
      start: (id, publishTurn) =>
        start(
          {
            id,
            directory: path.join(this.root, id),
            ...(isolatedBuiltins.has(id) ? { isolated: true } : {}),
          },
          publishTurn,
        ),
    });
  }
}

const PREBUILT_BUNDLES_FILENAME = "paseo-plugin.bundles.json";
const PrebuiltBundlesSchema = z.strictObject({
  serverBundle: z.string().min(1),
  clientBundle: z.string().nullable(),
});

/** Compiles a built-in ahead of time, so a daemon running this output never has to. */
export async function prebuildBuiltinPlugin(plugin: BuiltinPlugin, version: string): Promise<void> {
  const { serverBundle, clientBundle } = await compileBuiltin({
    plugin,
    version,
    compileSource: compileDirectoryPlugin,
  });
  await writeFile(
    path.join(plugin.directory, PREBUILT_BUNDLES_FILENAME),
    JSON.stringify({ serverBundle, clientBundle }),
  );
}

interface BuiltinSource {
  plugin: BuiltinPlugin;
  version: string;
  compileSource: typeof compileDirectoryPlugin;
  cacheHome?: string;
}

/** A directory plugin may be client-only. A built-in always has a server entry. */
async function compileBuiltin({ plugin, version, compileSource, cacheHome }: BuiltinSource) {
  const compiled = await compileSource(plugin.directory, version, plugin.id, cacheHome);
  const { serverBundle } = compiled;
  if (!serverBundle) throw new Error(`Built-in plugin ${plugin.id} needs a server entry`);
  return { ...compiled, serverBundle };
}

/** Built output carries prebuilt bundles. A source checkout does not, so it compiles. */
export async function loadBuiltinPlugin(input: BuiltinSource) {
  const { plugin, version } = input;
  const bundles = await readPrebuiltBundles(plugin.directory);
  if (!bundles) return compileBuiltin(input);
  const manifest = await readDaemonPluginManifest({
    directory: plugin.directory,
    version,
    builtinId: plugin.id,
  });
  return { ...bundles, manifest };
}

async function readPrebuiltBundles(
  directory: string,
): Promise<z.infer<typeof PrebuiltBundlesSchema> | null> {
  const file = path.join(directory, PREBUILT_BUNDLES_FILENAME);
  let contents: string;
  try {
    contents = await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  try {
    return PrebuiltBundlesSchema.parse(JSON.parse(contents));
  } catch (cause) {
    throw new Error(`Invalid prebuilt plugin bundle: ${file}`, { cause });
  }
}

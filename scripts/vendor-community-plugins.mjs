import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// `bundleDependencies` acknowledges reviewed npm dependencies; they are fetched from the
// public registry at vendoring time and inlined, so installs never run npm.
const plugins = [
  {
    id: "paseo-bots",
    repository: "oliexe/paseo-bots",
    revision: "7d120bd75ecfdef89b719b9416572d2808ba9741",
    patch: "paseo-bots-vibing.patch",
    bundleDependencies: true,
    shrinkwrap: true,
  },
  {
    id: "shell-yeah",
    repository: "stevecastaneda/paseo-plugins",
    directory: "shell-yeah",
    revision: "10af43274d54ed710113b48ac1041260ca665ae0",
    patch: "shell-yeah-vibing.patch",
  },
  {
    id: "better-paseo",
    repository: "RoundRedDot/better-paseo",
    revision: "0e83357e16192dd1306e20011c6915d01eda3d14",
    patch: "better-paseo-vibing.patch",
    bundleDependencies: true,
  },
  {
    id: "genui",
    repository: "anh-chu/paseo-plugin-genui",
    patch: "genui-vibing.patch",
    assets: ["gallery", "assets/fonts"],
    revision: "675d62be26764348ec0d74f1f29f242dd0ecb889",
  },
];

// `node scripts/vendor-community-plugins.mjs [id...]` regenerates only the named plugins.
const selected = process.argv.slice(2);
for (const id of selected)
  if (!plugins.some((plugin) => plugin.id === id)) throw new Error(`Unknown plugin: ${id}`);

for (const plugin of plugins) {
  if (selected.length && !selected.includes(plugin.id)) continue;
  const checkout = await mkdtemp(path.join(os.tmpdir(), `paseo-${plugin.id}-`));
  const source = path.join(checkout, plugin.directory ?? "");
  const destination = path.join(root, "plugins", plugin.id);
  const origin = `${plugin.repository}${plugin.directory ? `/${plugin.directory}` : ""}`;
  try {
    execFileSync("git", ["init", "-q", checkout]);
    execFileSync(
      "git",
      [
        "-C",
        checkout,
        "fetch",
        "--depth=1",
        `https://github.com/${plugin.repository}.git`,
        plugin.revision,
      ],
      { stdio: "inherit" },
    );
    execFileSync("git", ["-C", checkout, "checkout", "--detach", "-q", "FETCH_HEAD"]);
    if (plugin.patch)
      execFileSync("git", ["-C", checkout, "apply", path.join(root, "scripts", plugin.patch)]);
    if (plugin.id === "paseo-bots")
      await cp(
        path.join(root, "packages/app/src/patches/vibing/embedded-confirm-dialog.ts"),
        path.join(source, "client/embedded-confirm-dialog.ts"),
      );
    const metadata = JSON.parse(await readFile(path.join(source, "package.json"), "utf8"));
    const hasDependencies = Object.keys(metadata.dependencies ?? {}).length > 0;
    if (hasDependencies && !plugin.bundleDependencies)
      throw new Error(`${plugin.id} has new dependencies that must be reviewed and bundled`);
    if (hasDependencies) {
      // npm ci in this checkout expects the npm-published shrinkwrap at the lockfile path.
      if (plugin.shrinkwrap)
        await cp(path.join(source, "npm-shrinkwrap.json"), path.join(source, "package-lock.json"));
      execFileSync(
        process.platform === "win32" ? "npm.cmd" : "npm",
        [
          "ci",
          "--omit=dev",
          "--ignore-scripts",
          "--no-fund",
          "--no-audit",
          "--registry=https://registry.npmjs.org/",
        ],
        { cwd: source, stdio: "inherit" },
      );
    }
    await rm(destination, { recursive: true, force: true });
    await mkdir(destination, { recursive: true });
    // Activate Better Paseo's worker just as its install build does, without
    // shipping the install command or a second copy of the highlighter.
    if (plugin.id === "better-paseo") {
      const { buildHighlightDependencies, highlightWorkerModule, HIGHLIGHT_DEPENDENCIES_STUB } =
        await import(pathToFileURL(path.join(source, "scripts/build-client.mjs")).href);
      const { code, notices } = await buildHighlightDependencies(source);
      await writeFile(
        path.join(source, "server/highlight-worker-source.ts"),
        highlightWorkerModule(code),
      );
      await writeFile(
        path.join(source, "server/highlight-dependencies.ts"),
        HIGHLIGHT_DEPENDENCIES_STUB,
      );
      await writeFile(path.join(destination, "THIRD_PARTY_HIGHLIGHT_NOTICES.txt"), notices);
    }
    const bundledPackages = new Set();
    for (const target of ["client", "server"]) {
      const extension = target === "client" ? "tsx" : "ts";
      const directory = path.join(destination, target);
      await mkdir(directory, { recursive: true });
      const result = await build({
        absWorkingDir: source,
        entryPoints: [`index.${target}.${extension}`],
        outfile: path.join(directory, `${plugin.id}.gen.ts`),
        bundle: true,
        format: "esm",
        target: "es2022",
        jsx: "automatic",
        platform: target === "client" ? "browser" : "node",
        // The packaged plugin loader exposes the host’s Zod v4 under its root name.
        alias: { "zod/v4": "zod" },
        external: [
          "@getpaseo/plugin",
          "@getpaseo/plugin/*",
          "react",
          "react/*",
          "react-native",
          "@tanstack/react-query",
          "zod",
        ],
        banner: {
          js: `// @ts-nocheck\n// Generated by scripts/vendor-community-plugins.mjs from ${origin}@${plugin.revision}.`,
        },
        legalComments: "eof",
        metafile: true,
      });
      for (const name of packageNames(result.metafile)) bundledPackages.add(name);
      await writeFile(
        path.join(destination, `index.${target}.ts`),
        `export { default } from "./${target}/${plugin.id}.gen.js";\n`,
      );
    }
    if (bundledPackages.size && !plugin.bundleDependencies)
      throw new Error(`${plugin.id} bundled packages that were not reviewed`);
    const manifest = JSON.parse(await readFile(path.join(source, "paseo-plugin.json"), "utf8"));
    if (manifest.id !== plugin.id) throw new Error(`Unexpected manifest for ${plugin.id}`);
    // The prebundled output replaces upstream's install-time dependency build.
    if (manifest.build && !plugin.bundleDependencies)
      throw new Error(`Unexpected build step for ${plugin.id}`);
    delete manifest.build;
    await writeFile(
      path.join(destination, "paseo-plugin.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
    const assets = new Set([
      ...(plugin.licenseFiles ?? ["LICENSE"]),
      ...(plugin.assets ?? []),
      ...(manifest.icon ? [manifest.icon] : []),
      ...(manifest.media ?? []).filter((entry) => !entry.startsWith("https:")),
      ...Object.values(manifest.translations ?? {}).flatMap((translation) =>
        (translation.media ?? []).filter((entry) => !entry.startsWith("https:")),
      ),
    ]);
    for (const relative of assets) {
      await mkdir(path.dirname(path.join(destination, relative)), { recursive: true });
      await cp(path.join(source, relative), path.join(destination, relative), { recursive: true });
    }
    if (bundledPackages.size)
      await writeFile(
        path.join(destination, "THIRD_PARTY_LICENSES.txt"),
        await licenseNotices(source, bundledPackages),
      );
    const dependencyNote = bundledPackages.size
      ? `Its locked npm dependencies are inlined at vendoring time from the public registry;\nsee \`THIRD_PARTY_LICENSES.txt\`. Installs run no npm commands or network requests.`
      : `There are no additional runtime dependencies, network requests or installation\ncommands needed to load the plugin.`;
    const upstream = `https://github.com/${plugin.repository}${plugin.directory ? `/tree/${plugin.revision}/${plugin.directory}` : ""}`;
    await writeFile(
      path.join(destination, "README.md"),
      `# ${plugin.id}\n\nBundled from [${origin}](${upstream}) at\n\`${plugin.revision}\` (version ${metadata.version}, ${metadata.license ?? "no license declared"}).\n\nRegenerate with \`node scripts/vendor-community-plugins.mjs ${plugin.id}\` in the Paseo fork.\nGenerated code uses the host SDK, React, React Native, React Query and Zod.\n${dependencyNote}\nKeep upstream licenses and notices with the bundle.\n\nSee [the integration contract](../../docs/vibing-patches.md#plugin-boundary) for\nrendering, send defaults and per-daemon storage requirements.\n`,
    );
  } finally {
    await rm(checkout, { recursive: true, force: true });
  }
}

function packageNames(metafile) {
  return Object.keys(metafile.inputs).flatMap((input) => {
    const match = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(input);
    return match ? [match[1]] : [];
  });
}

async function licenseNotices(source, names) {
  const notices = [];
  for (const name of [...names].sort()) {
    const directory = path.join(source, "node_modules", name);
    const info = JSON.parse(await readFile(path.join(directory, "package.json"), "utf8"));
    const licenseName = (await readdir(directory)).find((file) =>
      /^licen[cs]e(?:[.-]|$)/i.test(file),
    );
    // A few packages declare their SPDX license without shipping its text.
    if (!licenseName && !info.license) throw new Error(`Missing license for ${name}`);
    const license = licenseName
      ? (await readFile(path.join(directory, licenseName), "utf8")).replace(/[ \t]+$/gm, "")
      : `No license file is distributed; package.json declares ${info.license}.`;
    notices.push(`${info.name}@${info.version} (${info.license})\n${license}`);
  }
  return notices.join("\n\n");
}

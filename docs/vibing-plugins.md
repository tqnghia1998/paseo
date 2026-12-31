# Vibing plugins

Every plugin the Vibing build ships, where it comes from, and what the fork changes in it.
`docs/vibing-patches.md` covers the app and daemon patches that host these plugins; this page
is the per-plugin reference and the upgrade procedure.

## What ships

| Plugin                                            | Source and pin                                                                                         | Version       | Ships as                   | Modified                                   |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------- | -------------------------- | ------------------------------------------ |
| Antigravity (`antigravity-provider`)              | Upstream Paseo                                                                                         | follows Paseo | Built in                   | Yes, tool-free restricted sessions         |
| Bots (`paseo-bots`)                               | [oliexe/paseo-bots](https://github.com/oliexe/paseo-bots) `cb48d0c`                                    | 0.15.1        | Built in, isolated process | Heavily: `scripts/paseo-bots-vibing.patch` |
| Claude usage (`claude-usage-source`)              | Upstream Paseo                                                                                         | follows Paseo | Checkout only              | No                                         |
| Codex usage (`codex-usage-source`)                | Upstream Paseo                                                                                         | follows Paseo | Built in                   | Yes, in place (`052e4718d`)                |
| AIS Switch usage (`ais-switch-usage-source`)      | Fork-owned                                                                                             | —             | Built in                   | Fork-owned                                 |
| Space App Vibing theme (`space-app-vibing-theme`) | Fork-owned                                                                                             | —             | Built in                   | Fork-owned                                 |
| Better Paseo (`better-paseo`)                     | [RoundRedDot/better-paseo](https://github.com/RoundRedDot/better-paseo) `649cc9a6`                     | 1.11.0        | Community install          | Yes: `scripts/better-paseo-vibing.patch`   |
| Generative UI (`genui`)                           | [anh-chu/paseo-plugin-genui](https://github.com/anh-chu/paseo-plugin-genui) `65bf5f6`                  | 0.4.1         | Community install          | Yes: `scripts/genui-vibing.patch`          |
| Shell Yeah (`shell-yeah`)                         | [stevecastaneda/paseo-plugins](https://github.com/stevecastaneda/paseo-plugins) `shell-yeah` `b8b2fb4` | 1.5.2         | Community install          | Cleanup: `scripts/shell-yeah-vibing.patch` |
| Reply follow-ups (`reply-followups`)              | Fork-owned                                                                                             | —             | Built in, in-process       | Fork-owned                                 |

- **Built in:** listed in `builtinPlugins` (`packages/server/src/server/plugins/builtin/index.ts`);
  the bundler copies them beside `server.mjs` and the daemon always loads them.
  The Antigravity CLI is not bundled; users install it separately.
- **Community install:** listed in `communityPluginIds` (`scripts/paseo-web-plugins.mjs`) and
  copied into `<home>/installed-plugins/<id>` as an ordinary directory plugin the first time a
  home sees the id. After that the native plugin manager owns it: users can disable or remove it,
  and Vibing never reinstalls or re-enables it.
- **Updates:** each copy Vibing installs records the bundle's fingerprint (SHA-256 of every file)
  in `.vibing-bundle.json`. On each start, when the bundle's fingerprint differs, Vibing replaces
  the copy only if it still matches its recorded fingerprint and its config entry still points at
  `<home>/installed-plugins/<id>`. The entry is untouched, so the plugin keeps its enabled state.
  Edited copies, removed plugins and copies installed from elsewhere are never replaced. Copies
  from before fingerprints are recognised once by the vendoring README and the absence of `.git`
  and `node_modules`. The swap stages `<id>.vibing-update` and moves the old copy to
  `<id>.vibing-previous` first, so an interrupted update restores the previous copy on the next
  start; a failure logs a warning and never blocks startup.
- **Not shipped:** the other upstream provider and usage-source plugins stay in `plugins/` for
  their own tests. Chat Polish and Beautiful Chat (replaced by Better Paseo), Fold Turns (Better Paseo already
  merges the steps between replies), Mermaid, Doc Viewer, Annotations, Recap and Side Chat are retired; do not restore them.

The pins live in `scripts/vendor-community-plugins.mjs`, which fetches each source, applies its
patch, inlines reviewed npm dependencies from the public registry, and writes the generated
bundles, manifest, licenses and an attribution README into `plugins/<id>/`. Never edit those
generated files by hand.

A patch change does nothing until its plugin is regenerated (`node scripts/vendor-community-plugins.mjs
<id>`) and the host bundle is rebuilt. This matters most for the Bots patch: the daemon's Chief broker
sends `bots.chief.prepare` the agent id and folder, and the plugin's strict schema rejects a bundle that
lacks them, which leaves Chief unable to connect.

## Modifications

### Bots (`scripts/paseo-bots-vibing.patch`)

Bots is the agent interface of every embedded Vibing workspace, so most of the patch adapts it
to one worktree per frame and to the host's native chat.

- **Native chat slot.** `client/NativeChat.ts` and `ChatPane.tsx` accept an optional host-owned
  chat UI (`nativeChat`, `botWorkspace`, `workspaceBridge` props). Hosts without
  it keep the plugin's own chat UI.
- **Worktree-scoped chats.** In an embedded workspace, chat lists, overview counts and routine
  runs show only that workspace's chats (`client/data.ts`, panel sections), and new chats start
  there instead of the bot's folder. Chats carry a `paseo-bots.context` label so Live Design
  conversations stay separate from workspace ones while sharing bot configuration
  (`shared/chat.ts`). The default Codex bot also lists the workspace's pre-Bots conversations.
- **Default bots and list width.** Codex (the default, `vibing-general`) and Claude are
  seeded once per home (`shared/vibing-defaults.ts`), so deleting either sticks; an untouched
  General bot from older homes becomes Codex once. Version 3 renames an untouched default bot to
  "Codex (default)" or "Claude (default)" once when another bot already has its name. A
  workspace opens on Codex, or on Claude when the Codex bot's provider can't run there (not
  installed or failing) and Claude's can, or when Codex was deleted (`preferredDefaultBotId`,
  then `fallbackDefaultBotId`: Claude, else the first local bot); restore waits for
  provider probes for up to 15 seconds. The bot list opens at its 200px minimum; a list still at the old 320px default is
  narrowed once, and a dragged width is kept. The sidebar footer's New bot is an icon button
  with a tooltip, like the buttons beside it, so the footer fits that width. Bot, chat and team-tab labels use 13px interface text to keep the sidebar compact.
- **Delete and rename chats.** Rows get a Delete icon before the kebab (confirm, then
  permanent delete through the host handle's `delete()`); the chat menu leads with Rename
  (`rename()`, capped at Paseo's 200-character title limit). Removing the open chat selects the
  next chat in sidebar order, else the previous one (`shared/sidebar.ts`); only an emptied bot
  opens a new chat. Hosts without the handle methods report an error.
- **Automatic AI titles.** A new, unnamed interactive Bots chat starts with its usual
  first-message title. After a successful reply and once there is more than a simple
  greeting to name, Paseo makes one background attempt and applies the result if the
  chat still exists, is not archived, and has not been manually renamed. Existing chats
  and explicitly named chats are not backfilled. A failed attempt leaves the original
  title; the manual menu action remains available.
- **Generate title with AI.** The chat menu generates a title from up to four
  user messages and applies it directly without opening the rename dialog; manual
  Rename remains a separate menu action. It uses the chat's current provider and exact
  model without separate configuration. Claude, Codex, Pi, Antigravity and their derived
  profiles run the request in a separate non-persisted session with tools disabled; other
  providers are rejected. If the chat is renamed, archived or deleted while generating,
  the generated title is skipped. The prompt is adapted from Arman Khan's MIT-licensed
  Chat Titles plugin.
- **Delete all chats.** The bot menu (kebab and right-click) has a destructive Delete all chats,
  between Archive bot and Delete bot (`shared/delete-chats.ts`). For a team lead, the action is
  **Delete all team chats** and confirms deletion of the lead's and members' chats, including
  members hidden from All bots. For other bots, the action still applies only to that bot.
  It lists the affected bots' chats fresh
  through the same query and `select` the sidebar uses (`scopeBotChats` in `shared/chat.ts`, so
  inside an embedded workspace that is this workspace and chat context only), confirms with the
  count and how many are still running (deleting closes the agent first, so they are stopped),
  then deletes four at a time and keeps going past failures, reporting how many failed. Deleted
  chats leave the selection (a new chat opens) and the pins; it never touches the bot itself.
- **Import session.** A bot's new-chat draft offers Import session; imported or restored agents
  get the bot's labels and open once the bot lists them.
- **Embedded sidebar.** Vibing workspace Bots omits the search and collapse toolbar.
  The sidebar stays open on wide layouts and can still be resized. Standalone Paseo
  keeps the toolbar and mini rail.
- **Team tabs.** All bots shows standalone bots and team leads. Members of a team with an active
  lead appear only on their team tab. Teams without an active lead stay visible in All bots.
  Embedded Bots remembers the active tab per host, folder and chat context, defaulting to
  All bots. Only standalone Paseo uses the shared `ui.tab`. The temporary default bot before
  workspace restoration must not change the active tab or its chat history.
  Tabs remember their last opened chat per workspace and chat
  context (`client/teams/tabChats.ts`), fall back to the tab's most recently active chat, and
  carry the most urgent status of their chats as a badge (`tabStatus.ts`, `shared/groups.ts`).
- **Header height.** On desktop the team tab bar (`client/teams/TeamTabs.tsx`), the chat header
  (`ChatPane.tsx`), the bot settings panel header (`panel/BotPanel.tsx`) and the team map header
  (`teams/TeamMap.tsx`) are 40px instead of 36px, matching Vibing's vertical feature panel
  header; the compact (phone) headers stay 56px.
- **Per-conversation runtime choice & delegation inheritance.** A chat's provider, model, mode and thinking choice is
  passed to the chats it delegates to via `ask_bot` without rewriting any bot's saved defaults (`botForChat`, `delegatedAgentSettings`, `resolveDelegatedAgentSettings`, `server/chats.ts`). Delegation prefers the asking agent's live provider and model (including default-started chats and mid-chat switches), so team members always use the lead's current model. Chief feature handoffs (`bots.chief.handoff`) default to Chief's current provider, model, and thinking level (unless overridden by `runtime`) and mark the handed-off chat with `inheritAgentSettings: true` so the lead propagates that model to its team members.
- **`ask_bot` placement.** A chat working in another workspace (an embedded worktree) asks there
  too, in the same chat context, so the other bot's chat is listed beside it and its permission
  prompts can be answered (`server/tools/bots.ts`). Bots' own folders and routines keep the target
  bot's placement.
- **Source-owned Chief UI.** The reserved Chief is excluded from the Bots sidebar,
  settings, setup details/proposals, team membership views and exports. Saved identity,
  instructions, skill/playbook assignments and runtime settings do not override the
  source-defined `managedChiefBot`; its internal memory remains available through the
  host broker. Ordinary Bots remain user-configurable. This lives in the maintained
  Bots vendor patch and requires a permitted plugin refresh to activate.
- **One role mapping in both modes.** `nativeTokens` (`client/native.ts`) is palette-aware when the host passes the
  palette's `selected` colour (`PluginTheme.colors.selected`; only Space App Vibing themes have it, so standalone Paseo
  and third-party themes keep upstream's tokens exactly). With the palette every extra token derives from the theme
  colours with one expression for light and dark, so light differs from dark only in the palette's values
  (docs/theme-sites.md): `surfaceSidebar` is `surface0`; the selected tone (`surfaceSidebarSelected`, the Bots pill, rows and
  the badge backdrop) is `selected`; `surface3` mixes `surface2` toward the text (0.87); `borderAccent` 0.95; the
  placeholder (`surface4`) and faint text (`foregroundExtraMuted`) are the host's faint colour (3:1 or better on the canvas,
  raised and hover in both modes; the dark placeholder moved from `#565b5f`, 2.36:1, to `#959da5`); selected text is the default
  text pushed 3% further from the canvas (`lift`, within 1/255 of the old value in dark, darker than the text in light);
  links are the accent (4.61:1 on the light canvas, 7.80:1 on the dark one) underlined in both modes, because the accent
  alone is not enough to tell a link from the text around it; the shimmer sweep is the text lifted a full difference from
  the canvas (white in dark, black in light); the status dots and faint text are the host's own values (optional
  `PluginTheme.colors.foregroundExtraMuted` and `statusDot*`; absent keys are not created, older palette-aware hosts fall back
  to one expression and upstream's dot hues). Only `interactionHighlight` branches on `dark`. The tooltip bubble is
  `surface2` and the muted `StatusBadge` is `surface3` in both modes. The remaining mode branches are the accepted
  exceptions listed in `docs/vibing-patches.md`, and a test fails when one is added. Dark values are pinned by
  `scripts/paseo-bots-native-tokens.test.mjs`.
- **Managed Chief.** `vibing-chief` is a reserved, host-managed persona: ordinary launches,
  routines and relay tools reject it (`assertOrdinaryBot`). The daemon-only broker
  (`server/chief.ts`, `bots.chief.prepare|call|handoff`, bridge-token gated) serves Chief's
  memory, reviewed skills and read-only Bot tools (no `check_chat`), and starts Chief's
  feature handoffs as ordinary chats in the feature workspace (`handoff`). A handoff chat
  may still use `ask_bot` (`mayAsk` exempts `asked-by: vibing-chief`). See
  [Vibing Chief](./vibing-patches.md#vibing-chief).
- **Sharing.** Export downloads the same portable JSON the import dialog accepts
  (`client/web.ts`), and the 50-bot/50-team caps on team export and import are removed.

Tests: `tests/bots.test.ts`, `chief.test.ts`, `groups.test.ts`, `scheduler.test.ts`,
`sidebar.test.ts`, `presets.test.ts`, `sharing-*.test.ts(x)`, `chat-menu.test.ts` in the
patched checkout.
`sharing-dialogs.test.tsx` needs jsdom, which the checkout does not install, so `vitest run`
reports two unhandled errors that are not failures.

### Antigravity (in place, `plugins/antigravity-provider/`)

Wraps `connect()` so `restrictToConfiguredMcp: true` sessions (used by Bots AI chat title
generation) launch `agy acp` with an allowlisted argv (`--dangerously-skip-permissions=false`,
`--include-default-customizations=false`, `--add-dir <tmp>`, `--agent=<name>`) backed by an
isolated custom agent (`tools: []`, `inheritCustomizations: false`,
`excludeDefaultComponents: true`), force `default` mode without `autoAcceptMode`, refuse
persisted session loads, nonempty MCP servers and CLIs without `systemPrompt.append`, and deny
permission requests immediately (`plugins/antigravity-provider/server/provider.test.ts`).
Keep on every rebase.

### Codex usage (in place, `plugins/codex-usage-source/`)

Reports Codex Enterprise spending allowances in Usage, in the unit the API gives (dollars or
credits, never converted), with their reset time. Vibing's tool rail shows that allowance
through `GET /api/usage/summary`.
It is edited in place because upstream ships it in this repository; keep it on every rebase.

### AIS Switch usage and the theme (fork-owned)

`ais-switch-usage-source` reports the company gateway's shared monthly Claude/Codex allowance by
reading the installed macOS AIS Switch app's login, read-only (see its README).
`space-app-vibing-theme` registers two themes, `dark` and `light`, with the Space App Vibing
palette of each mode (dark is Desktop Plus; light follows the SeaTalk light theme arrangement of Tokyo Night Light tones, where the
cards are lighter than the canvas); keep them equal to `--palette-*` in
Vibing's `src/index.css`. Each theme is exactly the 13 palette colours of its mode, mapped to Paseo's roles by one
function (`colorsFor`) shared by both modes: `border` is the palette's own border value, `raised` and `raisedStrong`
(the composer, user bubbles, badges, secondary fills and the sidebar hover) are the hover colour in both modes
(`#292f35` dark, `#f4f4f7` light), `control` and `popover` are the raised card, `selected` is the selected tone (a light
theme darkens its status dots until they hold 3:1 on it). `default-dark-tint.ts` and Chief's
`CHIEF_PALETTES` use the same assignments (`patches/vibing/palette.ts`, `palette.test.ts`).
It also sets the optional `raisedStrong` (`surface3`) to the same tone as `raised` (`#292f35` dark; `#f4f4f7` light):
without it the theme builder would derive `surface3`, and with it secondary buttons, selected
segments, switch tracks and the light sidebar hover, from the border. `raisedStrong` is a fork
addition to the theme contract (`PluginThemeColors`, the theme schema and builders in
`plugins/themes/index.ts`); themes that omit it keep `surface3 = border`.
It also sets the optional `sidebar` (`surfaceSidebar`) to the canvas and `popover` (tooltips and
hover cards) to the raised card in both modes (canvas and raised of each palette):
the theme contract paints a light sidebar with `control` and a light popover with `background`,
which for this palette (control is the lighter raised card) made them the wrong class compared
with dark. `sidebar` and `popover` are fork additions too; omitted, they keep the old defaults
(dark sidebar `background`, light sidebar `control`, dark popover `control`, light popover
`background`). Upstream's light builder also maps the sidebar hover and selected fills, the workspace
screen and the text on success and destructive fills differently from its dark builder; embedded frames
use the dark mapping (`resolveLightRoles` in `patches/vibing/default-dark-tint.ts`).
Upstream's light status, diff, syntax, terminal ANSI and destructive colours assume a white page, so in the
embedded build `patches/vibing/light-readable.ts` darkens each toward black by the least amount
that reaches 4.5:1 (3:1 for status dots, and for terminal ANSI colours against the canvas only) on
the light canvas, hover and raised surfaces; passing colours, dark and standalone Paseo are untouched.
It never applies to a colour taken from the palette.
Embedded frames show the theme of the host's light/dark mode, chosen in memory from the
`themeMode` query and `space:theme-mode` messages (`patches/vibing/host-theme-mode.ts` and
`theme.ts`); the choice is never saved to the shared settings.

### Better Paseo (`scripts/better-paseo-vibing.patch`)

The embedded entry points register Better Paseo’s chat presentation and file previews.
Vibing enables `liveUiReplies` so replies with `ui` or `app` fences render through GenUI,
and forwards workspace file links to VS Code through `paseo:open-file`. The vendor bundles
the locked `remend` dependency. The embedded build omits the Tasks board and Shiki worker.
Tasks board code follows the plugin's upstream pin. The shared daemon adapter still serves
chat turn usage.

### Generative UI (`scripts/genui-vibing.patch`)

Embedded File cards use one press target and send worktree paths and line numbers to Vibing's
VS Code before considering Paseo's layout API. Standalone clients retain upstream's link and
layout behavior. Regressions:
`node --test scripts/genui-file-links.test.mjs`.

## Upgrading

1. Find each source's latest revision, for example
   `git ls-remote https://github.com/<repository> HEAD`. For monorepo sources, check whether the
   plugin's own directory changed (`git log <pin>..HEAD -- <directory>`).
2. Read the upstream changes, and check the manifest's `requirements.paseo` against the fork's
   Paseo version.
3. Bump `revision` in `scripts/vendor-community-plugins.mjs` and run
   `node scripts/vendor-community-plugins.mjs <id>` (Node 24). It applies the plugin's patch and
   fails if the patch no longer applies.
4. When a patch fails, clone the source at the new revision, `git apply --3way` the old patch,
   resolve, run the plugin's tests, and regenerate it with `git add -A -N . && git diff <revision>`
   (exclude `node_modules`). Bots' patch is developed this way too.
5. Run `npx oxfmt` on each regenerated `paseo-plugin.json`, one file per call.
6. Rebuild into Vibing (`PASEO_WEB_DEST_DIR=<vibing>/scripts/paseo-web npm run build:web`) and run
   `pnpm exec vitest run scripts/paseo-web/paseoWebBundle.test.ts` there; it starts a daemon and
   checks every built-in plugin loads.
7. Update the table above. Existing homes pick up the new bundle on their next start, unless
   their copy was edited (see Updates above).

## Upstream and plugin refresh 2026-12-30

The fork is based on upstream `aa5a47cbf` (Paseo 0.23.2), migrating fork agent storage scans
(`chief-session`, `workspace-open`, `worktree-runtime`) onto bounded `queryRows` pagination.
Bots 0.15.1 (`cb48d0c`) refreshes its shipped dependency shrinkwrap for audit advisories.
Better Paseo `649cc9a6` (1.11.0) adds Traditional Chinese (`zh-TW`), adapts to Paseo 0.23
(removing pre-0.20 compatibility shims), keeps Antigravity `ask_question` and quota replies
visible, and enriches Feishu mentions while retaining Vibing's embedded file routing and
omitting Tasks and PDF panels. Shell Yeah 1.5.2 (`b8b2fb4`) saves unwatched command results on
Paseo 0.23 while keeping Vibing's server shutdown cleanup. GenUI remains unchanged at `65bf5f6`.

## Upstream and plugin refresh 2026-12-29

The fork is based on upstream `a38be870c` (Paseo 0.23.0). Bots 0.15.0 adds a shortcut for the
latest bot chat, detached delegated agents in the subagents bar, same-chat routine runs and
Spanish; in Paseo's composer its `/learn` is now `/bot-learn`. Better Paseo 1.11.0 adds
language packs, including Japanese and Korean; the embedded build still omits the Tasks board
and release notes. GenUI and the Shell Yeah directory are unchanged.

## Upstream and plugin refresh 2026-12-23

The fork is based on upstream `7d26dbdbc` (Paseo 0.22.4). Bots 0.11.0
adds prompt recall and per-bot provider options and improves chat switching.
Better Paseo 1.10.1 improves chat rendering, file previews and image lookup.
The patches retain Vibing's native Bots chat and VS Code file routing. GenUI
remains at `65bf5f6`; the Shell Yeah directory is unchanged through `3746ae87`.

## Upstream and plugin refresh 2026-12-22

The fork is based on upstream `980dadd9b` (Paseo 0.22.3). Bots 0.10.0 improves
optimistic sends and retains streaming chats through focus changes. Better Paseo
1.10.0 gains section-link and mention rendering fixes at its new revision. GenUI
0.4.1 improves charts and mobile inputs. Shell Yeah's directory is unchanged.

## Upstream and plugin refresh 2026-12-21

The fork is based on upstream `db3d54933` (Paseo 0.22.1). Bots 0.9.0 adds
sidebar search and a compact navigation rail. The embedded build keeps Vibing's
native chat and its worktree binding. Better Paseo 1.10.0 updates timeline cards
and file previews. GenUI and the Shell Yeah plugin tree match their existing pins.

## Upstream and plugin refresh 2026-12-19

The fork is based on upstream `643ae816c` (Paseo 0.22.0). Bots 0.7.0 adds
delegated-agent outcome reports and updates its native chat and file opening.
Better Paseo 1.9.0 gains workspace file previews and folds failed tool calls
into work cards. Its embedded task sidebar and VS Code file routing remain
part of the Vibing patch. GenUI is already current. Shell Yeah's plugin tree
matches its existing pin through upstream `3746ae87`.

## Upstream and plugin refresh 2026-12-15

Rebased the fork onto upstream `9b3fbfe57` (0.21.4) and upgraded all four vendored
plugins to their latest upstream revisions:

- **Bots (`paseo-bots`)** `7d120bd` (0.5.1): adopts upstream's updated screens, sidebar
  item, translated media assets, and routine/MCP updates while keeping the Vibing native
  chat slot, worktree-scoped chats, default Codex/Claude seeding, AI chat titles, delete
  all chats, per-conversation runtime choices, managed Chief broker, and palette-aware
  tokens.
- **Better Paseo (`better-paseo`)** `0e83357e` (1.9.0): updates Tasks and timeline
  enhancements with rebuilt offline highlight worker while keeping local-only directory
  discovery, IPC `DaemonClient`, Paseo Bot metadata, embedded `sidebarBotChat`, `liveUiReplies`,
  and VS Code file forwarding.
- **Generative UI (`genui`)** `675d62b` (0.3.3): refreshes upstream improvements while
  preserving host `openFile` handling on web file cards and data limits.
- **Shell Yeah (`shell-yeah`)** `10af432` (1.5.1): adopts upstream's popover fix and keeps
  only the Vibing server cleanup patch.

## Upstream refresh 2026-11-29

Rebased the fork onto upstream `6916ceee4`. Bots 0.3.1, Shell Yeah 1.5.0,
Better Paseo 1.7.0, and Generative UI 0.3.3 already match their upstream
source. Shell Yeah's monorepo advanced, but the plugin directory is identical
to its pinned revision. No plugin pins changed.

## Upstream refresh 2026-11-16

Paseo rebased onto `685e11335`. Chat Polish now pins `5220b9c` (0.14.1); its
patch retains Vibing colors and actions while incorporating attachment text clamping
and natural file-menu height. Bots `069f8eb`, Generative UI `cd50b2a` and Shell Yeah
`7f08467` are unchanged: the first two are current and Shell Yeah has no directory
changes through repository HEAD `5929e52`.

Upstream theme overrides supply sidebar and fill colors. The built-in Vibing theme
sets explicit palette values for those roles; other plugin themes keep the new
upstream derivations. It requires Paseo `>=0.16.0-0`.

## Upstream refresh on November 18, 2026

Paseo rebased onto `4f2fbe18a` (0.16.1). Bots `ae40671` (0.3.1) adds
continued handoffs and MCP OAuth. Vibing keeps workspace-scoped handoff,
native chat, and Chief’s per-run model selection. The vendored server includes
the locked Paseo client and MCP SDK dependencies and their license notices.

Chat Polish `5fb31cb` (0.15.2) uses the updated 0.16 SDK and slash menu.
Shell Yeah and Generative UI have no new source changes.

## Plugin refresh on November 23, 2026

Chat Polish `ceb74fb` (0.15.5) leaves live GenUI replies to their renderer,
restyles background tasks, and adapts to Paseo 0.17's composer and PR update
turns. The Vibing patch retains embedded styling and the offline bundle setup.
Bots `ae40671` and Generative UI `cd50b2a` still match upstream HEAD. Shell
Yeah stays at `e49b7e8` (1.4.2): the `shell-yeah/` tree is unchanged through
monorepo HEAD `29befcc`.

## Upstream and plugin refresh on November 26, 2026

Paseo rebased onto `5c82a2e99` (0.17.4). Chat Polish `308b3e4` (0.16.1) stops
following agents from other hosts, adapts sidebar separator and floating
Explorer toggle styling to Paseo 0.17, maps new 0.17 icons, adds user-message
code formatting, and asks before downloading a replacement headless browser.
The Vibing patch retains embedded styling, light surface parity, and offline
local-management guards. Bots `ae40671` (0.3.1), Generative UI `cd50b2a`
(0.3.3), and Shell Yeah `e49b7e8` (1.4.2, unchanged through monorepo HEAD
`29befcc`) remain current.

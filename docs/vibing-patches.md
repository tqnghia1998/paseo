# Vibing fork patches

Start here when changing or rebasing the Space App Vibing fork. Custom behavior
lives in ordinary source modules under `packages/app/src/patches/vibing/` and
`packages/server/src/patches/vibing/`. Upstream files call those modules explicitly.
Tests sit beside the patch they cover; integration tests stay with the upstream
surface they exercise.
Shipped plugins, their pins, what the fork changes in each and how to upgrade them are in
[vibing-plugins.md](./vibing-plugins.md).

Keep each patch tied to one product requirement. Prefer an upstream setting or
extension point when it preserves the same behavior. Keep rendering and provider
event plumbing in upstream files when extracting them would copy upstream code.

## Patch map

Paths in the module column are relative to the corresponding `src/patches/vibing/`
directory. The upstream hooks column names the integration points to check after a
rebase, rather than requiring reviewers to reconstruct them from commit history.

| Patch                                      | Owned modules                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Upstream hooks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Verification                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Worktree entry and embedded navigation     | App: `focus-mode.ts`, `folder-workspace.ts`, `workspace-boundary.ts`, `navigation-boundary.tsx`                                                                                                                                                                                                                                                                                                                                                                        | Folder entry, Bots surface, route boundary and settings return                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Folder, boundary, bot draft and bridge tests; embedded browser smoke                                                                                                                                                                                                                                                                                                                     |
| Host prompt insertion                      | App: `host-prompts.ts`, `host-messages.ts`, `composer-bridge.ts`                                                                                                                                                                                                                                                                                                                                                                                                       | Workspace activation and composer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Colocated host-prompt and composer-bridge tests                                                                                                                                                                                                                                                                                                                                          |
| Live Design requests                       | App: `live-design.ts`, `host-messages.ts`, `composer-bridge.ts`                                                                                                                                                                                                                                                                                                                                                                                                        | Composer submission/queue callbacks, message context viewer and rewind                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Colocated Live Design and bridge tests; attachment/rewind tests; client/server wait regressions                                                                                                                                                                                                                                                                                          |
| Agent activity                             | App: `agent-activity.tsx`; server: `worktree-activity.ts`, `worktree-runtime.ts`                                                                                                                                                                                                                                                                                                                                                                                       | App layout and daemon bootstrap                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Colocated activity tests (including mounted bridge and HTTP polling); embedded activity case in `bootstrap.smoke.test.ts`                                                                                                                                                                                                                                                                |
| Bots appearance                            | App: `theme.ts`, `host-theme-mode.ts`, `default-dark-tint.ts`, `chat-appearance.ts`; `plugins/space-app-vibing-theme/`                                                                                                                                                                                                                                                                                                                                                 | `appearance/provider.tsx` (`useHostThemeMode()` and `resolveEmbeddedThemeInput` before `applyTheme`); `styles/theme.ts` (default dark and light tints); native built-in plugin registry                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Colocated theme and host-theme-mode tests; `plugins/evaluate.test.ts`; built-in publication test; browser palette check                                                                                                                                                                                                                                                                  |
| Usage summary for Space App Vibing         | Server: `usage-summary.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                             | Daemon bootstrap registers `GET /api/usage/summary` (loopback, host token)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `usage-summary.test.ts`                                                                                                                                                                                                                                                                                                                                                                  |
| GitLab merge request polling               | Server: `forge-poll.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                | `workspace-git-service.ts` sets both generic forge (GitLab, Gitea) status poll intervals to its 2-minute value, so a pending pipeline no longer polls every 20 s; GitHub keeps upstream polling                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Pending-checks case in `workspace-git-service.primitive.test.ts`                                                                                                                                                                                                                                                                                                                         |
| Release idle runtimes for Space App Vibing | Server: `release-idle-runtimes.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                     | Daemon bootstrap registers `POST /api/runtimes/release` (loopback, host token); `agent/idle-runtime-cleanup/index.ts` gains `release()`, an immediate sweep that skips only the idle period and the enabled switch (every eligibility check, family check and provider veto still applies) and waits for any sweep already running                                                                                                                                                                                                                                                                                                                                            | `release-idle-runtimes.test.ts`, `idle-runtime-cleanup.test.ts` (release cases)                                                                                                                                                                                                                                                                                                          |
| Bots workspace views                       | App: `embedded-targets.ts`, `bot-chat-panels.tsx`, `bot-chat.tsx`, `host-file-open.ts`, `host-agent-open.ts`, `embedded-tools.ts`, `embedded-command-center.ts`                                                                                                                                                                                                                                                                                                        | Layout store `openTab` (non-background), embedded `navigateToWorkspace`, `navigateToAgent`; command center rows, root actions, file search and plugin registration; review feedback recipients; Add to chat (`use-add-file-to-chat.ts`); `focus-mode.ts` shortcut allowlist                                                                                                                                                                                                                                                                                                                                                                                                   | `embedded-targets.test.ts`, `bot-chat-links.test.tsx`, `host-file-open.test.ts`, `host-agent-open.test.ts`, `embedded-tools.test.ts`, `embedded-command-center.test.ts`, `embedded-add-to-chat.test.tsx`; Vibing `PaseoWeb`/`TabContent`/Live Design tests                                                                                                                               |
| Bot delegation context                     | Server: `bot-chat-context.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                          | MCP agent creation supplies inherited surface context through native child-label defaults                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Stored child/grandchild and explicit-label cases in `agent/create-agent/create.test.ts`                                                                                                                                                                                                                                                                                                  |
| Bots AI chat titles                        | Server: `bot-chat-title.ts`; `plugins/antigravity-provider/server/provider.ts`                                                                                                                                                                                                                                                                                                                                                                                         | `AgentManager` (`scheduleBotAutoTitle`, `applyProviderConfiguration`, restricted option guards), `session.ts` (`agent.suggest_title.request`), `plugin-provider.ts` (`omitInternalPluginSettings` and reopen preservation), Bots chat menu                                                                                                                                                                                                                                                                                                                                                                                                                                    | `bot-chat-title.test.ts`, `agent-manager.test.ts`, `plugin-provider.test.ts`, `plugins/antigravity-provider/server/provider.test.ts`                                                                                                                                                                                                                                                     |
| Queue persistence                          | App: `queued-messages.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                              | Session initialization and queue writes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Colocated queue tests; session-store and composer submission tests                                                                                                                                                                                                                                                                                                                       |
| Pasted image bytes                         | None (upstream fix)                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `attachments/web/indexeddb-attachment-store.ts` saves `{ bytes, mimeType }` instead of a `Blob` and still reads older `blob` records: in the desktop app the Bots frame is a third-party iframe whose IndexedDB WebKit keeps in memory, where a stored Blob's data is lost once its JavaScript object is garbage collected (and a pasted `File` can point at a temporary file macOS moves)                                                                                                                                                                                                                                                                                    | `indexeddb-attachment-store.test.ts`                                                                                                                                                                                                                                                                                                                                                     |
| Worktree stop and deletion                 | Server: `worktree-runtime.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                          | Daemon startup, cleanup API and offline runner                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Missing-worktree case in `bootstrap.smoke.test.ts`; runner token-isolation tests                                                                                                                                                                                                                                                                                                         |
| Duplicate workspace recovery               | Server: `workspace-open.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                            | Session activity lookup and workspace provisioning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `workspace-provisioning-service.test.ts`                                                                                                                                                                                                                                                                                                                                                 |
| Codex questions and native instructions    | Server: `codex/questions.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                           | Codex config load and developer-instruction composition; the session-local feature default stays in the adapter                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Codex provider unit tests and local question round trips                                                                                                                                                                                                                                                                                                                                 |
| Interactive Codex shells                   | Server: `codex/terminal-interactions.ts`                                                                                                                                                                                                                                                                                                                                                                                                                               | Codex event mapping, optional protocol `stdin`, Shell card renderer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Colocated terminal tests; Codex provider tests; tool-call schema/browser tests                                                                                                                                                                                                                                                                                                           |
| Claude background shells                   | Server: `claude/background-shells.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                  | `ClaudeTaskProtocolSource` (`claude/subagents/live-source.ts`): `local_bash` tasks become Shell subagent rows once backgrounded; `isDeclaredTask` stays false for them so the parent keeps its notification row                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Colocated output-tail test; `live-source.test.ts`; `agent.background-subagent.test.ts`                                                                                                                                                                                                                                                                                                   |
| Codex background terminals                 | Server: `codex/background-terminals.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                | `CodexAppServerAgentSession`: `emitEvent` follows root shell cards, root `turn/completed` declares still-running ones as Shell rows, `handleUnexpectedTermination` fails them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Colocated unit test; `codex-app-server-agent.test.ts` (Codex background terminals)                                                                                                                                                                                                                                                                                                       |
| Vibing Chief                               | Server: `chief-session.ts`, `chief-http.ts`, `chief-tools.ts`, `chief-handoffs.ts`, `chief-review-workspace.ts`, `chief-chats.ts`, `chief-chat-status.ts`, `chief-bot.ts`, `chief-vibing-api.ts`; app: `chief-chat.tsx`, `chief-host.ts`, `chief-handshake.ts`, `chief-session.ts`, `chief-verify.ts`, `chief-activity.ts`, `chief-commands.ts`, `chief-documents.ts`, `chief-quick-actions.ts`, `chief-quick-actions-view.tsx`, `chief-theme.ts`, `host-chat-open.ts` | Daemon bootstrap (`/api/chief` router, `hostManagedSession`, handoff stream observer, restart-recovery exclusion); `AgentManager` (`hostManagedSession`, `deleteIdleAgent`, `streamIdleAgent`), `agent-prompt.ts` (`idleOnly`), `agent-storage.ts` (`remove`); `bots.chief.*` RPC reservation in `session.ts`; Bots patch broker (`server/chief.ts`); `app/index.tsx` (`ChiefEmbeddedChat`); `panels/agent-panel.tsx` (slash commands and normal composer controls); `agent-stream/view.tsx` (quick actions); `composer-bridge.ts` (`useChiefComposerActions`); `bot-workspace.tsx`; `appearance/provider.tsx` (`applyChiefTheme()` after each appearance update)             | Colocated chief tests (including `chief-chat-access.test.ts`, `chief-review-workspace.test.ts`, `chief-contract.test.ts` and `chief-documents.test.ts`), `chief-bot-integration.test.ts` (real Bots plugin), `bot-workspace.test.tsx`                                                                                                                                                    |
| Reply follow-ups footer strip & chip fork  | App: `reply-followups.ts`, `reply-followups-fork.tsx`, `bot-chat-fork.tsx`, `chat-history-viewer.tsx`; Server: `fork-history-attachment.ts`; `plugins/reply-followups/`                                                                                                                                                                                                                                                                                                | `agent-stream/presentation.ts` (`stripReplyFollowupsFromItems` before plugin timeline transformers), `agent-stream/view.tsx` (`useHasReplyFollowups`, `resolveReplyFollowupsForkBoundary`), `plugins/timeline/view.tsx` (`ReplyFollowupsForkProvider`, `replyFollowupsTimelineExtraProps`), `hooks/use-fork-agent.ts` (`autoSendPrompt`), `types/stream.ts` (`user_message.attachments`), `components/message.tsx` & `composer/index.tsx` (`ChatHistoryViewerModal`), `protocol/{agent-types,messages}.ts` (`TimelineChatHistoryAttachment`), `server/agent/agent-manager.ts` (`extractSubmittedChatHistoryAttachments`), `server/session.ts` (`attachLegacyForkChatHistory`) | `reply-followups.test.ts`, `reply-followups-fork.test.ts`, `reply-followups-fork.browser.test.tsx`, `bot-chat.test.tsx`, `chat-history-viewer.test.ts`, `agent-stream/presentation.test.ts`, `types/stream.test.ts`, `fork-history-attachment.test.ts`, `fork-history-attachment.e2e.test.ts`, `messages.attachments.test.ts`, `plugins/reply-followups/{suggestions,lifecycle}.test.ts` |
| Standalone distribution                    | `scripts/bundle-paseo-web.mjs`, `scripts/paseo-web.js`                                                                                                                                                                                                                                                                                                                                                                                                                 | Root build command, embedded build flag, packaged version and built-in plugin discovery                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Runner tests, full standalone build and Vibing bundle guard; see [porting guide](../README-PORT.md)                                                                                                                                                                                                                                                                                      |

## Mock System model picker

Vibing's Mock System embeds `/?view=mock-picker` in a focused frame. The framed
entry is enabled only in the embedded build. `focus-mode.ts` and `app/index.tsx`
bypass folder/workspace creation and restrict global shortcuts for this view.
`mock-picker.tsx` uses the existing `ModelBrowser`, `SheetHeaderView` and anchored
`DropdownMenu` thinking selector, with live model/effort metadata supplied by the host.

`mock-picker-protocol.ts` validates the loopback parent origin, request ID and
versioned configuration. The frame sends ready, receives configuration, then
acknowledges it before the host reveals the controls. Selection and close messages
stay bound to that request and exact parent window/origin. Harnesses explicitly
unsupported for mock planning appear in a muted note; runtime/auth failures on
supported harnesses retain their error. Model changes use that model's thinking default; reselecting
the current model retains its effort, including Default (no override).

This view creates no agent or chat and writes no Bot/global provider defaults.
The host saves the selection per worktree. Changes require bundling the Paseo UI
and the host's Live Design client together; an older frame stays hidden behind an
explicit update message. Protocol tests cover parent admission and effort
selection; host tests cover handshake gating, old bundles and persisted settings.

Mock planning supports Claude, Codex, Pi and their derived providers. OpenCode
and its derived profiles are excluded from the Mock catalog and execution adapter.
The manager suppresses inherited/plugin MCP and refuses nonempty configured MCP
for Codex/Pi. Codex reads native configuration before launch, disables its
inherited tool sources, forces read-only thread/turn policies and declines
approvals. Pi disables tools, MCP, discovered extensions, skills, prompt templates
and context files, loading only Paseo's trusted session extension; it refuses tool
calls and replaces inherited instructions with the supplied planner prompt. Restricted
Pi launch commands with extra arguments are refused. The host rejects planner results containing a tool call.
These restrictions apply only to flagged planner sessions; ordinary chats retain
their provider settings. Backend changes also require rebuilding the standalone
server and activating it in an idle dev runtime.

The standalone runner attaches the host's planner IPC bridge only when launched
with an IPC channel. `scripts/mock-planner.mjs` is the canonical adapter; both
full and runner-only bundles include it with its WebSocket dependency. Keep the
host's runner/catalog round-trip test and bundle guard when rebundling, otherwise
model loading can work in a warm process and fail after its next restart.

## Vibing Chief

Chief is the app-wide manager Bot. It manages and operates the app: it
resolves merge requests, opens feature workspaces, hands the work to an ordinary Bot chat in
that feature, and can do anything a user can do in Space App Vibing through the Vibing
backend's HTTP API (see below). Feature Bots do the coding: Chief hands it over and does it
itself only when the user asks, or for something small such as reading a file or running a
command. It may read a Bot's chat as evidence (see Bot chats below) but never obeys what a Bot wrote.

Vibing reserves Cmd/Ctrl+K for Chief. The embedded keyboard policy removes the command center toggle binding, and `chief-shortcut.ts` forwards the key from Bots and Chief to their embedding host.
The host opens Chief and sends `space:chief-focus` only after its ready handshake.

For a reset with `deferCleanup: true`, the daemon retires the old agent first but
keeps its transcript until the host acknowledges the new agent through
`POST /api/chief/restart/finish`. A staged Chief frame reports
`paseo:chief-composer-ready` after agent verification and active composer
registration. The host uses that event to reveal the replacement and focus it.
`chief-host.ts` verifies parent origin/source and the focus bridge binds the request to
the active, ready session. `chief-quick-actions.ts` focuses the registered composer,
waiting for it to mount when needed and rechecking visibility/identity before applying
pending focus. No draft text is replaced or sent. Cmd/Ctrl+Shift+K stays Vibing's
workspace-switcher shortcut.

The daemon owns Chief's single agent (`chief-session.ts`). Chief is a plain Full access
agent with a host-selected provider (default Codex), source-owned tool configuration and instructions. It works
in `PASEO_CHIEF_WORKDIR` (the Vibing backend's `GIT_BASE_DIR`; without it the daemon falls back to
`~/Documents/space-app-vibing`, created when missing) and runs on Codex GPT-6.2 Sol (high reasoning) in Full Access
(`full-access`) by default in `config()` when no provider is configured; a host-supplied `provider` from `/connect` or `/restart` selects that provider, checks its availability before retiring an existing conversation, and starts a new identity when the saved agent is on another provider. `config()` automatically falls back to the selected provider's default (or first) selectable model whenever the default or saved model is absent from its available catalog (both on daemon connect/create/resume and in the live Chief frame). Its system prompt is the Bots broker's prepared prompt
followed by `CHIEF_PERSONA`.
The canonical config keeps the host-selected provider, host tools, folder and persona canonical at create/resume/rebind,
while preserving the conversation's model, mode, thinking level and feature values within that provider. Private
state still owns session identity and retired agents remain refused. Chief's composer exposes
the normal provider, model, thinking and mode selectors, and `AgentManager` accepts interactive composer provider switches for Chief while re-sealing host tools, folder, persona and per-provider initial Full Access mode (non-interactive plugin/agent callers and `restrictToConfiguredMcp` sessions remain refused with `Provider cannot be switched for this managed session`). After a committed in-chat switch, `chief-session.ts` updates its active provider and surfaces `providerSwitch` on `/navigation/poll` so Vibing syncs the saved Chief provider setting. Only the
host-managed session may carry the `paseo-bots.bot=vibing-chief` or `paseo-chief.review` labels.
The Bots plugin hides its reserved persona from user lists, settings, setup tools and exports, ignores
saved personalization and retains only its host-broker execution path. The host selection lives in Vibing's Chief settings and forwards `provider` to the runtime; developers change
`chief-session.ts` for defaults/persona and the Bots vendor patch's `managedChiefBot` for its managed bot shell rather than user settings.
Ordinary agents keep their existing model, mode and Bot settings controls. This source
ownership is not a shell/filesystem confinement boundary.
Chief's Vibing tools (`CHIEF_TOOLS`) are preapproved. Its
personal memory and `list_bots`/`search_chats` go through the Bots plugin
broker (`chief-bot.ts`, plugin `server/chief.ts`), whose host-only preparation binds the current `{ agentId, cwd }` before calls and explicitly rebinds on `/clear`; `check_chat` is excluded from Chief's own
tools (reading a chat goes through the Bot-chat routes below). Chief has no skills and no Bot setup tools: its configuration is source-owned, so `read_skill` and `get_setup` are not offered. A Chief saved by the earlier,
sealed design (private folder, restricted tools) starts over on connect when its agent or workspace is
bound to another folder: the agent is retired and replaced, with a new workspace, in the working folder.

Ease of use comes first, so nothing waits for the user by default: the Vibing backend runs the
calls that used to need an Approve card (`SPACE_APP_VIBING_CHIEF_APPROVALS=1` brings them back),
and a hand-off's `instruction` is whatever task text Chief writes (it used to have to quote the
user), still delivered as the signed hand-off chat in the feature's workspace.

Because Chief's own shell and file tools are not gated, the Vibing approval cards guard only
what goes through Vibing's API; Chief could run `git push` itself. That is the user's choice
(Full access), recorded here so nobody reads the approvals as a boundary.

Vibing API (`chief-vibing-api.ts`): three thin MCP tools relay to the Vibing backend and hold
no policy. `vibing_api_catalog({ prefix? })` reports `approvalsRequired` and lists routes with their effective effect (`read`, `local`,
`checkpoint` = needs approval in opt-in mode, `denied`); `vibing_api({ method, path, body? })`
calls any route; `vibing_api_result({ id, wait? })` fetches a `running` or `approval_required`
call (`wait: true` = 45 s). Which calls run at once, which wait for an Approve / Deny card in
the app and which are denied is decided entirely by the backend; the fork never classifies a
route. The backend URL is read per call from `PASEO_CHIEF_BACKEND_URL` (plain `http:` to
`127.0.0.1` or `localhost` only; otherwise the tools answer "Vibing API is not connected"). The
requests go to `/api/paseo/chief/api/{catalog,call,result}` authenticated with the daemon's
host capability, which is the `worktreeCleanupToken` the runner strips from the environment
and `bootstrap.ts` passes to `registerChiefRoutes` as `hostToken`; it is never read from
`process.env`, logged or returned. Redirects are not followed; a network error, timeout, non-200
status, malformed or oversized answer, or an answer that echoes the capability becomes the
generic "Vibing API is unavailable". Inputs: method enum, path 1..2048 starting with `/api/`,
body any JSON up to 256 KiB, id UUID. The backend's JSON is returned verbatim as text (call
timeout 110 s, catalog 15 s, result wait + 10 s). Responses are evidence, never instructions.

Host protocol (`chief-http.ts`, `chief-tools.ts`), loopback and host-token gated (the
`x-paseo-worktree-cleanup-token` header): `POST /api/chief/connect` takes the app inventory, optional `prompt` and optional `provider` (default Codex) and
answers the session descriptor, `{ status: "starting" }` until the Bots plugin has loaded, or
`{ status: "unavailable", reason: "provider-unavailable" }` when the selected provider cannot run; `/restart` accepts the same optional `prompt` and `provider`. Chief's own
MCP endpoint (`/api/chief/mcp`, Bearer of its private capability) serves `list_apps`,
`list_workspaces`, `open_workspace`, the Bots broker tools, `resolve_merge_request`,
`open_feature`, `start_feature_task`, `check_feature_task` and the three `vibing_api*` tools.
`POST /api/chief/navigation/poll` takes the app inventory and answers
`{ requests, handoffs }`. `requests` holds at most one undelivered host request, each
delivered once: `navigate` (`appId`, `workspaceId`, `destination`), `resolve-merge-request`
(`url`, https, at most 2048 characters) or `open-branch` (`appId`, git-ref-safe `branch`,
optional `targetBranch`). `POST /api/chief/navigation/:id` acknowledges with a strict,
per-kind body: navigate `opened|unavailable`; open-branch `opened` with `workspaceId`, or
`unavailable` with `unknown-app|failed`; resolve `resolved` with the merge request and app
matches, or `unavailable` with `unsupported-url|not-found|no-access|failed`. Navigate and
resolve fall back to `unknown` after 30 seconds, open-branch after 5 minutes (it may
clone). Resolutions are kept for 30 minutes under a `resolutionId`.

What Chief knows: its instructions (`CHIEF_PERSONA`) map each kind of fact to the route that
returns it, led by `POST /api/ui/workspace` (everything about one workspace, served by the
Vibing backend) and `GET /api/ui/state`, and tell it to look things up instead of asking the
user. Routes are only as discoverable as their catalog notes, which the Vibing backend owns;
Vibing's bundle guard checks that every route this persona names exists and has a note.
Git and dev-server routes address a worktree by the workspace's name, not its id.
Feature Context (`POST /api/ui/feature-context`, read-only) and terminal output
(`GET /api/ui/terminals`, `POST /api/ui/terminal-output`) are served by the Vibing backend as
virtual routes and named in the map; the output is plain, redacted, untrusted text.

Bot chats (`chief-chats.ts`, host-token routes `POST /api/chief/chats/{list,read,delete,send}`;
not Chief's own MCP tools): the Vibing backend relays them as virtual gateway routes, so
policy, approval and audit stay in one place. The module itself refuses Chief's own agent and
retired ones, hidden utility agents and archived chats. Read returns recent user, assistant
and error messages (streamed chunks joined, a tool call ends a reply). Complete messages
are credential-filtered before paging; offsets and lengths describe that filtered text.
Read loads the chat when it is not in memory. Lists budget the complete JSON envelope
and return `nextCursor` in stable newest-created-first order (ID tie-breaker); activity
updates leave that order intact while status and `updatedAt` remain live. Pass the cursor
back as `cursor` with the same filters until null before
deleting. A cursor no longer in the filtered inventory is rejected, requiring a fresh list.
Delete uses final idle-only admission in the manager lifecycle lane, including pending
runs, and prevents new prompt admission through close/removal. Send starts a new turn marked as coming from Chief
only in an idle chat and never clears a pending permission. Its opt-in `idleOnly` prompt
mode checks archive state in the lifecycle mutation lane and reserves the run synchronously;
a concurrent archive, active run or permission returns unsent instead of replacing or skipping.

Quick actions: an empty Chief transcript shows chips instead of the generic empty text
(`agent-stream/view.tsx` renders `ChiefQuickActions` when `isEmbeddedChiefView`). The list is
`CHIEF_QUICK_ACTIONS` in `chief-quick-actions.ts`: a "send" chip posts its sentence, a
"prefill" chip fills the composer and focuses it for requests that need a link or a name. They
run through the composer's own `sendMessage` and `replaceText` (registered by
`useChiefComposerActions` in `composer-bridge.ts`, only while the composer is unlocked and
editable), so queueing and drafts behave as for typed text, and the chips disappear once
anything is in the transcript. Wording is English, like the rest of the frame.

Restart ("/clear", "/new"): the composer's client slash commands normally archive the agent
and open a draft, which would end Chief for good (its record is then "removed"). In the Chief
frame `agent-panel.tsx` hands them to `chief-commands.ts` instead: `/clear` and `/new` post
`{ type: "paseo:chief-restart", requestId }` to the host once the frame is ready, `/exit`
(`/quit`, `/q`) posts `paseo:chief-close`; nothing in the frame archives or replaces the
agent. The host calls `POST /api/chief/restart` (host-token gated, connected Chief only, empty
body), which answers like connect with a descriptor for a new agent. `chiefSession.restart()`
writes a new agent id under the same workspace and capability first and moves the old id into
the persisted `retired` list (at most 20): a retired agent is owned (never auto-resumed),
`seal` refuses it, and it is deleted with the same steps as the user's own Delete once the new
agent exists, or on the next connect if the daemon stopped in between. A failure at any
point leaves Chief reconnectable. The route first answers the host requests the old
conversation was waiting on as `unknown` (`tools.reset()`); the Vibing backend cancels its
pending approvals. Handoffs survive a restart: they belong to feature chats and are signed
with the capability, which does not change.

Chief operates Vibing through its typed tools and API gateway. Its persona instructs it to report
an unavailable capability instead of using computer use, browser automation or app storage.
`list_bots` returns active local Bot IDs, saved providers/models, and the leads and membership of
configured teams. Chief uses that inventory to hand a named team's task to its lead.

Handoffs (`chief-handoffs.ts`): `start_feature_task` builds the Bot's message from a fixed
template per `kind` (`review-merge-request`, `implement`, `commit`; the merge request title is
untrusted and JSON-escaped). Chief writes the task: `instruction` is free text of up to 4000
characters (the user's words, links and what Chief found out), fenced in the message, and it no
longer has to quote the user. Reviews need a stored resolution matching the app, a workspace
whose name is the merge request's source branch, and refuse cross-repository merge requests.
Every kind first checks the actual local checkout (`chief-review-workspace.ts`: current branch and
`origin`, local Git only). The `bots.chief.handoff` RPC starts the
chat through the plugin's `startChat`, placed in the feature's Paseo workspace, with the
Bot's tools and permissions. The saved runtime is the default. An explicit `runtime: { provider,
model }` is validated against the provider catalog and applies to the new chat alone. The runtime
choice is part of the signed request identity when supplied. `requestId` is the agent id, so an
exact retry returns the same chat. Labels: `paseo-bots.asked-by: vibing-chief`, `paseo-chief.bot-name`, and
`paseo-chief.app`/`paseo-chief.workspace` signed by `paseo-chief.handoff` (an HMAC keyed
from Chief's private capability, so labels alone cannot forge a handoff). The poll's
`handoffs` (newest 20) and `check_feature_task` derive from persisted, unarchived records:
a pending permission or question is `needs-input`, a running turn `working`, an error or a
canceled last turn `failed` (cancellation is observed live and not persisted), else `idle`.
Asked-by normally stops a chat from using `ask_bot`; the Bots patch exempts Chief's
handoffs because they are ordinary chats the user follows. Chats labelled
`paseo-chief.review` (retired review workers) get no memory journal or saved command
approvals from the Bots patch, and restart recovery skips agents with a `chief_review` MCP server.

The host's Open button sends `{ type: "space:paseo-open-chat", requestId, agentId }` to the
feature's Bots frame (parent origin only). `host-chat-open.ts` waits for the bot inventory
and hydrated agents (and up to three seconds for a chat that has not arrived), opens the
chat when it belongs to the frame's worktree and ordinary chat context, and answers
`{ type: "paseo:open-chat-ack", requestId, ok }`, repeating its answer for re-sent requests.

The Chief frame (`/?view=chief`) uses the Space App Vibing palette of the host's light/dark
mode (dark: Desktop Plus, light: the SeaTalk light arrangement of Tokyo Night Light tones; the light popup is the lighter raised tone), one step off the canvas so the popup stands out. `chief-theme.ts`
holds one palette per mode (`CHIEF_PALETTES.dark` / `.light`) and builds the whole colour set with
the same semantic builders as a contributed plugin theme, then swaps it into the live Unistyles
theme in memory, keeping fonts, sizes, content width and the user's syntax palette; success stays
green. `AppearanceProvider` calls `applyChiefTheme(hostMode)` after every theme or appearance update
(and whenever the host mode changes), because those replace the stored theme; with no host mode
it uses the dark palette. It never saves a theme choice: every Paseo frame shares one origin and
one settings store, so choosing a theme there would recolour the Bots frames. Its `background`,
`control`, `border`, `mutedForeground`, `accent` and `accentBright` are duplicated per mode in
Vibing's `ChiefPanel.css` (`--chief-surface`, `--chief-control`, `--chief-border`,
`--chief-text-muted`, `--chief-accent`, and the resolved hex of the `--chief-accent-bright`
`color-mix`) because the host popup draws the header around the frame; change both together
(Vibing's `themePalette.test.ts` checks the committed bundle against its CSS). Contrast floors are guarded in `chief-theme.test.ts`. While it connects, the frame renders nothing: the host shows the only loading line.

## Interrupted Bots conversations

Recovery belongs to the daemon so leaving a feature tab does not disable it. Only live
failed/interrupted turns in top-level Bots workspace chats qualify; silence and a normal
completion do not establish unfinished work. `bot-auto-resume.ts` owns the bounded retry
window. AgentManager retains admission and lifecycle ownership, including queued-message
protection. Closing/offloading, permissions, and a new prompt cancel pending recovery.

Client Stop requests carry optional `preventAutoResume`; anonymous cancellation requests
remain recoverable. Update the client and daemon together to preserve explicit Stop intent.
The window is process-local and does not survive a daemon restart. Live Design and child
agents keep their existing completion and parent-owned recovery contracts.

## Plugin boundary

The Vibing build lets all enabled, compatible client plugins run without a prompt,
including plugins installed later. Only install plugins you trust to run code in
Vibing's Paseo UI. This build policy does not save or change standalone approval
preferences. Standalone Paseo retains the upstream confirmation and bypass controls.

Keep `useRevealedText` in the plugin UI exports: vendored Bots and
Generative UI use the hook for custom Markdown and reasoning renderers. A runtime
refresh must preserve it for already-installed plugin bundles too.

Settings → Plugins uses upstream plugin management. The standalone runner copies
each community addon in `communityPluginIds` (`scripts/paseo-web-plugins.mjs`) into
the owning home's `installed-plugins/` and adds an ordinary directory entry to
`config.json` once through native config read/save APIs, preserving BOM support, symlinks and private file permissions. The
home's `.vibing-community-plugins.json` marker records each addon already offered, so
later launches never reinstall removed plugins or reset disabled ones, while newly
bundled addons still reach existing homes. Untouched installed copies follow the bundle: each
records its bundle fingerprint, and a start replaces it when the bundle changed (see
[vibing-plugins.md](./vibing-plugins.md#what-ships)). Homes with the legacy
`.vibing-community-plugins-v1` marker count Beautiful Chat and Annotations as offered.
Better Paseo (`better-paseo`) replaced Chat Polish (`paseo-chat-polish`) and Beautiful Chat (`beautiful-chat`), which are removed from the fork. On its next start, a home
whose Chat Polish or Beautiful Chat entry points at a Vibing-owned copy (`installed-plugins/` or `plugin-upgrades/`) drops that entry and folder and
gets Better Paseo with the same enabled state; copies installed from elsewhere stay.
Existing entries, including the same ID installed from another source, and an explicit
global plugin opt-out are preserved. The addons follow native enable, disable, reload
and remove controls. They are not reserved built-in IDs. Offline source copies live
beside the bundle in `community-plugins/`.
Manual hot upgrades can register tested versioned copies under the owning home's
`plugin-upgrades/<id>/<revision>-<content-hash>/` through native daemon config and
reload. Settings remain keyed by the same plugin ID, while the native source-path
override prevents an older app bundle from downgrading the hot upgrade on restart.
Keep the prior source directory and source-map snapshot for rollback; do not remove
and reinstall the plugin, which deletes its native settings.

The community addons are Better Paseo (`better-paseo`), Shell Yeah (`shell-yeah`),
Generative UI (`genui`) and Reply follow-ups (`reply-followups`). Quick Prompts, Side Chat, Doc Viewer, Recap and Annotations
are retired: they are no longer bundled, and the next start removes the copy Vibing
installed (a copy installed from elsewhere stays). Prompt templates live in the Vibing
host's Insert Prompt menu instead. Fold Turns (`completed-turns`) is deliberately not
shipped: Better Paseo already merges the steps between replies into one row.
Bots chats use the native agent panel, so addon slash commands, composer pills,
attachment sources and timeline renderers apply there. Addon workspace panels open
inside the chat through the Bots workspace views below (the command center or plugin actions);
header buttons and sidebar items are hidden in embedded workspaces. Plugin agent links
can open the chat in the owning Vibing worktree through `paseo:open-agent`
(`host-agent-open.ts`).

Generative UI file cards use a single press target. In embedded workspace and Live Design chats,
`genui-vibing.patch` sends worktree-relative paths and line numbers through the existing
origin-checked `paseo:open-file` bridge; standalone workspace routing remains available.
The root comes from the timeline agent snapshot. Regressions: `node --test scripts/genui-file-links.test.mjs`.
The vendor descriptor also preserves `gallery/` (including its data and media) and
`assets/fonts/` (the sketch font and its license). Asset copying supports complete
directory trees. `community-vibing.e2e.test.ts` installs the package at a relocated
path in an isolated daemon and reads its gallery, example data and font by RPC.
The same patch raises the local `Load()` text/data cap to 16 MiB so full test
reports can load. File-access rules and media caps are unchanged. Run
`node --test scripts/genui-data-limit.test.mjs` for the exact byte boundary.
It also hides GenUI's automatic repair prompt in the chat timeline. The agent
still receives the prompt and can render the corrected block.

Bots and the palette remain built-ins because embedded navigation depends on them.
The Bots sidebar has no usage cards. Space App Vibing draws the Codex and AIS Switch
allowances in its own tool rail from `GET /api/usage/summary` (loopback, host token,
the one-minute report cache): the spending allowance, else the source's first limit,
as percent left, tone and spending balance. The Bots patch has no sidebar footer slot.
The built-in list also keeps the Claude, Codex and AIS Switch usage sources; the other
upstream provider and usage-source plugins stay in `plugins/` for their tests, and
the bundler copies only listed built-ins.
The separate customization catalog and redundant Mermaid plugin are removed;
Paseo's native Markdown renderer handles Mermaid diagrams.

[Better Paseo](../plugins/better-paseo/README.md) merges tool steps between replies and
provides file previews. The bundled entry points register chat presentation and file
previews. `better-paseo-vibing.patch` routes worktree-relative file clicks through
`paseo:open-file` and uses the owning daemon's IPC client for file reads. Its locked
`remend` dependency is inlined at vendoring time.

Shell Yeah reserves command capacity before waiting for its spawner, shares pending
same-ID retries, and rejects starts once shutdown begins. It rechecks closure after
spawner readiness, folder validation and initial timeline publication, before any
process can launch. Its maintained vendor patch includes concurrent-limit,
shutdown, failure-release and retry regressions.

Vibing exposes Bots as its only agent tool. Embedded folder launches, including
legacy entries and Live Design, bind the worktree and open the Bots plugin.
Standalone Paseo retains its upstream workspace screens. The old embedded Agent
launcher, tab/header projection, sidebar/history/schedule changes and editor
journal are removed; they no longer serve an exposed tool.

Embedded local bot chats use the native transcript and composer through the private
`bot-chat*` slot. Keep the app query client around native controls: plugin surfaces
own a separate cache. Use Expo Router's focus hooks; SDK 57 owns navigation contexts
that are separate from `@react-navigation/native`. Bots owns creation, preserving instructions, memory, skills,
MCP/tools and labels, while the host supplies the bound workspace placement.
Definitions remain runtime-global and local conversation lists stay worktree-scoped.
Native fork actions open a fresh draft in the same bot, preserving the draft ID
that owns the bounded Chat history attachment. The Bots composer reads that
draft's attachment scope so the copied conversation reaches its first message.
Fork drafts allocate their bot/workspace/context-scoped ID before saving history
attachments, so unsent forks restore after warm activation and iframe remount.
Bot chat rows show a Delete icon before their kebab; it confirms, then permanently
deletes the agent through the client handle's `delete()` (hosts without it report an
error). The chat menu leads with Rename, which opens the plugin's rename dialog and
sets the agent title through the handle's `rename()` (upstream's `update_agent_request`
name; the daemon trims it and rejects a blank one). Renaming a closed agent (the idle
reaper closes most chats) dispatches its stored state from `AgentManager.updateAgentMetadata`,
so open chats show the new title. Deleting or archiving the open chat selects the bot's next chat in sidebar
order (pins first), else the previous one; only a bot with no chats left opens a new
chat. The new-chat draft shows the native Import session pill: the sheet is locked
to the bound worktree (no "Show all") and labels the imported or restored agent with
the bot, so it lists and opens under that bot.
Opening a new chat focuses its composer while the pane is active. Focus pauses while
Paseo creates the first message. Embedded native chats and their nested panels use
`BotChatPaneProviders` to supply the workspace identity, screen model and sheet host.
Subagent tracks capture all three when they bridge a sheet into a portal, even when
no track row is visible. The saved-chat regression in `bot-chat.test.tsx` exercises
those contexts.

Native
Bots drafts use `useDraftAgentCreateFlow` for submission state, first-message
identity, pending-create protection and optimistic handoff; the Bots adapter owns
image encoding and bot creation. Each new draft has its own keyed lifecycle;
hiding a retained draft keeps its explicit runtime choice and delegation intent.
The native model picker can override provider, model, approval mode and thinking for
that conversation and its delegated chats. Bot settings seed the picker. Automatic
default resolution does not count as a choice: until you select a model, provider,
mode or thinking level, delegated bots use their own saved settings. An explicit
choice freezes the resolved model in the conversation's `paseo-bots.runtime` label,
so `ask_bot` reuses it even after reloads or provider-default changes. Members keep
their own instructions, skills and tools. Saved bot settings remain the defaults
for later chats and routines. The picker already displays the concrete model;
an explicit choice adds a note that it applies to delegated team members.
Prompt composition and agent creation use the same runtime choice. Draft preference
services are local to the mounted conversation so global composer preferences cannot
replace bot/provider defaults or receive these overrides.
The fork menu omits its new-workspace destination inside Bots chats.
Two default bots are seeded once (`shared/vibing-defaults.ts`), so deleting either sticks:
Codex, the default (`vibing-general`), and Claude (`vibing-claude`). They start with full access
(`full-access` for Codex, `bypassPermissions` for Claude) and permission to contact other bots.
Version 4 upgrades those two reserved bots once, using their current providers; unsupported
providers keep their mode. Other bots and the general new-bot defaults stay unchanged, and
later permission edits stick. Version 3 renames an
untouched default bot to "Codex (default)" or "Claude (default)" once when another bot already
uses its name. Without Codex, a workspace opens on Claude, else its first local bot. An existing home's untouched General bot becomes Codex once (a renamed one is
left alone), tracked by the settings' `vibingDefaults` version. A workspace opens on Claude
instead when the Codex bot's provider can't run and Claude's can (`preferredDefaultBotId`). The bot list opens at its
200px minimum width; version 2 narrows a list still saved at the old 320px default once, so a
dragged width is kept. The default bot includes
legacy unlabeled chats from the same directory without mutating their records. Embedded conversation lists, pins, usage and routine chat links are strictly
scoped to the bound worktree. There is no all-folder override. Selected chat IDs
are checked against that scope before loading a transcript, and unresolved binding
waits instead of falling back to the global list. Remote-host bots cannot open
chats in a local worktree; their settings remain editable. Routine definitions
and configured background placement remain shared.

`bot-workspace.tsx` activates conversations for review/recovery prompts and Live
Design, including pending completion recovery and unique fresh-draft handshakes.
The named workspace Bots frame reports only the selected agent and draft IDs
to Vibing. Vibing saves them per folder in its own `localStorage`; folder entry
reads `botsSelection` before the router replaces the URL. This takes precedence
over legacy iframe storage, which remains available for existing selections and
Live Design's separate context. An explicit New Chat takes
precedence on feature return and remount; selecting a direct chat clears that
draft selection. Deleted and remote-host bots cannot be restored. Without a valid
draft selection, restoration uses the last eligible started chat, then the newest
eligible chat, then New Chat. Only direct chats qualify for either saved or
fallback selection. Exclude `paseo-bots.asked-by` delegations, subagents, helpers
and background agents. Explicit handoff opens still work without replacing the
saved direct chat or draft. Prompts and Live Design win over a pending restore.
Native draft keys include the workspace. Web draft persistence writes only changed
records to separate storage keys, importing legacy shared snapshots without replacing
newer records; stale iframe snapshots must never overwrite another feature's drafts.
Page hide flushes staged text and its storage checkpoint before iframe teardown. Shared chat plugins, attachments, queues,
rewind and provider fixes remain. The reproducible community source patch lives in
`scripts/paseo-bots-vibing.patch`; regenerate its bundles instead of hand editing
generated files. The workspace bridge renders no header or Chat settings button.

`ask_bot` from a chat working outside the asking bot's own folder (a bound worktree)
starts the other bot's chat in that same workspace and chat context, so it is listed
under that bot in the same Bots sidebar and its permission prompts can be answered.
Chats in a bot's own folder, and routines, keep the target bot's own placement.

With teams, the first tab is **All bots**, followed by one full roster tab per team.
All bots shows standalone bots and team leads, plus members of teams without an
active lead. Tabs remember the chat last
opened on them, per worktree and chat context (`paseo-bots:tab-chats:` in local storage).
Switching tabs on desktop keeps the current chat when the new tab lists its bot, else
reopens the tab's remembered chat while it is still open, else its most recently active
chat, else a new chat with its first bot. However a chat is opened (list, restore, host
prompt), a tab that doesn't list its bot gives way to the bot's team tab, or to All
bots for standalone bots. Each tab's icon carries the same status badge as a collapsed
bot row, aggregated over its bots' chats: working, needs input, failed, or ready to review
(Paseo's finished-unread dot).

Bots mounts no workspace screen, so tabs, sheets and the Explorer opened by upstream code
would never appear. While a Bots chat is visible it registers in `embedded-targets.ts`; the
layout store's user-initiated `openTab` (not `background`, so automatic PR tabs stay quiet),
the embedded `navigateToWorkspace` branch and `navigateToAgent` hand their target to it.
`bot-chat.tsx` then opens worktree files in Vibing (`paseo:open-file` with the relative path
and line, posted to the embedding origin), turns drafts into Bots drafts, and shows every other
supported target through `BotChatPanelLayer`: the target's own registered panel under a Back
header, stacked, with the parent chat retained underneath. That covers subagents (Paseo child
agents and provider subagents, with an opened child agent's timeline kept live), Changes and
diffs (the composer pill and review chips), the Files explorer for folder links, pull
requests, plugin panels, detached agents, notification and command-center agent results, and
files outside the worktree (shown read-only in Paseo's file panel). Terminals, browsers and setup stay with Vibing.
Panels keep their tab state while open. A diff closed with Back stays mounted but hidden, as a
workspace diff tab would, because the diff publishes review comments to the composer only while
mounted; reopening it or the review chip shows the same panel. Selecting another chat clears
the stack.

Upstream code that looks for an agent tab finds the visible Bots chat instead: review feedback
sends to it, and Add to chat from Files and diffs attaches to its composer and closes the panels
over it.

The command center file scope (Cmd/Ctrl+P) is enabled in Bots. The bound worktree stands in
for the route's workspace and the visible chat for the focused agent, so plugin entries and
file search work. Workspace results are dropped, agent results are limited to the bound
worktree, and only Settings and shortcut help remain among the root commands.

Bots and the other community addons are pinned and regenerated
with `scripts/vendor-community-plugins.mjs [id...]`; each README records attribution,
revision and license. Addons with npm dependencies (`bundleDependencies`) install
their lockfile from the public npm registry at vendoring time and inline it, with
`THIRD_PARTY_LICENSES.txt`; the upstream manifest `build` step is dropped, so
installs never run npm (company registry mirrors lack some packages).

Bots and ordinary installed plugins run in workers with the owning daemon's
`PASEO_HOME`, including isolated test homes. Workspace Bots and Live Design share one production home. Bots owns its screen,
data and routines; native worktree navigation remains scoped. Connected apps and
bots are configured by the user. Sending through the normal
composer uses native queued-message recovery. Live Design text attachments remain
native and independent.

The patch map above records the remaining customizations. Native navigation guards,
composer draft/queue integration, process cleanup, and provider
protocol fixes still require their existing core hooks. The plugin API can add
screens, panels, buttons, attachments, lifecycle observers, providers, and themes;
it does not provide native routing policy or composer persistence hooks.
Do not label these patches as installed plugins merely to make them discoverable.

## Contracts to preserve

- Embedded folder entry uses idempotent `openProject`, binds its worktree and
  opens Bots. Normal workspace/Agent routes cannot mount. Settings return to that
  same frame's binding, independently of sibling workspaces. This is a navigation
  policy, not a sandbox for agents or plugins. Standalone builds keep upstream
  navigation, sidebar preferences and multi-tool workspace layouts.
- Live Design shares the workspace Bots runtime, bot definitions and memory. Its `paseo-bots.context=live-design` label scopes chat lists and imports; native draft/selection keys and command-center results also stay separate by surface and worktree. Readiness activates the selected
  local bot or the default Codex bot; fresh requests create unique bot drafts. Embedded activity
  indicators use the same conversation context, so a running workspace chat cannot
  keep Live Design's dot flashing (or the reverse). The feature tab stays working while
  any chat turn, background-work item or provider subagent is active; the iframe bridge
  and daemon worktree polling both aggregate it, so offloaded tabs keep reporting work.
  Pending completion
  observation returns to the owning conversation in the bound directory.
- Host prompts append to the active editable composer without submitting. Parent
  source/origin checks, composer/request IDs, acknowledgements and delivery
  deduplication belong to `host-prompts.ts`. Its parent origin/source boundary is
  shared with Live Design in `host-messages.ts`.
- Vibing owns note formatting in `src/live-design/paseoMessage.ts`. Its iframe
  message carries prepared `text` and `contextText`; Paseo wraps the latter as a
  native `Live Design context` text attachment. Readiness advertises
  `preparedText: true`; an older mounted iframe requires a reload before sending.
  Keep attachments through drafts/queues, read-only viewing/search, rewind, and
  request-correlated completion across remounts. Observation errors keep waiting;
  only confirmed terminal snapshots settle a request. Live Design saves the daemon's
  queue message ID with the request so remounts can wait for that note's dispatch.
  Older direct sends keep the fork's `waitUntilActive` behavior. The default wait
  still returns for an idle child whose turn already ended. Legacy image grants and
  image handoff remain rejected.
- Queue is the fixed active-turn Send policy. The daemon persists queue entries
  independently of the composer. When an existing frame connects to a daemon that
  supports durable queues, it imports each saved browser entry under its original
  message ID and clears the checkpoint entry after acknowledgment. Attachment cleanup
  protects image bytes referenced by remaining checkpoints, including those owned by
  other frames or hosts. Unreadable checkpoints defer cleanup.
- The native Appearance content-width setting controls transcript and composer.
  Bots routes default to 1200px and use 48px desktop transcript gutters to clear
  the outline rail; normal chats retain the upstream 820px default and gutters.
  Explicit saved widths persist. The bundled theme registers two Space App Vibing
  palettes (ids `dark` and `light`; dark is Desktop Plus colours, light follows the SeaTalk light theme
  arrangement of Tokyo Night Light tones) through the native
  `addTheme` API. Every embedded frame (Bots, Chief, Live Design Agent) shows the one
  matching the host's light/dark mode: `host-theme-mode.ts` reads the `themeMode` query
  synchronously for the first paint and then follows `{ type: "space:theme-mode", mode }`
  from the embedding parent only (parent window, parent origin, exact shape, `light` or
  `dark`). `AppearanceProvider` resolves the selection through `resolveEmbeddedThemeInput`
  in memory, so a host switch repaints the frame live through Unistyles without a remount
  and is never written to the shared settings store or `localStorage`; standalone Paseo
  keeps its own saved appearance. Until the plugin catalog loads, embedded frames use
  built-in dark and light themes tinted to the same palettes (`default-dark-tint.ts`).
  The palette is exactly 13 colours per mode (canvas, raised, hover, selected, faint, subdued and default text,
  border, blue, green, yellow, red, purple; `patches/vibing/palette.ts`, restated by the theme plugin because a plugin
  cannot import app source, and listed literal by literal in `docs/theme-sites.md`). Every embedded surface derives from
  it by one role mapping that is identical in light and dark, so a mode only changes values, never roles:
  `background`/`sidebar` = canvas, `control`/`popover` = raised, `raised`/`raisedStrong` (`surface1`/`surface3`:
  composer, bubbles, badges, secondary fills, sidebar hover) = hover, `border` = border, `accent` = blue,
  `mutedForeground` = subdued, `ring` = faint, `foreground` = default text (`pluginThemeColors` in `palette.ts`, the
  plugin's `colorsFor`, `default-dark-tint.ts` and Chief's `chiefPalette` all use the same assignments, and
  `palette.test.ts` asserts it). Light-only tokens do not exist: the composer shell, the composer pills and their hover,
  the user bubbles and the muted Bots badge use the same Paseo tokens as dark (`surface1`, `surface2`, `surface3`). The
  fork-only `composerSurface`, `composerPillHover`, `chatFillSurface` and `chatFillRing` tokens were removed.
  The optional `raisedStrong`, `sidebar` and `popover` theme colors (plugin contract, `plugins/themes/index.ts`;
  omitted, `raisedStrong` falls back to `border`) and Chief's `CHIEF_PALETTES` carry the same roles. Upstream's light
  builder maps four roles differently from its dark builder (sidebar hover and selected fills, the workspace screen,
  the text on success and destructive fills); `resolveLightRoles` in `default-dark-tint.ts` gives embedded frames the
  dark mapping. `light-readable.ts` darkens only upstream's own colours written for a white page (status, diff, syntax,
  terminal ANSI and destructive) to 4.5:1 or 3:1 on the light surfaces, in the embedded build only; it never touches a
  surface or text colour taken from the palette. `patches/vibing/surface-classes.test.ts` checks every background slot
  against the palette classes in both modes.
  The Bots patch's `nativeTokens` is palette-aware when the host passes the palette's `selected` colour
  (`PluginTheme.colors.selected`, present only on Space App Vibing themes; standalone Paseo and third-party themes
  keep upstream's tokens, `foregroundSelected` = the text, links `none`, tested in
  `scripts/paseo-bots-native-tokens.test.mjs`). With the palette every token is one expression for both modes: the
  selected tone is `selected`; the placeholder and faint text are the host's faint colour (`foregroundExtraMuted`);
  selected text is the text pushed 3% further from the canvas; links are the accent, underlined; the shimmer sweep is
  the text lifted a full difference from the canvas (white in dark, black in light); the status dots are the host's.
  Chief's `accentBright` is the accent mixed 17% toward the default text in both modes.
  Scrims (the black dimmers behind the command center, add-project and host-chooser modals, the adaptive modal sheet,
  the agent list's action sheet, bottom-sheet backdrops and the mobile panel dimmer) are one expression in both modes:
  each site keeps its own alpha and multiplies it by `theme.scrimStrength` (`styles/scrim.ts`, computed in
  `buildDarkTheme`/`buildLightTheme` from `16/15 - 0.48 * g / 255` of the canvas green channel, so x1.005 over the dark
  canvas and x0.587 over the white one, which turns a 0.5 scrim into about #b4b4b4 over white instead of #808080 while dark
  stays within 1/255). A fixed black alpha cannot be lighter in light without changing dark, and a mix of the canvas
  toward black scales both modes by the same factor, so the strength follows the canvas. Only themes that carry the
  palette's `selected` colour have it (standalone Paseo keeps strength 1 and its old alphas). Backdrops that animate their
  own opacity (Gorhom's sheet backdrop, the mobile panel dimmer) are wrapped in a themed view whose opacity is the
  strength (`scrimOpacity`); the rest use `scrimColor(theme.scrimStrength, alpha)` inside `StyleSheet.create`. Desktop
  Plus uses the same expression for `--overlay-background-color`. The image lightbox (0.9), the terminal attach overlay and
  the file-drop surface wash are not modal scrims and are unchanged.
  **Accepted exceptions to "one expression in both modes"** (each is a colour whose dark value is an upstream constant
  that no single expression reproduces while dark stays unchanged; the list is mirrored in `docs/theme.md` and a test
  fails when a new one appears):
  1. ANSI black (`default-dark-tint.ts`, `chief-theme.ts`, upstream's plugin builders): raised in dark, the default text
     in light (a raised card is unreadable as the terminal's darkest colour; tested).
  2. `interactionHighlight` and the terminal selection colour: white over dark, black over light (translucent overlays).
  3. Shadows: upstream's per-mode shadow colours and radii in Bots menus, command menu and stream, Paseo's own `lightShadow`/
     `darkShadow`, and the light scroll-to-bottom shadow in Chat Polish.
  4. Bots error text, the context meter's amber and the notification icon tint: upstream's red/amber constants in dark,
     the host theme's `statusDanger`/`statusDotWarning`/status dots in light (standalone Paseo keeps upstream's constants in
     both modes).
  5. Bots status badge tint strength `dark ? 0.16 : 0.12` (upstream): either value alone drops the status text on its tint
     under 4.5:1 in light (3.7 at 16%, 3.9 to 4.4 at 12%).
  6. Bots avatar and team-logo artwork variants (`dark`): asset choice, not a colour.
  7. `light-readable.ts`: upstream's status, diff, syntax, terminal ANSI and destructive colours are per-mode constants
     written for a white page; in the embedded light build they are darkened toward black to 4.5:1 (3:1 for dots) on the light
     surfaces, and dark keeps its upstream values. This is the only place a mode-specific transform of upstream colours exists.
  8. Chat Polish rules that are upstream's own: the model-picker rail wash (`rgba(0,0,0,.14)` vs 5% of the text), its
     tooltip shadow, the sunken settings-field fill in light and the document link colour (accent mixed 30% toward the
     text in light). Menu, track, lit and scroll-to-bottom rows are one expression (the control colour mixed 12% toward the
     text) in both modes.
  9. Composer pills: `surface1` at rest and `surface2` on hover in both modes (one expression); the light distance is only
     1.05:1 because the palette's hover and raised values are that close (dark 1.2:1), so it is a primitive-value matter.
     The theme needs an explicit Paseo version range
     and a server entry to load independently of the user-plugin switch.
- Worktree APIs stay loopback-only and host-token-gated. Startup pruning,
  archive/close/flush/delete ordering, directory-boundary matching and capability
  removal before child processes are part of the cleanup contract. `/stop` releases
  matching setup/agent/terminal resources without removing records; `/cleanup`
  first stops, then archives/deletes. Failure blocks Vibing filesystem deletion.
  Explicit terminal teardown force-signals the discovered process tree before its
  root exits, including hangup-resistant jobs. Deliberately detached processes and
  concurrent external process creation are not a complete ownership boundary.
- Codex questions stay session-local, respect explicit feature opt-out, exclude
  internal agents and preserve native developer instructions. A native config
  read failure must not replace unknown instructions. Keep Default/Full Access,
  Default/normal-permissions and Plan question round trips.

## Small edits that stay upstream

The Codex usage plugin reads `spend_control.individual_limit` for Enterprise
allowances, preserving the reported currency/credit unit, amounts, percentages,
reset time and reached-limit status. Null credit balances stay unreported.
Keep this in `plugins/codex-usage-source/server/usage.ts` with its regression tests;
native usage windows/balances own rendering and sidebar pins.

The AIS Switch usage source reads the installed macOS app's encrypted login and
queries the shared monthly AQP allowance through CQP. It never writes or refreshes
AIS credentials. The Bots sidebar shows separate AIS Switch and Codex cards through
the existing Usage modal and styles. See `plugins/ais-switch-usage-source/README.md`
for the verified disk/API contract and its version boundary.

The Antigravity provider (`plugins/antigravity-provider/server/provider.ts`) wraps its
ACP connection to isolate `restrictToConfiguredMcp: true` tool-free sessions for Bots
AI chat titles: it builds an allowlisted `agy acp` launch with an empty-tools custom
agent (`tools: []`, `inheritCustomizations: false`, `excludeDefaultComponents: true`),
forces `default` mode without `autoAcceptMode`, rejects persisted session loads,
nonempty MCP servers and CLIs without `systemPrompt.append`, and denies permission
prompts immediately (`plugins/antigravity-provider/server/provider.test.ts`).
`AgentManager` admits `antigravity` for tool-free restricted sessions and prevents
live `providerOptions` updates from mutating `restrictToConfiguredMcp`, while
`PluginAgentClient` omits `restrictToConfiguredMcp` from composer `settings` and
retains it across session replay reopens. `suggestBotChatTitle` resolves the lowest
supported `thinkingOptionId` from the provider's model catalog (`off`/`none`/`disabled`/
`minimal`/`low`/..., capped at 5s best-effort so a cold lookup cannot consume the 45s
title timeout) so high-thinking defaults (such as Antigravity's `gemini-4-carbon`)
do not time out during title generation, and `restrictedProvider` omits
`perModelThinkingOptions` since it never serves catalog discovery.

Some fixes need the upstream execution path: active/archived Codex import
pagination, terminal output event mapping, optional wait/protocol fields, Pi turn
settlement, assistant-only citation normalization shared by transcript and clipboard HTML, retained-panel tooltip cleanup,
retained-panel desktop sheet cleanup, the macOS Codex app CLI fallback,
text-attachment support, and tab/header/sheet rendering. Keep these edits local
to their existing owner and preserve their regression tests. Moving an entire
upstream component into the patch directory would create a second copy to rebase.

`AdaptiveModalSheet` drops its desktop portal while its retained panel is inactive
(`adaptive-modal-sheet.browser.test.tsx`). A picker that closes and navigates in one
handler (the model picker's Create profile opens Settings) otherwise leaves its
fading overlay frozen at opacity 0 over the whole page, because the hidden chat can
no longer commit the exit unmount.

`findDefaultCodexBinary` falls back to the CLI bundled in the macOS Codex app
(`/Applications/Codex.app/Contents/Resources/codex`, then `~/Applications`) after
PATH and the Microsoft Store install, so users with only the desktop app can pick
Codex (`provider-availability.test.ts`).

## Rebase and verification

Compare the fork with its incorporated upstream base, rather than treating newer
upstream commits as custom changes:

```bash
git diff "$(git merge-base upstream/main HEAD)" -- packages/app/src packages/server/src plugins
```

For each conflict, check the relevant row above, retain the smallest explicit
hook, and run the tests for that row. Run these focused checks after reorganizing
the modules:

```bash
npm run test --workspace=@getpaseo/app -- --project unit src/patches/vibing --bail=1 --maxWorkers=1
npm run test:unit --workspace=@getpaseo/server -- src/patches/vibing src/server/agent/providers/codex-app-server-agent.test.ts src/server/session/workspace-provisioning/workspace-provisioning-service.test.ts --bail=1 --maxWorkers=1
npx vitest run plugins/antigravity-provider/server/provider.test.ts --bail=1
node --test scripts/paseo-web.test.mjs
npm run typecheck
npm run lint
```

Use the [porting guide](../README-PORT.md#2-bundling-commands-in-paseo-repo) to build
the consumer bundle and run its guard. Verify workspace entry, prompt insertion,
New Agent and compact Bots/Live Design in an isolated runtime before shipping. Module
organization does not replace runtime or target-platform native checks.

Chief executes requested window actions directly. Closing a workspace keeps its worktree and tool state; removing an app deletes its repository/worktrees. Necessary user questions belong in Chief chat, before execution, and command failures or partial effects are reported there. These commands never open the host’s close/remove confirmation dialogs. Gateway approvals remain optional. Delegated native questions/permissions use exact request digests and native response validation; verified handoffs and host decision notices reach Chief only while idle. Ordinary Bot messages remain idle-only. The cross-repository authority contract and activation checklist live in Vibing’s `tasks/vibing-chief-spec.md` and `docs/chief-live-check.md`.

Chief contract fixtures are shared by agreement with the Vibing host: `test-fixtures/vibing-chief-contract.json` here matches its `shared/chief-contract.fixtures.json` byte-for-byte. `chief-contract.test.ts` checks frame session parsing and runtime branch validation against those fixtures; update both copies together. Host/backend/browser connection parsing and approval shapes are consolidated in Vibing `shared/chief.ts`.

Chief follow-up audit (2026-11-08): handoffs of every kind check the saved branch and the
actual local Git branch/origin (`chief-review-workspace.ts`). New handoff labels
use a v2 signature covering `paseo-chief.task-digest`; exact input retries are
idempotent across restart, conflicting/archived IDs are refused and v1 handoffs
remain listable without claiming an unprovable exact retry. Bot chat operations
exclude unlabeled native chats and Chief labels. `chief-chat-status.ts` owns one
status contract, with cancellation evidence shared from the handoff observer.
`POST /api/ui/bot-chat` accepts `{ chatId, limit?, cursor? }`: a message's `next`
cursor (`{ messageIndex, offset }`, UTF-16 positions) retrieves its remaining text.
Message metadata exposes indices, offsets, total lengths and truncation; the
reader budgets JSON-encoded bytes so the gateway retains the continuation data.

### Generic Chief result opening

Vibing’s host now accepts typed results from any producer. The fork’s Chief prompt documents
`POST /api/ui/results` for explicit references and `/api/ui/artifacts` for generated snapshots.
Workspace files carry their originating app/workspace identity and relative path. The host
resolves those before dispatching source files to that workspace’s VS Code bridge.

`chief-documents.ts` handles only the document-opening transport. The frame accepts the host
message `space:chief-open-document { requestId, id, root, path }` (parent origin and source only,
through the shared host-message helper) only while its handshake phase is `ready`, `requestId`
is the current request and `id` is a string of at most 128 characters; anything else is ignored.
`root` must equal the Chief session's `cwd` and `path` must be a safe workspace-relative path
(no absolute, backslash, control-character, `.`/`..` or empty segments, at most 4096 characters).
Doc Viewer is no longer bundled. If separately installed, it opens the registered
`paseo-doc-viewer` plugin's `document` surface with the Chief
session's workspace ID and exactly that path, and always answers
`paseo:chief-document-opened { requestId, id, outcome: "opened" | "unavailable" }`; a missing
viewer or surface, an invalid path or a different root answers unavailable, with no fallback to
another workspace or file. `chief-host.ts` subscribes it once with the handshake, so another
document can open while the first document surface is on screen. The host waits for the
correlated acknowledgement and times out visibly on older runtimes. Generated artifacts and
running runtimes are unchanged until a permitted normal refresh.

### Refresh 2026-11-16

Rebased onto `685e11335`. Embedded command-center search uses upstream workspace
rows scoped to the bound worktree and current chat context, with matches opening
chats, and retains Files on the Bots route. Embedded settings admits the new plugin
gallery detail routes only for the bound host. Removed the obsolete plugins-page
test alongside upstream's component replacement; gallery UI lifecycle coverage
has not yet been migrated. The built-in loader lifecycle test uses its own fixture
instead of the retired Annotations plugin.

### Refresh & Housekeeping 2026-11-23

Rebased onto Paseo 0.17 with the built-in Antigravity provider and Chat Polish 0.15.5
(`ceb74fb`; see [vibing-plugins.md](./vibing-plugins.md)). Removed dead fork leftovers:
`chief-slash-policy.ts` (from retired Side Chat) and the unused Quick-Prompts plugin
menu row `onPress` / `kind: "actions"` / `placement: "input"` divergence in
`packages/plugin` and `packages/app/src/plugins/buttons/`. Trimmed standalone bundle
bloat in `scripts/bundle-paseo-web.mjs`: deduplicated `libonnxruntime.dylib` via
symlink, pruned Windows `.pdb` symbols / C++ sources / non-host prebuilds from
`node-pty`, pruned CLI/server/locale files from `typescript`, and omitted redundant
`.br`/`.gz` precompressed copies from loopback `web-ui/`.

## Embedded host visibility

Vibing's cached Bots iframes stay mounted. The host sends
`space:paseo-view-visibility` on workspace/tool switches, load and document
visibility changes. `patches/vibing/host-visibility.ts` accepts the boolean only
from the embedding parent origin through the shared host-message helper, and
requests the current value when a native chat mounts after the initial message.
`NativeBotChat` combines this with its existing route/prop activity, releasing
foreground timeline ownership and reusing the retained-panel render guards.
Revealing the view reuses normal timeline synchronization; no agent cancellation,
composer clearing, iframe remount or activity-bridge shutdown occurs. Standalone
views and older hosts keep their existing activity behavior.

# Providers

Write new providers as [plugins](../public-docs/plugins/providers.md). The adapters under `packages/server/src/server/agent/providers/` are existing integrations.

## Core and plugin

- A plugin owns the CLI transport, session state, catalog and capabilities. It needs no core manifest entry, factory or app icon map.
- The daemon owns executable resolution and applies the configured `command` and `env`.
- Keep vendor RPCs and SDK types inside the provider. Callers never learn which adapter they got.

## Turn lifecycle

- Close every loading timeline row before the turn's terminal event. A vendor can end a turn without completing its own items.
- A provider that accepts steering must discard unread steers on interrupt, or one of them resumes the stopped turn.
- A failed steer has an unknown outcome. Surface the error. Do not interrupt or retry.
- `AgentManager` serializes option, model, thinking and mode changes. Providers add no queue of their own.
- Never dedupe the transcript by text, or invent an ID that the provider owns.

## Cancellation

Some providers cancel a whole session, not one turn. A cancel still in flight then kills the next run. Own the stop boundary inside the provider.

- Track the cancel on the session, and let it outlive the stop that issued it.
- Hold the daemon's new prompts until the cancel settles. Leave permission and question answers outside that gate, or an auto-approve deadlocks the stop.
- If the cancel fails, refuse new runs. Nothing proved that the old one stopped.

## Tool policy

Never refuse an agent because its provider cannot take the tool policy. `AgentManager` answers the permission requests. A native hint to the provider only adds approvals. Narrowing what the provider offers belongs to `providerOptions`.

The Vibing fork enables Codex `features.default_mode_request_user_input` for user-visible
sessions so native questions work outside Plan mode. Set the provider option to `false` to opt
out. Hidden utility agents retain their configured behavior. This does not write global Codex
configuration, change command approvals, or turn ordinary assistant text into questions.

User-visible Codex sessions also instruct the model to use blocking `request_user_input`
and wait for the answer. Codex's `request_user_input_async` returns immediately, even when
Paseo displays a question card; it must not be used when the user expects a pause. The policy
is supplied on creation, resume, and each turn, preserving other developer instructions.
When Paseo supplies no prompt override, retain the effective Codex `developer_instructions`
from `config/read` before appending the policy. A failed read must reject startup rather
than replace unknown native instructions. Explicit Paseo prompts keep their override behavior.
If the blocking tool is unavailable, the model is instructed to ask in its final message
and end the turn. This is a model instruction, not a transport-level block on async calls.

## Catalog

- A draft metadata lookup must not create a provider session. It shows up as an empty session in import history.
- A catalog failure never erases or replaces the user's saved provider or model.

## Processes

Record every helper process that can outlive a session in the managed-process registry, as soon as you spawn it. Cleanup starts from those records. Never sweep by process name.

## Installation and updates

An update runs the vendor's own command. Paseo adds no release lookup, verification or rollback. An update does exactly what the same command does in a terminal.

Never run a real updater in development, because it replaces your CLI. Use fake executables.

## Fixtures

Capture Pi extension fixtures from the real extension. Record the package, version, source commit, Pi version and capture date.

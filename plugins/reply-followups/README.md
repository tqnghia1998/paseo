# Reply follow-ups

Install this directory as a local Paseo plugin, then start a new chat to try it.
An already-open provider session may not pick up the new instructions until it
reopens.

Suggestions are optional and come from the chat's existing model reply. There
is no separate provider request. The footer accepts one optional blank line
between the heading and the first bullet. In Vibing's Paseo build, the plugin
replaces the trailing Markdown section with clickable chips below the reply.
Older replies with a blank line and no saved chips keep their Markdown.
Clicking a chip sends that prompt directly without disabling the remaining chips.

Codex needs CLI 0.121.0 or newer to receive the suggestion instructions. On
older or unverified Codex installations, chats still open without those
instructions.

Vibing bundles this plugin as an ordinary addon. Disable it in Settings > Plugins.

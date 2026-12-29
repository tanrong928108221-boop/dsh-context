# dsh-context Agent Plugin

Cross-AI task progress tracking, evidence capture, and multi-agent context coordination packaged as an Agent Plugins 1.0.0 plugin.

## Components

- Skills: `task-progress`, `agent-coordination`
- Connector: `dsh-context` (local stdio MCP server, no authorization required)
- Desktop UI: `desktop/plugin.js` (sidebar entry and context insight page; reads Hermes plugin data folder automatically, with an optional folder-grant fallback)
- Local runtime requirement: Node.js 20 or newer on `PATH`

## Tools

- `task_progress_get_snapshot`, `task_progress_list_projects`
- `task_progress_create_project`, `task_progress_select_project`
- `task_progress_add_stage`, `task_progress_add_task`
- `task_progress_update_status`, `task_progress_assign_role`, `task_progress_update_effort`
- `task_progress_add_evidence`, `task_progress_add_handoff`, `task_progress_get_metrics`
- `agents_get_registry`, `agents_select`, `agents_update_context`, `agents_set_status`

Task progress data and the multi-agent registry are stored as `task-progress.json` and `agents.json` in `DSH_CONTEXT_DATA_DIR` when set, otherwise in Hermes' plugin data folder (`%APPDATA%\Hermes\plugin-files\data\dsh-context` on Windows, `~/Library/Application Support/Hermes/plugin-files/data/dsh-context` on macOS, `$XDG_CONFIG_HOME/Hermes/plugin-files/data/dsh-context` on Linux), falling back to `~/.dsh-context`.

## Install

### Hermes Agent

Hermes Agent installs portable Agent Plugins v1 packages from a Git URL or `owner/repo` shorthand:

```bash
hermes plugins install bowenliang123/dsh-context#portable/dsh-context
hermes plugins enable dsh-context
hermes plugins doctor dsh-context
```

### WorkBuddy

WorkBuddy reads the `.codebuddy-plugin/plugin.json` manifest and the shared `mcp.json`, `skills/`, and `server/` files. Register this directory in the local `workbuddy-plugins-local` marketplace, then enable the plugin from WorkBuddy.

### Other AI clients

Any client that supports Agent Plugins 1.0.0 can install this directory: read root `plugin.json`, `mcp.json`, and `skills/`. The MCP server can also be launched directly:

```bash
DSH_CONTEXT_DATA_DIR=/path/to/data node server/index.mjs
```

## Data and safety

- No credentials or API keys are required or stored by this plugin.
- Write-capable MCP tools are annotated with `readOnlyHint: false`; the Hermes manifest declares `trust: untrusted` so write calls can be gated for confirmation.
- The server speaks newline-delimited JSON-RPC 2.0 over stdin/stdout.

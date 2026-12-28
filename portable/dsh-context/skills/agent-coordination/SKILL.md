---
name: agent-coordination
description: Coordinate multiple AI agents (Hermes, WorkBuddy, Codex, Antigravity) and synchronize their context snapshots. Use when the user asks to switch the active agent, inspect agent status, record context usage (tokens, context window, model, session, turns, tool calls), or coordinate handoffs across agents. 当用户要求切换 Agent、查看多 Agent 状态、同步上下文用量或协调多 Agent 交接时使用。
---

# Agent Coordination

Use the `dsh-context` connector (local stdio MCP server, no authorization required).

1. Call `agents_get_registry` to read the active agent and each agent's status and context snapshot.
2. Use `agents_select` to switch the active agent by id: `hermes`, `workbuddy`, `codex`, or `antigravity`.
3. Use `agents_update_context` to record the current used tokens, context window, active model, active session, turns, and tool calls for an agent.
4. Use `agents_set_status` to mark an agent as connected, standby, disconnected, or error with an optional last error message.
5. Pair coordination with `task_progress_add_handoff` so the task board reflects role transitions. Confirm before changing the active agent or overwriting recorded context when the user has not asked for it.

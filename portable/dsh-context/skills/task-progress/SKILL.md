---
name: task-progress
description: Track and update AI project task progress with objective 3-state verification. Use when the user asks to create or manage a task plan, add stages or subtasks, update task status (PENDING, IN_PROGRESS, IMPLEMENTED, TESTED, VERIFIED, BLOCKED), record test/build/code evidence, estimate ETA, list next actions, or log agent handoffs. 当用户要求管理任务进度、拆分任务、更新状态、记录验证证据、估算完成时间或记录交接时使用。
---

# Task Progress

Use the `dsh-context` connector (local stdio MCP server, no authorization required).

1. Call `task_progress_get_snapshot` or `task_progress_list_projects` to inspect existing projects.
2. Create a project with `task_progress_create_project`, then add stages with `task_progress_add_stage` and subtasks with `task_progress_add_task`.
3. Update status only when the work actually reached that state. Record evidence with `task_progress_add_evidence` before or together with moving a task to IMPLEMENTED, TESTED, or VERIFIED. Never mark a task VERIFIED without passed test, build, or review evidence.
4. Use `task_progress_update_status` for status changes and `task_progress_assign_role` when handing work to another role. Both record handoffs automatically when the owner role changes; use `task_progress_add_handoff` for extra context.
5. Call `task_progress_get_metrics` to report objective progress, milestone rates, ETA confidence, next actions, and handoffs.
6. Before changing or completing existing user tasks, confirm the intended update. If a write call is gated for approval, wait for the user decision instead of retrying.

---
title: Roles and permission modes
kind: starter
source: starter
checked: 2026-10-28 (Claude Code documentation)
---
# Roles and permission modes

## Permission modes
A permission mode decides what Claude may do without asking:
- **Ask every time (default):** reading inside the project is free; editing files and running commands ask first.
- **Edits free, commands asked (acceptEdits):** file edits and simple file commands in the project go through; other commands still ask.
- **Plan only (plan):** Claude reads and plans, and does not edit your source files.
- **Auto (auto):** a safety checker built into Claude Code decides each step. Most steps go through without a question; you are asked only when the checker holds something back. Rules that ask, such as Kona's check on commands that reach a server, still ask. It needs an account and a model that Claude Code allows it for.
- Claude Code also has **dontAsk** (refuse anything that would ask) and **bypassPermissions** (skip prompts). Kona does not offer either in roles.

## Rules
Rules say yes, ask or no for specific tools and commands. They are checked in this order: deny first, then ask, then allow. The first match wins, so an allow rule can never undo a deny rule.

## What a role is in Kona
A role is a saved setup for a session: a model, how hard it thinks (effort), a permission mode, where it works (its own copy of the repo or the main folder), a short brief and the local tools it needs. They are set for every worker at once in Settings, on the Worker page: a table grouped as in the office, with the tone, job and voice behind Edit. The model is a name (Fable, Sonnet, Opus, Haiku) that means the newest of its kind. Effort is Default (Claude Code's own choice) or Low to Max; more costs more of your plan. Any pairing may be picked. Pick the mode to fit the job:
- A **strict reviewer** (QA, Security): ask every time, so you see each step.
- An **auto builder** (Frontend, Backend): edits free, commands asked, inside its own copy of the repo. See [[tickets-and-worktrees]].
- A **planner** (Product): plan only, so it cannot change files.

Permission rules and modes are not a guarantee against a mistake in a command you approve. Read what you approve. See [[safe-habits]].

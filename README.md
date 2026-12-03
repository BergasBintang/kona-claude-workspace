<div align="center">

<img src="docs/images/logo.png" alt="Kona, a pixel-art cat" width="128" height="128">

# Kona

**A desktop workspace for [Claude Code](https://claude.com/claude-code).**<br>
Give each Claude session a job and a name, watch them work in a small pixel-art office, and keep tickets, notes and costs in one window.

[![Version](https://img.shields.io/badge/version-0.54.1-1f6f5e)](CHANGELOG.md)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-4a4036)](#install)
[![Built with](https://img.shields.io/badge/built%20with-Tauri%202%20%C2%B7%20Rust%20%C2%B7%20React-c9a14a)](app/)
[![License](https://img.shields.io/badge/license-MIT-1f6f5e)](LICENSE)

[Install](#install) · [What it does](#what-it-does) · [Screens](#a-look-around) · [Build it](#build-it-from-source) · [Docs](#docs) · [Your data](#your-data-and-privacy)

<br>

<img src="docs/images/office.png" alt="The Kona office: an isometric pixel-art office where each cat at a desk is a Claude Code worker" width="900">

</div>

## Why Kona

Claude Code is very good, and a terminal is a plain place to run six of them. Kona gives that work a shape:

- **Every role is a person.** Kiki the Product, Nokka the Design, Jiro the Frontend, Kit the Backend, Sen the QA, Bejo the Security and five more. Each has a model, a permission mode, a short job description, a voice and skills of its own, and does one thing at a time in a project.
- **The work lives in plain files.** Tickets, notes and journeys are Markdown files in your project (`.kona/`), so they are yours, they are searchable, and Claude can read and update them through a small tool server Kona starts for it.
- **You stay in charge.** Every command or file change a worker wants to run asks you first (or you can allow it for that project), a ticket can never be moved to Done by a worker, and what a session costs is always in view.

Kona is a personal project, made by one person on one Windows PC, and shared in case it helps someone else. It is early (see [`VERSION`](VERSION)), it changes often, and nothing is promised.

## What it does

| | |
|---|---|
| **The office** | An isometric pixel-art office with a cat at a desk for each person. A bubble over its head says *Working*, *Questioning* (waiting for you) or *Finish*. Click a cat to talk to them; click furniture to open a screen. A map maker lets you rebuild the office. |
| **Chat** | Talk to one person at a time. See each step, approve or refuse each command or file change, answer Claude's multiple-choice questions on a card, paste pictures, stop or queue a message, and resume an earlier conversation from History. |
| **Board** | Tickets as plain files, five columns, and a **Flow** page: one row per worker, work flowing left to right, arrows for who hands work to whom, and a handoff note that the next worker is given. A ticket waits for the tickets before it. |
| **Brain** | A graph of linked notes: yours, Claude's memory for the project and starter notes about working with agents. Search, ask it a question (it says plainly whether the answer is found, partly there, or not there), and let a session write its own note when it ends. |
| **Journey** | One note holds the map of what a person does in your product. Kona draws it as a diagram and a table, checks it, and flags steps whose tickets are done but whose map was not updated. |
| **Notes that draw** | Flowcharts, sequence, state, class and ER diagrams, mind maps, Gantt and pie charts, plus a `chart` block with 18 kinds, drawn by Kona itself with no chart library. |
| **Mockups** | Look at HTML mockups on phone, tablet and laptop frames, or run the project's real program inside the sheet. Pick a part of the page and send it to a ticket. |
| **Meeting room** | Workflows of several workers that run by themselves, in order, with each step as a ticket. |
| **Worktrees** | A ticket's session can work in its own copy of the repo on its own branch. One page shows every copy (ahead, behind, files changed, a conflict preview) and merges or removes one after you confirm. |
| **Costs** | What sessions cost, by project, person, ticket, account, model, day or session, plus the 5-hour and weekly plan bars. An estimate at list price, not a bill. |
| **Accounts** | Two or more Claude logins, each in a folder of its own that only Kona uses. A project uses exactly one. |
| **Skills and tools** | Fifty skills come with Kona and a skill tree for each person. You choose, per project, which skills and which MCP tool servers each person may use. |
| **Servers and terminal** | Servers a project may reach are kept as references (never a key); a person can run `ssh` only to a server listed for them, and every such command still asks. A real PowerShell terminal sits next to them. |
| **Leftovers and needs** | The dev servers a session left running, with their ports, and which local tools (Git, Node, PHP, Docker…) a project needs and which are missing. Kona only looks; it never installs. |

The full list, version by version, is in [CHANGELOG.md](CHANGELOG.md).

## A look around

Every picture below is Kona running on a made-up sample project ("Photo albums"). None of it is a real project.

<table>
<tr>
<td width="50%"><img src="docs/images/welcome.png" alt="The welcome page: one card per project, each with its account"><br><sub><b>Welcome.</b> A card per project, grouped, each with the account it uses.</sub></td>
<td width="50%"><img src="docs/images/chat.png" alt="A chat with Jiro, the Frontend person, with the tools the session needs checked"><br><sub><b>A person.</b> Chat, History, Skills and Tools. The tools a session needs are checked first.</sub></td>
</tr>
<tr>
<td><img src="docs/images/board.png" alt="The Kanban board with five columns"><br><sub><b>Board.</b> Five columns; each card shows who works on it and what it waits for.</sub></td>
<td><img src="docs/images/flow.png" alt="The Flow page: rows of workers, tickets joined by arrows"><br><sub><b>Flow.</b> Who hands work to whom, with a handoff note that travels with the arrow.</sub></td>
</tr>
<tr>
<td><img src="docs/images/journey.png" alt="The Journey map and its table of steps"><br><sub><b>Journey.</b> The path through the product, drawn from one note and checked against the tickets.</sub></td>
<td><img src="docs/images/notes.png" alt="A note with a table and a bar chart"><br><sub><b>Notes.</b> A table and a chart drawn from plain Markdown.</sub></td>
</tr>
<tr>
<td><img src="docs/images/files.png" alt="The file viewer showing a JavaScript file"><br><sub><b>Files.</b> A read-only viewer: text, JSON, Markdown, pictures and PDFs.</sub></td>
<td><img src="docs/images/mockups.png" alt="A mockup shown on a laptop frame"><br><sub><b>Mockups.</b> Pages on device frames, or the project's own program.</sub></td>
</tr>
</table>

## Install

You need:

- **Windows 10 or 11** (with WebView2, which Windows 11 includes)
- **[Claude Code](https://claude.com/claude-code)**, installed and working. Kona starts the real `claude` program, one per session, and shows what it streams. It never replaces it.
- A Claude account to sign in with (the welcome page walks you through it).

Then download `Kona_<version>_x64-setup.exe` from the [latest release](https://github.com/BergasBintang/kona-space/releases/latest) and run it. It is about 3 MB and installs for the current user only, with no administrator rights.

Installed copies check for a newer version a few seconds after start (one small request to GitHub; nothing about you is sent), ask you, and on a yes download and install a signed installer. You can turn this off in Settings. How a version is published: [docs/RELEASING.md](docs/RELEASING.md).

## Build it from source

You need Node.js 22 or newer, Rust (through `rustup`) and the Microsoft C++ build tools, as listed in the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```
cd app
npm install
npm run tauri dev
```

The first build takes several minutes. To make an installer instead, run `npm run tauri build` in `app`; it writes `app/src-tauri/target/release/bundle/nsis/Kona_<version>_x64-setup.exe`. More in [app/README.md](app/README.md).

**Try it without touching your own projects.** Set `KONA_DATA_DIR` to an empty folder before starting Kona and it keeps its projects, accounts and cost ledger there instead of in `%APPDATA%\Kona`. The screenshots above were made this way.

Tests: `npm test` in `app` runs the unit tests; `npm run smoke` drives the real window over the DevTools port (see the top of `app/tests/smoke.mjs`).

## Your data and privacy

Kona keeps its own data on your PC: `%APPDATA%\Kona` (projects, accounts, the voice, the cost ledger) and a hidden `.kona` folder inside each project you add (tickets, notes, mockups), which Kona tells Git to ignore. Nothing leaves your PC except what Claude Code itself sends to Anthropic, and the update check, which you can turn off. Kona never stores a login or a key; each account is a folder that Claude Code owns. Security reports: see [SECURITY.md](SECURITY.md).

## Docs

| What | Where |
|---|---|
| The app (Rust core and React screen) | [app/](app/) |
| The plan: decisions, features, research, progress | [kona-space-app.md](kona-space-app.md) |
| The look: rules, colours, parts (partly out of date, see its first lines) | [docs/DESIGN.md](docs/DESIGN.md) |
| The pixel art: cats, the office, frames, the logo, and the scripts that draw them | [art/](art/README.md) |
| The skills that come with Kona | [docs/SKILLS.md](docs/SKILLS.md) |
| What was checked, measured and left open | [docs/AUDIT.md](docs/AUDIT.md) |
| What was learned building the office, roles and workflows | [docs/LESSONS.md](docs/LESSONS.md) |
| How a version is published and how installed copies update | [docs/RELEASING.md](docs/RELEASING.md) |
| How versions are numbered, and what changed | [docs/VERSIONING.md](docs/VERSIONING.md), [CHANGELOG.md](CHANGELOG.md) |
| Rules for an AI agent working in this folder | [CLAUDE.md](CLAUDE.md), [AGENTS.md](AGENTS.md) |

## Contributing

Kona is built by one person for their own use, so the roadmap is whatever that person needs next. Bug reports and ideas are welcome as issues; a pull request is easiest to take when it is small and says what it checked. Read [docs/LESSONS.md](docs/LESSONS.md) before changing the office, the walls or the cats: it holds the rules and the mistakes that cost the most time.

## License

[MIT](LICENSE). Use it, change it, share it; there is no warranty.

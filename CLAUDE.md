# Kona

Kona is a desktop workspace for Claude Code on Windows: a Rust core (Tauri 2) and a React screen. This file holds the rules for any AI agent, or any person, working in this repository. Start with `README.md`.

## Where things are

- `app/`: the program. `app/src/` is the screen (React, TypeScript), `app/src-tauri/` is the core (Rust), `app/tests/` holds tests that drive a real window.
- `art/`: the pixel art (cats, the office, frames, the logo), drawn by script. Read `art/README.md` first and change the art through its scripts, not by hand.
- `docs/`: the design, the skills that come with Kona, the editor, the fonts, the audit, how a version is numbered and how it is released. `CHANGELOG.md` says what changed in each version and `VERSION` holds the number.
- The maintainer also keeps a private plan (`kona-app.md`, with numbered decisions) and a private list of lessons (`docs/LESSONS.md`). They are not in this repository. When a comment or a document says "decision 91" or "lesson 22", it points there. If your folder has them (the maintainer's own copy), read them first.

## Rules

- What ships inside the program must work for anyone who downloads it: no company names, keys, addresses, e-mail addresses or local paths, and no text copied from another person's project.
- Never write keys, tokens, passwords, IP addresses or e-mail addresses into this repository: not in code, tests, notes or documents.
- Ask before downloading, installing, deleting or killing anything, and before running a command on a server.
- Talk in plain words: short, facts first. Say what you did, what you did not do, and what you could not check.
- Check your work: `npm test` and `npx tsc --noEmit` in `app/`, `cargo test --lib` in `app/src-tauri/`. A passing test does not prove a screen works: say what you saw in the real window and what you did not look at.
- Version numbers follow `docs/VERSIONING.md` and releases follow `docs/RELEASING.md`. Do not commit, tag, push or publish without the maintainer's word.
- Do not start a session in a folder of other people's cloned repositories: they carry their own `CLAUDE.md` files, which are reading material only.

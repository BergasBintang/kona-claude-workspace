# Changelog

Newest first. How versions are named: `docs/VERSIONING.md`.

## 0.68.0, 2026-12-23

A web-address tool server (for example Notion) can be added from Kona, and the workers no longer invent buttons for it.

- **Add a web address.** On the Connections screen, Access tab, the MCP tools heading has a new button. It asks for a name and an https address, then asks Claude Code to add it (`claude mcp add`) in the project's folder under the project's own account, so the server lands in the settings Kona reads for that project and shows as a card, off until you switch it on. An address with a login or a key in it (`@` or `?`) is refused. A server that needs a browser sign-in is signed in with `/mcp` inside Claude Code; the dialog says so. Kona does not do that sign-in itself.
- **What the workers are told.** Every worker's starting text and the `list_connections` reply now say that Kona has no sign-in button for a tool server, that the Servers section is for SSH machines, and that a missing server is asked of the owner (Add a web address). Before this a worker made up steps ("choose Sign in") that did not exist. A conversation that began before this version keeps its old text.
- **Proof.** 478 JS tests and 218 Rust tests passed (4 ignored), and the type check is clean. One new test covers the address check.
- **Not checked.** The new button and dialog were not opened in a real window (the two boxes may need styling). Adding a server from the button was not tried end to end, and it is not known that a server added this way, then signed in, works inside Kona's own conversations.

## 0.67.0, 2026-12-22

A project can have a subheading, a second line under its name, like "IT Solution" under "Fabrica".

- **Where you set it.** Settings, Name and group has a new Subheading box (it saves when you click away or press Enter), and the Add a project page has a Subheading (optional) box. Empty means no second line, and the card keeps its height.
- **Where it shows.** Under the name on the project's card on the welcome page, in the top bar inside the project, and in the header card of Settings. It is in the pixel font, smaller and softer than the name. The welcome page search finds a project by its subheading too.
- **Kept like a group name:** one line, at most 40 letters, stored with the project's other settings. Projects saved before this one read back with none.
- **Proof.** 478 JS tests and the project tests of the Rust side passed, and the type check and the Rust build are clean. No new test was written for the subheading.
- **Not checked.** None of the three screens was opened in a real window, so the taller card in a row of cards, a long subheading, and a narrow window were not looked at. Saving a subheading was not tried by hand.

## 0.66.0, 2026-12-21

Every chain on the Flow page has a name of its own that stays put, you can rename it with a click, and a worker can rename it too. The chain's note follows the name.

- **A chain's name is kept.** Until now a chain was named by its first ticket's title, worked out each time, so editing that title, or adding a ticket in front, renamed the chain and left its note behind under the old name. Now the name is written into every ticket of the chain (the ticket's existing `workflow` line). The first time Kona sees a chain with no name it writes the first ticket's title there, cut at a word to 80 letters or fewer, and a ticket you link into a named chain takes the chain's name. A ticket with no arrow is in no chain and gets none. Chains that already exist get their name the first time the Board opens, and each ticket's history says so.
- **Rename a chain on the Flow page.** Click the chain's name at the top of its columns, type, press Enter. Esc leaves it. The name goes into every ticket of the chain, and the chain's note moves with it: the same words, the new title, the new topic and the new id, and the old note is removed. A note you edited yourself, or one whose new id is already taken, stays as it is and Kona says so.
- **A worker can rename a chain.** A new tool, `name_chain`, takes any ticket of the chain and a name (at most 80 letters). Every worker's prompt now says to use it when a chain's name does not say what the whole chain is for, for example when the chain does two jobs but is named after its first ticket.
- **Proof.** 478 JS tests and 217 Rust tests passed (new: the name rule on both sides, a name kept when a title changes, a rename that moves the note and its topic). In a real debug window on a throwaway project (two scripts, every check passed, with screenshots): the first name, the name kept after a title edit, the click, the box, Esc, Enter, the tickets and their history, the note moving with its words, and the box in a 875 px and a 487 px window. In a real conversation with a Haiku worker told to name a two-job chain: it called `name_chain`, both tickets carried the new name and the chain still had one note with the new title.
- **Not checked.** A worker renaming a chain **on its own**: asked only a plain question about a chain that does two jobs, a Haiku worker read the name as fine and did not rename it (one try, made-up tickets). So renaming is by you, or by a worker when asked. Also not checked: two chains merging (the first ticket's name wins, and the other chain's note stays under its old name), the Flow page in a window narrower than 487 px, and the installed program (the debug window was used).

## 0.65.0, 2026-12-21

Moving a ticket to Done now does the merge and the clean-up for you in one window, a chain keeps one note instead of many, and more notices are toasts.

- **Done opens the steps.** When a ticket that works in its own copy of the project is moved to Done (dragged on the Board, or set in its dialog, which the Flow page opens), a window lists three steps: merge the copy into the main branch, mark the ticket Done, remove the copy. **Finish** runs them one by one and shows each. A merge that would clash stops everything before the ticket is marked, says which files clash, and offers **Try again**, **Mark Done without merging** and **Close**. A removal that cannot finish (a program still holds a file) does not hold the ticket back: it is Done and merged, the window says the copy is still there, and it can be removed again from the Worktrees page. The Worktrees page works as before, and a Done card whose copy is still on the disk says **Copy still there**.
- **A chain keeps one note.** When a session starts on a ticket that is in a chain, Kona makes the chain's note (`chain-<name>`, with Summary, Decisions, Findings and Open work) and tells the worker to add its lines there, each starting with its ticket number. A worker on a chain ticket who tries to start a new note of its own is sent to the chain's note; if it really is another subject it can say so with `separate`.
- **More notices are toasts.** Saved, Deleted, Filed under and the failures of the Brain; the backup result on Settings; Saved on Worker settings and on a person's tone, job and voice; Copied and a failed button save in the Terminal; the failure under the Meeting question box; and "data deleted" on Mockups. A failure of a Brain action no longer replaces the whole page with its error.
- **Proof.** 477 JS tests and 216 Rust tests passed (one new: a chain's note). In a real debug window on a throwaway project: the Finish steps (three cases: a clean copy, a merge that clashes, a removal held by a running program; 17 checks passed, with screenshots). In a real conversation with a Haiku worker on a throwaway chain: it added a decision and a finding to the chain's note, with the ticket number, and made no note of its own; asked to make notes of its own, it was sent to the chain's note once and made them anyway once (the owner's words asked for it).
- **Not checked.** The toasts that moved (the screens were not opened), the Finish window in a narrow window, a real chain of three tickets or more with two workers, the installed program, and the plan bars before and after the conversation (the page's text did not give them).

## 0.64.0, 2026-12-21

Kona has release notes of its own, the scratch files of earlier sessions stay listed and can be deleted at once, and the program now looks for updates at the repository's new name.

- **Release notes inside Kona.** On the welcome page, the version in the footer ("Kona v0.64.0") opens a page with every version of Kona and everything its entry says: the versions in a list on the left (a picker in a narrow window), the one you choose in full on the right, the installed one marked. The notes are part of the program, so they are there offline. Back returns to the projects.
- **Scratch files stay listed.** The Leftovers page now lists every scratch folder Kona made for a session, also those of sessions from before Kona was closed and opened again, with when each was last used. **Delete all…** asks first, then deletes every one whose session is not running, and says how many it kept. Nothing is deleted by itself.
- **Notices are toasts.** "Deleted 547 files" and "Stopped it" on the Leftovers page show at the bottom right, no longer in a strip at the top of the page.
- **A new home.** The repository is now `BergasBintang/kona-claude-workspace`, and Kona looks for updates there. A copy of 0.63.0 or older finds this update through a small page left at the old address. If your copy does not offer it, download the installer once from the Releases page of the new repository.
- **Proof.** 477 JS tests and 215 Rust tests passed. In a real debug window with its own data folder: the release notes page (12 of 12 checks: opened from the footer, 88 versions, Installed marked, a plain Back, the text takes the width that is left, an old version in full, a 560 px window, Back) and the Leftovers page (15 of 15: three earlier sessions listed, the question, the toast, the folders gone, a folder that is not a session kept). Two Rust tests cover a running session's folder (kept) and a file held open by a program (reported).
- **Not checked.** The installed program (the dev window was used), a real dev server holding a file in a scratch folder, and the update from an older copy through the old address.

## 0.63.0, 2026-12-21

A long journey no longer eats your plan: workers look at it and change it one step at a time. The Project page of Settings has a new layout, and its "Saved" notice is a toast.

- **The journey is read and changed a step at a time.** Two new tools for the people on your team: `journey_steps` gives one line for each step (with how many steps each lane and layer holds), or some steps in full; `journey_change` adds, replaces, patches or removes steps and saves the note, leaving every other step and every word around the map as it was. It also tells the worker about a step that now leads nowhere, an unknown lane, layer or kind of user, and a screen with no mockup. On a real project the journey note was 97 KB, and in one project's saved conversations workers had saved it 48 times and read it 53 times (about 550,000 tokens). The same change now moves a few hundred letters. Tried in a real conversation with a Haiku worker on a throwaway project.
- **A note is read in smaller pieces.** `read_note` shows a journey's map as one line, and any note stops at about 3,000 tokens with the line to go on from. `save_note` refuses to write a journey's map again (a broken map can still be mended); the worker is pointed to `journey_change`.
- **Settings, Project has a new layout.** The project comes first as a card (its name, group, folder, Show in Explorer and Move to another folder); Account, Sessions at once and Name and group sit side by side (two columns in a narrower window, one in a small one); Remove has its own row.
- **"Saved" is a toast.** The line at the top of the Project page is gone; the notice shows at the bottom right like every other notice.

## 0.62.0, 2026-12-18

A meeting can now make a whole set of tickets and leave notes, its people stay at the table until it is finished, and a session's temporary files go to a folder Kona chooses.

- **A meeting makes real tickets.** The chain can have up to 8 tickets. Each has a "Done when" line, and each names the tickets that carry on from it, so a chain can branch (two start when one ends) and join (one waits for two). A ticket can only point to a later one, so there is no loop. The tickets are made in step order, with proper text (what each waits for and who it hands to); the ones nobody waits for are Ready.
- **A meeting can leave notes.** The minutes can propose up to 3 notes (a decision with its reason, a fact the code does not show, an open question). They show on the result card and are written to the brain only when you press Save the notes, each as its own note that a later session may update.
- **The workers stay at the table.** The chair and everyone invited stay seated, and cannot start a conversation of their own, until the meeting is finished (also while it waits for you, or stopped). Starting a new meeting frees them. Their page says In a meeting.
- **A meeting leaves no mark on a worker's History.** Its turns are not listed in History or the person's chat, and they no longer write a session note each.
- **Removing a worktree shows its steps while they happen.** Before, the dialog said Working and nothing else until it was over.
- **The Flow page says what each worker is doing.** Under each name: Working on T-0100, No handoff yet: T-0096, Ready: T-0108 (and how many more), Waiting for T-0110 (and how many more) or Nothing to do. A click goes to that ticket.
- **Temporary files go where Kona says.** Each session gets a folder of its own in Kona's data folder, and TEMP, TMP and TMPDIR point to it, Claude's own scratch folder included. The Leftovers page counts it and cleans it when you press Clean up.
- **Proof.** 473 JS tests and 202 Rust tests passed. In the dev window on throwaway projects: two real meetings on Haiku (30 of 30 checks: tickets with done-when text, notes saved to the brain, History empty, a held worker refused with the reason), a real session whose temp files landed in its own folder (9 of 9), the worktree removal and the Flow page looked at by eye. Everything made by the tests was removed.
- **Not checked.** The installed program (the dev window was used), a branching or joining chain written by a real secretary (only the reading of one is tested), a stopped meeting holding its people, the meeting lock in the core (it is on the screen only), and a session resumed from before this version (it keeps its old temp folder until it starts again).

## 0.61.0, 2026-12-16

Two things in the Meeting that left you stuck: "Not now" ended it, and a finished meeting had no box to write in.

- **"Not now" no longer ends it.** It was saved as a final answer and the buttons disappeared. Now the chain card keeps "Make the chain" and says it was left for now, so you can still make it later.
- **Write more after the meeting.** The box to write stays after the minutes. What you write goes to the same people, who talk one more round, and Kupa writes new minutes and, if needed, a new chain. A chain that was already made stays on the Board and is noted in the chat.
- **A History tab.** The Meeting has two tabs in its header, Discuss and History (the dropdown is gone). History lists every meeting, newest first: the question, what it made (nothing to do, a chain made with its ticket numbers, left for now), the date, who was called and the cost. Click one to open it; Delete is on each row.
- **Full width.** The question box of a new meeting fills the window width.
- **Proof.** 470 JS tests passed. Two real meetings on throwaway projects in the dev window (Haiku; the first cost $0.26): Not now, then Make the chain (4 tickets in order, linked), then a follow-up round with new minutes, and the History tab listing it; the screens checked on a real project.
- **Not checked.** The installed program (the dev window was used), the History row of a chain that was made, and the empty History page.

## 0.60.0, 2026-12-15

A removal that stops half way can be finished, popups stay inside the window, you can select text in the chat and reply to each part, and the Meeting is a real meeting led by the secretary.

- **Removing a worktree shows its steps.** Remove copy now goes step by step (look for unsaved work, delete the folder, tell Git, delete the branch). When Windows refuses (a program is using the folder), the dialog stays open, says which step stopped and which file blocked it, and Try again runs only what is left. Kona now also deletes what Git leaves behind (long paths, read-only files). A folder that Git has forgotten shows as "Left behind by a removal" with Remove leftover; one that holds real files asks before it throws them away. The branch step says whether the branch was really deleted (it used to say so even when it was not). The result of a merge or a removal comes as a toast at the bottom right.
- **Popups stay inside the window.** The Copy menu, the Journey Checks menu, the terminal's More buttons list, the Office editor hint, the update card, chart tips, mockup notes and the small hover hints no longer run past the edge of a narrow or snapped window.
- **Select and reply.** Select text in the chat (the person's or yours, one word to several paragraphs): a Reply to this button appears just below the selection (above it when there is no room, hidden when it scrolls out of view; Esc clears it). It adds a quote card above the message box with its own answer line; nothing is sent until Send. Several selections are several cards (up to 10, the same text twice is one card). The worker gets the quotes as "> " lines each followed by your answer, and the chat shows them as cards.
- **The Meeting is a meeting.** You write a question; Kupa, the secretary, in the chair, says who she would call and why (up to 5); you press Start. The people talk in rounds in one chat (round 1 findings, then answering each other); they only look and report, nobody changes a file. 3 rounds, then one more round each time you ask, 5 at the most. Kupa writes the minutes, and the result is "nothing to do" or a chain of tickets that **Make the chain** creates in order and links; nothing is made before the button. You can write in the chat (a name at the start calls that person next) and End the meeting at any time. **The Workflows screen is gone**; none of the projects on this PC held a saved workflow.
- **Proof.** 470 JS tests and 199 Rust tests passed. In the dev window with throwaway projects: the removal blocked by a program in the folder and finished by Try again; the Copy menu at 5 widths; a real mouse selection, Reply, two cards, Send and the worker receiving two quotes; two real meetings on Haiku (a 5-ticket chain made in step order; "one more round" asked four times and the stop at round 5; calling a person by name; End the meeting still writing the minutes).
- **Not checked.** The installed program (the dev window was used), a meeting on a stronger model or run by hand, a removal on one of your own projects, and the cost of a long meeting before pressing Start (no estimate is shown; the cost shows while it runs).

## 0.59.0, 2026-12-12

A second click on Update no longer breaks it, Kona draws its own hover hints and its own Close question, the MCP, server and repo lists are A to Z, and the MCP list can update everything at once.

- **Update no longer fails with "enoent".** Two installs of the same version at once (a second click, or a second window) made the second one erase the folder the first was still writing into, and npm failed. Installs now go one at a time; the second waits and finds the version already in use. A new test starts two installs 0.2 s apart.
- **Hover hints.** The grey Windows tooltip is replaced by a small paper label (flat shadow, Kona's frame colours) that appears after about a third of a second, stays inside the window and goes away when the pointer leaves or presses. It works for every hint in Kona at once (the plan chips, the icon buttons, cut-off names).
- **Close Kona?** When conversations are open, Kona asks in its own dialog: Keep Kona open (focused, Esc) or Close anyway (red). If the page cannot answer, the system's question still appears after 1.5 seconds, so the window can always be closed. The red Close label of the Windows title bar is the system's and is unchanged.
- **A to Z.** The MCP tools, the servers and the GitHub repos are listed by name, ignoring case, not in the order they were added. Only the screen changes; nothing saved is reordered.
- **Update all.** When two or more kept MCP tools have a newer version, "Update all (N)…" shows beside the heading. One question lists each tool (old to new), then Kona updates them one after the other; one that does not start stays on its old version.
- **Proof.** 201 Rust tests (1 new) and 460 JS tests passed. In the dev window (own profile folder): the hint on a real card and its removal, the Close question with one open conversation (Esc, Keep, Close anyway), the three lists A to Z on a real project, and the Update all question with the newest versions faked on the network, then Cancel (nothing installed).
- **Not checked.** The window's real X button (the question was sent as the same event), the installed program, an Update all that really runs, and the hint at the narrowest width.

## 0.58.0, 2026-12-07

An MCP tool can be kept in Kona once, for every project, and updated from the Access page.

- **Keep in Kona (decision 126).** A tool that starts from an npm package (`npx shadcn@latest mcp`, or `node node_modules/shadcn/dist/index.js mcp`, a path that only works in the project that has the package) is kept in Kona when you switch it on: pressing "Used here" asks, and on "Download and use it" Kona downloads that one version into its own folder (`mcp-tools`), checks that it starts, and from then on every project starts the same copy by its full path, from the project's own folder, so the tool still reads that project's settings. This fixes the shadcn tool that "could not start" in a project without its own `node_modules`. A web address or a program of your own has nothing to keep and is left as it was.
- **Update.** For a kept tool, Kona asks npm for the newest version when the page opens and shows "Update to 4.24.1…". It installs the new version beside the old one and asks the new program to start before it switches. If it does not start, the old version stays in use and the card says why. The version before is kept (an open conversation may still run it); older ones are erased. Conversations that are already open keep what they started with; a new one has the new version.
- **Uninstall, and Move into Kona.** A kept tool has an "Uninstall…" button: it asks, erases Kona's kept copy and leaves the tool on the list, so it can be kept again. "Remove…" is unchanged: it only takes a tool off the list, and no longer shows for a kept tool. When a project already uses npm tools that are not kept yet, a line above the cards offers "Move into Kona…", which downloads them all after one question. A kept tool shows `node` as its start, and the list no longer says "Found in <another project>" but "In Kona's list".
- **From a terminal.** `app --mcp-tools list|keep|latest|update --base <Kona data folder>` does the same work (development build; used for the proof below).
- **Proof.** 198 Rust tests (5 new) and 460 JS tests passed. With the real npm in a throwaway folder: shadcn 4.23.0 kept, updated to 4.24.1 (the old one kept as the version before), an update to a version that does not exist refused with the old one still in use. In the dev window (`tests/mcp-keep.mjs`), in a throwaway project that has no `node_modules`: Keep in Kona asks first, Cancel downloads nothing, the button says Downloading… and cannot be pressed twice, Update to 4.24.1 asks and switches, the old version stays on disk, and Jiro, in a real conversation, called the kept tool and it answered; the card says connected. The Access cards were looked at, and measured, at 1440, 1100, 960, 760, 560 and 420 px wide: the buttons wrap under the name, nothing sticks out of a card and nothing scrolls sideways. Everything the tests made was erased.
- **Not checked.** A tool with several programs in one package. A package whose install needs its install scripts (they are not run). The installed program (the dev window was used). The Update button at the narrowest width while an update is offered.

## 0.57.0, 2026-12-07

A project can be moved to another drive, and the Brain notes, the top bar, the Brain map and the Board work better in half of the screen.

- **Move to another drive (decision 125).** "Move to another folder" now also goes from one drive to another (D: to C:, or back). Windows cannot rename a folder onto another drive, so Kona counts the folder, checks the other drive has room, copies everything into a temporary folder next to the final place, checks the copy against the old folder item by item, puts it in place with one rename, and only then writes the new place. The question before it says how many files and how much room, and the dialog counts the copy as it goes, with a Stop button. If anything fails, or you press Stop, the partial copy is removed and nothing has changed. The old folder is never touched: the finished dialog offers Erase the old folder (asks first, does not use the Recycle Bin, names what a program still holds open). Junctions, read-only and hidden files, very long paths, names Windows would shorten and extra data streams are kept.
- **Half of the screen.** On the Brain notes the title of a note and its buttons no longer squeeze each other (the buttons drop under the title), and the tray of open pages in the top bar keeps room for its tabs. The Brain map's zoom buttons are the same three icons as everywhere else, and on the Board the zoom icons come first in the row and are as tall as the buttons beside them.

## 0.56.0, 2026-12-04

A project's folder can be moved from inside Kona, a folder that has gone is noticed, Remove can erase what Kona keeps, the lines of the Journey and the Flow page no longer pass behind a box, and the Brain map draws a line only for the dot you pick.

- **Move to another folder (decision 124).** In Project Settings, Folder. Kona moves the whole folder, with its code, its Git history and its .kona folder, into the folder you pick on the same drive. It asks first, renames the folder in one step, checks that everything arrived and that Git still knows the folder, and only then writes the new place. If anything on the way fails, the folder is put back where it was and nothing else changes. Another drive is refused with the way to do it (copy in Explorer, then Find it again).
- **What follows the folder.** The earlier conversations and Claude Code's own notes for the project are copied to the new path, the costs move, `git worktree repair` mends Git's links to worktrees inside and outside the folder, the worktree paths in Kona's tickets are rewritten, and the entry Claude Code keeps for the project in its `.claude.json` is copied (not while Claude Code is open: the announcement says so and has Try again). A dialog shows the steps and how many are done.
- **The old path inside your files.** Kona never edits a project's own files. It searches them for the old path (written with backslashes, forward slashes or doubled), lists the files, and gives a general prompt, with both folders, to copy to one of your people. Find it again, after you moved the folder yourself in Explorer, does the same follow-up.
- **A folder that has gone (decision 122).** The card says Folder not found, with Find it again and Remove from Kona. Kona never forgets a project by itself.
- **Remove asks (decision 122).** Forget only, or also erase its conversations and costs, or also (when the folder is there) its .kona folder. The project's own code is never deleted.
- **Lines (decision 123).** On the Journey map and the Board's Flow page a line comes into the left side of a box at one place and leaves by the right, the top or the bottom, in the free strips between rows. No line passes through a box and no word of a line stands on one (ticket T-0052).
- **Brain map.** Lines are drawn only for the dot picked or under the pointer, with an arrowhead at the note a line points to and one at each end when the link goes both ways. The side panel lists Both ways, Links to and Linked from.
- **Proof.** 456 JS tests and 173 Rust tests passed. In the dev window, with throwaway projects: a move of a Git folder with two worktrees, a ticket and files naming the old path (refusals, a folder in use, put back when the new place cannot be saved, the steps counted on the screen, Find it again, Claude Code open and closed, Try again); the CV journey, a four-ticket Flow and a 120-step journey (no line through a box). The prompt for the worker was tried in a real conversation with a small model in a throwaway project: it changed the four files to relative paths, left an unrelated absolute path alone, did not move the folder, and said what it could not check (about $0.016).
- **Not checked.** The installed program (the dev window, and a release-mode build searched for the dev-only switch, were used). A move of a very large folder (only small ones). Claude Code seen as "open" by the process name `claude.exe` only. No line was checked on one of the owner's own journeys.

## 0.55.1, 2026-12-03

Starter notes open again from the Brain.

- **The fix.** Opening a starter note (from the Map's "Open the note" or from the Notes list) showed "That note was removed." and went back to the list. The check that notices a deleted note looked only at the notes saved in the project's folder, and starter notes ship inside the program and are never saved there. It was there from 0.52.0 to 0.55.0, in every project. Workers were not affected: they read the starter notes through the core's own list.
- **A test.** The rule is now a small function (`gone.ts`) with a test that uses the real starter files, so a new place notes come from cannot be forgotten without a failing test (lesson 54).
- **Proof.** All 439 tests passed. In the dev window, in a throwaway project with no notes of its own: a starter note picked in the Notes list stayed open past the three-second re-read, and the Map's "Open the note" opened its note. The throwaway project and its folder were removed.
- **Not checked.** The installed program (only the dev window was run). Ask, Report and the links inside a note go through the same check but were not clicked.

## 0.55.0, 2026-12-03

The Worker page of Settings now belongs to the open project, and closing Kona asks first while a conversation is open.

- **Workers per project (decision 121).** The model, effort, permissions and where a person works (the table), and their tone, job and voice (Edit tone and job), are now kept for the open project only, in `.kona/worker-settings.json` in that project's folder. A person who was not changed in a project follows their own setting, which is what a new project starts with. A changed row says "Changed here" and has Put back. A conversation in the project uses the project's version, including the ticket's own-copy choice.
- **Save for this project or for every project.** Edit tone and job has Save for [project], Save for every project (changes the person's own text; a project that changed its own keeps it) and Put back.
- **Closing asks first.** Closing the window while a conversation is open asks "Close Kona?" with Close anyway and Keep Kona open. Closing still ends every open conversation; one that is only waiting can be picked up again from Earlier, but a reply being written is lost.
- **No reload in the installed program.** Ctrl+R, Ctrl+Shift+R, F5 and the right-click menu (it has Refresh) are off in the installed program, because a reload makes the page forget the conversations still running behind it. The developer's window keeps them. The right-click menu still works in text boxes.
- **Proof.** `tests/worker-project-proof.mjs` (no model calls, two throwaway projects in the real config, removed again): 17 of 17 passed in the dev window.
- **Not checked.** The close prompt itself was not seen (the permission check refused the command that clicks the pop-up). Ctrl+R off was not tried (it is on in the dev window). Save for [project] and Put back in the dialog were only tested through the backend. The team list every conversation is given still shows each person's own job text. A page that reloads for another reason (a crash) still orphans running conversations; removing a project does not stop its conversations.

## 0.54.1, 2026-12-03

A long dialog no longer pushes its buttons off the screen, a line that goes back on the Flow page is drawn in full, and workers are told they can raise a ticket that comes back to their own.

- **Long dialogs.** A confirm box stops at the height of the window: the title and the buttons stay in view and only the text in the middle scrolls. The case seen was the Stop box on Leftovers, for a program a session left running whose command was about 2,000 characters long.
- **Flow lines that go back.** A line that goes round the bottom of the boxes, for example from a ticket back to one in a row below, was cut off at the bottom of the page. The page now has room for it.
- **Tickets that come back (T-0050).** A worker whose ticket cannot finish without someone else's part is told it can raise that ticket with it handing back to its own ticket, and add the new ticket to its own ticket's hand-offs. A circle is allowed. Nothing happens by itself.
- **Proof.** One short real conversation (`tests/circle-proof.mjs`): a worker raised the ticket and linked it both ways. One conversation is not a measure of how often.
- **Not checked.** The two arrows of a circle between the same two tickets are drawn on top of each other. The Stop box was checked with a long text added to another confirm box, not with a real left-behind program.

## 0.54.0, 2026-12-03

The lines on the Journey map and on the Flow page now have straight stretches with rounded corners, and the README is a proper front page.

- **Rounded elbow lines.** A line between two steps (Journey) or two tickets (Flow) leaves flat, goes up or down along one vertical stretch, and enters the next box flat, with rounded corners. The lines of one box share their vertical stretch, and boxes in other rows keep their own, so a box that leads to many steps looks like a tree. A line that skips over columns comes down just before the box it points to, not in the middle of the map. A line between two boxes in the same row stays straight. A line that goes back (a loop) leaves the bottom of a box and runs below both boxes; on the Flow page a ticket that is not to the right of the one before it gets the same loop. The words on a line sit on its last flat stretch. The teal and brown colours, the dashes of an error and the dimmed lines are as before. Both pages draw their lines with the same code now.
- **`KONA_DATA_DIR`.** Set it to an empty folder before starting Kona and the program keeps its projects, accounts and cost ledger there instead of in `%APPDATA%\Kona`, so a throwaway copy can run without touching yours. Nothing changes when it is not set.
- **A new README.** A logo, badges, a picture of the office, what Kona does, a gallery of nine screens from a made-up sample project, how to install and build it, privacy, and a map of the docs.
- **Written down, not built.** Three tickets in the project's own board: circular tickets (T-0050), what Meetings should be (T-0051), and lines that never pass behind a box (T-0052).
- **Not checked.** The new lines were looked at in the real window on a real 45-line Journey map and on a Flow page, but not at every zoom level and not in a narrow window. A long line still runs flat behind any box in its way, and a loop still runs down through boxes under it (T-0052). Two boxes whose rows land on the same offset can still share a vertical stretch. The installer was built and published by the release steps; it was not installed over an older copy by hand.

## 0.53.0, 2026-12-01

A ticket now waits for the tickets before it, the Flow page has zoom and the same states as the Journey page, workers know the chains by name, and notes can draw more kinds of diagram.

- **A ticket waits for the tickets before it.** A ticket that another ticket hands off to cannot start until every ticket before it is in Review or Done (a ticket cannot reach Review without its handoff, so its notes are written). The Start button says what it waits for, a card on the Board and on the Flow page says "After T-0004", and a worker who tries to start it is refused. Only you can start it anyway, with Start anyway, and the ticket's history says so. A step of a workflow still waits for Done.
- **Flow cards.** Every card has four states, like the Journey page: at rest, pointed at (its arrows light up, teal for the ones coming in and brown for the ones going out), held by a click (the rest nearly vanishes, Esc or a click on empty space lets go) and open (a second click opens the ticket). The cards are taller, so a long title and "No handoff yet" no longer overlap.
- **Zoom on the Flow page.** Zoom out, zoom in and centre, beside the other buttons on the Board. Centre fits the whole flow in the window and goes back to the readable size when pressed again. The top row wraps, so it stays whole in half and quarter windows.
- **Workers know the chains.** A new tool, `list_chains`, gives every chain by the name the Flow page shows, with its tickets in order, who does each one and whether a handoff is written. `get_ticket` says which chain a ticket is in, and every worker is told to say the chain's name.
- **Diagrams in notes: zoom and states.** Every picture has zoom out, zoom in and centre. A box in a flowchart has the same four states, and a second click lists what leads in and what goes out.
- **Diagrams in notes: groups and size.** `subgraph` groups are drawn as labelled frames, nested ones too, with the other boxes kept out of them. A flowchart can have up to 300 boxes and 600 arrows (it was 60 boxes).
- **Diagrams in notes: more kinds.** Class diagrams, entity (ER) diagrams, mind maps, Gantt charts and pie charts are drawn, as well as flowcharts, sequence and state diagrams. A kind Kona cannot draw yet (user journey, git graph, quadrant and others) still shows its text with a note saying what it draws.
- **Not checked.** The new diagrams were looked at in a throwaway note, not in your own notes. Start anyway was proven by the call it makes, not by pressing the button. Not drawn yet: arrows between Gantt tasks, frames for class namespaces and for groups in state diagrams, and Gantt dates in any format but YYYY-MM-DD.

## 0.52.0, 2026-11-30

Tickets hand work to each other, the Board has a Flow page, workers set up all at once in Settings, errors appear as toasts, and the notes keep themselves in order.

- **Handoff between tickets.** A ticket can say which tickets carry on from it ("Hands off to") and holds a Handoff: what is finished, what the next person must know, where to look. A worker cannot move such a ticket to Review until the handoff is written, and the person who starts the next ticket is given it at the start. Both are stored in the ticket's own file. **Old tickets are read as before and keep all they have. A ticket written by this version cannot be read whole by an older Kona** (its hands-off line would be dropped on the next save).
- **The Board has two pages in the top bar: Kanban and Flow.** Flow has one row for each worker (and "No worker yet"), the work left to right in the order it is handed on, arrows between tickets, and each chain in its own block with its name in a header row. The worker column and the header row stay in place while you scroll. A done ticket is faded, and a chain whose tickets are all done is put away; the button "Done chains: hidden or shown" brings it back.
- **Suggest links.** On the Flow page, when three or more unfinished tickets have no link, Kona can ask one cheap Haiku question (it says it uses your plan) which tickets hand off to which. The suggestions are drawn dashed with a tick each, and only the ticked ones are written, as the "Hands off to" line, when you press Apply. A chain you made is never joined to another, and no handoff text is written.
- **Settings has two pages: Project and Worker.** The Worker page is a table of every person, grouped as in the office: model (Fable, Sonnet, Opus, Haiku, by name), effort (Default, Low, Medium, High, Extra high, Max), permissions, and where they work (their own copy of the repo, or the main folder). A choice saves by itself. The tone, job and voice are behind Edit on each row. The Set up tab of a person's sheet is gone. A chosen effort is passed to Claude Code as `--effort`. Claude Code took every model and effort pairing I tried (Haiku at max too) without an error. If it ever refuses, the message says which pairing.
- **Notes: workers update before they write.** Every tool now says whose a note is (`<session>` or `<owner's>`), so a worker no longer assumes a note a session saved is yours. A new note is refused when it links to no existing note, and when a note a session saved already covers the same thing. The note it links to gets a link back under Related. The Brain page now refreshes by itself every three seconds while it is open.
- **Errors are toasts.** A failed action (a failed Save, Start, Delete, rename and so on) now shows at the bottom right, above any dialog, with an x and closing by itself, instead of at the bottom of a dialog or a long page. A page's own state (a list that cannot be read, a chart that cannot be drawn, "Signed out") stays where it is.
- **New skills.** A skill that came with an update is marked New in the list that comes with Kona (now the first list), and the Skills tab of a person says how many are new. A skill added from the list goes under the branch where Kona's starting tree puts it; when the tree has no place for it you are asked which branch. The first time this runs every skill counts as seen, so only skills of later updates are New.
- **Mockups.** The scroll bar no longer shows inside a page that hides its own (Kona's rule beat the page's). Pick mode now outlines parts inside a native dialog.
- **Smaller.** The top of a worker's chat wraps instead of overlapping when the window is narrow. The Board shows the project name once, with the ? beside it. Lists are at least 340 wide so the hint under each choice is not cut off.
- **Not checked.** The overlap of the chat header when a worker is "Questioning" with a long memory could not be reproduced. The white patch some carousel photos showed in a mockup was thought to be a drawing fault of one PC; a filter on the carousel cards was removed in that project's own code, not in Kona, and nobody has confirmed it. The new note rules were proven by tests and by a real conversation for the handoff only, not by a real worker choosing to update a note. The New mark was tried by taking a skill out of a throwaway project, not by a real update. The look of the new screens was not judged by eye by me.

## 0.51.0, 2026-11-24

Two new skills for products with users in Indonesia: one checks a project against the personal data law, one writes the Terms and Conditions and the privacy notice.

- **`uu-pdp-audit` (Bejo, Security).** Finds the personal data in a project and goes through twelve areas of Law 27 of 2022 (UU PDP): what is collected, the legal basis and consent, children, people's rights, keeping and deleting, security, a data failure, other parties, data sent abroad, the officer, and the notices. Each area is rated Met, Partly, Missing or Cannot tell, with the file and line, and what cannot be told from the code becomes a question for the owner. It reports and changes nothing. The checklist was written from the articles of the law, not from the GitHub skill that inspired it, whose leak deadline (14 days) is wrong: the law says written notice within 3 x 24 hours.
- **`write-terms-and-privacy` (Bejo, and Nobo, Content).** Fills a facts sheet from the code and the owner, then writes Terms and Conditions and a privacy notice in Indonesian (the same parts in English) so that every promise has a fact behind it. What is not known stays `[TBD: ...]` (a company name is never invented), consent is its own unticked choice, and a sentence about what the company does is not written unless the code shows it is true. Bejo now also has `humanize-indonesian` and `humanize-text` for the last pass.
- **Not checked.** No lawyer and no native Indonesian editor has read the skills or what they wrote. The article numbers were read on a public site that lists the law article by article (the official PDF has no readable text), and whether the government rules the law promises and the supervising agency exist now was not verified. Both skills say so in every output. Tried in two real conversations with Bejo on a made-up project; the language pass was added after the first one and checked once.

## 0.50.0, 2026-11-24

Notes are easier to find, on the Notes page and on the Map, and the lines of a focused Journey step tell you which way they go.

- **Search the notes.** A box at the top of the Notes list, and a box above the picked note on the Map. Type any part of a word: the notes that hold every word you typed are listed, title matches first, then topic, ticket and id, then the text (a note that matched only in its text shows the matching words under its title). Enter opens or picks the first one and Esc clears the box. On the Map the other dots turn pale while you search, and a result you pick moves to the middle of the map. The list Kona writes itself ("Every note by topic") is left out, since it names every note. Ctrl+K goes to the box on both pages; Ctrl+F stays the find inside the open note.
- **Journey: which way a line goes.** While a step is pointed at or pinned, the lines that come into it are teal and the lines that leave it are brown, with arrowheads and words in the same colour. Error lines keep their dashes, so colour is never the only clue. A small key (Comes in, Goes out) shows under the map only while a step is focused.
- **Not seen yet:** the three changes were checked by tests, the type check and the build, not by clicking them in the real window (the dev window was closed before it could be looked at). The teal and brown have not been judged on the cream paper.

## 0.49.0, 2026-11-24

Workers can now read whether each tool server really started for each person.

- **A worker can read how each tool server started for each person.** `list_connections` says, under each server, whether it is connected, could not start, or is still starting in each person's open conversation (the one asking is marked "you"); `list_team` says it next to each tool a person may use. The open window keeps what Claude Code reported in a small file in Kona's data folder; when the window is gone the answer says it does not know. Not seen yet: a real worker reading it in a real conversation (the sign-ins of both Kona accounts could not be refreshed on the day). The wording of the people line in `list_connections` is also plainer ("Who may use it").

## 0.48.0, 2026-11-24

Every worker now starts knowing what Kona is and who is on the team, and a tool server that comes from another project asks before it is switched on.

- **A paragraph about Kona and the team, in every session** (also a resumed one): what Kona is, its screens, that a person does one thing at a time, that skills and tool servers are given per project, and one line for each of the eleven people: name, job, the first two sentences of what they do (your edits to a brief count), and which one is "you".
- **Two read-only tools.** `list_team` gives each person's full job description, how freely they work, and the skills and tool servers they may use in this project. `list_connections` gives each tool server, where it comes from (this project, or found in another project, and which), whether it is used here, and who may use it. A server that is off here is said to be off, not "connected". Nothing in them can change a setting.
- **A notice before a tool server from another project is switched on.** On the Access page, pressing Used here on a server this project does not have itself (Kona only kept a copy from another project) opens a question that names where it was found. Cancel leaves it off. While it is on, its card says the project does not have it itself, and `list_connections` says the same to the workers. A server the project or your Claude settings have themselves is switched on as before, with no question.
- **Not in this version:** whether a server really started for a person (connected, still starting, failed) is known only to the open window, so the workers' tool does not say it.

## 0.47.0, 2026-11-24

A note's group is written on the note, so the Notes list, the Map, the Ask page and the workers' tools can no longer disagree. And a question that takes one answer no longer looks like one that takes several.

- **A note names its topic.** One line in its front matter, such as `topic: Landing page`. The Notes list and the Map group by that line, named in full words, then "No topic yet", then Claude's memory and the starter notes. Before, the groups were made from the links alone and named after the two commonest words of the titles ("Nimbus logo", "Page land"), and a hand-written index said something else.
- **Links only suggest.** The Report has a new card, Check the topic: a note with no topic, or a note whose links nearly all go to another topic. Each says why and offers File under (it writes only the topic line). Nothing moves by itself. A project whose notes name no topic keeps the old link groups.
- **The list of every note by topic writes itself.** A note with `generated: topics` in its front matter is rewritten from the topics whenever the Brain is read or a note is saved, keeping the one-line summaries written beside the links. It cannot go out of date, it is not searched (it used to answer questions in place of the notes), and it draws no lines on the Map.
- **Ask and the workers.** A question that names a note by its id or its whole title is answered with that note. A topic ranks the notes of that topic first but never makes a note look like an answer. `list_notes` starts with the topics and how many notes each has and can list one topic; `save_note` takes a topic and tells a worker which topics exist when it left one out; `search_brain` names the topic of each hit and the notes linked with the first one. A session note takes the topic its own links agree on.
- **Editing a note** has a Topic picker (the topics of the project, or a new one).
- **Choice marks on a question.** A question that takes one answer has round marks and says "Pick one"; one that takes several has square marks with a tick and says "Pick as many as you like".
- **Measured on a real project** (80 notes, 17 questions): the right note first for 10 questions instead of 9, and in the first three for 14 instead of 12; nothing false was reported as found. Most of the gain is the list of notes no longer answering for the notes.
- **Not in this version:** topics for Claude's memory notes (they are read only), and a button that asks a model to name or suggest the topics of a whole project.

## 0.46.0, 2026-11-23

Two skills that make text sound like a person wrote it, in English and in Bahasa Indonesia.

- **A new skill, Humanize text (English).** It finds what makes a text sound machine-made (a contrast nobody asked for, a one-line closer, inflated words, triads of three, chat leftovers, a reply that explains what the reader already knows) and rewrites it keeping every fact. It leaves quotes, names, legal text and code alone, changes nothing when there is nothing to fix, and never adds a fact or a consequence the source does not state.
- **A new skill, Humanize Indonesian.** It picks the register first (formal, business, casual, slang) and the form of address (*Anda*, *kamu*, *Kak*, *Bapak/Ibu*), because most machine-sounding Indonesian is the wrong register. Each tell is labelled by how well it is backed: a rule of Badan Bahasa (for example *yang mana* and *di mana* as connectors, *meskipun … tetapi* in one sentence, a preposition in front of the subject), wasteful wording, a habit, or only a blog's claim. It carries the official spelling, number and punctuation rules (and does not ban the dash, which EYD Edisi V allows), and it can also guide writing Indonesian from nothing.
- **Honest about what is known.** Almost nothing about AI-written Indonesian has been measured, and detectors are unreliable on it. The skills are an editing aid: they never promise a text will pass a detector.
- **Who has them.** Content, Marketing, Support and the Secretary, next to Plain words. A new project gets them; an older project takes them from the Skills tab.
- **Tried in a real conversation** in a throwaway project: an Indonesian post and an English post were fixed with every name and figure kept, a formal letter with nothing to fix was left exactly as it was, and a thin bio was cut to what the source says with no invented detail. A native Indonesian reader has not yet judged the sentences.

## 0.45.0, 2026-11-23

MCP tools have their own place: one list for Kona, chosen per project and per person.

- **MCP tools moved to the Access page.** A tool (an MCP server, for example shadcn's component search) is not a skill, so it is no longer under Skills. The Access page has a third section, MCP tools, after Servers and GitHub repos.
- **One list for all of Kona.** When one project (or your Claude settings) has a tool, every project lists it. In another project it is off until you switch it on with Used here, and then you tick the people who may use it. Switching it off keeps your ticks. A project you set up before this keeps working with no click.
- **It says whether it worked.** Each card tells, for every open conversation, whether the tool is connected, could not start, was still starting, or is not in that conversation yet because it began earlier. Before, a project with a `.mcp.json` and nothing ticked loaded no tool and said nothing.
- **Remove** takes a tool out of Kona's list (nothing is uninstalled). It is refused while the project or your Claude settings still have the tool, because it would come straight back.
- **A card never shows a tool's settings.** Only the program's name or the web address's host: arguments and settings can hold a token.
- **Not in this version:** an Add button (a person adds a tool with `claude mcp add` or a `.mcp.json` file), the `/mcp` command in a chat, and tools for a chat that has no person.

## 0.44.0, 2026-11-22

Stop and wait while a person works, one question at a time, a skill for UI details, and a chat-box fix.

- **The chat box no longer sends half a word.** With an input method (Japanese, Chinese, Korean and the like) Enter picks the word being built. Kona took it for "send" and sent the half-written message. It now waits for the real Enter. The same fix is in the Meeting box, the Kibby box, the note box of Mockups and the Other box of a question.
- **A Stop button.** While a person works you can stop what they are doing and keep the conversation. Before, the only way was End session, which closed the program.
- **You can write while they work.** A message written meanwhile waits above the box and is sent by itself when the answer is done (Remove takes it back). Send now stops the answer and sends it at once. Stop also drops the waiting messages and says how many.
- **Questions one at a time.** Claude's multiple-choice questions show one question per step, with Back and Next. A one-answer question moves on once you answer it. Typing in the Other box un-clicks the option you had chosen (and clicking an option empties the box); when several answers are allowed the choices stay.
- **A new skill, UI details, for the Design and Frontend people.** A small library of the details that keep a screen from feeling flat: one set of timings, patterns for agent screens (status marks, tool-call chips, a thinking line, a chat box, hold to confirm, undo), everyday patterns (tooltips, numbers, loading, menus, lists), the rules every detail must keep (reduced motion, keyboard, spoken changes, speed) and what to leave out. It also holds three ready files: a checklist for the flat test, a CSS file with the timings and base styles, and a JavaScript file with ten tested helpers. It comes with every new project.
- **A cleaner top bar.** The 5 hours and Week figures are two small chips with the number in bold, like the chips of the open pages. Near the limit a chip turns amber.

## 0.43.0, 2026-11-22

A project opens in one Kona window at a time.

- **A project is open in one Kona window at a time.** A second window that tries to open it is told it is open in another window, and on the welcome page its button says "Open in another window". This also means the same person cannot be started twice in one project from two windows. Going back to the welcome page or closing the window frees it, and a window that was killed does not lock the project.

## 0.42.0, 2026-11-22

Kona can be snapped beside another window, two Kona windows stay in step, History is complete and shows more, and the top bar is calmer.

- **Kona can be snapped beside another window.** The rule that brought the window back at half the width and height of the screen also fired when Windows snapped the window, and cancelled the snap. Kona still opens full screen, and the middle title-bar button still brings it back at half the width and half the height of the screen, in the middle.
- **Two Kona windows stay in step.** Each window is its own program, so a project added, renamed or removed in one was never seen by the other, and the other could save its old list over it. Every second each window now checks whether the shared files (projects, roles, accounts, settings, servers, the voice) changed, reads them again if so, and updates the screen. It is one tiny file check per second.
- **History lists a ticket's own-copy conversations.** They were saved next to the copy of the project, not next to the project, so History never showed them. Resume opens them in that copy. The list is also read again when a conversation ends or is put away, so it is no longer empty right after New conversation.
- **History shows 30 at a time.** More than 30 conversations: a Show more button adds 30 more each time (61 conversations take two presses).
- **A calmer top bar.** The two plan figures are just a label and a number (the first is called "5 hours" now), with no bars. In a narrow window (about half a screen) the Kona word and the version are hidden too, so the open pages have room.
- **The tray of pages draws no scrollbar,** so the top bar keeps its height.

## 0.41.1, 2026-11-18

A fix for the tray of pages: it now works like browser tabs, and clicking a page in it no longer closes the one you were on.

- **A click on a chip swaps pages.** In 0.41.0, clicking another page in the tray closed the page you were on if it had nothing to lose, and the count went down, so you had to minimize again to keep a page in the tray. Now every open page keeps its chip, the shown one included; a click on a chip shows that page and puts the one you left into the tray, and nothing is asked and nothing is lost. Only an X (the page's or the chip's) closes a page.
- **The count is the pages open.** It does not go down when you show a page, and up to six pages can be open at once. A seventh is refused with a plain line.
- **Minimize only hides.** The page keeps its chip. The Leftovers and waiting buttons in the top bar now keep the page you were on in the tray too.

## 0.41.0, 2026-11-18

Live mockups: a mockup that is the project's real program, with a fake cloud bucket and data you can keep; and pages you can minimize.

- **Live mockups (decision 94).** A mockup card can run the project's own program instead of a drawing: the Mockups sheet shows the real screens, the real animations and a sign-in for every role, in the same five device frames, on a throwaway demo database. Start shows the exact commands and asks; one program runs at a time; it stops on Stop, when you close the page and when Kona closes. A card's `allow` list says what its page may also do (copy to the clipboard, save files, show the print window, ask for the device's location), and the question lists it in words. Alert, confirm and prompt are answered at once (nothing, No, nothing) and the sheet says what was asked; a page that asks "leave this page?" no longer freezes its frame; a link that wants a new window opens your own browser. Tried on a real school product (a school LMS: seven sign-ins, every page, file uploads, print, devices) and on four more products.
- **Data you keep, and a fake bucket (decision 94b).** What a card makes (its demo database, its files) lives in `.kona/live-data/<card>` and is kept when it stops. Next to Start you see what is kept and choose **Start with the last data**, **Start fresh** or **Delete the data**; a running card has **Stop and delete its data**. A card can ask Kona for a fake S3 bucket (R2 speaks the same protocol): it keeps files on this PC, and the program never touches a real one. A card lists its demo logins, and the sheet shows them over the program with a copy button for each.
- **Minimize pages (decision 95).** The low bar next to the X puts a page away but keeps it alive (its draft, its scroll, a running mockup) in a tray inside the top bar; a click on its chip brings it back. The X closes it, as before. Up to six pages can be minimized. When you leave a page that would lose something (text you typed, a running program), Kona asks once: Minimize, Close or Cancel. A minimized page does not poll and does not take keys.
- **Smaller:** the scroll bars of a phone or tablet frame are hidden and those of a laptop or desktop frame are thin, as on the real device; the Kona workers have a new skill, `make-a-live-mockup`.
- **Not done:** the tray is not restored after a restart, and closing Kona with minimized pages does not ask.

## 0.40.2, 2026-11-16

A fix for the Mockups viewer: a zoomed page can be scrolled to its end.

- **Zoomed mockups show the end of the page.** When you zoomed a device in past the height of the sheet, the screen was squeezed and the bottom of the page (its footer) was cut off, so no amount of scrolling reached it. The frame, the laptop base and the monitor stand now keep their full height, and the sheet scrolls to the bottom of the device.

## 0.40.1, 2026-11-14

A fix so the workers know about charts, and a tidier top bar on the Journey page.

- **Workers can find the chart note.** In 0.40.0 a worker that was asked about charts could not find the starter note **Charts in a note**, so it said the page did not exist and offered a different kind of diagram. The note is now in the list the workers search, and their writing rules say to put numbers in a chart block and to read that note for the kinds and settings. This holds for every role. A test now fails if a starter note is missing from that list.
- **The Journey top bar.** The tools (Checks and the three zoom buttons) sit on the title row. Below it, one row holds what is on the map: the journey and kind-of-user pickers and the layer tabs, all the same height as the buttons beside them.

## 0.40.0, 2026-11-14

Charts in notes, a Journey page that draws a product's path, and an Ask page in the Brain.

- **Charts in a note.** A code block that starts with the word chart, a few settings and the numbers as a table is drawn as a chart. 18 kinds: column, bar, line, area (each can be stacked), combo, pie, doughnut, scatter, bubble, radar, histogram, box and whisker, waterfall, funnel, pareto, treemap, sunburst and heat map. Hover or Tab to a mark for its numbers, click a name in the legend to hide a series, and **Show the table** puts the same numbers beside it. The drawing is Kona's own (no library, 17 KB), in the paper look with pixel corners, and it is loaded only when a note holds a chart. A chart that cannot be drawn says why and shows its table. A starter note, **Charts in a note**, teaches the workers how to write one.
- **The Journey page of the Brain.** A product's path is one note of kind journey, drawn as swimlanes (Person, App, Server, or your own lanes) with a status table under it. Point at a box to see its lines, click to hold them (everything not joined to it fades), click again for its details, click empty map or press Esc to let go. A big product is split into **layers** (a login part, a main part, an admin part), one tab each, with a faded doorway to a step of another layer. Kinds of user can belong to more than one way of giving access (a role, a duty at a branch) and a step can say what narrows it. Each box says in words who can reach it. The words on the lines keep clear of the boxes and of each other.
- **Keeping the journey true.** One **Checks** button holds the checker, the markers and the names check. **Scan code** looks for `kona-step: <id>` comments in the project's files and draws a draft step for a marker the map does not know. A step whose ticket is finished but whose journey was not saved under it is flagged. **Check names** asks Haiku once whether the names fit their mockup pages. A mockup card can show the journey too, and Kiki has a skill, **build-a-journey**, with a checker that finds exactly what the page finds.
- **The Ask page.** A tab in the Brain with a chat that answers from your notes: it searches them first and sends only the sections that match to one Haiku call, and it says so when the notes do not hold an answer.
- **Smaller:** the Brain's note list is grouped like the map and each group folds, and the old search block that sat above every Brain page is gone (the Ask page replaces it).

## 0.39.0, 2026-11-11

Kona has a built-in terminal, and the office and the welcome page tell you more about what is waiting for you.

- **A terminal inside Kona.** The Connections page has two views, **Access** (servers and GitHub repos, as before) and **Terminal**. A terminal is a real PowerShell in the project's folder, for git, npm, ssh and the like. It starts only when you press **Start terminal** (a shell uses about 70 MB), keeps running while you look at other pages, and stops when Kona closes or when you press Close (which asks first if a command is still running).
- **You type in a bar, and every command gets its own header.** The screen shows only output; a separate bar at the bottom takes your line (Enter runs it, Shift+Enter adds a line, Up and Down bring back earlier lines, and a line that looks like a key or token is never remembered). Each command has a small header at the right end of its row: Running with a timer, Done, Failed with the exit code, or Stopped, with Stop while it runs and Copy for its output afterwards. While a command runs, the keyboard goes straight to the screen, so ssh, a password prompt and similar work.
- **Script buttons.** The project's `package.json` and `composer.json` scripts appear as small buttons above the bar, and you can add your own (a name and a one-line command; a command that looks like it holds a key or token is refused). A button only puts its command in the bar; nothing runs until Enter. When there are too many for the row, the rest are behind **More**, a list with a search box. Your own buttons are kept in Kona's own folder, never in the project, and are included in the backups.
- **The rest of the terminal:** the header shows the shell's folder and the Git branch, file paths in the output (like `src/App.tsx:42`) open in Files when clicked, Find (Ctrl+F), Copy all, Clear, and copy and paste like Windows Terminal.
- **Leftovers and "waiting on you" count only the open project**, and a red "!" appears on the Leftovers piece in the office when something was left running.
- **Mockups:** a note on a part says whether it is for every device or only one, the ticket draft says so, and the laptop and desktop frames are dark like the phone and the tablet.
- **The welcome page cards** show "N waiting on you" and "N finished" for the sessions of each project, and only the account name (no "signed in" line and no e-mail). Each account name can be used only once on the computer.
- **An "Open" mark stays over a worker's head** while its chat is open, after you have seen the "Finish" mark and closed the chat.

## 0.38.3, 2026-11-09

The Accounts page is gone, the default office is laid out again, and the wall outlines are even.

- **The Accounts page of a project and its key cabinet are removed.** It was the same list as Settings on the welcome page, and everything else a project needs about its account is already shown (the top bar has the account and its two plan bars, Costs has an Account cut, the project's Settings choose the account). Add, rename, sign in again and remove an account in Settings on the welcome page. A saved office that still holds a key cabinet opens without it. The messages that said "Open Accounts to sign in" now say where to sign in.
- **The default office is laid out again.** The big screen that opens the Mockups was half hidden behind the long meeting table, so it was hard to click. It now stands in its own corner of the Lounge, and the people are spaced so no click area covers another on any of the four sides. A new check (`art/check-layout.mjs`, run when the office is built and in a test) measures the click areas on all four sides, that nothing blocks a doorway and that every desk, chair and screen can be reached on foot from the front door. An office you drew yourself is not changed.
- **The turn-the-device button of the Mockups bar stays on Laptop and Desktop**, greyed out with a hover saying a laptop does not turn on its side, so the other buttons no longer shift.
- **The outline of the walls has no ridges.** Along a wall the dark line jumped one pixel at every tile (44 to 52 places on each side of the office); it now steps evenly. A test counts them.

## 0.38.2, 2026-11-08

The dashed edge of every rug in the office lies the same distance inside its rim on all four sides.

- **Rugs have an even edge.** The fill of a rug and its dashed edge were drawn by two different pixel rules, so the gap between the edge and the rim was 4, 4, 3 and 1 pixels on the four sides, and the bottom-right side nearly touched the rim (the gap moved round when the building was turned, and all ten rugs of the standard office were like this). Both are now drawn the same way and the gap is 4 pixels on every side, in all four views. A test measures the gap of every rug in all four views.

## 0.38.1, 2026-11-07

A server with a Deploy and a Root login is told apart, long words wrap in the chat, and the file tree shows what changed in Git.

- **A root command is no longer refused when the project has both a Deploy and a Root entry on one server.** Kona picked the first entry with that address and then compared the user, so a Sora session was told "registered for the user deploy" for every `ssh root@...`. It now looks at every entry on the address, chooses by the user in the command, then by the role. If no entry has that user, the refusal names the users that exist. Found from an incident note of a real Sora session.
- **Long words wrap in the chat.** A pasted log with a word that cannot break (a long plugin list) ran out of its bubble and made the whole chat scroll sideways, which cut the left of the text off. Text now wraps anywhere, and the chat does not scroll sideways. Code blocks keep their own scroll.
- **The Files tree shows what Git sees, like an editor:** **U** a new file not in Git yet, **A** added, **M** changed, **C** a clash to fix, and a small square on a folder in the strongest colour of what is inside it (**D**, deleted, shows there too, because a deleted file is no longer in the tree). The words are in the hover text and for a screen reader, so colour is never the only sign. It reads again every 4 seconds, only reads, and shows nothing in a folder that is not a Git folder.

## 0.38.0, 2026-11-07

Every login is Kona's own, the welcome page has the settings and the groups, and a project has settings of its own.

- **No account follows the PC's login any more.** The account that was "Main" used the login of the PC's terminal, so signing in or out there changed what Kona showed. Every account now has its own login folder, and an account that had none gets one at the next start (empty and signed out, with its name and its projects; its earlier conversations are copied into it, nothing is moved or deleted). Sign in to it once. A fresh Kona starts with no account; **Add and sign in** makes one in a single press. Sessions never see the PC's `ANTHROPIC_API_KEY` or token variables.
- **The welcome page has Settings** (accounts, sessions by default, size, updates, backups, about) and the projects in **groups stacked A to Z**, the projects of a group side by side in a row that scrolls sideways by itself. A card says which login its account is (the e-mail), has a small dialog for its group, and has the same shape whether its account is signed in (Open) or signed out (Sign in). A **search box** (from four projects on) finds a project by its name, group, folder or account, and a **+ Project** button under Settings adds one.
- **A project has its own Settings:** its account, how many sessions it may run at once (one project 3, another 2), its name and group, its folder and Remove. The list of projects, the size and the updates are no longer there.
- **Add a project is a page of the welcome page.** Cancel and the back button return to the projects, and no other project's name is in the top bar. Its folder is a field as wide and as high as the others, and a project can be given a group there.

## 0.37.0, 2026-11-07

Servers is now Connections, the Costs page shows every cut at once, and the Brain's notes read like files.

- **Connections.** The Servers screen holds two kinds of entry, a server and a GitHub repo, so it has a new name and two groups, each with a heading, a count and its own Add button. A card shows only what is true now: the address, who may use it, whether the key and the fingerprint are there. One **Copy…** button hands out the ssh config entry, the git address or the entry for a server that pulls the repo, and the copied text reads like a hand-written file (`~/.ssh/…`). Adding and editing open a dialog, not a form below the list. A GitHub repo has a **Port**: a network that blocks github.com on port 22 can use ssh.github.com and 443. Kona still never writes your ssh config.
- **A role is told which servers it may reach.** The session starts with the list, with what to type after ssh, and a refusal ends with the list that role may use.
- **Costs shows every cut at once.** A chart of dots with a smooth line (one dot per hour today, per day for 7 days, 30 days and all time up to the last 60 days), then lists by role, ticket, model and the most expensive sessions, with dollars in cents and a bar that is the share of the whole. A click on a line shows the tokens Claude read (new and from the cache) against what it wrote.
- **The Brain's Notes: a list on the left, the note on the right,** like Files, so nothing has to be closed to read the next note. A note's outline is on the left of it and closes to a thin strip with an icon that opens it again. The Report no longer says that nothing links to the page a project starts from. The ticket details open as a dialog.
- **Real buttons.** The tabs of a page, the period of Costs, the choices on a question card, the small tags and the strips that grow the office plan are buttons in the pixel frame, and the chosen one sits pressed in. The close button of a page is a button.
- **The office editor** has a **Clean the map** button (undo brings it back), an arrow for the front of every piece, and the top bar's back arrow is off while you edit.
- **Agents know the Mockups sizes.** A new starter note, and the skills that draw a mockup, say how big each of the five devices is (320 x 568, 390 x 844, 768 x 1024, 1024 x 640 and 1440 x 900), that the viewer is built into Kona, and where a mockup is saved.

## 0.36.0, 2026-11-06

The Brain map, and one source of truth for a project's notes and documents.

- **The Brain map fills the window** down to the bottom, with the same space at the bottom as at the sides. Its dots are laid out like the Miralis canon's skill graph: groups packed apart, dots held inside their group, no two dots touching. A dot has no name until the pointer is on it; a click shows its name and the names of everything it links to and dims the rest; a click on empty map puts it back. The "Start here" note sits in the exact middle with a ring.
- **A document is a note.** One page view for Files and the Brain (find, the outline of headings, the text as written). Sessions are told to write documents as notes, one fact in one note, linked and never copied; the notes are the current truth, and when two disagree a session says so and asks. A session can change one section of a note it saved. A note a session saves on a ticket always carries that ticket, written by Kona.
- **A better and safer search.** A long document no longer answers a question because the words are somewhere in it (the words must stand together). `node tests/search-eval.mjs` measures the search with labelled questions (true and false positives and negatives); a test keeps the numbers from getting worse.
- **Checks in the Brain report:** a note that links to a note that changed after it, and two decisions under one ticket on different days. A button "Check for conflicts" on a note asks one cheap Haiku call whether it disagrees with the notes it links to (it asks first and uses a little of the plan).

## 0.35.1, 2026-11-04

Reading a server's fingerprint works again, and a GitHub repo now has a card of its own on the Servers screen.

- **The fingerprint is read by Kona itself.** On Windows it failed against modern servers with "did not answer with a host key", because the ssh tool that comes with Windows is too old to talk to them. Kona now reads the server's public keys by itself and needs no tool on the PC. It still sends no login and runs nothing on the server, and it asks first.
- **A failure says why.** Connection refused, no answer within 8 seconds, no common method, or the reason the server gave. When nothing could be read, the dialog says "Could not read the fingerprint" and has only a Close button, so there is nothing to trust.
- **GitHub repo cards.** On the Servers screen, Add a GitHub repo. A card holds the repo (`owner/name`), the nickname your ssh config uses for it, the real address behind the nickname (github.com), the key for read and write on this PC, the read-only key you hand to a server, and the servers that pull the repo with where the read-only key sits on each. Buttons copy the git address, the ssh config entry, and the entry for a pulling server. The fingerprint is read from the real address.
- **The GitHub address box is gone** from Settings, Projects and from Add a project. Nothing used it. A saved value stays in the file, unread.
- **Buttons that cannot be pressed are grey,** not only faded.
- **Good to know.** A repo card is checked like a server: a role may use its nickname only when the card lists the role. Kona cannot tell whether GitHub marks a key read only (that needs a login), and it does not lock `git push`.

## 0.35.0, 2026-11-04

A meeting room: a workflow now runs by itself, and the people talk in one group chat.

- **Run a workflow.** Press Run on a workflow and its people work one after another, in the order of the steps. Each one works in a fresh session of their own, and when they finish, their last written words are handed to the next person, who starts at once. No tickets are made any more. Run asks first, and says who works in which order and that it uses your plan.
- **The Meeting.** The Lounge is the meeting room. The flow board is gone from the standard office; a long table with twelve chairs, enough for all eleven people, stands in the Lounge and opens the Meeting sheet. It has two tabs: Chat, and Workflows (the plan editor).
- **One group chat.** What each person says piles up in the order it was said, with their name and face. Their tool uses are one folded line that opens on a click. A permission or a question shows in the chat, and the meeting waits for you. You can write in the chat: to whoever is working now, or to a person by name ("Jiro, use PostgreSQL"); a person whose turn has not come reads it when they start. A finished chat can be read again later.
- **Stop and Try again.** Stop is always there. If a step fails, or Kona is closed, the run shows as stopped and Try again goes on from that step.
- **The cats sit at the table.** While a run goes on, each person's cat is on a chair at the long table, and the desk is left without it. The cat can still be clicked.
- **Good to know.** An office you saved before this version keeps its old flow board as decoration and gets the long table back with its chairs, with a notice. The steps run one after another, never at the same time. Each run is one plain file in the project's `.kona/runs` folder.

## 0.34.0, 2026-11-04

Mockups: pick a part of a page, leave a note, and turn the notes into a ticket for the designer.

- **Pick a part.** A pointer button in the Mockups toolbar turns pick mode on. The page stops answering clicks and links, the part under the pointer is outlined and named with its padding, gap, radius, border and size, and a click opens a box beside it that asks what should change. Works on a state you reached by clicking, such as after a sign-in. Esc closes the box, then pick mode, then goes back to the cards.
- **Numbered notes.** Each note becomes a numbered pin on the page. A column on the right lists them; a note can be changed there, or removed, and the numbers close up. They stay while Kona is open, also if you go back to the cards and return.
- **Send.** The arrow above the notes turns them into a ticket for the design person. One cheap Haiku call writes a draft that only uses what you pinned; you read it and change it; one button makes the ticket (Ready, worked on in the main folder) and starts her. If she is busy the ticket waits in Ready and a line says so. If Haiku cannot be reached, the draft is a plain list of your own notes. The page's text goes to Haiku only as quoted data, with anything that looks like a key hidden first. The cost is counted as a ticket draft.
- **A page that replaces its whole document still works.** The helper puts itself back after the page does that.
- **SQLite, if a mockup needs it.** The make-a-mockup skill can now give a card a small database in the page (sql.js, MIT; in memory, nothing is saved) for search, sort, unique values and linked tables with their real rules. A mockup still needs only HTML and CSS.
- **Good to know.** The pins are not shown on a picture, only on the live page. Copying the SQLite files into a card is a shell command that you are asked to approve.

## 0.33.0, 2026-11-04

Three new skills for drawing and building pages, and the window opens full screen at an 80 percent view.

- **Three skills for mockups.** `make-a-mockup` draws a page that runs by itself with made-up data (HTML and CSS required, JavaScript optional, every size a named value, unknown values marked `[TBD]`, a check script and a starter login page with three made-up accounts). `reverse-a-mockup` reads a built project's own source and copies a few pages as a static mockup, never from the live site or real data. `build-from-a-mockup` turns an agreed mockup into the project's own code, with its own values and its real API. Nokka (the Designer) and Jiro (the Frontend) have them in their trees.
- **A ticket's own copy can read what it needs.** The owner's mockups and the person's skill files live in the main folder, which the copy does not hold. The session may now read them there, and only read: it still has to ask before it writes anywhere outside its copy.
- **Opens full screen.** The middle button of the title bar brings the window back at half the width and half the height of the screen, in the middle.
- **80 percent is the default view.** Ctrl and 0 goes back to it. A copy that was already installed starts at 80 once; after that your own choice is kept.
- **Good to know.** A mockup cannot send a form, so a button that relies on the form's own submit does nothing there. The skills say so, and make buttons that work.

## 0.32.0, 2026-11-04

Mockups: a big screen in the office opens a sheet where the pages that people drew for a project can be clicked through, in drawn devices.

- **A big screen in the Lounge.** A new piece of the office, on the wall behind the meeting table, opens the Mockups sheet. An office saved before this version gets the screen back by itself, with a notice.
- **Cards.** Each folder of `.kona/mockups` in a project is a card. A click opens its page in a device; the pages of a mockup link to each other like a real site, and you move between them by clicking inside it. A card with no start page says so.
- **Five drawn devices.** Small phone (320 px wide), phone (390), tablet (768), laptop (1024) and desktop (1440); the two phones and the tablet turn on their side. The page runs at the true size of the device (its width, its height and its media queries are the device's, never the window's) and the whole device is shown smaller to fit the sheet. Zoom in with two buttons, or with Ctrl and the mouse wheel, up to twice the true size; drag the sheet to move; one button goes back to the fit.
- **Live pages.** A mockup runs its own scripts, so forms, menus and a wrong password can be tried. It cannot reach the web, Kona or anything outside its card. Start again puts the page back to its beginning; the page also loads again by itself when one of its files changes. Pictures, fonts and video are files next to the page (a video plays and can be moved around in).
- **Light and dark.** A sun and moon button switches the page between its two looks without loading it again; the next page of the card follows.
- **Esc goes back one step.** In a mockup it returns to the cards (also when the page has the keyboard); on the cards it closes the sheet.
- **The Kona mark is off while a sheet is open.** One slip of the pointer no longer takes you from the page you are working in back to the welcome page.
- **Good to know.** On a screen scaled to a fraction (125 percent, for example) a page may see a pixel or two more than the device's width, never less; at 100 or 200 percent it is exact. Nothing is read from anywhere but the card's own folder.

## 0.31.1, 2026-11-03

A tidier file reader, and the slide sheet reaches the top bar.

- **One row for the file's name and its controls.** Find, Show the text (or Show it as a page), the zoom and an info icon now sit in the title row, to the right of the file name. The zoom buttons no longer float over the picture or the page, and "Show the text" no longer sits lower than the words beside it.
- **File details in a dialog.** The row with the path, size and date is gone. The info icon opens a small dialog with where the file is, its place on this PC, its size, when it changed and what kind it is, with Copy path and Show in Explorer. The path also shows when you hover over the file name.
- **The sheet starts at the top bar.** A page that slides up (Files, Brain, a person...) now covers the whole office strip instead of leaving a band of the office above it.

## 0.31.0, 2026-11-03

Pictures and web pages zoom, web pages show the pictures drawn by their styles, Auto is a permission mode, and the buttons say what they do.

- **Zoom for pictures.** A picture in the file reader opens fitted to the window. Two buttons and the percent between them zoom it; Ctrl and the mouse wheel (or a pinch) zoom toward the pointer; a bigger picture can be dragged. The percent goes to the real size and back to fitted.
- **Zoom for web pages.** An `.html` file has the same buttons, and Ctrl and the wheel work over the page. The page lays itself out again for the new size, as a browser does. Its scripts still do not run.
- **Web pages show their background pictures.** A page that draws pictures with `url(...)` in its styles (a mock-up cut in strips of one screenshot, for example) showed none of them. They are read from the project now, also from a style sheet's own folder, and a picture used many times is carried once.
- **Auto.** A person's Set up offers a fourth permission: Auto, where a safety checker built into Claude Code decides, and you are asked only when it holds something back. Commands to a server still ask. It needs an account and a model that Claude Code allows it for.
- **Buttons.** End session is red, Resume is green (the accent colour). Plain actions (Open, Copy, Check again, Previous, Next, Cancel and Close in boxes) are real buttons, and the ticket cards on the Board are real buttons too, so the keyboard and the screen reader treat them the same way.

## 0.30.0, 2026-11-03

You can see how big a chat's memory has grown and make it smaller, links in replies open, lists count properly, and the map zooms smoothly.

- **The memory of a chat.** From 100,000 tokens a chat shows "Memory: getting long" (and "long" from 250,000) in its header, with the exact size on hover. Every step Claude takes reads the whole chat again, so a long chat costs more for each step. The Compact button (two arrows that meet) makes it smaller with Claude Code's own /compact: it keeps what matters, and what is on your screen stays until you end the conversation and start a new one. After an hour without a step the header adds "Rested over an hour: the next message costs more", because the cache has gone cold.
- **Icons.** End session, New conversation and Resume are icons now (a stop, a speech bubble with a plus, a play), each with its name on hover. The cost reads "$0.0000 (estimated)".
- **Links in replies open.** A link to a web page opens in your browser. Before, it was only shown.
- **Numbered lists count properly.** A list with blank lines between its items showed 1, 1, 1; it now shows 1, 2, 3, and a list that begins at 3 starts at 3.
- **The map zoom glides.** The first step from the whole building to a closer view was a jump to twice the size; the size now changes smoothly over a fraction of a second and settles on a whole number, so the pixels stay sharp. It holds still if Windows is set to reduce motion.

## 0.29.0, 2026-11-03

Bako joins the office, web pages open as pages in the file reader, and the cats no longer hold a card.

- **Bako, the second office boy.** Kibby's friend, in dark brown with peach stripes and gold eyes. He sweeps the floor with a broom, and now and then goes to a door on the wall, takes a bento from the delivery person and brings it to one of the workers, saying "Got it, thanks!" and "Bento for (name)!". Click him to chat: he is the social one and knows every bit of office gossip (made up cat gossip, never about you or your project). With more than one door he picks one by chance; a map with no door leaves him sweeping.
- **Web pages in the file reader.** An `.html` file opens as a page, with its style sheets and the pictures that sit next to it in the project. A switch under the file name shows the text instead. Scripts in the file do not run and nothing is loaded from the web.
- **The cats no longer hold a card with their role icon.** Every role is already its own cat, with a name and a desk.
- **Fixed:** the broom, the mug and the bento were sometimes hidden behind a wall, a shelf, a cabinet or a post next to the office boys; and on an errand Bako no longer shows the standing picture between two tiles.

## 0.28.0, 2026-11-03

The file reader becomes a real reader: tables you can sort, diagrams, a list of headings, links between files, find, and a note when an agent changes a file. Every session is also told where to keep lasting knowledge, and has a tool to save it.

- **Tables** are drawn as tables. Click a heading to sort, filter the rows when there are many, and open View to choose row spacing, stripes, long text, the first column and which columns show. Copy puts the table back as markdown.
- **Diagrams.** A block written `mermaid` is drawn as a picture: flowcharts, sequence diagrams and state diagrams. Show the source and Copy the source sit beside each. Kona draws them itself, nothing was added to the program for it.
- **Lists and notes.** Nested lists, checklists (`- [ ]`), callouts (`> **Warning:**` or `> [!WARNING]`), copy buttons on code, and the front matter of a file as a row of facts above the page.
- **In the Files place:** an "On this page" list of headings, links between files that open the file or heading and a Back button, Find in this file (Ctrl+F), and the open file and folders are looked at again every few seconds. When an agent changes the file you are reading it says "Updated just now", and a file changed since you last opened it has a dot in the tree.
- **Where lasting knowledge goes.** Every session is told that the project has a Brain, what is worth saving and what is not, and how to look first. New tools: `save_note` (never changes a note that is yours), `list_notes`. Notes a session saved show "Saved by a session".
- **Kona's rules cannot go out of date in a project.** They come inside the program, so an update replaces them for everyone, and a session is told to follow them over an older CLAUDE.md and never to copy them into one.
- **The ticket sheet's Close button** is a framed "Close ticket" with an arrow, so it is not taken for the X of the sheet.

## 0.27.1, 2026-11-03

The Brain gets a smaller header and tabs in its title bar, names on its map no longer overlap, the message box grows, and the office no longer shakes when a person's chat opens.

- **The office stays still** when you open a person who already has a chat. Before, the chat scrolled itself in a way that also moved the office behind the page.
- **The Brain page.** Map, Notes and Report are tabs in the title bar, like a person's sheet. The question box and New note sit in one row, with the note count and the "Write a note when a session ends" switch under it. The big "Brain" heading is gone, because the title bar says it. The content scrolls under a header that stays put. The tabs no longer show a count.
- **Names on the Brain map never overlap.** Each name goes under its dot, or above, or beside it, wherever there is room. A name with no room is left off and shows when you point at the dot. The dot you pick always shows its name.
- **The message box grows** from two lines up to six as you type, then scrolls.

## 0.27.0, 2026-11-02

Roles become people you click and talk to, each with their own skills. Forty skills and a skill tree come with Kona for every new project, and the office is simpler to edit.

- **People.** Each role has a name (Kiki, Nokka, Jiro, Kit, Sen, Bejo, Yuzu, Nobo, Kenn, Sora, Kupa), shown as "Kiki, Product". A person does one thing at a time in a project; a second conversation with them is refused with a plain message.
- **A sheet for each person.** Click a person in the office. Tabs: Chat, History, Skills, Tools, Set up. The first message starts the conversation. The History tab lists their earlier conversations, each with Resume; Set up uses the full width in two columns; New conversation puts the open one away. The start form, the Sessions page, the Roles page and the room lists are gone.
- **Editor with icons.** Select, Erase, Undo, Redo, Save, Close, Zoom, Center, Edit and the turn buttons are icons. One list of Things with a picture for each (floors as small swatches, walls, doorway, what hangs on a wall, furniture). A "+" strip on each edge of the plan adds a row or column. "Use the standard office" is "Default map".
- **A new default office.** Rebuilt so that things sit with what they belong to: Library next to the Archive, Planning (Kiki, Nokka, the cork board, the flow board) next to Engineering (four desks, the branch board), the Server room next to Ops (Sora, the gear console), the Storage room with the leftovers bin, Admin with the cash desk, and a Lobby with Kupa's desk, the key cabinet and the front door, next to Support. A hall joins the top rooms, a corridor leads from it to the front door, and every gap in a wall has its two posts. It is made by `art/build-standard.mjs`. A project that already has its own saved office keeps it; "Default map" in the editor switches it to the new one.
- **Board and Workflows are two separate pages**, each opened by its own piece (the cork board and the flow board); the tab switcher between them is gone, and so are the room names under page titles.
- **Kibby** no longer stands still for a moment between two tiles when he is not stopping, and he never stands inside a door post. The keyboard of the server terminal is a real box and is hidden by the screen when seen from behind.
- **Tools for each project.** In a person's empty chat, the list "Tools this session needs" has a "Not needed" button on each tool, and "Add a tool" from Kona's fixed list; the choice is kept for that person in that project. Over each piece of the office that opens a screen sits a faint picture of what the screen is about (a bulb, a folder, a server, a coin, a key, a gear, a crate, a flow chart, a ticket card, a branch).
- **Tools for each person.** A Tools tab checks the programs they need for the project (Git, Node.js ...). Hide what the project does not use, add one with a search, and add, change or remove tools of your own (a program name and a version flag).
- **Forty skills come with Kona,** inside the program. Each is a real folder with its steps, and often templates and checklists. A new project starts with all of them, and with a starting tree for each of the eleven people. An older project keeps what it has and can take the tree with one button. When a new Kona has better text, a copy you never changed is updated, and one you changed is left alone.
- **A real skill tree.** The Skills tab is the tree: the job, branches you make for each kind of work, the skills under each branch, and the files of each skill. Each has a line on when to take it, and the person is told the same tree at the start of every conversation. Move a skill between branches, or change its line.
- **Make a skill as a folder.** The dialog for a new or changed skill shows the steps and any templates, references, examples and scripts, and saves it all at once.
- **Explanations behind a round "?".** On every screen, the text explaining a section moved behind a "?" beside its heading.
- **Smaller things.** The pickers use Kona's own list instead of the system one. On a touchpad, two fingers move the map and a pinch zooms it. The pulled-out drawer and the things beside a computer on a desk are drawn right from every side.
- **A bubble over each cat**: Working, Questioning or Finish.
- **A voice for each person**, with a starting voice for each. The Voice screen is gone.
- **A question card** for Claude's multiple-choice questions.
- **Click people and pieces, not rooms.** Eight pieces of furniture and two boards open the screens that have no person.
- **One wall colour** (`#d8cdb6`, three shades). No brick, no wall colour for each room.
- **Floor styles** instead of rooms: 24 styles from Kona's palette. An old saved office reads as styles with the same colours.
- **Edit the office:** one view (a plan, or "See in 3D"), a bigger list with pictures, unique things greyed out once placed, and no saving while a person or a screen has no piece (a saved office that lacks them gets them put back when it opens).
- **Kibby** walks on any free floor.

## 0.26.1, 2026-10-31

A clearer font, a floor fix, and a tidier editor.

- **A new interface font: Jersey 20.** In the old font ("Pixelify Sans" bold) the letter c looked like o, so "Launch" read "Launoh". Jersey 20 is a free pixel font whose letters stay apart, and it is about a fifth narrower, so long labels no longer spill out of their boxes. Nineteen fonts were tried first; the study is in `docs/FONTS.md`.
- **Carpet dots stay on their carpet.** Some of the dots on a carpet were drawn on the hall tiles next to it, in the carpet's colour. A sign error in the position sum was the cause.
- **The editor's bottom is one band.** The bar for the picked thing and the warnings had lines at different heights; now one band runs under the plan and the preview.

## 0.26.0, 2026-10-31

Edit the office: a map maker, bulky walls, a map with its own zoom.

- **Edit the office.** A new screen (a button over the office) to put things where you want them: floor, walls, windows, doors and boards on the walls, doorways, furniture, and the cats with their desks (a cat and its desk move, turn and are removed as one). A plan from above, the real office beside it, undo and redo, and a list of what looks wrong (it still lets you save).
- **One office for each project.** It is kept in the project's own .kona folder. A project with none shows the standard office, and the standard office is never changed.
- **Bulky walls.** A wall is now a block as big as a tile, so the building is bigger (45 x 27 tiles).
- **The map has its own zoom.** Ctrl and the wheel (or the + and - keys) zoom the map round the pointer, whatever the percent view is; the mouse wheel moves it up and down, Shift and the wheel left and right, Ctrl and the left button drags it, and Center brings the secretary's desk back to the middle.
- **Wall joints fixed for good.** Where a tall brick wall met a low wall, the low wall was drawn over the brick from some sides of the building. A tall wall is now ordered like every other piece, and windows, doors and boards are painted into their wall tile, so they can never be out of order with it.
- **The old drawing scripts are gone.** The office is drawn by the app itself from the map, so the scripts that drew it before are removed.
- Kibby walks the hall tiles of the map, mostly straight on along a corridor, and a map that is changed changes where he walks. His forehead stripes no longer run into his eyes.

## 0.25.0, 2026-10-31

A button for the Kona mark, no more plants, and the floor under the walls lined up.

- **The Kona mark is a button.** The chevron, the mark and "Kona" in the top bar now sit in a framed button, so it is clear you can press it (it still goes back to the welcome page).
- **No more plants.** They were only decoration, so every plant is gone from the office.
- **Walls and floor line up.** The tan base under the building used to stop short of the walls, leaving a step at the corners and a strip that did not match. It now follows the outer face of the walls. Where a room's outer wall meets the open edge of the hall the base still steps by the wall's thickness.

## 0.24.2, 2026-10-31

Every page in the sheet now uses the full width.

- **Full-width pages.** Some pages in the sheet (Costs, Servers, Settings, Voice, Roles, Accounts, Worktrees, Leftovers, Brain) stopped at a fixed width and left an empty strip at the side, while others filled the sheet. All of them now fill the sheet with the same side space (32 px), and the sheet's title bar lines up with it.

## 0.24.1, 2026-10-31

Two fixes for the sheet of 0.24.0.

- **No jump when a page slides in.** The whole app jumped up for a moment while the sheet slid up (the top bar vanished), because the sheet took the keyboard focus while still below the screen. It no longer scrolls the page, and its holder clips what sticks out.
- **Wider space between letters in the pixel font**, so "Launch" reads as "Launch" and not "Launoh" ("Bug Fix" stays clear). It is a little wider than in 0.24.0, so a tight label may now be cut off; tell me where.

## 0.24.0, 2026-10-31

Pages open in a sheet that slides up over the office. Plus a plainer top bar, a grey Kibby, a street door and cleaner furniture.

- **A sheet from below.** Click a room and its page slides up over the office, under the top bar and the turn buttons. Close it with the X button or Esc. There is no zoom into a room, no preview card and no Go to list any more. While the sheet is open the building cannot be turned and its rooms cannot be clicked.
- **Asks before it throws text away.** If you typed something in the page that no button or Enter has taken yet, closing it (X, Esc, a tab, the Kona mark, or a button in the top bar) asks first. A box you filled in and saved does not ask. Limit: pressing any button in the page counts as taking the text, so a draft is not protected after that.
- **A plainer top bar.** The Kona mark has a chevron: it goes back to the welcome page, the only way to another project. The project name is plain text, not a list. The Go to list and the Office button are gone.
- **Room names only on hover.** A room shows its name while the pointer is on it (or it has the keyboard focus), not all the time.
- **Tabs and lists.** A room with two pages (Board and Workflows, Voice and Settings) shows them as tabs in the sheet. A room with cats at desks opens the list of its cats (what each is doing, Set up, start or open a session) and the pages it leads to.
- **Kibby is grey.** A light grey head with three dark stripes on the forehead and a paler grey body. His written character says so too.
- **A street door.** The Entrance has a door onto the outside, in its east wall: an opening with two posts where the wall is low, a painted double door where it is tall brick, and a doormat.
- **Furniture stays out of walls.** Every piece is cut back from the walls it touched (shelves, racks, cabinets, the control panel, two chart boards), so none sinks into a wall. The build lists them and warns about any piece lying across a wall.
- The two plants that closed the corridor to the front desk are gone, and the secretary's screen has a frame on its sides.
- A little more space between letters in the pixel font, so small words such as "Bug Fix" and "Launch" stay readable.

## 0.23.0, 2026-10-30

Kibby, the office boy, walks the hall and talks. Plus workflows that move on by themselves, better cats, and a turn lock while a room is zoomed.

- **Kibby, the office boy.** A new character: a caramel cat in a blue apron who walks the hall with a small hop and a small lean. Click him to talk about anything. He is not a role: no desk, no session, no tools and no knowledge of your project. Each message is one cheap Haiku call on the project's account, and what it costs goes in the Costs list. He starts with "Hi!", and what he says types out letter by letter. He stands still while a room is zoomed or while you talk, and when Windows "reduce motion" is on.
- While a room is zoomed in, the building cannot be turned (the two buttons are off until you go back to the office).
- Two standing boards, two shelves and a plant moved a little so nothing hides the hall.
- **Workflows move on.** When a ticket is moved to Done (or removed), the steps of a workflow that waited only for it move from Backlog to Ready by themselves, and the ticket history says so. The Workflows screen shows "Running now": the open tickets of the workflow, what each waits for, and a "Start as <role>" button on each Ready step. Kona still never starts a session unasked.
- **Better cats.** Look 0 is a true three-quarter view (eyes, muzzle and belly turned, shaded on the far side, a tail), look 2 is from behind, and the two right-hand looks are their mirror images.

## 0.22.0, 2026-10-30

Workflows: the usual steps of a kind of work, drawn as a flowchart and turned into Board tickets. Plus a tidier Set up window, formatted text and better cats.

- **Workflows.** A new place, next to the Board (the Board room's card, or the Go to list). Each workflow is a list of steps with a role on each, drawn as a flowchart you can edit: add, remove and move steps, choose the role, choose what a step comes after. Three suggestions come with every project (New feature, Bug fix, Launch). Saving writes a plain file in the project's `.kona` folder and a note in the Brain with the steps in words.
- **Start** raises one ticket on the Board for each step. A step that comes after others waits in Backlog, and its card says "Waits for T-0003". The workflow itself holds no state: the Board stays the one place that shows where the work stands.
- The Set up window uses short words; every longer explanation is behind a "?".
- The welcome page shows the version and a Check for updates button, and the update card shows there too.
- Bold, italics, code, lists, quotes, headings, code blocks and tables are drawn as formatting in the update notes and in what Claude writes in a session (a table is kept as written). A link is shown as text and never opens inside Kona.
- Room names sit in the middle of each room, a little see-through, instead of on the hall floor.
- The cats look the right way from all four sides of the building: a face turned to the left or right, and two views from behind.

## 0.21.0, 2026-10-30

Every role can be set up, skills belong to a project, and the office can be turned.

- **Set up a role.** Each cat in a room has a Set up button: a personality line, the job, the model, how much it may do on its own, the skills it may use and the connectors it may reach. A role loads only what you chose, nothing else, so a session starts with fewer tokens (measured on this PC: about 41,200 before, about 33,100 with one skill).
- **Skills belong to a project.** They live in the project's own `.kona` folder, not on the computer. You can bring one in from the computer's skill shelf. The personality, job and model are shared by all projects; the skills and connectors are per project.
- **Turn the building.** Two buttons turn the office a quarter at a time, so you see it from all four sides. Windows hang on every outer wall, and the cats look the right way from each side.
- **A new office, built from parts.** Every desk, chair, shelf, wall and plant is its own small picture on whole tiles. The walls are drawn as one structure, so corners, runs and doorways have no seams. The rooms are laid out like a real office: a hall, rooms of different sizes, one door each, onto the hall.
- Chairs, sofas and armchairs are plain seats. A piece next to a wall is ordered correctly against it, and the building has no short stubs of brick wall.
- Behind the scenes: the old flat office picture and its leftovers are gone, and the art build checks every side of the building.

## 0.20.3, 2026-10-30

The first release with the office: a welcome page, one account per project, a pixel-art office with a cat for every role instead of the sidebar, a light paper look and a pixel font. This release holds everything from 0.20.0 to 0.20.3; their entries are below.

- Opens on a welcome page with a card per project and its account; a project without an account asks which one it uses.
- An isometric pixel office with a room for every place; cats type, wave and blink from what their sessions are doing.
- Fixed roles plus a secretary, a light cream look and a clean pixel font.
- Since 0.20.2 the old design files are gone, and `docs/DESIGN.md` is rewritten (version 4). Nothing else changed in the app in this step.

## 0.20.2, 2026-10-30

The old design files are gone. Nothing in the app changed.

- Removed the FigCraft design (`docs/design`, `docs/FIGCRAFT.md`), the early test scripts (`spikes`), the notes and screenshots of the two trials (`docs/trials`, which was never in git) and the spare wood frame set. The design files and scripts stay in git history (the 0.20.1 commit still has them).
- The README, `CLAUDE.md`, `docs/DESIGN.md` and the art notes no longer point at them.
- The old `roles.json` in the data folder was deleted (it was not read any more). The old cost-ledger backup from 2026-10-28 was kept: it holds 56 cost records the live ledger no longer has.

## 0.20.1, 2026-10-30

Cleanup of what the old look left behind. Nothing new to learn.

- The leftover rounded-corner classes (100 uses) and the radius tokens of the soft look are gone, along with an unused colour token.
- A command nothing called (`running_sessions`) is removed, and the backup no longer copies the old `roles.json`.
- The README and the Accounts help now describe the office, the fixed roles and one account per project.
- Still waiting for a decision (ticket T-0003): the old design files in `docs/design`, the FigCraft guide, the early trials and spikes, and a few files outside the project.

## 0.20.0, 2026-10-30

The office: a new look, a welcome page, one account per project, and a pixel office instead of the sidebar.

- **Welcome page.** Kona opens on a page with a card for each project: its account, and whether that account is signed in. A signed-out account offers Sign in or Use another account. A project with no account yet asks "Which account does this project use?" once. The Kona mark in the top bar brings you back to it.
- **One account per project.** Every session in a project (a role, a ticket, a Brain question) uses the project's account. Adding a project asks for one of the signed-in accounts. The account of a role is gone. Removing an account clears it from the projects that used it, and they ask for another on the welcome page. Resuming an old session keeps the account it was saved under, because its transcript lives there.
- **The office.** The sidebar is replaced by one isometric pixel-art building with a room for every place (Board, Brain, Files, Servers, Git, Costs and so on). Click a room to zoom in and open what it holds. A top bar stays in view with the project, a Go to list of every place, a way back to the office, what is waiting on you, the account, and the two plan bars.
- **Cats at their desks.** Every role is its own cat, at its own desk. A cat types while its session works, raises a paw when it waits on you, and looks pleased when it is done, with a small bubble that says so in words. Cats blink when idle. Motion stops under Windows "reduce motion" and when the window is hidden.
- **A secretary.** A new role at the front desk for general questions. She turns what you say into tickets for the other roles.
- **Roles are fixed.** The ten roles and the secretary come with Kona and cannot be edited. Roles now shows them read-only. The old roles file is no longer read (it is left where it is). A custom role made before this version is no longer available: a ticket that used one asks you to choose a role again.
- **A light paper look.** Warm cream and paper colours, bright but not too bright, with dark brown text. Every pair of colours is checked by `npm run contrast` (text 4.5 to 1, borders and the focus ring 3 to 1). Hover goes darker. No rounded corners anywhere.
- **Pixel art everywhere.** A new pixel logo and app icon (the orange cat), pixel state marks, tiled pixel frames for buttons, cards, dialogs and text boxes (paper for most, teal for the main button, red for a button that cannot be undone), and a clean pixel font (Pixelify Sans, licence OFL) for headings, buttons and labels. Long text, code and paths keep plain fonts.
- Not done: the window zoom steps (90 and 80 percent) make pixels uneven, so the office and frames look slightly rough there; moving furniture and a way to add rooms; the cleanup ticket (T-0003) that removes the leftovers of the old look and design files.

## 0.19.4, 2026-10-28

A new logo, and Costs is always one project.

- A new logo: a black cat with soft pointed ears and two tilted white oval eyes, with a gold sunflower between its ears. The app icon is the cat on an ice-blue rounded square; inside the app the mark is the same cat in flat gold. It is drawn by `docs/design/build/build-logo.mjs`, which now writes plain SVG (no FigCraft needed).
- Costs is always for the open project. The This project or All projects switch from 0.19.3 is gone, and so is Group by Project (it would be one line). Open another project to see its costs. Costs of projects that are no longer in Kona stay in the ledger file but are not shown.

## 0.19.3, 2026-10-28

Costs shows the open project.

- Costs now opens on the open project only. A new switch next to the period, This project or All projects, shows the whole ledger again when you want it. Before, every project in the ledger was listed, including ones you had removed from Kona, which looked like another project's costs leaking into a new one.
- With one project shown, Group by Project is hidden (it would be a single line) and the grouping starts on Role. The ? next to Costs explains the switch.

## 0.19.2, 2026-10-28

A softer, lighter look.

- The dark theme is lifted one step: the page background goes from near-black to a soft slate, the cards and panels follow, and the text is a little warmer. Text and state colours keep their contrast (body text about 13 to 1; the state words stay readable on their tints).
- The logo's gold shows up in a few places that are not state colours: a thin marker on the active place in the sidebar, the Kona mark beside the title on Start a session and Add a project, the mark on the update card and beside the version in Settings, and the highlight of selected text. Gold is still never a button colour, because it is also the colour of waiting.
- The state colours for idle, done, stopped and left behind are a little lighter, and their tinted backgrounds a little fainter, so they stay clear on the lighter surfaces.

## 0.19.1, 2026-10-28

Help buttons, a map you can move, and a crop fix.

- Explanations are no longer shown under headings. Each one is behind a circled "?" next to the heading; pressing it opens the explanation in a small window (Esc, Close or a click outside closes it). This covers Settings, the page titles, Accounts, Scratch files, the Brain note switch and the Brain report. Messages about what is happening now (counts, errors, empty lists) stay on the page.
- The Brain map can be moved and zoomed: drag it, scroll the wheel, or use Zoom in, Zoom out and Fit all. It opens zoomed out so every group is fully inside the frame.
- Fixed Start a session and Add a project being cut off at the top when the window is short: the content is centred only when there is room, and can always be scrolled to the top.

## 0.19.0, 2026-10-28

Updates.

- Kona can update itself. A few seconds after it starts it asks GitHub (one small request, nothing about you is sent) whether a newer version is published. If there is, a card says so: Update and restart, or Later. On yes it downloads the installer, checks its signature, installs and starts again. If sessions are running the card says they will be closed. Offline or a failed check says nothing.
- Settings has a new Updates part: a switch for the start-up check, and Check now.
- Updates are signed with a key that lives outside the project, and Kona only installs what that key signed. `npm run release` builds the signed installer and the `latest.json` file; the steps to publish are in `docs/RELEASING.md`.
- Copies older than this one have no update check and need one manual install.
- Pages are wider, and they grow with the zoom: at 80% they keep the width they have at 100% instead of leaving wide empty margins. Buttons and badges ("Back up now", "Signed in") no longer wrap their words onto two lines.
- The repository is public and now has an MIT license (`LICENSE`) and a `SECURITY.md`.

## 0.18.0, 2026-10-28

An installer, and a Rust lint pass.

- An installer: `npm run tauri build` makes `Kona_<version>_x64-setup.exe` (2.66 MB, NSIS). It installs for the current user only, so it needs no administrator rights. The build is set to make this one kind of package only.
- Clippy (Rust's lint tool) was run over the whole core. 27 warnings, all about style, none about a bug; 22 were fixed automatically and the 10 tests still pass. The 5 left are three commands that take many arguments (Tauri passes them that way), one `sort_by_key` suggestion, and one false alarm on a line in the ssh check where two `if` statements sit side by side on purpose.
- `npm run smoke` can be pointed at another test port with `PORT=`.

## 0.17.0, 2026-10-28

Kona's logo.

- A logo: a cat head with pointed ears, a sunflower in its face, and two eyes in the middle of the flower (the cat is the name's owner, the sunflower is for the owner's girlfriend). It is gold on Kona's dark surface, and it replaces the ring mark in the sidebar, folded or open.
- The app icon (window, taskbar, installer) and the page icon are the same drawing, dark on a gold rounded square.
- The logo is drawn by `docs/design/build/build-logo.mjs` with no FigCraft window; its files and notes are in `docs/design/logo/`.
- Removed the unused Vite and Tauri sample pictures from `app/public`.

## 0.16.1, 2026-10-28

Size, a folding sidebar, and no window scroll.

- The whole window can no longer scroll: a focus jump had pushed the app up and left an empty strip at the bottom. Each part scrolls inside itself, and a stray scroll snaps back.
- Size: 100%, 90% or 80%, set in Settings or with Ctrl and minus or plus (Ctrl and 0 goes back to 100%). It is the web view's own zoom, so text, layout and pictures scale together, and it is remembered.
- The sidebar folds to a narrow strip of icons with its button or Ctrl+B, and remembers it. Waiting and left-behind counts stay visible on the icons.

## 0.16.0, 2026-10-28

Audit and hardening.

- The audit is written down in `docs/AUDIT.md`: what was checked, the plan against what was built, the measured budgets, what was fixed and what is still open.
- The window now has a content-security policy. Nothing was blocked in any place (seen in the release program).
- The graphics process is turned off (`--disable-gpu`): Kona's idle memory fell from about 235 MB to about 119 MB. The breathing mark is a stepped animation and the logo is still when idle, so idle CPU fell from 21% of a core to about 0%.
- The session limit is a hard 3 (was 6). Each Claude session takes about 400 MB, and the Settings text says so.
- A session's summary note waits while other sessions are working.
- A session can only be started with a permission mode Kona offers, a plain model name, a real session id and a folder inside a project. Anything else is refused by the core, whatever the screen sends. Unit test added.
- The brain's secret scan uses ASCII lower case so a letter with a longer lower case cannot shift a position. Test added.
- `npm run smoke` opens every place of a running Kona and checks nothing is blocked.

## 0.15.0, 2026-10-28

Polish: limits, settings, backups, resume.

- A Settings place: how many sessions may run at once (default 2, because each uses about 400 MB), each project's GitHub address, removing a project (its files and hidden folder are never touched), and where Kona keeps things.
- Kona refuses to start more sessions than the limit, with a plain message. Sessions that ended no longer count.
- Backups: one press copies Kona's own files, the cost ledger and each project's tickets and brain notes into a dated folder under `%APPDATA%\Kona\backups`. Kona never deletes a backup by itself; you can delete one after a confirmation.
- Earlier sessions: the sessions Claude Code saved for a project are listed under Sessions, and Resume continues one. The ledger counts only what the resumed session spends from then on.
- "Always allow here" on an approval card: Claude Code remembers the rule in the project's local settings and stops asking for the same thing. It is not offered for commands that reach a server.
- Add a project with an optional GitHub address.
- The file tree works with the arrow keys (Up, Down, Left, Right, Home, End), and a markdown file opens as a page, with a switch to the plain text.

## 0.14.0, 2026-10-28

The SSH registry.

- A Servers place: the servers each project may reach, kept as references. A server has a name, a host, a port, a user, the path of its key file, its fingerprint and the roles that may use it. Kona never opens, copies or stores a key; typing the text of a key is refused.
- A role can run ssh, scp or sftp only to a server listed for that role. A role with no server cannot run those commands at all. A host that is not on the list, the wrong user for a listed host, and any attempt to switch off the check of the server's identity are refused with a plain message Claude can read.
- A command to a listed server still asks you first, with a card that names the server (and says whether its fingerprint was checked), even if your own Claude settings would allow it without asking.
- Read a server's fingerprint after a confirmation (Kona connects to the port only to read the public host keys), compare it with the server's own record, and save it. If it later differs, Kona says it changed and warns you before you trust it again.
- Each server can give you a ready-to-paste entry for your ssh config. The key file is checked for being found, and for being inside a project folder or a cloud-synced folder.
- A message that contains a private key header is never sent to Claude.

## 0.13.0, 2026-10-28

The Brain learns from sessions.

- When a session ends, Kona writes a short note about it into the project's brain: what happened, decisions, open items and what was touched. One cheap Haiku call, after the conversation is cleaned of secrets. You can turn it off in Brain, and press "Write a note" in any session to do it by hand.
- A note says where it came from (the session, the role, the ticket, `source: summary`). Claude may link only to notes that exist; any other link it made up is turned back into plain words. The call's dollars are saved in the cost ledger under that session.
- A new session starts with a short digest from the brain: open items and recent sessions for its role and ticket, and a hint that it can look things up.
- Claude can search the brain itself with two new tools, `search_brain` and `read_note`. The answer says Found, Partly or Not in the brain, with the note and lines, and a miss goes on the wanted list. A note or section that looks like it holds a secret is never shown to it.
- "Ask Claude in a session" from the Brain now offers to save the answer as a note when it arrives.
- The sidebar scrolls when the window is short: the places scroll, the two plan bars stay in view.

## 0.12.0, 2026-10-28

The Brain.

- A Brain place: a graph of linked notes. Three layers: your own notes (plain markdown in the project's hidden `.kona/brain` folder, which you can write, edit and delete), 14 starter notes that ship with Kona (how to work with Claude Code agents and how to use Kona), and Claude's memory for the project, read in read-only.
- Ask the brain: every answer is Found in the brain, Partly in the brain, or Not in the brain, in words and a glyph. Found and partly answers show the note, the layer, the exact lines and how much of the question the section covers. A miss offers choices (ask Claude in a plan-only session, search the web after a confirmation, open the nearest topic, write the note) and never acts alone.
- A wanted list: questions the brain could not answer are kept in the project, shown in the report, and come off the list when you write the note.
- A map of the notes (dots, written and guessed links, soft groups), a notes list with a layer filter, and a note reader where `[[links]]` open notes and links to nothing are marked.
- A health report: links that go nowhere, notes nothing links to, decisions with no source, open items older than 30 days, notes that look like they hold a secret, the most connected notes, and how the notes group compared with how they are filed.
- Text that looks like a key, a password or an IP address is hidden from the search and from answers, and is never saved to the wanted list.
- Not yet: a note written by a session when it ends, a digest at the start of a session, and a search tool for Claude itself (the next version).

## 0.11.0, 2026-10-28

Leftovers.

- A Leftovers place: the programs your sessions started (dev servers, watchers) and which of them are still running after the session ended.
- Each item shows the program, the exact command, the port it listens on, which session (and role) started it and for how long. A red count on Leftovers in the sidebar, and "1 left behind" on the session row.
- Stop a program after a confirmation that shows the command, the port and what else it started. Kona only stops the very same program it listed (the same process id and start time). Ignore hides one you want to keep running.
- Scratch files: the size of Claude's temporary folder for each session, Show in Explorer, and Delete for a finished session after a confirmation.
- Removing a ticket's own copy warns when programs from that ticket's sessions are still running.
- Fixed: the first words of a session's title lost every letter s.
- Kona looks every 4 seconds only while a session is open or something is alive, and does nothing otherwise. Everything it sees is also written to `leftovers.jsonl` in Kona's data folder.

## 0.10.0, 2026-10-28

The worktree graph.

- A Worktrees place: a picture of the project's branches (where each left the main branch, how many commits ahead, how far the main branch moved on) and one card per working copy.
- Each card shows the branch, the folder, the ticket that owns it (or none), the last commit, how many files changed and are not committed, and a state: merges cleanly, would clash (with the files named), nothing to merge, or the folder is gone.
- Merge a copy's branch into the main branch from the card. Git checks for clashes first, the main folder must have no uncommitted changes, and a half-done merge is undone. The ticket history records it.
- Remove a copy from the card. A copy with uncommitted files is only removed after you tick a box that names what will be thrown away; a branch with unmerged commits is kept unless you choose to throw it away.
- Moving a ticket to Done asks first when its own copy still has commits the main branch lacks.
- A new confirmation dialog: one question, plain words, Cancel has the focus, Esc cancels.

## 0.9.0, 2026-10-28

A worktree per ticket.

- A ticket's session can work in its own copy of the repo: a separate folder inside the project's hidden `.kona/worktrees`, on its own branch `feat/T-0012-login-page`. It cannot step on your main folder or on another ticket.
- Frontend and Backend work in their own copy by default (a setting on the role), and a ticket can override it: follow the role, its own copy, or the main folder.
- A second session on the same ticket continues in the same copy. The card and the ticket show the branch, how many commits it is ahead or behind, and how many files changed and are not committed.
- The chat header says "Own copy" and shows the folder Claude is working in. Costs, the session list and the board still group by project.
- Claude is told it is in the ticket's own copy and on which branch. Merging and clean-up come with the worktree graph.

## 0.8.1, 2026-10-28

A cleaner repository for anyone who downloads it.

- A `README.md` at the top: what Kona is, what works, what you need, how to run it, where things are.
- A `.gitattributes`, so text files have the same line endings on every PC and pictures and the design file are never altered.
- The design scripts no longer point at one person's temporary folder: their screenshots go to `docs/design/build/build-output/` (ignored by Git), and `FIGCRAFT_CLI` can name FigCraft's command line tool.
- The author's own screenshots of other tools (`docs/trials/`) and the VS Code workspace file are no longer in the repository. They stay on the author's PC.
- More things are ignored by Git: local Claude Code settings, local database files, backups and temporary files.

## 0.8.0, 2026-10-27

Tickets and the board.

- A Board place with five columns: Backlog, Ready, In progress, Review, Done. Create a ticket, drag cards between columns, open a card to edit it, set its role, next step and a "waiting on you" flag.
- Tickets are plain text files in the project's hidden `.kona` folder, so you can read, edit and back them up without Kona.
- "Start session as ..." on a card opens a session as the ticket's role with the ticket told to Claude. The card moves to In progress, links the session, and shows what the session has cost.
- Claude can raise and update tickets itself through a small tool server Kona starts with each session (list, read, create and update). It can move a card up to Review, never to Done and never remove one. The history says exactly which session and role did each change. These tools run without an approval card, even in Plan only.
- The Costs place can group by ticket.
- Not yet: a separate worktree per ticket (next version), a summary written into the ticket when a session ends, drag with the keyboard (use the Column choice in the card).

## 0.7.0, 2026-10-27

The voice.

- A Voice place where you describe how Claude talks to you: a short description, language, length of answers, humor, emoji, plain words, and what to call you. The first voice is the terse operator you chose: short, plain words, no jokes, no emoji, no nickname.
- Kona's own lines on four screens (the start screen, a session starting, a session ending, near the plan limit) are in the same voice, and you can rewrite them.
- The voice is told to Claude at the start of a session, with a fixed rule that it only changes wording: never code, files, commit or ticket text, commands, warnings, errors or numbers, and never the facts or the advice.
- A "What Claude is told" box shows the exact text. When you start a session you can switch the voice off for that session.
- Permission questions, warnings and error messages always stay plain.

## 0.6.0, 2026-10-27

The needs check.

- Each role lists the tools it needs (Git, Node.js, npm, PHP, Composer, Python, Docker, Rust and Cargo, GitHub CLI, OpenSSH). The starting roles come with sensible lists, and you can change them in the Roles place.
- The start screen shows what the role and the project need, which are on this PC (with their version) and which are missing. The project's own files add to the list: for example a `package.json` suggests Node.js and npm.
- For a missing tool Kona shows the install command as text, with a Copy button. It never installs anything, and you can still start the session.

## 0.5.0, 2026-10-27

Costs.

- A Costs place: what your sessions cost, from the ledger Kona keeps. Pick a period (today, 7 days, 30 days, all time) and group it by project, role, account, model, day or session. Each line shows its share, the tokens sent and written, and the dollars.
- Dollars are an estimate at list price, not your bill, and the screen says so.
- Only sessions Kona ran are counted.

## 0.4.0, 2026-10-27

Accounts, and better lists.

- An Accounts place for two or three Claude logins. Add one, name it, sign in, rename or remove it. "Main" is the login already on this PC.
- Choose the account when you start a session, or give a role a usual account. A warning stops you starting on an account that is not signed in.
- Each account has its own plan bars, kept between runs with their age. The ledger saves the account of every turn.
- New base parts for choosing from a list: single select, multi select and a smart search box (typo-tolerant, initials, any word order, matched letters marked, a clear "nothing found" message). They replace the system dropdowns, which were white on the dark window.
- Not yet: signing in with an API key instead of a login.

## 0.3.0, 2026-10-27

Roles.

- A Roles place with ten starting roles: Product, Design, Frontend, Backend, QA, Security, DevOps, Marketing, Content and SEO, Support. Each has a mark, a model, a permission mode and a short brief.
- You can change any role, add your own and remove one. The list is kept on this PC.
- Start a session "as" a role: it starts with that role's model and permission mode, and Claude is told the role's brief. You can still change the mode for one session.
- The session list and the chat header show the role. Each paid turn in the cost ledger now records its role, ready for cost views.
- Only the three safe modes are offered (ask every time, edits free, plan only).
- Not yet: skills and tool servers per role, accounts, the board, the Brain, leftovers, resuming old sessions.

## 0.2.0, 2026-10-27

Projects and files.

- Add a project (a folder with your code). Kona makes a hidden folder inside it for its notes and tells Git to ignore it. Nothing else in the project changes.
- Switch between projects. Sessions are listed per project.
- A Files place: a folder tree and a read-only viewer for text, JSON, pictures and PDFs. Kona never changes your files from there, and it refuses any folder that is not in a project.
- Not yet: roles, accounts, the board, the Brain, leftovers, resuming old sessions.

## 0.1.0, 2026-10-27

The first Kona that works: one session, in a real window.

- Pick a folder and chat with Claude Code. Answers stream in as they are written.
- Claude asks before it runs a command or changes a file. Two buttons: Allow once, Don't allow.
- Paste or add a picture and send it along.
- Each session shows what it has cost so far in dollars (an estimate at list price, not your bill), and every turn is saved in a local cost ledger.
- The two plan bars (this 5-hour session and this week) fill in by themselves.
- Closing or killing Kona stops every Claude it started, and every program Claude started from it.
- Not yet: roles, accounts, files, the board, the Brain, leftovers, resuming old sessions.

## 0.0.2, 2026-10-27

A window opens. The build tools are in place.

- Rust and the C++ build tools are installed on D:, so Kona can be built here.
- `app/` holds the first Tauri window (React and TypeScript). It shows the starter page, not Kona yet.
- First build: 4 minutes 26 seconds. The idle window uses about 450 MB, above the 200 MB aim (see the plan, test S6).
- `VERSION` is the one place the version number is written; the app files copy it.

## 0.0.1, 2026-10-27

Before the app runs. This is the plan, the design and the first tests.

- The plan, in `kona-app.md`: what Kona is, 16 features, 41 decisions, the build order and the tests to run first.
- The design, in `docs/design/kona-design.figcraft`: tokens, parts, about 35 screens, a clickable prototype, a collapsed sidebar, and a Brain drawn as a graph of linked notes. Rules in `docs/DESIGN.md`.
- Three tests run in `spikes/`, all passed:
  - S1: a streaming `claude` session gives answers, exact cost, and the two plan bars with no unofficial address.
  - S3: a project's sessions can be listed from the transcript files.
  - S5: worktrees can be listed and a merge clash previewed without touching a file.
- No app yet.

// The built-in tool server for the board (feature F10). Kona starts a session with `--mcp-config` pointing at Kona's own program
// in this mode (`app --mcp-board --folder ... --session ... --role ...`). Claude Code starts it, talks to it over
// standard input and output (one JSON message per line, the Model Context Protocol), and stops it with the session.
// Because the server is started for one known session, "who raised this ticket" is exact: it is the session id and role given here.
// The server only touches that project's ticket files, through tickets.rs, and an agent can never move a ticket to Done or remove one.
use crate::tickets::{self, NewTicket, Patch, Ticket};
use crate::{brain, brain_search, journey_tools};
use serde_json::{json, Value};
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};

struct Ctx {
    dir: PathBuf,
    project: PathBuf,
    who: String,
    session: String,
    role: String, // the role id, or empty
    ticket: String, // the ticket this session works on (T-0012), or empty
    roles: Vec<(String, String, String)>, // id, job, person
    team: Vec<crate::roles::Role>, // the same people in full, with the owner's edits to their briefs
    base: PathBuf, // Kona's data folder; empty when the session was started without it
    config_dir: Option<String>, // the login folder of the account the session runs under
}

/// A note's id from words: lower-case letters and digits joined by single dashes, up to 60 characters.
fn slug(s: &str) -> String {
    let mut out = String::new();
    for c in s.to_lowercase().chars() {
        if c.is_ascii_alphanumeric() { out.push(c); } else if !out.ends_with('-') { out.push('-'); }
    }
    out.trim_matches('-').chars().take(60).collect::<String>().trim_matches('-').to_string()
}

/// A note the secretary proposed in a meeting, written when the owner presses Save. It is a note of its own: an id that is taken gets -2, -3 and so on, so nothing of anyone's is overwritten.
/// It counts as a session's note (source agent), so any later session may update it with save_note. Returns the id.
pub fn save_meeting_note(project: &Path, title: &str, kind: &str, topic: &str, body: &str, session: &str, role: &str) -> Result<String, String> {
    let title = title.split_whitespace().collect::<Vec<_>>().join(" ");
    if title.is_empty() || body.trim().is_empty() { return Err("The note needs a title and a text".into()); }
    if body.trim_start().starts_with("---") { return Err("The note text must not start with front matter".into()); }
    if brain_search::contains_secret(body) || brain_search::contains_secret(&title) { return Err("That note looks like it holds a secret (a key, a token or a password), so it was not saved. Leave it out and say where it is kept instead.".into()); }
    let kind = if ["decision", "topic", "open", "note"].contains(&kind) { kind } else { "note" };
    let base = slug(&title);
    if !brain::valid_id(&base) { return Err("Give the note a title with letters or digits in it".into()); }
    let mut id = base.clone();
    let mut n = 2;
    while brain::dir(project).join(format!("{id}.md")).exists() { id = format!("{}-{n}", base.chars().take(56).collect::<String>().trim_end_matches('-')); n += 1; }
    let today: String = tickets::now().chars().take(10).collect();
    let topic = brain::clean_topic(topic);
    let mut text = format!("---
title: {title}
kind: {kind}
date: {today}
");
    if !topic.is_empty() { text.push_str(&format!("topic: {topic}
")); }
    if kind == "open" { text.push_str("status: open
"); }
    text.push_str(&format!("source: agent
session: {session}
"));
    if !role.is_empty() { text.push_str(&format!("role: {role}
")); }
    text.push_str(&format!("---
{}
", body.trim()));
    brain::save(project, &id, &text)?;
    brain::regenerate_indexes(project);
    Ok(id)
}

/// The id of the one note a chain keeps: "chain" and the chain's name, so a second chain of another name has its own.
pub fn chain_note_id(c: &tickets::Chain) -> String { slug(&format!("chain {}", c.name)) }

/// The chain a ticket is in, from the tickets of the project (None for a ticket with no arrow).
pub fn chain_of(project: &Path, ticket_id: &str) -> Option<tickets::Chain> {
    tickets::name_chains(&tickets::dir(project)); // a chain always has its own name before a note is made for it
    tickets::chains(&tickets::list(&tickets::dir(project))).into_iter().find(|c| c.ids.iter().any(|i| i == ticket_id))
}

/// A chain keeps ONE note (its workers used to write a note each, and the notes of one piece of work were scattered). Kona makes it, with the sections the workers add to, the first time a
/// session of the chain needs it; a session saved it, so any later session may update it with save_note. Returns its id, or None when a note of the owner's already has that id (then the chain has none).
pub fn ensure_chain_note(project: &Path, c: &tickets::Chain) -> Option<String> {
    let id = chain_note_id(c);
    if !brain::valid_id(&id) { return None; }
    if let Ok(old) = std::fs::read_to_string(brain::dir(project).join(format!("{id}.md"))) {
        let (meta, _) = brain_search::front_matter(&old);
        return (meta.get("source").map(String::as_str) == Some("agent") && !meta.contains_key("edited_by")).then_some(id);
    }
    let today: String = tickets::now().chars().take(10).collect();
    let topic = brain::clean_topic(&c.name);
    let mut text = format!("---\ntitle: Chain: {}\nkind: topic\ndate: {today}\n", c.name);
    if !topic.is_empty() { text.push_str(&format!("topic: {topic}\n")); }
    text.push_str(&format!("source: agent\n---\n# Chain: {}\n\nThe one note of this chain ({}). Each ticket adds its lines to the sections below, starting each line with its ticket number.\n\n## Summary\n\n## Decisions\n\n## Findings\n\n## Open work\n", c.name, c.ids.join(", ")));
    brain::save(project, &id, &text).ok()?;
    brain::regenerate_indexes(project);
    Some(id)
}

/// Give the chain of a ticket a new name. Its note follows: the note keeps its words and takes the new title, under the id the new name makes. A note the owner edited, or one whose new id is
/// taken, stays as it is (the answer says so). Returns what to tell the one who asked.
pub fn rename_chain(project: &Path, ticket_id: &str, name: &str, who: &str) -> Result<String, String> {
    let old = tickets::rename_chain(&tickets::dir(project), ticket_id, name, who)?;
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    if old.name == name { return Ok(format!("The chain is already called \"{name}\".")); }
    let from = chain_note_id(&old);
    let to = chain_note_id(&tickets::Chain { name: name.clone(), ids: old.ids.clone(), finished: old.finished });
    let path = brain::dir(project).join(format!("{from}.md"));
    let Ok(text) = std::fs::read_to_string(&path) else { return Ok(format!("The chain is now called \"{name}\". It had no note yet.")); };
    let (meta, _) = brain_search::front_matter(&text);
    if meta.get("source").map(String::as_str) != Some("agent") || meta.contains_key("edited_by") { return Ok(format!("The chain is now called \"{name}\". Its note was edited by the owner, so it keeps its old title.")); }
    if from == to { return Ok(format!("The chain is now called \"{name}\".")); }
    if !brain::valid_id(&to) || brain::dir(project).join(format!("{to}.md")).exists() { return Ok(format!("The chain is now called \"{name}\". Its note keeps the old name, because a note called {to} is already there.")); }
    // the topic the note was grouped under is the old name too (clean_topic, at most 40 letters): it follows
    let (old_topic, new_topic) = (brain::clean_topic(&old.name), brain::clean_topic(&name));
    let text = if old_topic.is_empty() { text } else { text.replacen(&format!("topic: {old_topic}\n"), &if new_topic.is_empty() { String::new() } else { format!("topic: {new_topic}\n") }, 1) };
    let moved = text.replacen(&format!("title: Chain: {}", old.name), &format!("title: Chain: {name}"), 1).replacen(&format!("# Chain: {}", old.name), &format!("# Chain: {name}"), 1);
    brain::save(project, &to, &moved)?;
    brain::delete(project, &from)?;
    brain::regenerate_indexes(project);
    Ok(format!("The chain is now called \"{name}\", and its note is now {to}."))
}

/// What a session on a ticket of a chain is told about the chain's note (None when the ticket is in no chain).
pub fn chain_note_prompt(project: &Path, ticket_id: &str) -> Option<String> {
    let c = chain_of(project, ticket_id)?;
    let id = ensure_chain_note(project, &c)?;
    Some(format!("This ticket is part of the chain \"{}\" ({}). The chain keeps ONE note, {id}, for what its tickets decide and find out. Add to it with save_note (id {id}, section Decisions, Findings or Open work, append true) and start each line with your ticket number. Do not write a separate note for this chain's work: Kona refuses it unless you say it is another subject.", c.name, c.ids.join(", ")))
}

/// The front matter keys Kona writes itself on a note a session saves. Any other key a note has (where a document was moved from, its status) is kept when the note is saved again.
const MANAGED: [&str; 11] = ["title", "kind", "date", "updated", "status", "source", "session", "role", "ticket", "tickets", "topic"];

/// The topics the project's own notes use, with how many notes each has, the biggest first (the spelling of the first note that used it).
fn topic_counts(project: &std::path::Path) -> Vec<(String, usize)> {
    let mut by: std::collections::HashMap<String, (String, usize)> = std::collections::HashMap::new();
    for n in brain_search::load_notes(project).into_iter().filter(|n| n.layer == "project" && !n.generated && !n.topic.is_empty()) {
        by.entry(n.topic.to_lowercase()).or_insert_with(|| (n.topic.clone(), 0)).1 += 1;
    }
    let mut v: Vec<(String, usize)> = by.into_values().collect();
    v.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.to_lowercase().cmp(&b.0.to_lowercase())));
    v
}

/// A note's front matter as ordered pairs (keys in lower case), and its body (the text after the closing `---`).
fn split_note(text: &str) -> (Vec<(String, String)>, String) {
    let t = text.replace('\r', "");
    let all: Vec<&str> = t.split('\n').collect();
    if all.first() != Some(&"---") { return (vec![], t); }
    let Some(close) = all.iter().skip(1).position(|l| *l == "---").map(|p| p + 1) else { return (vec![], t) };
    let meta = all[1..close].iter().filter_map(|l| l.split_once(':').map(|(k, v)| (k.trim().to_lowercase(), v.trim().to_string()))).collect();
    (meta, all[close + 1..].join("\n"))
}

/// Change one section of a note's body: the heading named (without its #) and everything under it up to the next heading of the same or a higher level. `append` adds the
/// text at the end of the section; otherwise the text replaces what the section held. The heading line stays. A heading inside a code block is not a heading.
fn replace_section(body: &str, heading: &str, text: &str, append: bool) -> Result<String, String> {
    let want = heading.trim().trim_start_matches('#').trim().to_lowercase();
    let lines: Vec<&str> = body.split('\n').collect();
    let mut fence = false;
    let mut heads: Vec<(usize, usize, String)> = Vec::new(); // line, level, text
    for (i, l) in lines.iter().enumerate() {
        if l.trim_start().starts_with("```") { fence = !fence; continue; }
        if fence { continue; }
        let level = l.chars().take_while(|c| *c == '#').count();
        if (1..=6).contains(&level) && l[level..].starts_with(' ') { heads.push((i, level, l[level..].trim().to_string())); }
    }
    let hits: Vec<(usize, usize)> = heads.iter().filter(|h| h.2.to_lowercase() == want).map(|h| (h.0, h.1)).collect();
    if hits.is_empty() { return Err(format!("That note has no heading called \"{heading}\". Its headings are: {}", heads.iter().map(|h| h.2.clone()).collect::<Vec<_>>().join("; "))); }
    if hits.len() > 1 { return Err(format!("The heading \"{heading}\" is there more than once, so Kona cannot tell which section you mean")); }
    let (at, level) = hits[0];
    let end = heads.iter().find(|h| h.0 > at && h.1 <= level).map(|h| h.0).unwrap_or(lines.len());
    let mut out: Vec<String> = lines[..=at].iter().map(|l| l.to_string()).collect();
    if append {
        let mut kept: Vec<String> = lines[at + 1..end].iter().map(|l| l.to_string()).collect();
        while kept.last().is_some_and(|l| l.trim().is_empty()) { kept.pop(); }
        if kept.is_empty() { out.push(String::new()); }
        out.extend(kept);
    } else {
        out.push(String::new());
    }
    out.extend(text.trim().split('\n').map(str::to_string));
    out.push(String::new());
    out.extend(lines[end..].iter().map(|l| l.to_string()));
    Ok(out.join("\n"))
}

/// Write a note into the project's brain on behalf of a session. A note of the owner's, or one Kona wrote, is never changed here; a note this tool wrote before can be rewritten.
fn save_note(ctx: &Ctx, a: &Value) -> Result<String, String> { save_note_with(ctx, a, false) }

/// `by_journey_tool` is true only for journey_change, which has made the map itself: the size limit of a text a session writes does not apply to a map Kona rebuilt, and the guard that keeps a
/// session from rewriting the map through save_note is not needed.
fn save_note_with(ctx: &Ctx, a: &Value, by_journey_tool: bool) -> Result<String, String> {
    let mut title = text_of(a, "title").unwrap_or_default().split_whitespace().collect::<Vec<_>>().join(" ");
    let body = text_of(a, "body").unwrap_or_default();
    let section = text_of(a, "section").map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let append = a.get("append").and_then(Value::as_bool).unwrap_or(false);
    if title.is_empty() && section.is_none() { return Err("Give the note a title".into()); }
    if body.trim().is_empty() { return Err("The note has no text".into()); }
    if body.trim_start().starts_with("---") { return Err("Do not write front matter (the lines between ---). Kona adds it. Send only the text of the note.".into()); }
    if body.len() > 60 * 1024 && !by_journey_tool { return Err("That note is longer than 60 KB. Split it into notes that link to each other with [[their-id]].".into()); }
    if brain_search::contains_secret(&body) || brain_search::contains_secret(&title) {
        return Err("That text looks like it holds a secret (a key, a token or a password). Leave it out and say where it is kept instead.".into());
    }
    let kind_arg = text_of(a, "kind");
    if let Some(k) = &kind_arg { if !["decision", "topic", "open", "note", "journey"].contains(&k.as_str()) { return Err("kind is one of: decision, topic, open, note, journey".into()); } }
    let given_id = text_of(a, "id").map(|s| slug(&s)).filter(|s| !s.is_empty());
    if section.is_some() && given_id.is_none() { return Err("To change one section, say which note with its id".into()); }
    let id = given_id.unwrap_or_else(|| slug(&title));
    if !brain::valid_id(&id) { return Err("Give a title or an id with letters or digits in it".into()); }
    let old = std::fs::read_to_string(brain::dir(&ctx.project).join(format!("{id}.md"))).ok();
    if section.is_some() && old.is_none() { return Err(format!("There is no note called {id}, so there is no section to change. Save the note first.")); }
    let today: String = tickets::now().chars().take(10).collect();
    let mut date = today.clone();
    if let Some(old) = &old {
        let (meta, _) = brain_search::front_matter(old);
        if meta.get("source").map(String::as_str) != Some("agent") || meta.contains_key("edited_by") {
            return Err(format!("A note called {id} is already in the brain and is the owner's or Kona's, so it is not changed. Choose another id, or write your part as a new note that links to it with [[{id}]]."));
        }
        if let Some(d) = meta.get("date") { date = d.clone(); }
    }
    // A new note (not an update) is held to two rules that a prompt alone did not keep (decision 111): look for a note to update first, and never leave the new one unlinked.
    let mut linked_from: Vec<String> = Vec::new();
    // A session on a ticket of a chain adds to the chain's one note instead of starting its own (a prompt alone left the notes of one piece of work scattered).
    if old.is_none() && section.is_none() && !ctx.ticket.is_empty() && kind_arg.as_deref() != Some("journey") && !a.get("separate").and_then(Value::as_bool).unwrap_or(false) {
        if let Some(c) = chain_of(&ctx.project, &ctx.ticket) {
            if let Some(cid) = ensure_chain_note(&ctx.project, &c) {
                return Err(format!("This ticket is in the chain \"{}\", which keeps one note: {cid}. Add what you have to say to it: save_note with id {cid}, section Decisions, Findings or Open work, append true, and start the line with {}. Only if this is truly another subject, save again with separate set to true.", c.name, ctx.ticket));
            }
        }
    }
    if old.is_none() && section.is_none() {
        let notes: Vec<brain_search::Note> = brain_search::load_notes(&ctx.project).into_iter().filter(|n| n.layer == "project" && !n.generated).collect();
        if !notes.is_empty() {
            let mut to_ids: Vec<String> = Vec::new();
            for name in brain_search::link_names(&body) {
                let want = brain_search::norm_link(&name);
                if let Some(n) = notes.iter().find(|n| n.id == want || brain_search::norm_link(&n.title) == want) { if !to_ids.contains(&n.id) { to_ids.push(n.id.clone()); } }
            }
            if to_ids.is_empty() {
                return Err(format!("A new note must link to at least one note that already exists, with [[its-id]] in its text, so it is never left alone in the brain. Look with list_notes or search_brain, then save again. A few of the notes: {}.", notes.iter().take(8).map(|n| n.id.as_str()).collect::<Vec<_>>().join(", ")));
            }
            let same = same_topic_notes(&notes, &title, &id);
            if !same.is_empty() && !a.get("new_topic").and_then(Value::as_bool).unwrap_or(false) {
                return Err(format!("Update before you write a new note. These notes are about the same thing: {}. If what you have to say fits one of them, save it under that id (send only the part that changes with section, and append to add to the end of it; a note a session saved is yours to update, whoever saved it). Only if it is truly another topic, save again with new_topic set to true.", same.join(", ")));
            }
            linked_from = to_ids;
        }
    }
    let (old_meta, old_body) = old.as_deref().map(split_note).unwrap_or_default();
    let old_get = |k: &str| old_meta.iter().find(|(a, _)| a == k).map(|(_, v)| v.clone());
    if title.is_empty() { title = old_get("title").unwrap_or_else(|| id.clone()); }
    // saving a whole note again starts from the kind given (note when none); changing one section keeps the note's own kind
    let kind = kind_arg.or_else(|| if section.is_some() { old_get("kind") } else { None }).unwrap_or_else(|| "note".into());
    let topic = brain::clean_topic(&text_of(a, "topic").unwrap_or_default());
    let topic = if topic.is_empty() { old_get("topic").map(|t| brain::clean_topic(&t)).unwrap_or_default() } else { topic };
    let mut text = format!("---\ntitle: {title}\nkind: {kind}\ndate: {date}\n");
    if !topic.is_empty() { text.push_str(&format!("topic: {topic}\n")); }
    if date != today { text.push_str(&format!("updated: {today}\n")); }
    if kind == "open" { let st = if section.is_some() { old_get("status").unwrap_or_else(|| "open".into()) } else { "open".into() }; text.push_str(&format!("status: {st}\n")); }
    text.push_str("source: agent\n");
    text.push_str(&format!("session: {}\n", ctx.session));
    if !ctx.role.is_empty() { text.push_str(&format!("role: {}\n", ctx.role)); }
    // The ticket is written by Kona, not left to the session (a rule in a prompt is followed only some of the time). A note saved again from another ticket keeps
    // the first one in `ticket` and lists all of them in `tickets`.
    let mut of_tickets: Vec<String> = Vec::new();
    if let Some(old) = &old {
        let (meta, _) = brain_search::front_matter(old);
        for v in [meta.get("ticket"), meta.get("tickets")].into_iter().flatten() {
            for t in v.split(',').map(|x| x.trim().to_string()) { if tickets::valid_id(&t) && !of_tickets.contains(&t) { of_tickets.push(t); } }
        }
    }
    if !ctx.ticket.is_empty() && !of_tickets.contains(&ctx.ticket) { of_tickets.push(ctx.ticket.clone()); }
    if let Some(first) = of_tickets.first() { text.push_str(&format!("ticket: {first}\n")); }
    if of_tickets.len() > 1 { text.push_str(&format!("tickets: {}\n", of_tickets.join(", "))); }
    for (k, v) in &old_meta { if !MANAGED.contains(&k.as_str()) && k != "edited_by" { text.push_str(&format!("{k}: {v}\n")); } }
    text.push_str("---\n");
    if let Some(sec) = &section {
        text.push_str(replace_section(&old_body, sec, body.trim(), append)?.trim_end());
    } else {
        if !body.trim_start().starts_with("# ") { text.push_str(&format!("# {title}\n\n")); }
        text.push_str(body.trim());
    }
    text.push('\n');
    // The map of a journey note is changed one step at a time with journey_change. Writing it again here cost tens of thousands of tokens for one small change (decision 131), and a
    // rule in a prompt did not stop it, so the tool refuses it. A map that is not valid JSON may still be rewritten, so a broken one can be mended.
    if !by_journey_tool {
        if let Some(was) = old.as_deref().and_then(|o| crate::mock::journey_block(o).ok()).filter(|b| serde_json::from_str::<Value>(b).is_ok()) {
            if crate::mock::journey_block(&text).ok().as_deref() != Some(was.as_str()) {
                return Err("That would change the map (the journey block) of this note. Do not write the map again with save_note: a rewrite of it costs a large part of the owner's plan. Look at the steps with journey_steps and change them with journey_change (add, replace or patch a step, or remove one). save_note still changes the words around the map: use section for a part that does not hold the map, or append to add to the end of the part that does.".into());
            }
        }
    }
    let n = brain::save(&ctx.project, &id, &text)?;
    for from in &linked_from { link_back(&ctx.project, from, &id); }
    brain::regenerate_indexes(&ctx.project); // the list of every note by topic, when the project has one
    let mut said = format!("{} note {id} in the project's brain ({}). The owner sees it in the Brain place, and any session finds it with search_brain.", if old.is_some() { "Updated" } else { "Saved" }, n.path);
    if topic.is_empty() {
        let known = topic_counts(&ctx.project);
        if !known.is_empty() {
            said.push_str(&format!(" It has no topic yet. The project's topics are: {}. Save it again under the same id with topic set to the one that fits (a new one only if none does), so it is filed with its notes.", known.iter().map(|(t, c)| format!("{t} ({c})")).collect::<Vec<_>>().join(", ")));
        }
    }
    Ok(said)
}

/// The words of a title that say what a note is about (no short words)
fn title_words(t: &str) -> Vec<String> {
    let mut w: Vec<String> = t.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|x| x.chars().count() > 2).map(|x| x.to_string()).collect();
    w.sort(); w.dedup(); w
}

/// The notes that a session saved (so it may update them) whose title says nearly the same as the new one: at least two words in common and half of the shorter title.
fn same_topic_notes(notes: &[brain_search::Note], title: &str, id: &str) -> Vec<String> {
    let mine = title_words(if title.is_empty() { id } else { title });
    if mine.len() < 2 { return vec![]; }
    notes.iter().filter(|n| brain_search::front_matter(&n.raw).0.get("source").map(String::as_str) == Some("agent")).filter(|n| {
        let theirs = title_words(&n.title);
        let shared = mine.iter().filter(|w| theirs.contains(w)).count();
        shared >= 2 && shared * 2 >= mine.len().min(theirs.len())
    }).map(|n| n.id.clone()).take(4).collect()
}

/// Put `- [[new]]` under Related in a note a session saved, so the link goes both ways. A note of the owner's is never touched.
fn link_back(project: &Path, from: &str, new: &str) {
    let path = brain::dir(project).join(format!("{from}.md"));
    let Ok(text) = std::fs::read_to_string(&path) else { return };
    let (meta, _) = brain_search::front_matter(&text);
    if meta.get("source").map(String::as_str) != Some("agent") || meta.contains_key("edited_by") { return; }
    if brain_search::link_names(&text).iter().any(|n| brain_search::norm_link(n) == new) { return; }
    let t = text.replace('\r', "");
    let mut lines: Vec<String> = t.trim_end().split('\n').map(|l| l.to_string()).collect();
    match lines.iter().position(|l| l.trim().eq_ignore_ascii_case("## related")) {
        Some(i) => lines.insert(i + 1, format!("- [[{new}]]")),
        None => { lines.push(String::new()); lines.push("## Related".into()); lines.push(format!("- [[{new}]]")); }
    }
    let _ = brain::save(project, from, &(lines.join("\n") + "\n"));
}

/// One line for each of the project's own notes, newest first, so a session can see what is already there.
fn list_notes(ctx: &Ctx, a: &Value) -> String {
    let only = text_of(a, "kind");
    let want_topic = text_of(a, "topic").map(|t| brain::clean_topic(&t).to_lowercase()).filter(|t| !t.is_empty());
    let known = topic_counts(&ctx.project);
    let mut rows: Vec<(String, String, String, String, String, &str)> = brain_search::load_notes(&ctx.project).into_iter().filter(|n| n.layer == "project" && !n.generated).filter_map(|n| {
        let (meta, _) = brain_search::front_matter(&n.raw);
        let kind = meta.get("kind").cloned().unwrap_or_else(|| "note".into());
        if only.as_ref().is_some_and(|k| *k != kind) { return None; }
        if want_topic.as_ref().is_some_and(|t| *t != n.topic.to_lowercase()) { return None; }
        let by = if brain_search::who(&n).starts_with("saved") { "session" } else { "owner's" };
        Some((meta.get("date").cloned().unwrap_or_default(), n.id, kind, n.title, n.topic, by))
    }).collect();
    rows.sort_by(|x, y| y.0.cmp(&x.0).then(x.1.cmp(&y.1)));
    if rows.is_empty() { return if want_topic.is_some() { "No note of the project has that topic. The topics are on the first line of list_notes.".into() } else { "The project's brain has no notes of its own yet.".into() }; }
    let total = rows.len();
    let mut out: Vec<String> = vec![];
    // the map of the brain: the topics and how many notes each has, so a session picks a topic first instead of reading eighty lines (decision 104)
    if !known.is_empty() && want_topic.is_none() { out.push(format!("Topics: {}. Each note says <session> (a session saved it: any session may update it with save_note) or <owner's> (never changed: link to it). Ask for one with list_notes topic=\"...\".", known.iter().map(|(t, c)| format!("{t} ({c})")).collect::<Vec<_>>().join(", "))); }
    out.extend(rows.into_iter().take(80).map(|(d, id, k, t, topic, by)| if topic.is_empty() { format!("{id} [{k}] {d} {t} <{by}>") } else { format!("{id} [{k}] {d} {t} ({topic}) <{by}>") }));
    if total > 80 { out.push(format!("... and {} older notes. Ask for one topic with list_notes topic=\"...\", or use search_brain to look for one.", total - 80)); }
    out.join("\n")
}

/// The id of the journey note to work on: the one named, or the project's only note of kind journey.
fn journey_note_id(ctx: &Ctx, a: &Value) -> Result<String, String> {
    let all: Vec<String> = brain_search::load_notes(&ctx.project).into_iter().filter(|n| n.layer == "project" && !n.generated)
        .filter(|n| brain_search::front_matter(&n.raw).0.get("kind").map(String::as_str) == Some("journey")).map(|n| n.id).collect();
    match (text_of(a, "note").map(|s| slug(&s)).filter(|s| !s.is_empty()), all.len()) {
        (Some(n), _) if all.contains(&n) => Ok(n),
        (Some(n), _) => Err(format!("There is no journey note called {n}. The project's journey notes: {}.", if all.is_empty() { "none".to_string() } else { all.join(", ") })),
        (None, 1) => Ok(all[0].clone()),
        (None, 0) => Err("This project has no journey note yet. Write one with save_note (kind journey), in the format of the starter note kona-journey.".into()),
        (None, _) => Err(format!("This project has several journey notes ({}). Say which with note.", all.join(", "))),
    }
}

/// The text of a note's file and the part of it that is the map, as (whole text, start, end), with the line ends of the file made plain.
fn journey_text(ctx: &Ctx, id: &str) -> Result<(String, usize, usize), String> {
    let text = std::fs::read_to_string(brain::dir(&ctx.project).join(format!("{id}.md"))).map_err(|_| format!("There is no note called {id}"))?.replace('\r', "");
    let (a, b) = journey_tools::block_span(&text)?;
    Ok((text, a, b))
}

/// The steps of the journey, one line each, or some steps in full. Read only. This is how a session looks at the map: read_note hides it, because it is long.
fn journey_steps(ctx: &Ctx, a: &Value) -> Result<String, String> {
    let id = journey_note_id(ctx, a)?;
    let (text, from, to) = journey_text(ctx, &id)?;
    let map = journey_tools::parse(&text[from..to])?;
    let ids: Vec<String> = match a.get("id") {
        Some(Value::String(s)) => s.split(',').map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect(),
        Some(Value::Array(v)) => v.iter().filter_map(Value::as_str).map(str::to_string).collect(),
        _ => vec![],
    };
    let s = |k: &str| text_of(a, k);
    let said = journey_tools::describe(&map, &ids, s("layer").as_deref(), s("lane").as_deref(), s("status").as_deref(), s("find").as_deref())?;
    Ok(if ids.is_empty() { format!("Journey note {id}.\n{said}") } else { said })
}

/// Add, replace, patch or remove steps of the journey, or set its lanes, users, layers or title, and save the note. Only what is named is touched, and the words around the map stay as they are.
fn journey_change(ctx: &Ctx, a: &Value) -> Result<String, String> {
    let id = journey_note_id(ctx, a)?;
    let (text, from, to) = journey_text(ctx, &id)?;
    let (meta, _) = split_note(&text);
    let mut map = journey_tools::parse(&text[from..to])?;
    let mut ch = journey_tools::Change::default();
    if let Some(v) = a.get("steps") { ch.steps = v.as_array().ok_or("steps is a list of whole steps")?.clone(); }
    ch.after = text_of(a, "after").filter(|s| !s.trim().is_empty());
    if let Some(v) = a.get("patch") {
        for (k, f) in v.as_object().ok_or("patch is an object: the step id, then the fields to set")? {
            ch.patch.push((k.clone(), f.as_object().ok_or_else(|| format!("patch: the fields of {k} are an object"))?.clone()));
        }
    }
    if let Some(v) = a.get("remove") { ch.remove = v.as_array().ok_or("remove is a list of step ids")?.iter().filter_map(Value::as_str).map(str::to_string).collect(); }
    if let Some(v) = a.get("set") { for (k, x) in v.as_object().ok_or("set is an object: title, lanes, users or layers")? { ch.set.push((k.clone(), x.clone())); } }
    if ch.steps.is_empty() && ch.patch.is_empty() && ch.remove.is_empty() && ch.set.is_empty() { return Err("Nothing to change. Give steps, patch, remove or set.".into()); }
    let said = journey_tools::apply(&mut map, &ch)?;
    let body = format!("{}{}{}", &text[..from], map.write() + "\n", &text[to..]);
    let (_, body) = split_note(&body);
    let title = meta.iter().find(|(k, _)| k == "title").map(|(_, v)| v.clone()).unwrap_or_else(|| id.clone());
    save_note_with(ctx, &json!({"id": id, "title": title, "kind": "journey", "body": body}), true)?;
    Ok(format!("Saved the change in journey note {id}. {said}"))
}

fn arg(args: &[String], name: &str) -> String {
    args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned().unwrap_or_default()
}

// the roles are a fixed list since 0.20.0 (decision 43); the owner's edits to a brief are in Kona's data folder, so the full team is read from there when the session gave it
fn read_team(base: &Path) -> Vec<crate::roles::Role> {
    if base.as_os_str().is_empty() { crate::roles::starting_roles() } else { crate::roles::Roles::load(base).all() }
}

const MODES: [(&str, &str); 4] = [
    ("plan", "Plans only and changes no file"),
    ("default", "Asks the owner before each step that changes something"),
    ("acceptEdits", "May edit files without asking and asks before other steps"),
    ("auto", "Works in auto mode"),
];

/// Who is on the team, in full: the name, the job, what the person does, how freely they work, and what they may use in this project. Read only.
fn list_team(ctx: &Ctx) -> String {
    let kits = crate::skills::load_kits(&ctx.project);
    let on = crate::connectors::on_set(&ctx.project);
    let live = crate::mcpstatus::load(&ctx.base, &ctx.project);
    let mut out = vec![format!("The team has {} people. Each does one thing at a time in a project. Hand work to someone with create_ticket (role: their name or job).", ctx.team.len())];
    for r in &ctx.team {
        let kit = kits.get(&r.id).cloned().unwrap_or_default();
        let how = MODES.iter().find(|m| m.0 == r.mode).map(|m| m.1).unwrap_or("Works in the mode the owner chose");
        let list = |v: &[String]| if v.is_empty() { "none".to_string() } else { v.join(", ") };
        let person = live.as_ref().and_then(|l| l.iter().find(|p| p.role == r.id));
        let servers: Vec<String> = kit.mcp.iter().map(|s| {
            if !on.contains(s) { return format!("{s} (ticked, but switched off in this project, so not loaded)"); }
            match person.and_then(|p| crate::mcpstatus::state_of(p, s, true, true)) { Some(st) => format!("{s} ({})", st.say()), None => s.clone() }
        }).collect();
        let job = crate::session::job_text(&r.brief);
        out.push(format!("\n{}{}\n  Group: {}. Model: {}. {}.\n  Job: {}\n  Skills here: {}\n  Tool servers here: {}",
            r.the(), if r.id == ctx.role { " (you)" } else { "" }, r.group, r.model, how,
            if job.is_empty() { "-".to_string() } else { job }, list(&kit.skills), list(&servers)));
    }
    out.join("\n")
}

/// The tool servers (MCP) Kona knows for this project, as the owner's Connections screen, Access tab, shows them. Read only: the owner switches servers on and off.
/// Whether a server really started in each person's open conversation is said too (decision 107): the open window writes what Claude Code reported when each conversation began.
fn list_connections(ctx: &Ctx) -> String {
    if ctx.base.as_os_str().is_empty() { return "Kona did not give this session its data folder, so the list cannot be read. Ask the owner to look at the Connections screen, Access tab.".into(); }
    let rows = crate::connectors::catalog_read_only(&ctx.base, ctx.config_dir.as_deref(), &ctx.project);
    if rows.is_empty() { return "Kona knows no tool servers for this project.".into(); }
    let who = |ids: &[String]| ids.iter().map(|id| ctx.team.iter().find(|r| &r.id == id).map(|r| r.the()).unwrap_or_else(|| id.clone())).collect::<Vec<_>>().join(", ");
    let on_n = rows.iter().filter(|r| r.on).count();
    let live = crate::mcpstatus::load(&ctx.base, &ctx.project);
    let mut out = vec![format!("{} tool servers known, {} used in this project. A server is loaded in a conversation only when it is used in this project and the person is ticked for it.", rows.len(), on_n)];
    for r in &rows {
        let used = if r.on && !r.here { "Used here, but this project does not have it itself: it runs from the copy in Kona's list" } else if r.on { "Used here" } else { "Not used here (off in this project: nobody gets it)" };
        let people = if r.roles.is_empty() { "Nobody is ticked for it".to_string() } else if r.on { format!("Who may use it: {}", who(&r.roles)) } else { format!("Ticked earlier and kept for later: {}", who(&r.roles)) };
        let kept = if r.kept.is_empty() { String::new() } else { format!(" Kept in Kona, version {}: every project runs the same copy.", r.kept) };
        out.push(format!("- {} ({}: {}). {}. {}. {}.{}", r.name, r.kind, if r.kept.is_empty() { &r.detail } else { "node" }, r.source, used, people, kept));
        // how it went in each person's open conversation: the person who asks is marked, as in list_team
        let seen: Vec<String> = live.iter().flatten().filter_map(|p| {
            let st = crate::mcpstatus::state_of(p, &r.name, r.on, r.roles.contains(&p.role))?;
            let name = ctx.team.iter().find(|t| t.id == p.role).map(|t| t.the()).unwrap_or_else(|| p.role.clone());
            Some(format!("{name}{}: {}", if p.session == ctx.session { " (you)" } else { "" }, st.say()))
        }).collect();
        if !seen.is_empty() { out.push(format!("  In the open conversations: {}.", seen.join("; "))); }
    }
    out.push(match &live {
        Some(l) if !l.is_empty() => "\"In the open conversations\" is what Claude Code reported when each conversation began. A server that was changed since is not in a conversation that began before.".into(),
        Some(_) => "No conversation is open in this project that the window knows of, so nothing is said about how a server started.".into(),
        None => "How each server started in the open conversations is not known just now (Kona's window has not said). The owner sees it on the Connections screen, Access tab.".into(),
    });
    out.push("A server that is only in Kona's list (\"In Kona's list\") does nothing until the owner switches it on here.".into());
    out.push("Kona has no sign-in button for a tool server, and the Servers section of the Connections screen is for SSH machines, not tool servers. A web-address tool server is added by the owner with Add a web address in the MCP tools section (Connections, Access tab); a program is added with `claude mcp add` or the project's .mcp.json. A server that needs a browser sign-in (OAuth) is signed in with /mcp inside Claude Code. Do not tell the owner to press a button that is not there; say these steps and that you cannot do them.".into());
    out.join("\n")
}

/// The chains on the Board's Flow page, with the names the owner sees there. Read only. A worker names a chain by this name when it talks about work that is handed on.
fn list_chains(ctx: &Ctx) -> String {
    tickets::name_chains(&ctx.dir);
    let all = tickets::list(&ctx.dir);
    let chains = tickets::chains(&all);
    if chains.is_empty() { return "No ticket in this project is linked to another one, so there are no chains yet. A chain is made when a ticket hands off to another (hands_off_to) or waits for another.".into(); }
    let going = chains.iter().filter(|c| !c.finished).count();
    let mut out = vec![format!("{} chains on the Flow page, {} still going. A chain is the tickets joined by arrows (hands off to, or waits for); its name is kept (every ticket of it carries it) and stays when a ticket's title changes. If a chain's name does not say what the chain is for, for example it holds two jobs, give it a better one with name_chain. Say the chain's name when you talk about it.", chains.len(), going)];
    for c in &chains {
        out.push(format!("\nChain \"{}\"{}", c.name, if c.finished { " (finished: every ticket is done)" } else { "" }));
        for id in &c.ids {
            if let Some(t) = all.iter().find(|t| &t.id == id) {
                let to: Vec<&str> = t.hands_off_to.iter().filter(|x| c.ids.contains(x)).map(String::as_str).collect();
                let handoff = if t.hands_off_to.is_empty() { "" } else if t.handoff.trim().is_empty() { " - no handoff written yet" } else { " - handoff written" };
                out.push(format!("  {}{}{}", line(ctx, t), if to.is_empty() { String::new() } else { format!(" -> hands off to {}", to.join(", ")) }, handoff));
            }
        }
    }
    out.join("\n")
}

/// How one person refers to another: "Kiki the Product".
fn the(r: &(String, String, String)) -> String {
    if r.2.is_empty() { r.1.clone() } else { format!("{} the {}", r.2, r.1) }
}

fn tools() -> Value {
    let status_any = json!({"type": "string", "enum": ["backlog", "ready", "in-progress", "review"], "description": "A column on the board. 'done' is not offered: only the owner moves a ticket to done."});
    json!([
        {"name": "list_tickets", "description": "List the tickets of this project, one line each. Optionally only one column.",
         "inputSchema": {"type": "object", "properties": {"status": {"type": "string", "enum": ["backlog", "ready", "in-progress", "review", "done"]}}}},
        {"name": "list_team", "description": "Who is on the team in this Kona: each person's name, job, what they do, how freely they work, and the skills and tool servers they may use in this project. Use it to know who does what, and before you hand work to someone.",
         "inputSchema": {"type": "object", "properties": {}}},
        {"name": "list_chains", "description": "The chains of tickets on the Board's Flow page, by the names the owner sees there: each chain's name, its tickets in the order work is handed on, who does each, its status and whether a handoff is written. Use it to say which chain a ticket belongs to, and call a chain by its name when you talk to the owner.",
         "inputSchema": {"type": "object", "properties": {}}},
        {"name": "name_chain", "description": "Give a chain of tickets a better name, when its name does not say what the whole chain is for (for example it was named after its first ticket but the chain does two jobs). Every ticket of the chain carries the name, and the chain's note takes the new title. Name the whole job in a few plain words, at most 80 letters; do not rename a chain whose name is already right.",
         "inputSchema": {"type": "object", "properties": {"ticket": {"type": "string", "description": "Any ticket of the chain, for example T-0012"}, "name": {"type": "string", "description": "The chain's new name"}}, "required": ["ticket", "name"]}},
        {"name": "list_connections", "description": "The tool servers (MCP) Kona knows for this project, as the owner's Connections screen (Access tab) shows them: each one's name, whether this project has it itself or it is only in Kona's list, whether it is kept in Kona (and which version), whether it is used in this project, which people may use it, and how it started in each person's open conversation (connected, could not start, still starting). Read only: only the owner switches servers on or off. Use it instead of `claude mcp list`, which does not show what Kona allows.",
         "inputSchema": {"type": "object", "properties": {}}},
        {"name": "get_ticket", "description": "Read one ticket in full: description, done-when text, next step, sessions and history.",
         "inputSchema": {"type": "object", "properties": {"id": {"type": "string", "description": "For example T-0012"}}, "required": ["id"]}},
        {"name": "create_ticket", "description": "Raise a new ticket in this project. It starts in Backlog unless you say Ready. Write the title and the done-when text in plain words.",
         "inputSchema": {"type": "object", "properties": {
            "title": {"type": "string"}, "description": {"type": "string", "description": "What needs doing and why."},
            "done_when": {"type": "string", "description": "How the owner can tell it is finished."},
            "role": {"type": "string", "description": "Which person should do it, by name or job (for example Jiro, or Frontend). Optional."},
            "status": {"type": "string", "enum": ["backlog", "ready"]},
            "hands_off_to": {"type": "array", "items": {"type": "string"}, "description": "Ticket numbers (T-0012) of the tickets that carry on from this one. Optional. A ticket you raise because your own ticket cannot finish without it should hand back to your own ticket number here, so the work comes back to you (a circle is fine)."}}, "required": ["title"]}},
        {"name": "update_ticket", "description": "Change a ticket: its column (not done), its next step, a note for the history, or whether it waits on the owner. Only the fields you give are changed. A ticket that hands off to another one (hands_off_to) cannot move to review until its handoff is written (handoff): a few sentences for the next person, saying what is finished, what they must know before starting, and where to look. The next person is given it when they start.",
         "inputSchema": {"type": "object", "properties": {
            "id": {"type": "string"}, "status": status_any, "next": {"type": "string", "description": "One line: what should happen next."},
            "note": {"type": "string", "description": "A short note added to the history."},
            "waiting": {"type": "boolean", "description": "true when you need the owner's answer or decision before going on."},
            "handoff": {"type": "string", "description": "What the next person needs: what is finished, what to know before starting, where to look. Needed before a ticket that hands off to another goes to review."},
            "hands_off_to": {"type": "array", "items": {"type": "string"}, "description": "The whole list of ticket numbers that carry on from this one."},
            "title": {"type": "string"}, "description": {"type": "string"}, "done_when": {"type": "string"}, "role": {"type": "string"}}, "required": ["id"]}},
        {"name": "search_brain", "description": "Look something up in this project's brain: the owner's notes about earlier sessions and decisions, Claude's memory for the project and Kona's starter notes. The answer says plainly whether it is Found, Partly in the brain or Not in the brain, and names the note and the lines. Use it before assuming how this project was done.",
         "inputSchema": {"type": "object", "properties": {"query": {"type": "string", "description": "The question or the words to look for."}}, "required": ["query"]}},
        {"name": "read_note", "description": "Read some lines of one note of the brain, by the note id and line numbers that search_brain gave.",
         "inputSchema": {"type": "object", "properties": {"id": {"type": "string"}, "from_line": {"type": "integer"}, "to_line": {"type": "integer"}}, "required": ["id"]}},
        {"name": "journey_steps", "description": "Look at the map of the project's journey note (the note of kind journey). Without id it gives one line for each step (id, name, lane and layer, status, the day it was last checked), with a count and the lanes, layers and kinds of user at the top; narrow it with layer, lane, status or find. With id it gives those steps in full. read_note does not show the map because it is long: use this, and use journey_change to change it.",
         "inputSchema": {"type": "object", "properties": {
            "id": {"type": "string", "description": "One step id, or several separated by commas: give those steps in full. Optional."},
            "layer": {"type": "string", "description": "Only the steps of this layer. Optional."},
            "lane": {"type": "string", "description": "Only the steps of this lane. Optional."},
            "status": {"type": "string", "enum": ["built", "in-progress", "not-built"], "description": "Only the steps with this status. Optional."},
            "find": {"type": "string", "description": "Only the steps whose id or name has these letters in it. Optional."},
            "note": {"type": "string", "description": "The id of the journey note, only when the project has more than one. Optional."}}}},
        {"name": "journey_change", "description": "Change the map of the project's journey note, and save it. Add or replace whole steps (steps), change some fields of a step that exists (patch), remove steps (remove), or set the title, lanes, users or layers (set). Only what you name is touched, the words around the map stay, and Kona stamps the ticket on the note. Never write the map again with save_note: that is refused, and it costs far more. The answer lists a step that now leads to a step that does not exist, a lane, layer or kind of user the map does not list, and a screen with no mockup.",
         "inputSchema": {"type": "object", "properties": {
            "steps": {"type": "array", "items": {"type": "object"}, "description": "Whole steps, in the format of the starter note kona-journey. A step whose id is new is added (at the end, or after the step named in after); one whose id exists is replaced. Each has at least an id, a name and a lane."},
            "after": {"type": "string", "description": "The id of the step the new steps go after. Optional."},
            "patch": {"type": "object", "description": "Fields to change in steps that exist, by step id: {\"sign-in\": {\"status\": \"built\", \"updated\": \"2026-12-20\", \"tickets\": [\"T-0012\"]}}. A field set to null is removed. Give the whole value of a field (a whole tickets list), not a part."},
            "remove": {"type": "array", "items": {"type": "string"}, "description": "Ids of the steps to remove. Steps that still lead to one are listed in the answer."},
            "set": {"type": "object", "description": "Whole new values for title, lanes, users or layers. Optional."},
            "note": {"type": "string", "description": "The id of the journey note, only when the project has more than one. Optional."}}}},
        {"name": "list_notes", "description": "List the notes of this project's brain that belong to the project (not Claude's memory or Kona's starter notes), newest first, one line each: id, kind, date, title and, in brackets, its topic. When the notes name topics, the first line lists the topics with how many notes each has: this is the map of the brain, so look there first and then ask for one topic. Use it to see what is already written before you add a note.",
         "inputSchema": {"type": "object", "properties": {
            "kind": {"type": "string", "enum": ["decision", "topic", "open", "note", "journey", "session"], "description": "Only notes of this kind. Optional."},
            "topic": {"type": "string", "description": "Only the notes of this topic, spelled as the first line of the list gives it. Optional."}}}},
        {"name": "save_note", "description": "Save something worth keeping into this project's brain, so the owner and every later session can find it with search_brain. Use it for decisions with their reason, facts about the project that the code does not show (how it is deployed, what a name means, a limit, a rule of the owner's), the result of a piece of research, and work still open. Do not save secrets, passwords or keys, what the code or git history already shows, or the chat itself. Search first, and update before you write: if a note on the topic exists that a session saved, save under its id instead of writing a copy; a new note is refused when a note about the same thing exists (new_topic: true says it is really another topic) and when it links to no existing note ([[its-id]] in the text). Write the body in markdown: a one or two sentence summary first, then short sections. Documents (reports, plans, designs) are notes too: write them here, never as files in docs/. A note any session saved (not the owner's) can be updated under the same id, whoever saved it: send the whole text again, or only the part that changes with `section` (and `append` to add to the end of that part). The owner's notes are never changed. If you are working on a ticket, Kona adds that ticket to the note itself: do not write it into the title or the front matter.",
         "inputSchema": {"type": "object", "properties": {
            "title": {"type": "string", "description": "What the note is about, in 3 to 10 words."},
            "body": {"type": "string", "description": "The text of the note in markdown, without front matter."},
            "kind": {"type": "string", "enum": ["decision", "topic", "open", "note", "journey"], "description": "decision: something decided, with the reason. topic: how something works or what was found. open: work still to do. journey: the map of what a person does in the product, in the format of the starter note kona-journey (the project has one at most; once it exists, change its map with journey_change, not with save_note). note: anything else. Default note."},
            "id": {"type": "string", "description": "Lower-case letters, digits and dashes. Optional: made from the title when left out."},
            "topic": {"type": "string", "description": "What the note is about, in one to four words. Use one of the topics list_notes shows on its first line when one fits, so the note lands with the others of its topic; a new topic only when none fits. Optional: a note saved again keeps its topic."},
            "separate": {"type": "boolean", "description": "Only for a new note from a ticket in a chain, which Kona held back because the chain keeps one note: true says this is really another subject."},
            "new_topic": {"type": "boolean", "description": "Only for a new note that Kona held back as the same topic as an existing note: true says it is really another topic."},
            "section": {"type": "string", "description": "To change one part of a note you saved before: its id in id and the heading of that part here (without the #). body then replaces that section only; the rest of the note stays as it is."},
            "append": {"type": "boolean", "description": "With section: add body at the end of that section instead of replacing it."}}, "required": ["body"]}}
    ])
}

fn role_id(ctx: &Ctx, given: &str) -> Result<Option<String>, String> {
    let g = given.trim();
    if g.is_empty() {
        return Ok(None);
    }
    // a role is found by its id, its job (Product), its person (Kiki), or "Kiki the Product" / "Kiki, Product"
    let g = g.to_lowercase();
    ctx.roles.iter().find(|r| [r.0.to_lowercase(), r.1.to_lowercase(), r.2.to_lowercase(), the(r).to_lowercase(), format!("{}, {}", r.2, r.1).to_lowercase()].contains(&g)).map(|r| Some(r.0.clone()))
        .ok_or_else(|| format!("There is no role called {given}. Roles: {}", ctx.roles.iter().map(the).collect::<Vec<_>>().join(", ")))
}

fn line(ctx: &Ctx, t: &Ticket) -> String {
    let role = t.role.as_ref().and_then(|r| ctx.roles.iter().find(|x| &x.0 == r)).map(the).unwrap_or_else(|| "no role".to_string());
    let blocked = if t.blocked_by.is_empty() { String::new() } else { format!(" - waits for {}", t.blocked_by.join(", ")) }; // a step of a workflow that comes after other steps
    format!("{} [{}] {} ({}){}{}", t.id, t.status, t.title, role, if t.waiting { " - waiting on the owner" } else { "" }, blocked)
}

fn full(ctx: &Ctx, t: &Ticket) -> String {
    let mut s = format!("{}\nStatus: {}\nRole: {}\nRaised by: {}\nNext: {}\nWaiting on the owner: {}\n", line(ctx, t), t.status,
        t.role.as_ref().and_then(|r| ctx.roles.iter().find(|x| &x.0 == r)).map(the).unwrap_or_else(|| "none".to_string()), t.raised_by, if t.next.is_empty() { "-" } else { &t.next }, if t.waiting { "yes" } else { "no" });
    tickets::name_chains(&ctx.dir);
    if let Some(c) = tickets::chains(&tickets::list(&ctx.dir)).iter().find(|c| c.ids.contains(&t.id)) { s.push_str(&format!("Chain: {}\n", c.name)); }
    if !t.hands_off_to.is_empty() { s.push_str(&format!("Hands off to: {}\n", t.hands_off_to.join(", "))); }
    if !t.handoff.trim().is_empty() { s.push_str(&format!("Handoff:\n{}\n", t.handoff)); }
    s.push_str(&format!("\nDescription:\n{}\n\nDone when:\n{}\n\nHistory:\n", if t.description.is_empty() { "-" } else { &t.description }, if t.acceptance.is_empty() { "-" } else { &t.acceptance }));
    for h in &t.history { s.push_str(&format!("- {h}\n")); }
    s
}

fn text_of(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(Value::as_str).map(str::to_string)
}

fn call(ctx: &Ctx, name: &str, a: &Value) -> Result<String, String> {
    match name {
        "list_tickets" => {
            let only = text_of(a, "status");
            let list: Vec<String> = tickets::list(&ctx.dir).iter().filter(|t| only.as_ref().is_none_or(|s| &t.status == s)).map(|t| line(ctx, t)).collect();
            Ok(if list.is_empty() { "No tickets.".into() } else { list.join("\n") })
        }
        "list_team" => Ok(list_team(ctx)),
        "list_connections" => Ok(list_connections(ctx)),
        "list_chains" => Ok(list_chains(ctx)),
        "name_chain" => rename_chain(&ctx.project, &text_of(a, "ticket").unwrap_or_default(), &text_of(a, "name").unwrap_or_default(), &ctx.who),
        "get_ticket" => Ok(full(ctx, &tickets::get(&ctx.dir, &text_of(a, "id").unwrap_or_default())?)),
        "create_ticket" => {
            let status = text_of(a, "status");
            if status.as_deref().is_some_and(|s| s != "backlog" && s != "ready") {
                return Err("A new ticket can only start in backlog or ready".into());
            }
            let role = role_id(ctx, &text_of(a, "role").unwrap_or_default())?;
            let t = tickets::create(&ctx.dir, NewTicket { title: text_of(a, "title").unwrap_or_default(), description: text_of(a, "description").unwrap_or_default(), acceptance: text_of(a, "done_when").unwrap_or_default(), role, status, next: String::new(), own_copy: None, hands_off_to: a.get("hands_off_to").and_then(Value::as_array).map(|l| l.iter().filter_map(Value::as_str).map(str::to_string).collect()).unwrap_or_default(), ..Default::default() }, &ctx.who)?;
            Ok(format!("Raised {}: {}", t.id, t.title))
        }
        "update_ticket" => {
            let id = text_of(a, "id").unwrap_or_default();
            let status = text_of(a, "status");
            if status.as_deref() == Some("done") {
                return Err("Only the owner can move a ticket to done. Move it to review instead.".into());
            }
            if tickets::get(&ctx.dir, &id)?.status == "done" {
                return Err("This ticket is done. Only the owner can change it now.".into());
            }
            // a worker cannot start a ticket whose earlier tickets are unfinished (decision 115); only the owner can start it anyway
            if status.as_deref() == Some("in-progress") {
                if let Some(why) = tickets::why_not_yet(&ctx.dir, &id) { return Err(format!("{why} Ask the owner if it should start anyway.")); }
            }
            // the gate (decision 111): a ticket that hands off to another cannot go to review without a handoff, so the next person is never left to find the way again
            if status.as_deref() == Some("review") {
                let now = tickets::get(&ctx.dir, &id)?;
                let hands_to = a.get("hands_off_to").and_then(Value::as_array).map(|l| l.len()).unwrap_or(now.hands_off_to.len());
                let handoff = text_of(a, "handoff").unwrap_or_else(|| now.handoff.clone());
                if hands_to > 0 && !tickets::handoff_enough(&handoff) {
                    return Err("This ticket hands off to another ticket, so it cannot go to review without a handoff. Write it with update_ticket (handoff), in a few sentences: what is finished, what the next person must know before starting, and where to look (files, notes, ticket numbers). Then move it to review.".into());
                }
            }
            let role = match text_of(a, "role") { Some(r) => Some(role_id(ctx, &r)?.unwrap_or_default()), None => None };
            let t = tickets::update(&ctx.dir, &id, Patch {
                title: text_of(a, "title"), description: text_of(a, "description"), acceptance: text_of(a, "done_when"), status, role,
                next: text_of(a, "next"), waiting: a.get("waiting").and_then(Value::as_bool), note: text_of(a, "note"), own_copy: None, blocked_by: None,
                hands_off_to: a.get("hands_off_to").and_then(Value::as_array).map(|l| l.iter().filter_map(Value::as_str).map(str::to_string).collect()), handoff: text_of(a, "handoff"), workflow: None,
            }, &ctx.who)?;
            Ok(format!("Updated. {}", line(ctx, &t)))
        }
        "search_brain" => {
            let q = text_of(a, "query").unwrap_or_default();
            if q.trim().is_empty() {
                return Err("Give the words to look for".into());
            }
            let notes = brain_search::load_notes(&ctx.project);
            let ans = brain_search::search(&notes, &q);
            // a miss goes on the owner's wanted list (unless the words look like a secret), so the gap is not forgotten
            if ans.state == "none" && !brain_search::contains_secret(&q) {
                let _ = brain::wanted_add(&ctx.project, &format!("(asked by a session) {}", q.trim()));
            }
            let mut said = brain_search::describe(&ans);
            // the notes the first one links to and the notes that link to it: a session follows a link instead of searching again
            if let Some(top) = ans.hits.first() {
                let near = brain_search::related(&notes, &top.note_id);
                if !near.is_empty() { said.push_str(&format!("\nLinked with the first note: {}.", near.join("; "))); }
            }
            Ok(said)
        }
        "list_notes" => Ok(list_notes(ctx, a)),
        "save_note" => save_note(ctx, a),
        "journey_steps" => journey_steps(ctx, a),
        "journey_change" => journey_change(ctx, a),
        "read_note" => {
            let mut notes = brain_search::load_notes(&ctx.project);
            // the map of a journey note is long and is read with journey_steps; a line of words stands where it is, so read_note of the note stays a few hundred words
            for n in notes.iter_mut().filter(|n| n.layer == "project" && Some(n.id.as_str()) == text_of(a, "id").as_deref()) {
                if let Ok((from, to)) = journey_tools::block_span(&n.raw) {
                    let steps = journey_tools::parse(&n.raw[from..to]).map(|m| m.steps.len().to_string()).unwrap_or_else(|_| "an unreadable number of".into());
                    n.raw = format!("{}[The map of the journey: {steps} steps, {} KB. Look at it with journey_steps and change it with journey_change. It is not shown here.]\n{}", &n.raw[..from], (to - from) / 1024, &n.raw[to..]);
                }
            }
            let n = |k: &str| a.get(k).and_then(Value::as_u64).map(|v| v as usize);
            brain_search::read(&notes, &text_of(a, "id").unwrap_or_default(), n("from_line"), n("to_line"))
        }
        _ => Err(format!("There is no tool called {name}")),
    }
}

fn handle(ctx: &Ctx, msg: &Value) -> Option<Value> {
    let id = msg.get("id").cloned()?; // a message with no id is a notification: no reply
    let method = msg.get("method").and_then(Value::as_str).unwrap_or("");
    let result = match method {
        "initialize" => json!({
            "protocolVersion": msg["params"]["protocolVersion"].as_str().unwrap_or("2025-06-18"),
            "capabilities": {"tools": {}},
            "serverInfo": {"name": "kona-board", "version": env!("CARGO_PKG_VERSION")}
        }),
        "ping" => json!({}),
        "tools/list" => json!({"tools": tools()}),
        "tools/call" => {
            let name = msg["params"]["name"].as_str().unwrap_or("");
            match call(ctx, name, &msg["params"]["arguments"]) {
                Ok(t) => json!({"content": [{"type": "text", "text": t}]}),
                Err(e) => json!({"content": [{"type": "text", "text": e}], "isError": true}),
            }
        }
        _ => return Some(json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32601, "message": format!("Method not found: {method}")}})),
    };
    Some(json!({"jsonrpc": "2.0", "id": id, "result": result}))
}

/// Run as the board's tool server until the session closes its end of the pipe.
pub fn run(args: &[String]) {
    let folder = arg(args, "--folder");
    let session = arg(args, "--session");
    let role = arg(args, "--role");
    let ticket = Some(arg(args, "--ticket")).filter(|t| tickets::valid_id(t)).unwrap_or_default();
    let base = PathBuf::from(arg(args, "--base"));
    let config_dir = Some(arg(args, "--account-dir")).filter(|d| !d.is_empty());
    let team = read_team(&base);
    let roles: Vec<(String, String, String)> = team.iter().map(|r| (r.id.clone(), r.name.clone(), r.person.clone())).collect();
    let role_name = roles.iter().find(|r| r.0 == role).map(the);
    let who = format!("session {}{}", &session[..session.len().min(8)], role_name.map(|n| format!(" (role: {n})")).unwrap_or_default());
    let ctx = Ctx { dir: tickets::dir(Path::new(&folder)), project: PathBuf::from(&folder), who, session: session.clone(), role: role.clone(), ticket, roles, team, base, config_dir };
    let stdin = std::io::stdin();
    let mut out = std::io::stdout();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let Ok(msg) = serde_json::from_str::<Value>(&line) else { continue };
        if let Some(reply) = handle(&ctx, &msg) {
            let _ = writeln!(out, "{reply}");
            let _ = out.flush();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A session's context in a throwaway project folder. The folder is removed when the test ends, also when it fails (before, eight of them were left in the temp folder at every run).
    struct Temp(Ctx);
    impl std::ops::Deref for Temp { type Target = Ctx; fn deref(&self) -> &Ctx { &self.0 } }
    impl std::ops::DerefMut for Temp { fn deref_mut(&mut self) -> &mut Ctx { &mut self.0 } }
    impl Drop for Temp { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0.project); } }

    fn ctx(name: &str) -> Temp {
        let d = std::env::temp_dir().join(format!("kona-mcp-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        Temp(Ctx { dir: tickets::dir(&d), project: d, who: "session test".into(), session: "abc12345-0000".into(), role: "backend".into(), ticket: String::new(), roles: vec![], team: crate::roles::starting_roles(), base: PathBuf::new(), config_dir: None })
    }

    #[test]
    fn a_meeting_note_is_written_as_a_session_note_and_never_over_another() {
        let c = ctx("meetingnote");
        let a = save_meeting_note(&c.project, "Use the queue", "decision", "Imports", "We use the queue because of the limit.", "meeting-1", "secretary").unwrap();
        let b = save_meeting_note(&c.project, "Use the queue", "weird", "", "A second note with the same title.", "meeting-2", "secretary").unwrap();
        assert_eq!((a.as_str(), b.as_str()), ("use-the-queue", "use-the-queue-2"));
        let text = std::fs::read_to_string(brain::dir(&c.project).join("use-the-queue.md")).unwrap();
        assert!(text.contains("kind: decision") && text.contains("topic: Imports") && text.contains("source: agent") && text.contains("session: meeting-1") && text.contains("role: secretary"), "{text}");
        assert!(std::fs::read_to_string(brain::dir(&c.project).join("use-the-queue-2.md")).unwrap().contains("kind: note"));
        assert!(save_meeting_note(&c.project, "Key", "note", "", "the token is sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789", "m", "secretary").is_err());
        assert!(save_meeting_note(&c.project, "  ", "note", "", "x", "m", "").is_err());
    }

    #[test]
    fn a_worker_can_read_who_is_on_the_team_and_what_each_person_may_use() {
        let c = ctx("team");
        let said = list_team(&c);
        for r in crate::roles::starting_roles() { assert!(said.contains(&r.the()), "{} is missing: {said}", r.the()); }
        assert!(said.contains("Jiro the Frontend") && said.contains("Build and fix what people see and click"), "{said}");
        assert!(said.contains("Kit the Backend (you)"), "the person asking is marked: {said}");
        assert!(!said.contains("You are working as the"), "the opening sentence is said by the name and the job: {said}");
        // what the owner ticked for a person in this project shows, and a server that is off here says so
        crate::skills::save_kit(&c.project, "backend", crate::skills::RoleKit { skills: vec!["make-a-mockup".into()], mcp: vec!["playwright".into()], ..Default::default() }).unwrap();
        std::fs::write(c.project.join(".kona").join("mcp-on.json"), r#"{"on": []}"#).unwrap();
        let said = list_team(&c);
        assert!(said.contains("Skills here: make-a-mockup") && said.contains("playwright (ticked, but switched off in this project"), "{said}");
    }

    #[test]
    fn a_worker_can_read_the_chains_by_the_names_the_flow_page_shows() {
        let c = ctx("chains");
        assert!(list_chains(&c).contains("no chains yet"));
        let a = tickets::create(&c.dir, NewTicket { title: "Write the wording".into(), workflow: "Launch pages".into(), ..Default::default() }, "test").unwrap();
        let b = tickets::create(&c.dir, NewTicket { title: "Build the pages".into(), ..Default::default() }, "test").unwrap();
        let _loose = tickets::create(&c.dir, NewTicket { title: "Alone".into(), ..Default::default() }, "test").unwrap();
        call(&c, "update_ticket", &json!({"id": a.id, "hands_off_to": [b.id]})).unwrap();
        let said = list_chains(&c);
        assert!(said.contains("Chain \"Launch pages\"") && said.contains(&format!("hands off to {}", b.id)) && said.contains("no handoff written yet"), "{said}");
        assert!(!said.contains("Alone"), "a ticket with no arrow is in no chain: {said}");
        assert!(full(&c, &tickets::get(&c.dir, &b.id).unwrap()).contains("Chain: Launch pages"));
    }

    #[test]
    fn a_ticket_does_not_start_while_the_tickets_before_it_are_unfinished() {
        let c = ctx("waits");
        let a = tickets::create(&c.dir, NewTicket { title: "First".into(), status: Some("ready".into()), ..Default::default() }, "test").unwrap();
        let b = tickets::create(&c.dir, NewTicket { title: "Second".into(), status: Some("ready".into()), ..Default::default() }, "test").unwrap();
        call(&c, "update_ticket", &json!({"id": a.id, "hands_off_to": [b.id]})).unwrap();
        // the first is still ready: the second waits, for a worker and for a session the owner starts
        let refused = call(&c, "update_ticket", &json!({"id": b.id, "status": "in-progress"})).unwrap_err();
        assert!(refused.contains(&format!("waits for {} (ready)", a.id)) && refused.contains("Review or Done"), "{refused}");
        assert!(tickets::why_not_yet(&c.dir, &b.id).is_some());
        // the first one has no one before it, so it starts; in progress is still not enough for the second
        call(&c, "update_ticket", &json!({"id": a.id, "status": "in-progress"})).unwrap();
        assert!(tickets::why_not_yet(&c.dir, &b.id).unwrap().contains("(in-progress)"));
        // review needs the handoff, and then the second may start
        call(&c, "update_ticket", &json!({"id": a.id, "status": "review", "handoff": "The first part is finished and saved in the notes; read it before you start the second."})).unwrap();
        assert!(tickets::why_not_yet(&c.dir, &b.id).is_none());
        call(&c, "update_ticket", &json!({"id": b.id, "status": "in-progress"})).unwrap();
        // a ticket already started is not held again, even if the one before it is sent back
        call(&c, "update_ticket", &json!({"id": a.id, "status": "in-progress"})).unwrap();
        assert!(tickets::why_not_yet(&c.dir, &b.id).is_none());
        // a step of a workflow waits until what it waits for is done, not only in review
        let w = tickets::create(&c.dir, NewTicket { title: "Step".into(), status: Some("ready".into()), blocked_by: vec![a.id.clone()], ..Default::default() }, "test").unwrap();
        assert!(tickets::why_not_yet(&c.dir, &w.id).is_some());
    }

    #[test]
    fn the_connections_a_worker_reads_say_off_when_the_server_is_off_here_and_name_the_other_project() {
        let c = ctx("conn");
        let base = c.project.join("base");
        std::fs::create_dir_all(&base).unwrap();
        // a server another project found, kept in Kona's list; this project has no file of it
        std::fs::write(base.join("mcp-servers.json"), r#"{"servers": {"shadcn": {"def": {"command": "npx", "args": ["shadcn@latest", "mcp"]}, "origin": "Other Project"}}}"#).unwrap();
        std::fs::create_dir_all(c.project.join(".kona")).unwrap();
        std::fs::write(c.project.join(".kona").join("mcp-on.json"), r#"{"on": ["shadcn"]}"#).unwrap();
        std::fs::write(c.project.join(".kona").join("role-kits.json"), r#"{"frontend": {"mcp": ["shadcn", "playwright"]}}"#).unwrap();
        let mut c = c;
        c.base = base;
        let said = list_connections(&c);
        assert!(said.contains("shadcn") && said.contains("In Kona's list") && said.contains("Used here, but this project does not have it itself") && said.contains("Jiro the Frontend"), "{said}");
        // switched off here: reported as off, the person is only kept for later
        std::fs::write(c.project.join(".kona").join("mcp-on.json"), r#"{"on": []}"#).unwrap();
        let said = list_connections(&c);
        assert!(said.contains("Not used here") && said.contains("Ticked earlier and kept for later: Jiro the Frontend"), "{said}");
        // reading never changes Kona's list
        assert!(std::fs::read_to_string(c.base.join("mcp-servers.json")).unwrap().contains("Other Project"));
    }
    #[test]
    fn a_worker_reads_how_each_server_started_in_each_persons_open_conversation() {
        use crate::mcpstatus::{self, Loaded, Person};
        let c = ctx("live");
        let base = c.project.join("base");
        std::fs::create_dir_all(&base).unwrap();
        std::fs::write(base.join("mcp-servers.json"), r#"{"servers": {"shadcn": {"def": {"command": "npx", "args": ["shadcn@latest", "mcp"]}, "origin": "Other Project"}, "playwright": {"def": {"command": "npx", "args": ["@playwright/mcp"]}, "origin": "Other Project"}}}"#).unwrap();
        std::fs::create_dir_all(c.project.join(".kona")).unwrap();
        std::fs::write(c.project.join(".kona").join("mcp-on.json"), r#"{"on": ["shadcn", "playwright"]}"#).unwrap();
        std::fs::write(c.project.join(".kona").join("role-kits.json"), r#"{"frontend": {"mcp": ["shadcn", "playwright"]}, "backend": {"mcp": ["playwright"]}}"#).unwrap();
        let mut c = c;
        c.base = base.clone();
        // the window has said nothing yet
        let said = list_connections(&c);
        assert!(!said.contains("In the open conversations:") && said.contains("not known just now"), "{said}");
        let on = |n: &str, s: &str| Loaded { name: n.into(), status: s.into() };
        mcpstatus::save(&base, &c.project, vec![
            Person { role: "frontend".into(), session: "s-front".into(), servers: Some(vec![on("shadcn", "connected"), on("playwright", "failed")]) },
            Person { role: "backend".into(), session: "abc12345-0000".into(), servers: None },
        ]).unwrap();
        let said = list_connections(&c);
        assert!(said.contains("Jiro the Frontend: connected") && said.contains("Jiro the Frontend: could not start it"), "{said}");
        assert!(said.contains("Kit the Backend (you): not known yet"), "the one asking is marked, and a conversation with no message yet is not guessed: {said}");
        assert!(!said.contains("not known just now"), "{said}");
        // the team list says it per person, next to what each may use
        let team = list_team(&c);
        assert!(team.contains("shadcn (connected)") && team.contains("playwright (could not start it") && team.contains("playwright (not known yet"), "{team}");
        // every conversation ended: the list says nobody is open, and no server is described
        mcpstatus::save(&base, &c.project, vec![]).unwrap();
        let said = list_connections(&c);
        assert!(said.contains("No conversation is open") && !said.contains("In the open conversations:"), "{said}");
    }

    fn note(c: &Ctx, id: &str) -> String {
        std::fs::read_to_string(brain::dir(&c.project).join(format!("{id}.md"))).unwrap_or_default()
    }

    #[test]
    fn a_session_saves_a_note_with_its_source_and_can_save_it_again() {
        let c = ctx("save");
        let said = save_note(&c, &json!({"title": "How deploys work", "kind": "topic", "body": "Deploys run from main.\n\n## Steps\n- push\n- run the script"})).unwrap();
        assert!(said.starts_with("Saved note how-deploys-work"));
        let text = note(&c, "how-deploys-work");
        assert!(text.starts_with("---\ntitle: How deploys work\nkind: topic\ndate: "));
        assert!(text.contains("\nsource: agent\nsession: abc12345-0000\nrole: backend\n---\n# How deploys work\n\nDeploys run from main."));
        let again = save_note(&c, &json!({"title": "How deploys work", "id": "how-deploys-work", "body": "# How deploys work\n\nChanged."})).unwrap();
        assert!(again.starts_with("Updated note how-deploys-work"));
        let text = note(&c, "how-deploys-work");
        assert!(text.contains("Changed.") && !text.contains("# How deploys work\n\n# How deploys work"), "the title heading is not written twice");
        assert!(list_notes(&c, &json!({})).contains("how-deploys-work [note]"));
        assert!(list_notes(&c, &json!({"kind": "decision"})).starts_with("The project's brain has no notes"));
    }

    #[test]
    fn a_journey_note_can_be_saved_listed_and_changed_by_a_session() {
        let mut c = ctx("journey");
        c.ticket = "T-0007".into();
        let body = "The path a person takes.\n\n```journey\n{\"steps\": [{\"id\": \"a\", \"name\": \"A\", \"lane\": \"app\"}]}\n```";
        save_note(&c, &json!({"title": "The journey of the product", "kind": "journey", "body": body})).unwrap();
        let text = note(&c, "the-journey-of-the-product");
        assert!(text.contains("\nkind: journey\n") && text.contains("\nticket: T-0007\n"), "{text}");
        assert!(list_notes(&c, &json!({"kind": "journey"})).contains("the-journey-of-the-product [journey]"));
        assert!(list_notes(&c, &json!({"kind": "decision"})).starts_with("The project's brain has no notes"));
        // the block is found in what was saved, the way the screen and the Mockups server find it
        assert!(crate::mock::journey_block(&text).unwrap().contains("\"id\": \"a\""));
        // saved again from another ticket with journey_change: the kind stays and both tickets are listed
        c.ticket = "T-0008".into();
        let said = journey_change(&c, &json!({"patch": {"a": {"name": "B"}}})).unwrap();
        assert!(said.contains("changed a"), "{said}");
        let later = note(&c, "the-journey-of-the-product");
        assert!(later.contains("\nkind: journey\n") && later.contains("\ntickets: T-0007, T-0008\n") && later.contains("\"name\": \"B\"") && later.contains("The path a person takes."), "{later}");
        assert!(save_note(&c, &json!({"title": "x", "kind": "plan", "body": "y"})).unwrap_err().contains("journey"), "an unknown kind names the allowed ones");
    }

    fn big_journey(c: &Ctx) {
        let steps: Vec<String> = (0..120).map(|i| format!("{{ \"id\": \"s{i}\", \"name\": \"Step number {i} of the map\", \"lane\": \"app\", \"layer\": \"main\", \"next\": [{{ \"to\": \"s{}\" }}], \"status\": \"built\", \"updated\": \"2026-12-01\", \"tickets\": [\"T-0001\"], \"notes\": [\"a note about the step\"] }}", (i + 1) % 120)).collect();
        let body = format!("The map.\n\n## Steps\n\n```journey\n{{\n  \"title\": \"Big\",\n  \"lanes\": [ {{ \"id\": \"app\", \"name\": \"App\" }} ],\n  \"layers\": [ {{ \"id\": \"main\", \"name\": \"Main\" }} ],\n  \"steps\": [\n    {}\n  ]\n}}\n```\n\n## Open points\n\n- none yet", steps.join(",\n    "));
        assert!(body.len() > 20_000);
        save_note(c, &json!({"title": "Big journey", "id": "big-journey", "kind": "journey", "body": body})).unwrap();
    }

    #[test]
    fn a_session_changes_one_step_of_a_big_map_without_reading_or_writing_the_rest() {
        let mut c = ctx("journeychange");
        c.ticket = "T-0009".into();
        big_journey(&c);
        let before = note(&c, "big-journey");
        // looking at the map: a line for each step, then one step in full
        let list = journey_steps(&c, &json!({})).unwrap();
        assert!(list.contains("120 steps (120 built") && list.contains("s7 | Step number 7 of the map | app/main | built | 2026-12-01"), "{list}");
        assert!(list.len() < 9_000, "the list of 120 steps is {} letters", list.len());
        assert!(journey_steps(&c, &json!({"find": "number 11"})).unwrap().contains("s110 |"));
        assert!(journey_steps(&c, &json!({"id": "s3"})).unwrap().starts_with("{ \"id\": \"s3\""));
        // read_note leaves the map out
        let read = call(&c, "read_note", &json!({"id": "big-journey"})).unwrap();
        assert!(read.contains("The map of the journey: 120 steps") && !read.contains("Step number 5 of the map") && read.contains("## Open points"), "{read}");
        // a change: only that step differs, and what was around the map is kept
        let said = call(&c, "journey_change", &json!({"patch": {"s5": {"status": "in-progress", "updated": "2026-12-20"}}, "steps": [{"id": "new-one", "name": "Brand new", "lane": "app", "layer": "main", "next": [{"to": "nowhere"}]}], "after": "s5"})).unwrap();
        assert!(said.contains("changed s5, added new-one") && said.contains("new-one leads to nowhere"), "{said}");
        let after = note(&c, "big-journey");
        assert!(after.contains("\"id\": \"new-one\"") && after.contains("\"status\": \"in-progress\"") && after.contains("\nticket: T-0009\n"), "{after}");
        assert!(after.contains("The map.\n\n## Steps\n\n```journey\n") && after.contains("## Open points\n\n- none yet"));
        let (b, a) = (journey_steps(&c, &json!({"id": "s6"})).unwrap(), before.contains("\"id\": \"s6\""));
        assert!(a && b.contains("Step number 6"));
        let m = journey_tools::parse(&crate::mock::journey_block(&after).unwrap()).unwrap();
        assert_eq!(m.steps.len(), 121);
        assert_eq!(m.ids()[6], "new-one");
        // the untouched steps are the same text as before
        assert!(before.contains(&m.steps[0].1) && before.contains(&m.steps[100].1));
        // the map is not rewritten through save_note, but its words are
        let rewrite = save_note(&c, &json!({"id": "big-journey", "section": "Steps", "body": "```journey\n{\"steps\": []}\n```"})).unwrap_err();
        assert!(rewrite.contains("journey_change"), "{rewrite}");
        save_note(&c, &json!({"id": "big-journey", "section": "Open points", "body": "- a new point"})).unwrap();
        save_note(&c, &json!({"id": "big-journey", "section": "Steps", "append": true, "body": "A line under the map."})).unwrap();
        assert!(note(&c, "big-journey").contains("- a new point") && note(&c, "big-journey").contains("A line under the map."));
        // a mistake in a step stops the change and nothing is written
        let stuck = note(&c, "big-journey");
        assert!(journey_change(&c, &json!({"steps": [{"id": "x", "name": "no lane"}]})).is_err());
        assert_eq!(note(&c, "big-journey"), stuck);
        assert!(journey_change(&c, &json!({})).unwrap_err().contains("Nothing to change"));
    }

    #[test]
    fn a_broken_map_can_still_be_rewritten_and_a_project_with_no_journey_note_is_told_so() {
        let c = ctx("journeybroken");
        assert!(journey_steps(&c, &json!({})).unwrap_err().contains("no journey note yet"));
        save_note(&c, &json!({"title": "Journey", "id": "journey", "kind": "journey", "body": "Words.\n\n```journey\n{\"steps\": [\n```"})).unwrap();
        assert!(journey_steps(&c, &json!({})).is_err());
        save_note(&c, &json!({"title": "Journey", "id": "journey", "kind": "journey", "body": "Words.\n\n```journey\n{\"steps\": [{\"id\": \"a\", \"name\": \"A\", \"lane\": \"app\"}]}\n```"})).unwrap();
        assert!(journey_steps(&c, &json!({})).unwrap().contains("1 steps"));
    }

    #[test]
    fn a_note_saved_in_a_ticket_session_carries_the_ticket_and_one_saved_without_does_not() {
        let mut c = ctx("ticket");
        c.ticket = "T-0005".into();
        save_note(&c, &json!({"title": "Credit table approved", "kind": "decision", "body": "Approved."})).unwrap();
        let text = note(&c, "credit-table-approved");
        assert!(text.contains("\nrole: backend\nticket: T-0005\n---\n"), "{text}");
        assert!(!text.contains("tickets:"));
        // saved again in the same ticket: nothing is added
        save_note(&c, &json!({"title": "Credit table approved", "id": "credit-table-approved", "body": "Approved, again."})).unwrap();
        assert!(!note(&c, "credit-table-approved").contains("tickets:"));
        // saved again from another ticket: the first stays in `ticket`, both are listed
        c.ticket = "T-0009".into();
        save_note(&c, &json!({"title": "Credit table approved", "id": "credit-table-approved", "body": "Approved, later."})).unwrap();
        let later = note(&c, "credit-table-approved");
        assert!(later.contains("\nticket: T-0005\ntickets: T-0005, T-0009\n---\n"), "{later}");
        // a session with no ticket stamps nothing
        let mut none = ctx("noticket");
        none.ticket = String::new();
        save_note(&none, &json!({"title": "A free note", "body": "Text."})).unwrap();
        assert!(!note(&none, "a-free-note").contains("ticket"));
        // a ticket that is not a ticket id is never written
        assert!(!tickets::valid_id("../x") && tickets::valid_id("T-0005"));
    }

    #[test]
    fn one_section_of_a_note_can_be_replaced_or_added_to_and_the_rest_stays() {
        let mut c = ctx("section");
        c.ticket = "T-0005".into();
        save_note(&c, &json!({"title": "Deploys", "kind": "topic", "body": "Deploys run from main.\n\n## Steps\n- push\n- run the script\n\n## Open\n- who owns the script?\n\n## Notes\n```\n## not a heading\n```\n"})).unwrap();
        // a key Kona does not manage (a document's origin) survives every save
        let path = brain::dir(&c.project).join("deploys.md");
        let t = std::fs::read_to_string(&path).unwrap().replace("\n---\n#", "\nmerged_from: docs/deploys.md\n---\n#");
        std::fs::write(&path, t).unwrap();
        let said = save_note(&c, &json!({"id": "deploys", "section": "Steps", "body": "- push\n- run the script\n- check the page"})).unwrap();
        assert!(said.starts_with("Updated note deploys"));
        let text = note(&c, "deploys");
        assert!(text.contains("## Steps\n\n- push\n- run the script\n- check the page\n\n## Open\n- who owns the script?"), "{text}");
        assert!(text.contains("Deploys run from main.") && text.contains("kind: topic") && text.contains("merged_from: docs/deploys.md") && text.contains("ticket: T-0005"), "{text}");
        assert!(text.contains("updated: ") || text.contains("date: "), "{text}");
        // append adds to the end of the section
        save_note(&c, &json!({"id": "deploys", "section": "open", "append": true, "body": "- is the script tested?"})).unwrap();
        assert!(note(&c, "deploys").contains("## Open\n- who owns the script?\n- is the script tested?\n\n"), "{}", note(&c, "deploys"));
        // the rest was not touched
        assert!(note(&c, "deploys").contains("## Steps\n\n- push\n- run the script\n- check the page\n"));
        // errors say what is wrong
        let no_head = save_note(&c, &json!({"id": "deploys", "section": "Nothing here", "body": "x"})).unwrap_err();
        assert!(no_head.contains("no heading called") && no_head.contains("Steps") && no_head.contains("Open"), "{no_head}");
        assert!(save_note(&c, &json!({"section": "Steps", "body": "x"})).unwrap_err().contains("say which note"));
        assert!(save_note(&c, &json!({"id": "missing-note", "section": "Steps", "body": "x"})).unwrap_err().contains("There is no note called"));
        assert!(save_note(&c, &json!({"id": "deploys", "section": "not a heading", "body": "x"})).unwrap_err().contains("no heading called"), "a heading inside a code block is not a heading");
        // a whole note saved again keeps the keys Kona does not manage
        save_note(&c, &json!({"title": "Deploys", "id": "deploys", "body": "# Deploys\n\nRewritten."})).unwrap();
        assert!(note(&c, "deploys").contains("merged_from: docs/deploys.md"));
        // the owner's note is not changed by a section either
        let owner = brain::dir(&c.project).join("mine.md");
        std::fs::write(&owner, "---\ntitle: Mine\nsource: owner\n---\n# Mine\n\n## A\ntext\n").unwrap();
        assert!(save_note(&c, &json!({"id": "mine", "section": "A", "body": "x"})).unwrap_err().contains("owner's or Kona's"));
    }

    #[test]
    fn an_open_item_is_marked_open() {
        let c = ctx("open");
        save_note(&c, &json!({"title": "Check the backup", "kind": "open", "body": "Nobody has restored one yet."})).unwrap();
        assert!(note(&c, "check-the-backup").contains("\nstatus: open\n"));
    }

    #[test]
    fn the_owners_notes_and_edited_notes_are_never_changed() {
        let c = ctx("owner");
        let d = brain::dir(&c.project);
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("mine.md"), "---\ntitle: Mine\n---\n# Mine\n").unwrap();
        std::fs::write(d.join("edited.md"), "---\ntitle: Edited\nsource: agent\nedited_by: owner\n---\n# Edited\n").unwrap();
        for id in ["mine", "edited"] {
            let e = save_note(&c, &json!({"title": "X", "id": id, "body": "text"})).unwrap_err();
            assert!(e.contains("already in the brain"), "{e}");
        }
        assert_eq!(note(&c, "mine"), "---\ntitle: Mine\n---\n# Mine\n");
    }

    #[test]
    fn what_cannot_be_saved_says_why() {
        let c = ctx("refuse");
        let no = |v: Value| save_note(&c, &v).unwrap_err();
        assert!(no(json!({"title": "", "body": "x"})).contains("title"));
        assert!(no(json!({"title": "A", "body": "  "})).contains("no text"));
        assert!(no(json!({"title": "A", "body": "---\ntitle: A\n---\nx"})).contains("front matter"));
        assert!(no(json!({"title": "A", "body": "the password: hunter22hunter"})).contains("secret"));
        assert!(no(json!({"title": "A", "body": "x", "kind": "gossip"})).contains("kind is one of"));
        assert!(no(json!({"title": "A", "body": "x", "id": "memory-x"})).contains("memory-"));
        assert!(no(json!({"title": "!!!", "body": "x"})).contains("letters or digits"));
        assert!(no(json!({"title": "A", "body": "x".repeat(61 * 1024)})).contains("60 KB"));
        assert_eq!(slug("  Why: the API's limit (v2)!  "), "why-the-api-s-limit-v2");
    }

    #[test]
    fn a_session_files_a_note_under_a_topic_and_is_told_which_topics_exist() {
        let c = ctx("topics");
        let first = save_note(&c, &json!({"title": "Landing page brief", "kind": "decision", "body": "Approved.", "topic": "  Landing   page "})).unwrap();
        assert!(!first.contains("no topic yet"), "a note with a topic is not told to pick one");
        assert!(note(&c, "landing-page-brief").contains("
topic: Landing page
"), "the topic is written clean, once");
        save_note(&c, &json!({"title": "Logo colours", "body": "Two colours, for [[landing-page-brief]].", "topic": "Brand"})).unwrap();
        let said = save_note(&c, &json!({"title": "Hosting", "body": "A small server for [[landing-page-brief]]."})).unwrap();
        assert!(said.contains("no topic yet") && said.contains("Landing page (1)") && said.contains("Brand (1)"), "{said}");
        // saved again, a note keeps its topic, also when one section changes
        save_note(&c, &json!({"title": "Landing page brief", "id": "landing-page-brief", "kind": "decision", "body": "Approved, again."})).unwrap();
        assert!(note(&c, "landing-page-brief").contains("topic: Landing page"));
        save_note(&c, &json!({"id": "logo-colours", "section": "Logo colours", "body": "Three colours now, " , "append": true})).ok();
        assert_eq!(note(&c, "logo-colours").matches("topic:").count(), 1);
        let all = list_notes(&c, &json!({}));
        assert!(all.starts_with("Topics: Brand (1), Landing page (1)"), "{all}");
        assert!(all.contains("landing-page-brief [decision]") && all.contains("(Landing page)"));
        let one = list_notes(&c, &json!({"topic": "brand"}));
        assert!(one.contains("logo-colours") && !one.contains("hosting") && !one.contains("Topics:"), "{one}");
        assert!(list_notes(&c, &json!({"topic": "nothing"})).contains("No note of the project has that topic"));
    }

    #[test]
    fn the_list_of_notes_by_topic_is_rewritten_when_a_note_is_saved_and_is_never_searched() {
        let c = ctx("topic-list");
        let dir = brain::dir(&c.project);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("every-note.md"), "---
title: Every note by topic
kind: note
generated: topics
---
# Every note by topic

## Old heading

- [[landing-page-brief]]: the one-line summary that was written by hand
").unwrap();
        save_note(&c, &json!({"title": "Landing page brief", "body": "Approved the refund policy.", "topic": "Landing page"})).unwrap();
        save_note(&c, &json!({"title": "Hosting", "body": "A small server for [[landing-page-brief]]."})).unwrap();
        let list = note(&c, "every-note");
        assert!(list.contains("## Landing page

- [[landing-page-brief]]: the one-line summary that was written by hand"), "{list}");
        assert!(list.contains("## No topic yet

- [[hosting]]: Hosting"), "{list}");
        assert!(!list.contains("Old heading") && list.contains("generated: topics") && list.contains("topic: Index"));
        let asked = brain_search::search(&brain_search::load_notes(&c.project), "refund policy");
        assert!(asked.hits.iter().all(|h| h.note_id != "every-note"), "the list does not answer");
        // nothing changed, so nothing is written again
        let before = std::fs::metadata(dir.join("every-note.md")).unwrap().modified().unwrap();
        assert!(brain::regenerate_indexes(&c.project).is_empty());
        assert_eq!(std::fs::metadata(dir.join("every-note.md")).unwrap().modified().unwrap(), before);
    }

    #[test]
    fn search_brain_names_the_topic_and_the_notes_linked_with_the_first_note() {
        let c = ctx("related");
        save_note(&c, &json!({"title": "Refund policy", "body": "Refunds take thirty days after the order, see [[credit-table]].", "topic": "Money"})).unwrap();
        save_note(&c, &json!({"title": "Credit table", "body": "One credit per page of a CV, see [[refund-policy]].", "topic": "Money"})).unwrap();
        save_note(&c, &json!({"title": "Launch plan", "body": "The launch waits on the refund policy being approved.

See [[refund-policy]].", "topic": "Plan"})).unwrap();
        let notes = brain_search::load_notes(&c.project);
        let ans = brain_search::search(&notes, "how many days do refunds take after the order");
        let said = brain_search::describe(&ans);
        assert!(said.contains("note id refund-policy, topic Money"), "{said}");
        let near = brain_search::related(&notes, "refund-policy");
        assert_eq!(near.len(), 2, "{near:?}");
        assert!(near[0].starts_with("credit-table (Credit table; Money)"), "the notes it links to come first: {near:?}");
        assert!(near[1].starts_with("launch-plan"), "{near:?}");
    }

    #[test]
    fn a_new_note_must_link_and_must_not_repeat_a_note_a_session_could_update() {
        let mut c = ctx("rules");
        save_note(&c, &json!({"title": "How deploys work", "kind": "topic", "body": "Deploys run from main."})).unwrap(); // the first note of an empty brain needs no link
        let alone = save_note(&c, &json!({"title": "Hosting costs", "body": "A small server."})).unwrap_err();
        assert!(alone.contains("must link to at least one note"), "{alone}");
        let again = save_note(&c, &json!({"title": "How deploys run", "body": "Deploys run from main, see [[how-deploys-work]]."})).unwrap_err();
        assert!(again.contains("Update before you write a new note") && again.contains("how-deploys-work"), "{again}");
        save_note(&c, &json!({"title": "How deploys run", "new_topic": true, "body": "Another thing, see [[how-deploys-work]]."})).unwrap();
        assert!(note(&c, "how-deploys-work").contains("## Related") && note(&c, "how-deploys-work").contains("- [[how-deploys-run]]"), "the older note links to the new one");
        save_note(&c, &json!({"title": "Hosting costs", "body": "A small server, see [[how-deploys-run]]."})).unwrap();
        assert!(note(&c, "how-deploys-run").contains("[[hosting-costs]]"));
        // a note saved by another session, never edited by the owner, is updated and not refused
        c.session = "zzzz9999-0000".into();
        assert!(save_note(&c, &json!({"id": "hosting-costs", "title": "Hosting costs", "body": "Changed by another session."})).unwrap().starts_with("Updated"));
    }

    #[test]
    fn a_chain_keeps_one_note_and_a_ticket_of_the_chain_adds_to_it_instead_of_writing_its_own() {
        let mut c = ctx("chainnote");
        let b = tickets::create(&c.dir, NewTicket { title: "Build the pages".into(), ..Default::default() }, "test").unwrap();
        let a = tickets::create(&c.dir, NewTicket { title: "Write the wording".into(), workflow: "Launch pages".into(), hands_off_to: vec![b.id.clone()], ..Default::default() }, "test").unwrap();
        c.ticket = b.id.clone();
        let told = chain_note_prompt(&c.project, &b.id).unwrap();
        assert!(told.contains("chain-launch-pages") && told.contains("Launch pages"), "{told}");
        assert!(note(&c, "chain-launch-pages").contains("## Findings"), "Kona made the note with its sections");
        // a ticket outside every chain is told nothing and is not held back
        let loose = tickets::create(&c.dir, NewTicket { title: "Alone".into(), ..Default::default() }, "test").unwrap();
        assert!(chain_note_prompt(&c.project, &loose.id).is_none());
        // a new note from a ticket of the chain is refused and points to the chain's note
        let refused = save_note(&c, &json!({"title": "What the pages need", "body": "Some findings, see [[chain-launch-pages]]."})).unwrap_err();
        assert!(refused.contains("chain-launch-pages") && refused.contains(&b.id), "{refused}");
        // adding to the chain's note works, whoever saved it, and the ticket is put on it
        c.session = "zzzz9999-0000".into();
        assert!(save_note(&c, &json!({"id": "chain-launch-pages", "section": "Findings", "append": true, "body": format!("- {}: the pages need a footer.", b.id)})).unwrap().starts_with("Updated"));
        assert!(note(&c, "chain-launch-pages").contains("the pages need a footer"));
        // another subject is allowed when the session says so
        save_note(&c, &json!({"title": "Hosting costs", "separate": true, "body": "A small server, see [[chain-launch-pages]]."})).unwrap();
        // a session with no ticket (or on one of no chain) is not held back
        c.ticket = loose.id.clone();
        save_note(&c, &json!({"title": "Backups", "body": "Daily, see [[hosting-costs]]."})).unwrap();
        let _ = a;
    }

    #[test]
    fn a_chain_keeps_its_name_when_a_title_changes_and_naming_it_moves_its_note() {
        let mut c = ctx("chainname");
        let b = tickets::create(&c.dir, NewTicket { title: "Retest Rasionalisasi PTN".into(), ..Default::default() }, "test").unwrap();
        let a = tickets::create(&c.dir, NewTicket { title: "TMB QR folder: retest every step and compare with the earlier results and the LMS".into(), hands_off_to: vec![b.id.clone()], ..Default::default() }, "test").unwrap();
        let loose = tickets::create(&c.dir, NewTicket { title: "Alone".into(), ..Default::default() }, "test").unwrap();
        // the first look gives the chain a name of its own, cut at a word, in every ticket of it, and a ticket with no arrow gets none
        assert!(list_chains(&c).contains("Chain \"TMB QR folder: retest every step and compare with the earlier results and the"), "{}", list_chains(&c));
        assert!(!tickets::get(&c.dir, &a.id).unwrap().workflow.contains("LMS"), "cut at a word");
        assert_eq!(tickets::get(&c.dir, &b.id).unwrap().workflow, tickets::get(&c.dir, &a.id).unwrap().workflow);
        assert!(tickets::get(&c.dir, &loose.id).unwrap().workflow.is_empty());
        // editing the first ticket's title does not rename the chain, and so does not make a second note
        let kept = tickets::get(&c.dir, &a.id).unwrap().workflow;
        tickets::update(&c.dir, &a.id, tickets::Patch { title: Some("Something else".into()), ..Default::default() }, "test").unwrap();
        assert_eq!(chain_of(&c.project, &b.id).unwrap().name, kept);
        // a worker names it for the whole job: the note moves and takes the new title, with its lines
        c.ticket = b.id.clone();
        let old_id = chain_note_prompt(&c.project, &b.id).unwrap();
        assert!(old_id.contains("chain-tmb-qr-folder"), "{old_id}");
        let old_note = brain::dir(&c.project).join(format!("{}.md", chain_note_id(&chain_of(&c.project, &b.id).unwrap())));
        std::fs::write(&old_note, std::fs::read_to_string(&old_note).unwrap().replace("## Findings\n", "## Findings\n- T-0002: the footer is missing.\n")).unwrap();
        let said = call(&c, "name_chain", &json!({"ticket": b.id, "name": "Retest TMB and Rasionalisasi PTN"})).unwrap();
        assert!(said.contains("chain-retest-tmb-and-rasionalisasi-ptn"), "{said}");
        assert!(!old_note.exists(), "the old note is gone, not left beside the new one");
        let moved = note(&c, "chain-retest-tmb-and-rasionalisasi-ptn");
        assert!(moved.contains("title: Chain: Retest TMB and Rasionalisasi PTN") && moved.contains("the footer is missing"), "{moved}");
        assert!(moved.contains("topic: Retest TMB and Rasionalisasi PTN") && !moved.contains("topic: TMB QR"), "the topic follows the name: {moved}");
        assert_eq!(tickets::get(&c.dir, &a.id).unwrap().workflow, "Retest TMB and Rasionalisasi PTN");
        assert_eq!(tickets::get(&c.dir, &b.id).unwrap().workflow, "Retest TMB and Rasionalisasi PTN");
        // a ticket with no arrow cannot name a chain, and a name that is too long or empty is refused
        assert!(call(&c, "name_chain", &json!({"ticket": loose.id, "name": "x"})).is_err());
        assert!(call(&c, "name_chain", &json!({"ticket": a.id, "name": "  "})).is_err());
        assert!(call(&c, "name_chain", &json!({"ticket": a.id, "name": "x".repeat(81)})).is_err());
        // a ticket linked into a named chain takes its name
        let n = tickets::create(&c.dir, NewTicket { title: "A third step".into(), ..Default::default() }, "test").unwrap();
        tickets::update(&c.dir, &b.id, tickets::Patch { hands_off_to: Some(vec![n.id.clone()]), ..Default::default() }, "test").unwrap();
        assert_eq!(chain_of(&c.project, &n.id).unwrap().name, "Retest TMB and Rasionalisasi PTN");
        assert_eq!(tickets::get(&c.dir, &n.id).unwrap().workflow, "Retest TMB and Rasionalisasi PTN");
    }

    #[test]
    fn every_tool_says_whose_note_it_is_so_a_session_does_not_guess() {
        let c = ctx("whose");
        let dir = brain::dir(&c.project);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("owners-rule.md"), "---
title: Owners rule
kind: decision
date: 2026-11-01
---
# Owners rule

Prices are never shown without tax.
").unwrap();
        save_note(&c, &json!({"title": "Price tax display", "body": "Prices show with tax, see [[owners-rule]]."})).unwrap();
        let list = list_notes(&c, &json!({}));
        assert!(list.contains("owners-rule") && list.contains("<owner's>") && list.contains("price-tax-display") && list.contains("<session>"), "{list}");
        let notes = brain_search::load_notes(&c.project);
        assert!(brain_search::read(&notes, "price-tax-display", None, None).unwrap().contains("saved by a session: you may update it"));
        assert!(brain_search::read(&notes, "owners-rule", None, None).unwrap().contains("the owner's: do not change it"));
    }

    #[test]
    fn a_ticket_that_hands_off_cannot_go_to_review_without_a_handoff_and_the_next_person_is_given_it() {
        let c = ctx("handoff");
        let call_update = |c: &Ctx, v: Value| call(c, "update_ticket", &v);
        let a = tickets::create(&c.dir, NewTicket { title: "Build the grid".into(), ..Default::default() }, "the owner").unwrap();
        let b = tickets::create(&c.dir, NewTicket { title: "Wire the button".into(), ..Default::default() }, "the owner").unwrap();
        call_update(&c, json!({"id": a.id, "hands_off_to": [b.id]})).unwrap();
        let refused = call_update(&c, json!({"id": a.id, "status": "review"})).unwrap_err();
        assert!(refused.contains("cannot go to review without a handoff"), "{refused}");
        assert!(call_update(&c, json!({"id": a.id, "status": "review", "handoff": "Done."})).is_err(), "one word is not a handoff");
        call_update(&c, json!({"id": a.id, "status": "review", "handoff": "The grid is finished. Prices are in packages.json. Wire the button to the whatsapp link in the footer file."})).unwrap();
        assert_eq!(tickets::get(&c.dir, &a.id).unwrap().status, "review");
        let before = tickets::incoming(&c.dir, &b.id);
        assert_eq!(before.len(), 1);
        let p = tickets::prompt_for(&tickets::get(&c.dir, &b.id).unwrap(), "D:\\x", &before);
        assert!(p.contains("Handoff from") && p.contains("packages.json"), "{p}");
        // a ticket that hands off to nobody is never held up
        let solo = tickets::create(&c.dir, NewTicket { title: "Small fix".into(), ..Default::default() }, "the owner").unwrap();
        call_update(&c, json!({"id": solo.id, "status": "review"})).unwrap();
        // the file keeps both, and reads back the same
        let again = tickets::get(&c.dir, &a.id).unwrap();
        assert_eq!(again.hands_off_to, vec![b.id.clone()]);
        assert!(again.handoff.contains("packages.json"));
        assert!(std::fs::read_to_string(c.dir.join(format!("{}.md", a.id))).unwrap().contains("## Handoff"));
    }
}

// Reading and changing the map of a journey note one step at a time (decision 131).
//
// A journey note holds its whole map in one ```journey block, and for a big product that is tens of kilobytes. Before this, a worker that changed one step had to read the whole block
// back (read_note, three or four times, a screenful at a time) and save the whole section again, so one small change cost tens of thousands of tokens of the plan, again and again
// (measured on a real project, 2026-12-20: 48 saves and 53 reads of one note, about 290,000 tokens written and 260,000 read). The two tools of mcp.rs that use this file
// (journey_steps, journey_change) read one line for each step, one step in full, and change a step, so a change costs a few hundred tokens.
//
// The block is never parsed into a map that forgets its order: it is cut into its top-level members and its steps as the plain text they are, so every step that is not changed stays
// exactly as the worker wrote it. A step that is changed is written on one line, its keys in the order of KEY_ORDER.
use serde_json::{Map, Value};

/// The order a step is written in when Kona writes it: who it is, where it sits, how it behaves, where it leads, what decided it.
const KEY_ORDER: [&str; 21] = [
    "id", "name", "lane", "layer", "kind", "actor", "ai", "start", "end", "access", "limits", "fields", "buttons", "errors", "next", "status", "updated", "mockup", "tickets", "notes", "see",
];

/// The block's start and end in the text (the text between the lines of three backticks), or why there is not exactly one.
pub fn block_span(text: &str) -> Result<(usize, usize), String> {
    let mut found: Vec<(usize, usize)> = Vec::new();
    let mut open: Option<(bool, usize)> = None;
    let mut at = 0;
    for l in text.split_inclusive('\n') {
        let trimmed = l.trim_start();
        if trimmed.starts_with("```") {
            match open.take() {
                Some((true, from)) => found.push((from, at)),
                Some((false, _)) => {}
                None => open = Some((trimmed.trim_start_matches('`').split_whitespace().any(|w| w == "journey"), at + l.len())),
            }
        }
        at += l.len();
    }
    match found.len() {
        0 => Err("The note has no journey block.".into()),
        1 => Ok(found[0]),
        n => Err(format!("The note has {n} journey blocks. A journey note holds exactly one.")),
    }
}

fn skip_ws(b: &[u8], mut i: usize) -> usize {
    while i < b.len() && b[i].is_ascii_whitespace() { i += 1; }
    i
}

/// The end of the string that starts at `i` (the opening quote).
fn skip_string(b: &[u8], mut i: usize) -> Result<usize, String> {
    i += 1;
    while i < b.len() {
        match b[i] { b'\\' => i += 2, b'"' => return Ok(i + 1), _ => i += 1 }
    }
    Err("A text in the map is not closed.".into())
}

/// The end of the value that starts at `i`: a string, an object, an array or a plain word or number.
fn skip_value(b: &[u8], mut i: usize) -> Result<usize, String> {
    match b.get(i) {
        None => Err("The map ends where a value should be.".into()),
        Some(b'"') => skip_string(b, i),
        Some(b'{') | Some(b'[') => {
            let mut depth = 0usize;
            while i < b.len() {
                match b[i] {
                    b'"' => { i = skip_string(b, i)?; continue; }
                    b'{' | b'[' => depth += 1,
                    b'}' | b']' => { depth -= 1; if depth == 0 { return Ok(i + 1); } }
                    _ => {}
                }
                i += 1;
            }
            Err("A bracket in the map is not closed.".into())
        }
        Some(_) => {
            while i < b.len() && !matches!(b[i], b',' | b'}' | b']') && !b[i].is_ascii_whitespace() { i += 1; }
            Ok(i)
        }
    }
}

/// The members of a JSON object as (key, the value's own text).
fn members(s: &str) -> Result<Vec<(String, String)>, String> {
    let b = s.as_bytes();
    let mut i = skip_ws(b, 0);
    if b.get(i) != Some(&b'{') { return Err("The map is not a JSON object.".into()); }
    i += 1;
    let mut out = Vec::new();
    loop {
        i = skip_ws(b, i);
        match b.get(i) {
            Some(b'}') => return Ok(out),
            Some(b'"') => {}
            _ => return Err("The map is not valid JSON (a name is expected here).".into()),
        }
        let end = skip_string(b, i)?;
        let key: String = serde_json::from_str(&s[i..end]).map_err(|e| format!("The map is not valid JSON: {e}"))?;
        i = skip_ws(b, end);
        if b.get(i) != Some(&b':') { return Err("The map is not valid JSON (a colon is missing).".into()); }
        i = skip_ws(b, i + 1);
        let end = skip_value(b, i)?;
        out.push((key, s[i..end].to_string()));
        i = skip_ws(b, end);
        if b.get(i) == Some(&b',') { i += 1; }
    }
}

/// The elements of a JSON array as their own text.
fn elements(s: &str) -> Result<Vec<String>, String> {
    let b = s.as_bytes();
    let mut i = skip_ws(b, 0);
    if b.get(i) != Some(&b'[') { return Err("\"steps\" is not a list.".into()); }
    i += 1;
    let mut out = Vec::new();
    loop {
        i = skip_ws(b, i);
        if b.get(i) == Some(&b']') { return Ok(out); }
        let end = skip_value(b, i)?;
        out.push(s[i..end].to_string());
        i = skip_ws(b, end);
        if b.get(i) == Some(&b',') { i += 1; }
    }
}

/// A parsed map: the members before and after the steps stay as text, and each step is its own text and its id.
pub struct JourneyMap {
    pub members: Vec<(String, String)>,
    pub steps: Vec<(String, String)>,
}

pub fn parse(block: &str) -> Result<JourneyMap, String> {
    let members = members(block)?;
    let raw = members.iter().find(|(k, _)| k == "steps").ok_or("The map has no \"steps\" list.")?.1.clone();
    let mut steps = Vec::new();
    for e in elements(&raw)? {
        let v: Value = serde_json::from_str(&e).map_err(|err| format!("A step is not valid JSON: {err}"))?;
        steps.push((v.get("id").and_then(Value::as_str).unwrap_or("").to_string(), e));
    }
    Ok(JourneyMap { members, steps })
}

impl JourneyMap {
    /// The block written again: each other member as it was, each step on a line of its own.
    pub fn write(&self) -> String {
        let mut out = String::from("{\n");
        let n = self.members.len();
        for (i, (k, v)) in self.members.iter().enumerate() {
            let key = serde_json::to_string(k).unwrap_or_default();
            if k == "steps" {
                out.push_str(&format!("  {key}: [\n"));
                out.push_str(&self.steps.iter().map(|(_, s)| format!("    {}", s.trim())).collect::<Vec<_>>().join(",\n"));
                out.push_str("\n  ]");
            } else {
                out.push_str(&format!("  {key}: {}", v.trim()));
            }
            out.push_str(if i + 1 < n { ",\n" } else { "\n" });
        }
        out.push('}');
        out
    }

    fn value(&self, key: &str) -> Value {
        self.members.iter().find(|(k, _)| k == key).and_then(|(_, v)| serde_json::from_str(v).ok()).unwrap_or(Value::Null)
    }

    /// The ids of a list of the header (`lanes`, `users`, `layers`).
    fn ids_of(&self, key: &str) -> Vec<String> {
        self.value(key).as_array().map(|a| a.iter().filter_map(|x| x.get("id").and_then(Value::as_str).map(str::to_string)).collect()).unwrap_or_default()
    }

    pub fn ids(&self) -> Vec<String> { self.steps.iter().map(|(id, _)| id.clone()).collect() }
}

/// One step on a line, its keys in KEY_ORDER and the rest after them in the order of the alphabet.
pub fn compact(step: &Value) -> String {
    let Some(o) = step.as_object() else { return step.to_string() };
    let mut parts: Vec<String> = Vec::new();
    for k in KEY_ORDER.iter().copied().chain(o.keys().map(String::as_str).filter(|k| !KEY_ORDER.contains(k))) {
        if let Some(v) = o.get(k) { parts.push(format!("{}: {}", serde_json::to_string(k).unwrap_or_default(), v)); }
    }
    format!("{{ {} }}", parts.join(", "))
}

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 60 && !id.starts_with('-') && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

fn step_value(raw: &str) -> Value { serde_json::from_str(raw).unwrap_or(Value::Null) }

/// What a change asks for.
#[derive(Default)]
pub struct Change {
    /// whole steps: added when the id is new, replaced when it exists
    pub steps: Vec<Value>,
    /// a new step goes after this step (the end of the list when left out)
    pub after: Option<String>,
    /// fields to set in a step that exists (a `null` removes the field)
    pub patch: Vec<(String, Map<String, Value>)>,
    pub remove: Vec<String>,
    /// members of the map other than the steps, written whole (`title`, `lanes`, `users`, `layers`)
    pub set: Vec<(String, Value)>,
}

/// Do the change on the map and say what was done. A step that is wrong in its shape stops the whole change (nothing is written); a step that points somewhere that does not exist is done and reported.
pub fn apply(map: &mut JourneyMap, ch: &Change) -> Result<String, String> {
    let mut said: Vec<String> = Vec::new();
    let mut touched: Vec<String> = Vec::new();
    let mut gone: Vec<String> = Vec::new();
    // look at everything before anything is changed, so a mistake in the last step does not leave half a change
    for s in &ch.steps {
        let o = s.as_object().ok_or("Every step in \"steps\" must be an object.")?;
        let id = o.get("id").and_then(Value::as_str).unwrap_or("");
        if !valid_id(id) { return Err(format!("A step id is lower case letters, digits and dashes, starting with a letter or a digit. \"{id}\" is not one.")); }
        for k in ["name", "lane"] {
            if o.get(k).and_then(Value::as_str).is_none_or(|v| v.trim().is_empty()) { return Err(format!("The step {id} has no {k}. A whole step needs an id, a name and a lane; to change a field of a step that exists, use patch.")); }
        }
    }
    for (id, fields) in &ch.patch {
        if !map.ids().contains(id) { return Err(format!("patch: there is no step called {id}. Add it as a whole step in \"steps\".")); }
        if fields.contains_key("id") { return Err(format!("patch: the id of {id} cannot be changed. Remove the step and add it again.")); }
    }
    if let Some(a) = &ch.after { if !map.ids().contains(a) && !ch.remove.contains(a) { return Err(format!("after: there is no step called {a}.")); } }
    for (k, _) in &ch.set {
        if !["title", "lanes", "users", "layers"].contains(&k.as_str()) { return Err(format!("set: \"{k}\" cannot be set here. Only title, lanes, users and layers can; the steps go in \"steps\".")); }
    }
    for id in &ch.remove {
        match map.steps.iter().position(|(i, _)| i == id) {
            Some(p) => { map.steps.remove(p); gone.push(id.clone()); }
            None => said.push(format!("{id} was not there to remove")),
        }
    }
    for (id, fields) in &ch.patch {
        let p = map.steps.iter().position(|(i, _)| i == id).ok_or_else(|| format!("patch: there is no step called {id}."))?;
        let mut v = step_value(&map.steps[p].1);
        let o = v.as_object_mut().ok_or_else(|| format!("The step {id} is not an object."))?;
        for (k, x) in fields { if x.is_null() { o.remove(k); } else { o.insert(k.clone(), x.clone()); } }
        map.steps[p].1 = compact(&v);
        touched.push(id.clone());
        said.push(format!("changed {id}"));
    }
    let mut at = ch.after.as_ref().and_then(|a| map.steps.iter().position(|(i, _)| i == a)).map(|p| p + 1);
    for s in &ch.steps {
        let id = s["id"].as_str().unwrap_or("").to_string();
        let raw = compact(s);
        match map.steps.iter().position(|(i, _)| *i == id) {
            Some(p) => { map.steps[p].1 = raw; said.push(format!("replaced {id}")); }
            None => {
                let p = at.unwrap_or(map.steps.len()).min(map.steps.len());
                map.steps.insert(p, (id.clone(), raw));
                at = Some(p + 1);
                said.push(format!("added {id}"));
            }
        }
        touched.push(id);
    }
    for id in &gone { said.push(format!("removed {id}")); }
    for (k, v) in &ch.set {
        let text = v.to_string();
        match map.members.iter_mut().find(|(m, _)| m == k) {
            Some(m) => m.1 = text,
            None => { let p = map.members.iter().position(|(m, _)| m == "steps").unwrap_or(map.members.len()); map.members.insert(p, (k.clone(), text)); }
        }
        said.push(format!("set {k}"));
    }
    let mut out = format!("The map now has {} steps ({}).", map.steps.len(), if said.is_empty() { "nothing changed".to_string() } else { said.join(", ") });
    let problems = problems(map, &touched, &gone);
    if !problems.is_empty() {
        out.push_str(" Look at these (the change is saved; fix them with another journey_change if they are wrong):");
        for p in problems.iter().take(12) { out.push_str(&format!("\n- {p}")); }
        if problems.len() > 12 { out.push_str(&format!("\n- and {} more", problems.len() - 12)); }
    }
    Ok(out)
}

/// The mistakes a script can see in the steps that were just changed, and in the steps that led to a step that was just removed.
fn problems(map: &JourneyMap, touched: &[String], gone: &[String]) -> Vec<String> {
    let ids = map.ids();
    let (lanes, users, layers) = (map.ids_of("lanes"), map.ids_of("users"), map.ids_of("layers"));
    let mut out = Vec::new();
    for (id, raw) in &map.steps {
        let v = step_value(raw);
        let mine = touched.contains(id);
        let to: Vec<String> = ["next", "buttons", "errors"].iter().flat_map(|k| v.get(*k).and_then(Value::as_array).into_iter().flatten().filter_map(|b| b.get("to").and_then(Value::as_str)).map(str::to_string).collect::<Vec<_>>()).collect();
        for t in &to {
            if !ids.contains(t) && (mine || gone.contains(t)) { out.push(format!("{id} leads to {t}, which is not a step of the map")); }
        }
        if !mine { continue; }
        if ids.iter().filter(|i| *i == id).count() > 1 { out.push(format!("{id} is there more than once")); }
        if let Some(l) = v.get("lane").and_then(Value::as_str) { if !lanes.is_empty() && !lanes.iter().any(|x| x == l) { out.push(format!("{id} is in the lane {l}, which the map does not list")); } }
        if let Some(l) = v.get("layer").and_then(Value::as_str) { if !layers.is_empty() && !layers.iter().any(|x| x == l) { out.push(format!("{id} is in the layer {l}, which the map does not list")); } }
        for u in v.get("access").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str) {
            if !users.iter().any(|x| x == u) { out.push(format!("{id} is for the user kind {u}, which the map does not list")); }
        }
        if v.get("kind").and_then(Value::as_str) == Some("screen") && v.get("mockup").is_none() { out.push(format!("{id} is a screen with no mockup")); }
    }
    out
}

/// One line for each step (id, name, lane, layer, status), or the whole text of the steps asked for. `find` matches the id or the name.
pub fn describe(map: &JourneyMap, ids: &[String], layer: Option<&str>, lane: Option<&str>, status: Option<&str>, find: Option<&str>) -> Result<String, String> {
    if !ids.is_empty() {
        let mut out = Vec::new();
        for id in ids {
            match map.steps.iter().find(|(i, _)| i == id) {
                Some((_, raw)) => out.push(raw.split_whitespace().collect::<Vec<_>>().join(" ")),
                None => out.push(format!("(there is no step called {id})")),
            }
        }
        return Ok(out.join("\n"));
    }
    let find = find.map(str::to_lowercase);
    let mut rows = Vec::new();
    for (id, raw) in &map.steps {
        let v = step_value(raw);
        let s = |k: &str| v.get(k).and_then(Value::as_str).unwrap_or("").to_string();
        if layer.is_some_and(|l| s("layer") != l) || lane.is_some_and(|l| s("lane") != l) { continue; }
        if status.is_some_and(|st| { let have = s("status"); (if have.is_empty() { "not-built".to_string() } else { have }) != st }) { continue; }
        if find.as_ref().is_some_and(|f| !id.to_lowercase().contains(f) && !s("name").to_lowercase().contains(f)) { continue; }
        let st = s("status");
        let name: String = if s("name").chars().count() > 80 { s("name").chars().take(79).collect::<String>() + "…" } else { s("name") };
        rows.push(format!("{id} | {name} | {}{} | {}{}", s("lane"), if s("layer").is_empty() { String::new() } else { format!("/{}", s("layer")) }, if st.is_empty() { "not-built" } else { &st }, if s("updated").is_empty() { String::new() } else { format!(" | {}", s("updated")) }));
    }
    let count = |st: &str| map.steps.iter().filter(|(_, r)| step_value(r).get("status").and_then(Value::as_str).unwrap_or("not-built") == st).count();
    // lanes and layers say how many steps each holds, so "which lane has the most" needs no counting by hand
    let list = |k: &str| map.ids_of(k).iter().map(|id| {
        let field = if k == "lanes" { "lane" } else { "layer" };
        if k == "users" { id.clone() } else { format!("{id} ({})", map.steps.iter().filter(|(_, r)| step_value(r).get(field).and_then(Value::as_str) == Some(id.as_str())).count()) }
    }).collect::<Vec<_>>().join(", ");
    let mut out = format!(
        "{} steps ({} built, {} in progress, {} not built). Lanes: {}. Layers: {}. User kinds: {}.\nid | name | lane/layer | status | updated\n",
        map.steps.len(), count("built"), count("in-progress"), count("not-built"), list("lanes"), list("layers"), list("users"),
    );
    if rows.is_empty() { out.push_str("(no step matches)"); } else { out.push_str(&rows.join("\n")); }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const BLOCK: &str = r#"{
  "title": "Shop",
  "lanes": [ { "id": "person", "name": "Person" }, { "id": "app", "name": "App" } ],
  "users": [ { "id": "guest", "name": "Guest" } ],
  "steps": [
    { "id": "visit", "name": "Open the \"shop\", {now}", "lane": "person", "start": true, "next": [{ "to": "sign-in" }], "status": "built" },
    { "id": "sign-in", "name": "Sign in", "lane": "app", "kind": "screen", "mockup": "shop/sign-in.html", "buttons": [{ "label": "Go", "to": "home" }],
      "status": "built" },
    { "id": "home", "name": "Home", "lane": "app", "end": true }
  ]
}"#;

    #[test]
    fn the_steps_are_cut_out_as_text_even_when_a_name_holds_a_brace_or_a_quote() {
        let m = parse(BLOCK).unwrap();
        assert_eq!(m.ids(), ["visit", "sign-in", "home"]);
        assert!(m.steps[0].1.contains(r#"Open the \"shop\", {now}"#));
        assert!(m.steps[1].1.contains("\"status\": \"built\" }") && m.steps[1].1.contains('\n'), "a step that is not changed stays as it was written");
    }

    #[test]
    fn writing_the_map_again_changes_nothing_but_the_layout_and_stays_valid_json() {
        let m = parse(BLOCK).unwrap();
        let again: Value = serde_json::from_str(&m.write()).unwrap();
        let first: Value = serde_json::from_str(BLOCK).unwrap();
        assert_eq!(again, first);
        assert!(parse(&m.write()).unwrap().ids() == m.ids());
    }

    #[test]
    fn a_field_is_patched_a_step_added_after_another_and_a_step_removed() {
        let mut m = parse(BLOCK).unwrap();
        let mut fields = Map::new();
        fields.insert("status".into(), json!("in-progress"));
        fields.insert("mockup".into(), Value::Null);
        let ch = Change {
            patch: vec![("sign-in".into(), fields)],
            steps: vec![json!({"name": "Check the login", "lane": "app", "id": "check", "next": [{"to": "home", "label": "ok"}], "status": "not-built"})],
            after: Some("sign-in".into()),
            remove: vec!["visit".into()],
            ..Default::default()
        };
        let done = apply(&mut m, &ch).unwrap();
        assert_eq!(m.ids(), ["sign-in", "check", "home"]);
        assert!(done.starts_with("The map now has 3 steps"), "{}", done);
        assert!(m.steps[1].1.starts_with(r#"{ "id": "check", "name": "Check the login", "lane": "app", "next": "#), "{}", m.steps[1].1);
        let signin = step_value(&m.steps[0].1);
        assert_eq!(signin["status"], "in-progress");
        assert!(signin.get("mockup").is_none());
        assert!(done.contains("sign-in is a screen with no mockup"), "{}", done);
        serde_json::from_str::<Value>(&m.write()).unwrap();
    }

    #[test]
    fn a_wrong_step_stops_the_whole_change_before_anything_is_done() {
        let mut m = parse(BLOCK).unwrap();
        let bad = Change { remove: vec!["home".into()], steps: vec![json!({"id": "Bad Id", "name": "x", "lane": "app"})], ..Default::default() };
        assert!(apply(&mut m, &bad).unwrap_err().contains("lower case"));
        assert_eq!(m.ids().len(), 3, "the removal was not done either");
        let no_lane = Change { steps: vec![json!({"id": "x", "name": "x"})], ..Default::default() };
        assert!(apply(&mut m, &no_lane).unwrap_err().contains("no lane"));
        let ghost = Change { patch: vec![("nope".into(), Map::new())], ..Default::default() };
        assert!(apply(&mut m, &ghost).unwrap_err().contains("no step called nope"));
    }

    #[test]
    fn removing_a_step_names_the_steps_that_still_lead_to_it_and_a_header_member_can_be_set() {
        let mut m = parse(BLOCK).unwrap();
        let ch = Change { remove: vec!["home".into()], set: vec![("layers".into(), json!([{"id": "main", "name": "Main"}]))], ..Default::default() };
        let done = apply(&mut m, &ch).unwrap();
        assert!(done.contains("sign-in leads to home, which is not a step of the map"), "{}", done);
        let written: Value = serde_json::from_str(&m.write()).unwrap();
        assert_eq!(written["layers"][0]["id"], "main");
        assert!(apply(&mut m, &Change { set: vec![("steps".into(), json!([]))], ..Default::default() }).is_err());
    }

    #[test]
    fn the_list_has_a_line_for_each_step_and_a_filter_and_one_step_in_full() {
        let m = parse(BLOCK).unwrap();
        let all = describe(&m, &[], None, None, None, None).unwrap();
        assert!(all.starts_with("3 steps (2 built, 0 in progress, 1 not built). Lanes: person (1), app (2)."), "{all}");
        assert!(all.contains("sign-in | Sign in | app | built"));
        let only = describe(&m, &[], None, Some("person"), None, None).unwrap();
        assert!(only.contains("visit |") && !only.contains("sign-in |"));
        assert!(describe(&m, &[], None, None, Some("not-built"), Some("HOM")).unwrap().contains("home |"));
        let one = describe(&m, &["sign-in".into(), "zzz".into()], None, None, None, None).unwrap();
        assert!(one.starts_with("{ \"id\": \"sign-in\"") && one.contains("(there is no step called zzz)"));
    }

    #[test]
    fn the_block_is_found_in_a_note_and_a_note_with_two_is_refused() {
        let note = format!("# T\n\nwords\n\n```journey\n{BLOCK}\n```\n\nafter\n");
        let (a, b) = block_span(&note).unwrap();
        assert_eq!(note[a..b].trim_end(), BLOCK);
        assert!(block_span("# T\n\n```js\nx\n```\n").is_err());
        assert!(block_span(&format!("{note}\n```journey\n{{}}\n```\n")).unwrap_err().contains("2 journey blocks"));
    }
}

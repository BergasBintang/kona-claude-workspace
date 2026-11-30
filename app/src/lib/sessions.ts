// What the screen knows about each session, built from the messages Claude Code streams (see src-tauri/src/session.rs).
// The messages are forwarded unchanged; this file turns them into things to draw. Unknown records are ignored, because
// the stream format is not documented and can change (risk 4 in the plan).
import { kilo } from "./memory.ts";

export type RunState = "starting" | "ready" | "working" | "waiting" | "ended";

export type Item =
  | { kind: "user"; id: string; text: string; images: string[] }
  | { kind: "assistant"; id: string; text: string }
  | { kind: "tool"; id: string; toolUseId: string; name: string; summary: string; status: "running" | "done" | "error" | "denied"; preview?: string }
  | { kind: "permission"; id: string; requestId: string; toolName: string; description: string; command?: string; where?: string; input: unknown; status: "asking" | "allowed" | "denied"; servers?: { label: string; host: string; user: string; checked: boolean }[]; suggestions?: unknown[] }
  | { kind: "question"; id: string; requestId: string; input: unknown; questions: Question[]; status: "asking" | "answered" | "skipped"; answers?: Record<string, string> }
  | { kind: "note"; id: string; text: string; tone: "info" | "problem" };

/** One of Claude's multiple-choice questions (its AskUserQuestion tool): the question, a short header, the options, and whether more than one may be picked. */
export type Question = { question: string; header?: string; options: { label: string; description?: string }[]; multiSelect?: boolean };

/** The questions of an AskUserQuestion request, or null when the request is not a well-formed one (then it is shown as an ordinary card, never lost). */
export function questionsOf(input: any): Question[] | null {
  const list = input?.questions;
  if (!Array.isArray(list) || list.length === 0 || list.length > 4) return null;
  const out: Question[] = [];
  for (const q of list) {
    if (typeof q?.question !== "string" || !q.question.trim() || !Array.isArray(q.options) || q.options.length < 1 || q.options.length > 8) return null;
    const options = q.options.filter((o: any) => typeof o?.label === "string" && o.label.trim()).map((o: any) => ({ label: String(o.label), description: typeof o.description === "string" ? o.description : undefined }));
    if (options.length === 0) return null;
    out.push({ question: q.question, header: typeof q.header === "string" ? q.header : undefined, options, multiSelect: q.multiSelect === true });
  }
  return out;
}

export type PlanWindow = { utilization: number; resetsAt: number };

export type Session = {
  id: string;
  folder: string;
  workDir: string; // where Claude runs: the project folder, or the ticket's own copy of the repo
  roleId: string | null; // the role it runs as, if any
  accountId: string; // the Claude login it runs on
  voice: boolean; // the voice is on for this session
  ticketId: string | null; // the ticket it works on, if any
  brainQuestion: string | null; // set when the session was started to answer a question the brain could not
  endedLine: string; // what Kona says when it ends, in the voice if it is on
  model: string;
  mode: string;
  title: string; // the first thing you asked, shortened
  run: RunState;
  /** messages the owner wrote while the person was working: they go, in this order, when the answer is done (or at once, for "Send now") */
  queue: Queued[];
  /** the owner pressed Stop (or Send now): how many waiting messages Stop dropped, until the turn that ends says so; null when no stop is under way */
  stopping: number | null;
  items: Item[];
  draft: string; // text that is still arriving
  costTotal: number; // dollars so far, an estimate at list price
  costLast: number; // dollars the last turn added
  turns: number;
  context?: number; // the memory: tokens Claude read for its last step (unknown until the first reply of this run)
  lastAt?: number; // when the conversation last moved (a message, a reply), in milliseconds; the cache goes cold an hour after it
  /** the MCP tools Claude Code started for this conversation and how each went (its `init` record, sent with the first message); Kona's own board is left out. Unknown until then. */
  mcp?: { name: string; status: string }[];
};

/** A message waiting for the person to finish: its text and its pictures (what the screen shows and what is sent). */
export type Queued = { id: string; text: string; images: { mediaType: string; data: string; url: string }[] };

/** The two plan bars of one account, and when they were last read. Each account has its own limits. */
export type Plan = { fiveHour?: PlanWindow; sevenDay?: PlanWindow; at: number };

export type State = {
  sessions: Record<string, Session>;
  order: string[];
  selected: string | null;
  plans: Record<string, Plan>; // by account id
};

// the last readings are kept, so the bars are not empty when Kona opens
export function loadPlans(): Record<string, Plan> {
  try { return JSON.parse(localStorage.getItem("kona.plans") ?? "{}"); } catch { return {}; }
}
export function savePlans(p: Record<string, Plan>) {
  try { localStorage.setItem("kona.plans", JSON.stringify(p)); } catch { /* the readings are just not kept */ }
}

export const initialState: State = { sessions: {}, order: [], selected: null, plans: {} };

export type Action =
  | { type: "event"; sessionId: string; record: any }
  | { type: "select"; id: string }
  | { type: "queue-add"; sessionId: string; item: Queued; front?: boolean }
  | { type: "queue-remove"; sessionId: string; id: string }
  | { type: "stop-asked"; sessionId: string; keepQueue: boolean }
  | { type: "user-sent"; sessionId: string; text: string; images: string[] }
  | { type: "compacting"; sessionId: string }
  | { type: "permission-answered"; sessionId: string; requestId: string; allowed: boolean }
  | { type: "question-answered"; sessionId: string; requestId: string; answers: Record<string, string> | null }
  | { type: "forget"; id: string }
  | { type: "brain-question"; sessionId: string; question: string | null };

let counter = 0;
const nextId = (p: string) => `${p}-${++counter}`;

const MODE_WORDS: Record<string, string> = { default: "Ask every time", acceptEdits: "Edits free, commands asked", plan: "Plan only", auto: "Auto" };
export const modeWord = (m: string) => MODE_WORDS[m] ?? m;

/** When a first message fails and the person has an effort set, and Claude Code's own words mention the effort, say plainly which pairing it refused and where to change it. Any other error is left as it is. */
export function effortProblem(error: string, model: string, effort?: string): string {
  if (!effort || !/effort/i.test(error)) return error;
  const name = model.charAt(0).toUpperCase() + model.slice(1);
  return `${name} cannot think at the effort "${effort}". Choose another effort for this person in Settings, on the Worker page. Claude Code said: ${error}`;
}

/** One plain line for a tool call, shown in the transcript. */
export function summarize(name: string, input: any): string {
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  switch (name) {
    case "Bash": return s(input?.command).split("\n")[0].slice(0, 140);
    case "Read": case "Write": case "Edit": case "MultiEdit": case "NotebookEdit": return s(input?.file_path);
    case "Glob": case "Grep": return s(input?.pattern);
    case "WebFetch": return s(input?.url);
    case "WebSearch": return s(input?.query);
    default: return s(input?.description) || "";
  }
}

/** Plain-words title for the "may I run this?" card; `who` is the person it is about ("Kiki"), "Claude" when there is none. */
export function permissionTitle(toolName: string, who = "Claude"): string {
  if (toolName === "Bash" || toolName === "PowerShell") return `${who} wants to run a command`;
  if (["Write", "Edit", "MultiEdit", "NotebookEdit"].includes(toolName)) return `${who} wants to change a file`;
  if (toolName === "Read") return `${who} wants to read a file`;
  if (toolName === "WebFetch" || toolName === "WebSearch") return `${who} wants to look something up on the web`;
  return `${who} wants to use ${toolName}`;
}

function update(state: State, id: string, f: (s: Session) => Session): State {
  const s = state.sessions[id];
  if (!s) return state;
  return { ...state, sessions: { ...state.sessions, [id]: f(s) } };
}

const push = (s: Session, item: Item): Session => ({ ...s, items: [...s.items, item] });

export function reducer(state: State, a: Action): State {
  switch (a.type) {
    case "select": return { ...state, selected: a.id };
    case "queue-add": return update(state, a.sessionId, (s) => ({ ...s, queue: a.front ? [a.item, ...s.queue] : [...s.queue, a.item] }));
    case "queue-remove": return update(state, a.sessionId, (s) => ({ ...s, queue: s.queue.filter((q) => q.id !== a.id) }));
    // Stop drops what was waiting (the owner wants everything to stop); Send now keeps the others behind the new message
    case "stop-asked": return update(state, a.sessionId, (s) => ({ ...s, stopping: a.keepQueue ? 0 : s.queue.length, queue: a.keepQueue ? s.queue : [] }));
    case "forget": {
      const { [a.id]: _gone, ...rest } = state.sessions;
      const order = state.order.filter((x) => x !== a.id);
      return { ...state, sessions: rest, order, selected: state.selected === a.id ? order[0] ?? null : state.selected };
    }
    case "user-sent":
      return update(state, a.sessionId, (s) => ({ ...push(s, { kind: "user", id: nextId("u"), text: a.text, images: a.images }), title: s.title || a.text.replace(/\s+/g, " ").trim().slice(0, 48), run: "working", draft: "", lastAt: Date.now() }));
    case "compacting": // the owner asked for the memory to be made smaller: Claude Code is sent /compact, and the chat shows one line, not the command
      return update(state, a.sessionId, (s) => ({ ...push(s, { kind: "note", id: nextId("n"), tone: "info", text: "Making the memory smaller…" }), run: "working", lastAt: Date.now() }));
    case "brain-question": return update(state, a.sessionId, (s) => ({ ...s, brainQuestion: a.question }));
    case "permission-answered":
      return update(state, a.sessionId, (s) => ({
        ...s,
        run: "working",
        items: s.items.map((it) => (it.kind === "permission" && it.requestId === a.requestId ? { ...it, status: a.allowed ? "allowed" : "denied" } : it)),
      }));
    case "question-answered":
      return update(state, a.sessionId, (s) => ({
        ...s,
        run: "working",
        items: s.items.map((it) => (it.kind === "question" && it.requestId === a.requestId ? { ...it, status: a.answers ? "answered" : "skipped", answers: a.answers ?? undefined } : it)),
      }));
    case "event": return onEvent(state, a.sessionId, a.record);
  }
}

function onEvent(state: State, sessionId: string, r: any): State {
  const type: string = r?.type ?? "";

  if (type === "kona/started") {
    const session: Session = { id: sessionId, folder: r.folder, workDir: r.workDir ?? r.folder, roleId: r.roleId ?? null, accountId: r.accountId ?? "main", voice: !!r.voice, ticketId: r.ticketId ?? null, brainQuestion: null, endedLine: "This session has ended.", model: r.model, mode: r.mode, title: "", run: "ready", queue: [], stopping: null, items: [{ kind: "note" as const, id: nextId("n"), tone: "info" as const, text: `Started in ${String(r.folder ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "the project"}.` }, ...(r.resumed ? [{ kind: "note" as const, id: nextId("n"), tone: "info" as const, text: "This is an earlier session you resumed. Claude remembers it; the earlier messages are not shown here." }] : [])], draft: "", costTotal: 0, costLast: 0, turns: 0 };
    return { ...state, sessions: { ...state.sessions, [sessionId]: session }, order: [...state.order.filter((x) => x !== sessionId), sessionId], selected: sessionId };
  }
  if (type === "rate_limit_event") {
    const w = r.rate_limit_info?.unifiedWindows ?? {};
    const pick = (x: any): PlanWindow | undefined => (x && typeof x.utilization === "number" ? { utilization: x.utilization, resetsAt: x.resetsAt } : undefined);
    const account = state.sessions[sessionId]?.accountId ?? "main";
    const before = state.plans[account];
    return { ...state, plans: { ...state.plans, [account]: { fiveHour: pick(w.five_hour) ?? before?.fiveHour, sevenDay: pick(w.seven_day) ?? before?.sevenDay, at: Date.now() } } };
  }

  return update(state, sessionId, (s) => {
    switch (type) {
      case "stream_event": {
        const e = r.event;
        if (e?.type === "message_start") return { ...s, draft: "" };
        if (e?.type === "content_block_delta" && e.delta?.type === "text_delta") return { ...s, draft: s.draft + e.delta.text };
        return s;
      }
      case "assistant": {
        let next = s;
        const blocks: any[] = r.message?.content ?? [];
        blocks.forEach((b, i) => {
          if (b.type === "text" && b.text?.trim()) next = push(next, { kind: "assistant", id: `${r.uuid ?? nextId("a")}-${i}`, text: b.text });
          if (b.type === "tool_use") next = push(next, { kind: "tool", id: `t-${b.id}`, toolUseId: b.id, name: b.name, summary: summarize(b.name, b.input), status: "running" });
        });
        const u = r.message?.usage; // what Claude read for this step: the new part, the part read from the cache and the part written to it
        const context = u && !r.isSidechain ? (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) : 0;
        return { ...next, draft: blocks.some((b) => b.type === "text") ? "" : next.draft, context: context > 0 ? context : next.context, lastAt: Date.now() };
      }
      case "system": { // Claude Code says what it started (init, with the first message) and when it has made the memory smaller (what the owner asked for, or what it did by itself)
        if (r.subtype === "init") return Array.isArray(r.mcp_servers) ? { ...s, mcp: r.mcp_servers.filter((m: any) => typeof m?.name === "string" && m.name !== "kona-board").map((m: any) => ({ name: m.name, status: String(m.status ?? "") })) } : s;
        if (r.subtype !== "compact_boundary") return s;
        const before = r.compact_metadata?.pre_tokens;
        return { ...push(s, { kind: "note", id: nextId("n"), tone: "info", text: typeof before === "number" ? `Memory made smaller: it was ${kilo(before)} tokens.` : "Memory made smaller." }), context: undefined };
      }
      case "user": {
        const blocks: any[] = Array.isArray(r.message?.content) ? r.message.content : [];
        let items = s.items;
        for (const b of blocks) {
          if (b.type !== "tool_result") continue;
          const text = typeof b.content === "string" ? b.content : Array.isArray(b.content) ? b.content.map((c: any) => c.text ?? "").join(" ") : "";
          items = items.map((it) => (it.kind === "tool" && it.toolUseId === b.tool_use_id ? { ...it, status: b.is_error ? (/said no|denied|permission/i.test(text) ? "denied" : "error") : "done", preview: text.slice(0, 240) } : it));
        }
        return { ...s, items };
      }
      case "control_request": {
        const q = r.request;
        if (q?.subtype !== "can_use_tool") return s;
        const input = q.input ?? {};
        const questions = q.tool_name === "AskUserQuestion" ? questionsOf(input) : null;
        if (questions) return { ...push(s, { kind: "question", id: nextId("q"), requestId: r.request_id, input, questions, status: "asking" }), run: "waiting" };
        return {
          ...push(s, {
            kind: "permission", id: nextId("p"), requestId: r.request_id, toolName: q.tool_name, description: q.description ?? "",
            command: typeof input.command === "string" ? input.command : typeof input.file_path === "string" ? input.file_path : undefined,
            where: s.folder, input, status: "asking", servers: Array.isArray(r.kona_ssh) ? r.kona_ssh : undefined, suggestions: Array.isArray(q.permission_suggestions) && q.permission_suggestions.length ? q.permission_suggestions : undefined,
          }),
          run: "waiting",
        };
      }
      case "result": {
        const total = typeof r.total_cost_usd === "number" ? r.total_cost_usd : s.costTotal;
        let next: Session = { ...s, run: "ready", draft: "", costTotal: total, costLast: r.kona_turn_cost_usd ?? 0, turns: s.turns + 1, lastAt: Date.now(), stopping: null };
        if (r.is_error && s.stopping !== null) { // the owner stopped it: not a problem
          const n = s.stopping;
          next = push(next, { kind: "note", id: nextId("n"), tone: "info", text: n > 0 ? `Stopped. ${n} waiting message${n === 1 ? " was" : "s were"} not sent.` : "Stopped." });
        } else if (r.is_error) next = push(next, { kind: "note", id: nextId("n"), tone: "problem", text: typeof r.result === "string" && r.result ? r.result : "Claude stopped with an error." });
        return next;
      }
      case "kona/stderr": {
        const text: string = r.text ?? "";
        return text.trim() ? push(s, { kind: "note", id: nextId("n"), tone: "problem", text }) : s;
      }
      case "kona/refused":
        return push(s, { kind: "note", id: nextId("n"), tone: "problem", text: `Kona refused a command: ${r.why ?? ""}` });
      case "kona/exited":
        return { ...push(s, { kind: "note", id: nextId("n"), tone: "info", text: s.endedLine }), run: "ended" };
      default:
        return s;
    }
  });
}

export const dollars = (n: number) => `$${n.toFixed(4)}`;

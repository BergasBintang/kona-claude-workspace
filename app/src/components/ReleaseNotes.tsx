// The release notes: every version of Kona with everything its entry in CHANGELOG.md says. Opened from the version in the footer of the welcome page, and only from there.
// A list of versions on the left (a picker in a narrow window), the one chosen in full on the right, with the whole width of the window and no cap on the line.
import { useMemo, useState } from "react";
import { Glyph } from "./ui";
import { Select } from "./pick";
import { parseInline, parseReleases, type Release } from "../lib/releases";

// the changelog is part of the program, so the notes are there offline, for anyone who installs Kona
const files = import.meta.glob("../../../CHANGELOG.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const ALL: Release[] = parseReleases(Object.values(files)[0] ?? "");

function Inline({ text }: { text: string }) {
  return <>{parseInline(text).map((p, i) => p.kind === "bold" ? <b key={i} className="text-text">{p.text}</b> : p.kind === "code" ? <code key={i} className="bg-inset px-1 font-mono text-[13px]">{p.text}</code> : <span key={i}>{p.text}</span>)}</>;
}

export function ReleaseNotes({ version, onBack }: { version: string | null; onBack: () => void }) {
  const [picked, setPicked] = useState(ALL[0]?.version ?? "");
  const current = useMemo(() => ALL.find((r) => r.version === picked) ?? ALL[0], [picked]);
  const installed = (r: Release) => r.version === version;

  return (
    <div className="@container flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex min-h-[72px] shrink-0 items-center gap-5 border-b-2 border-line-strong bg-surface-1 px-5 py-2">
        <button type="button" onClick={onBack} aria-label="Back to the projects" className="px-btn px-btn-paper flex items-center gap-1.5 px-2">
          <svg width="20" height="20" viewBox="0 0 16 16" aria-hidden="true" className="shrink-0 text-text-secondary">
            <path d="M10 3 L5 8 L10 13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter" />
          </svg>
          <span className="text-[18px] leading-[26px] font-bold">Back</span>
        </button>
        <h1 className="m-0 text-[26px] leading-9 font-bold">Release notes</h1>
      </header>

      {!current ? (
        <p className="m-0 px-8 py-8 text-[14px] leading-5 text-text-tertiary">There are no release notes in this copy of Kona.</p>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-8 py-6 @3xl:flex-row @3xl:gap-10 @3xl:overflow-hidden">
          <div className="@3xl:hidden">
            <Select ariaLabel="Version" value={current.version} onChange={setPicked}
              options={ALL.map((r) => ({ value: r.version, label: r.version, hint: installed(r) ? `${r.date} · Installed` : r.date }))} />
          </div>
          <nav aria-label="Versions" className="hidden w-[380px] shrink-0 flex-col gap-2 overflow-y-auto pr-2 @3xl:flex">
            {ALL.map((r) => {
              const on = r.version === current.version;
              return (
                <button key={r.version} type="button" aria-pressed={on} onClick={() => setPicked(r.version)} className={`px-btn px-btn-paper flex w-full shrink-0 flex-col items-start gap-0.5 px-2 py-1 text-left ${on ? "px-on" : ""}`}>
                  <span className="flex items-baseline gap-3">
                    <span className="text-[22px] leading-7 font-bold">{r.version}</span>
                    <span className="font-mono text-[12px] leading-5 text-text-tertiary">{r.date}</span>
                    {installed(r) && <span className="flex items-center gap-1.5 font-sans text-[13px] leading-5 font-normal text-text-secondary"><Glyph state="done" size={14} />Installed</span>}
                  </span>
                  <span className="line-clamp-2 font-sans text-[13px] leading-5 font-normal text-text-secondary">{r.summary}</span>
                </button>
              );
            })}
          </nav>
          <article aria-label={`Kona ${current.version}`} className="flex min-w-0 flex-1 flex-col gap-4 @3xl:overflow-y-auto @3xl:pr-2">
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h2 className="m-0 text-[34px] leading-10 font-bold">{current.version}</h2>
              <span className="font-mono text-[13px] leading-5 text-text-tertiary">{current.date}</span>
              {installed(current) && <span className="flex items-center gap-1.5 text-[14px] leading-5 text-text-secondary"><Glyph state="done" size={16} />Installed</span>}
            </div>
            {current.summary && <p className="m-0 text-[17px] leading-7 font-bold"><Inline text={current.summary} /></p>}
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {current.bullets.map((b, i) => (
                <li key={i} className="relative pl-5 text-[15px] leading-6 text-text-secondary before:absolute before:top-[9px] before:left-0 before:h-1.5 before:w-1.5 before:bg-brand">
                  {b.lead && <b className="text-text">{b.lead} </b>}<Inline text={b.text} />
                </li>
              ))}
            </ul>
          </article>
        </div>
      )}
    </div>
  );
}

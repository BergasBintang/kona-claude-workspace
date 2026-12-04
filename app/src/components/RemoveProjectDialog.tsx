// Removing a project from Kona. By default Kona only forgets it (the folder, the conversations and the costs stay, so adding it again brings everything back).
// Two choices erase what Kona keeps for it; neither ever deletes the project's own code and files.
import { useState } from "react";
import { removeProject, type Project } from "../lib/api";
import { Button } from "./ui";
import { Confirm } from "./Confirm";

export function RemoveProjectDialog({ project, onDone, onCancel }: { project: Project; onDone: (id: string) => void; onCancel: () => void }) {
  const [data, setData] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const here = !project.missing; // a folder that is gone has no .kona folder to erase
  const go = () => {
    setBusy(true); setError(null);
    removeProject(project.id, data, here && hidden).then(() => onDone(project.id)).catch((e) => { setError(String(e)); setBusy(false); });
  };
  return (
    <Confirm title={`Remove ${project.name} from Kona?`} confirmLabel={data || hidden ? "Remove and erase" : "Remove it"} danger busy={busy} error={error} onConfirm={go} onCancel={onCancel}>
      <p className="m-0">Kona forgets this project. Its code and files are never deleted.</p>
      <div className="flex flex-col items-start gap-2" role="group" aria-label="What else to erase">
        <Button variant="quiet" small on={data} aria-pressed={data} onClick={() => setData(!data)}>Also erase its conversations and costs</Button>
        {here && <Button variant="quiet" small on={hidden} aria-pressed={hidden} onClick={() => setHidden(!hidden)}>Also erase its .kona folder (tickets and notes)</Button>}
      </div>
      <p className="m-0">{data || hidden
        ? `${[data && "Its History and cost figures", hidden && "The tickets and brain notes in its .kona folder"].filter(Boolean).join(" and ")} will be deleted for good.`
        : "The history, the costs and the .kona folder stay, and adding the project again brings them back."}</p>
    </Confirm>
  );
}

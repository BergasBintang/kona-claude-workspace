// "Close Kona?": asked in Kona's own dialog when the window is closed while conversations are open (the window event in lib.rs sends `close-asked`).
// The page answers `close_ack` at once, so the system's dialog is only the fallback for a page that has stopped.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Confirm } from "./Confirm";

export function CloseAsk() {
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    const off = listen<number>("close-asked", (e) => { setOpen(e.payload); void invoke("close_ack"); });
    return () => { void off.then((f) => f()); };
  }, []);
  if (open === null) return null;
  return (
    <Confirm title="Close Kona?" confirmLabel="Close anyway" cancelLabel="Keep Kona open" danger onCancel={() => setOpen(null)} onConfirm={() => void invoke("close_now")}>
      <p className="m-0">{open === 1 ? "1 conversation is open. Closing Kona ends it." : `${open} conversations are open. Closing Kona ends them.`}</p>
      <p className="m-0">A conversation that is only waiting can be picked up again from Earlier, but a reply that is still being written is lost.</p>
    </Confirm>
  );
}

import { REPORT_REASONS } from "@helloji/shared-config";
import type { ReportReason } from "@helloji/shared-types";
import { Button, Checkbox, Dialog, Field, Textarea, toast } from "@helloji/ui";
import { useState } from "react";
import { api, messageOf } from "../../services/api";
import { socket } from "../../services/socket";
import { report, useChat } from "../../stores/chat";

export function ReportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const matchId = useChat((s) => s.match?.matchId ?? s.lastMatchId), isText = useChat((s) => s.mode === "text");
  const [reason, setReason] = useState<ReportReason | null>(null), [details, setDetails] = useState(""), [block, setBlock] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (!reason || !matchId) return setError("Choose what happened.");
    setBusy(true); setError(null);
    const p = { matchId, reason, details: details || undefined, block };
    try {
      if (socket.connected) await report(p); else await api.post("/reports", p);
      toast(block ? "Report sent. You won't be matched with them again." : "Report sent. Thank you.");
      setReason(null); setDetails(""); onClose();
    } catch (e) { setError(messageOf(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="What happened?" description="This ends the conversation. They won't be told it was you.">
      <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div role="radiogroup" aria-label="Reason" className="grid gap-1.5">
          {(Object.entries(REPORT_REASONS) as [ReportReason, string][]).map(([k, label]) => (
            <label key={k} className="flex items-center gap-3 rounded-sm border border-line px-4 py-2.5 has-checked:border-brand has-checked:bg-raised has-focus-visible:outline-3 has-focus-visible:outline-glow">
              <input type="radio" name="reason" className="size-4 accent-brand" checked={reason === k} onChange={() => setReason(k)} />{label}
            </label>
          ))}
        </div>
        <Field label="Anything else? (optional)" hint={isText ? "We'll include the last few messages, encrypted, for up to 30 days." : "We don't have a recording, so describe what you saw or heard. Any text messages from the call are included for up to 30 days."}>{(p) => <Textarea {...p} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} />}</Field>
        <Checkbox checked={block} onChange={setBlock}>Never match me with them again</Checkbox>
        {error && <p role="alert" className="text-bad">{error}</p>}
        <Button type="submit" variant="danger" busy={busy}>Send report</Button>
      </form>
    </Dialog>
  );
}

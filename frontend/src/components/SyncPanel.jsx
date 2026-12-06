import { CloudOff, RefreshCw, Wifi, X } from "lucide-react";
import { dismiss, syncAll, useOnline, useQueue } from "@/lib/offline";
import { Badge, Btn, Card } from "@/components/kit";

export const OnlineBadge = () => {
  const on = useOnline();
  const pending = useQueue().filter((x) => x.status === "pending").length;
  return (
    <span data-testid="online-indicator" className={`hidden items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold sm:inline-flex ${on ? "bg-emerald-50 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>
      {on ? <Wifi className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5" />}{on ? "Online" : "Offline"}{pending ? ` · ${pending} to sync` : ""}
    </span>
  );
};

export default function SyncPanel() {
  const on = useOnline();
  const q = useQueue();
  if (!q.length) return <p className="text-xs text-[#5C6B62]" data-testid="sync-empty">Offline-ready: if the connection drops, records are saved on this device and synced automatically when you are back online.</p>;
  return (
    <Card title="Field sync queue" subtitle={on ? "Online - pending records sync automatically" : "Offline - records are kept safely on this device"} testid="sync-panel"
      action={<Btn variant="soft" className="px-3 py-1.5 text-xs" onClick={syncAll} disabled={!on} data-testid="sync-now-button"><RefreshCw className="h-3.5 w-3.5" />Sync now</Btn>}>
      <ul className="space-y-2 text-sm">
        {q.map((x) => (
          <li key={x.id} className="flex items-center gap-2 rounded-lg bg-[#F4F6F5] px-3 py-2" data-testid={`sync-item-${x.status}`}>
            <Badge value={x.status === "synced" ? (x.duplicate ? "Synced (duplicate merged)" : "Synced") : x.status === "conflict" ? "Conflict" : "Pending"} tone={x.status === "synced" ? "green" : x.status === "conflict" ? "red" : "amber"} />
            <span className="flex-1">{x.label}{x.result ? ` → ${x.result}` : ""}{x.error ? ` - ${x.error}` : ""} <span className="text-xs text-[#5C6B62]">{x.created_at.slice(0, 16).replace("T", " ")}</span></span>
            {x.status !== "pending" && <button onClick={() => dismiss(x.id)} aria-label="Dismiss" data-testid="sync-dismiss"><X className="h-4 w-4" /></button>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

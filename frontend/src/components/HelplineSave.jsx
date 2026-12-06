import { useEffect, useState } from "react";
import { CheckCircle2, Headset, Phone } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const NAMES = { farmer: "CropShield Farmer Support", insurance: "CropShield Insurance Support" };

async function saveContact(type) {
  const { data } = await api.get("/helpline/vcard", { params: { type, site: window.location.origin }, responseType: "blob" });
  const file = new File([data], `${NAMES[type].replace(/ /g, "-")}.vcf`, { type: "text/vcard" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: NAMES[type] }); return; } catch (e) { if (e?.name === "AbortError") return; }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement("a"), { href: url, download: file.name });
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}

export function HelplineDialog({ open, onClose, type = "farmer", welcome = false }) {
  const [info, setInfo] = useState(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => { if (open) { setMsg(""); setErr(""); api.get("/helpline/public").then((r) => setInfo(r.data)).catch(() => setInfo({ configured: false })); } }, [open]);
  const save = async () => {
    setErr("");
    try { await saveContact(type); setMsg("Contact card created. Open the downloaded .vcf file (or choose your Contacts app) to add it to your phone."); }
    catch (e) { setErr(e.response?.data instanceof Blob ? "The helpline number has not been configured yet." : errMsg(e)); }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-2xl" data-testid="helpline-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display text-xl"><Headset className="h-5 w-5 text-[#133E2B]" />{welcome ? "Welcome to CropShield!" : "Save helpline contact"}</DialogTitle>
          <DialogDescription>{welcome ? "Save our official helpline number in your mobile contacts for future assistance." : "Keep the official CropShield helpline in your phone contacts."}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1 rounded-xl bg-[#F4F6F5] p-4" data-testid="helpline-details">
          <div className="font-semibold text-[#18241D]">{NAMES[type]}</div>
          {info?.configured ? (
            <>
              <div className="flex items-center gap-2 text-lg font-semibold text-[#133E2B]" data-testid="helpline-number"><Phone className="h-4 w-4" />{info.number}</div>
              {info.email && <div className="text-sm text-[#5C6B62]" data-testid="helpline-email">{info.email}</div>}
              {info.website && <div className="text-sm text-[#5C6B62]">{info.website}</div>}
            </>
          ) : info && <div className="text-sm text-amber-800" data-testid="helpline-unconfigured">The helpline number has not been set by an administrator yet.</div>}
        </div>
        {msg && <div className="flex items-start gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900" data-testid="helpline-success"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />{msg}</div>}
        {err && <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800" data-testid="helpline-error">{err}</div>}
        <div className="flex flex-col gap-2 sm:flex-row">
          <button onClick={save} disabled={!info?.configured} data-testid="helpline-save-button" className="flex-1 rounded-xl bg-[#133E2B] px-4 py-3 text-base font-semibold text-white hover:brightness-110 disabled:opacity-50">Save Contact</button>
          <button onClick={onClose} data-testid="helpline-skip-button" className="rounded-xl border border-[#D5DED9] px-4 py-3 text-sm font-semibold text-[#5C6B62] hover:bg-[#F4F6F5]">{welcome ? "Skip for now" : "Close"}</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

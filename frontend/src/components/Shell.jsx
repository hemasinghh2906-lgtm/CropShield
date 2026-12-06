import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Bell, Headset, LogOut, Menu, Search, X } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";
import { PORTALS } from "@/lib/portals";
import { Logo } from "@/components/Logo";
import { useLang } from "@/lib/i18n";
import { OnlineBadge } from "@/components/SyncPanel";
import { HelplineDialog } from "@/components/HelplineSave";

function SideNav({ role, onNavigate }) {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const { t } = useLang();
  const [help, setHelp] = useState(false);
  const p = PORTALS[role];
  const label = (l) => (role === "farmer" ? t(l) : l);
  return (
    <div className="flex h-full flex-col justify-between bg-[#0B261A] text-white">
      <div>
        <div className="flex items-center gap-2.5 border-b border-white/10 px-5 py-4">
          <Logo className="h-8 w-8" />
          <div>
            <div className="font-display text-lg font-bold leading-none">Crop<span className="text-[#7FC29B]">Shield</span></div>
            <div className="mt-1 text-[11px] uppercase tracking-[0.18em] text-emerald-200/80">{p.emoji} {role === "farmer" ? t("farmer_portal") : p.name}</div>
          </div>
        </div>
        <nav className="space-y-1 p-3" data-testid="sidebar-nav">
          {p.nav.filter((n) => !n.headOnly || user?.is_institution_head).map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} onClick={onNavigate} data-testid={`nav-${n.to.split("/").pop() || "overview"}`}
              className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${isActive ? "bg-[#4E8D68]/25 text-white shadow-[inset_3px_0_0_#F9A825]" : "text-emerald-50/80 hover:bg-white/5 hover:text-white"}`}>
              <n.icon className="h-[18px] w-[18px] shrink-0" /> <span className={role === "farmer" ? "text-base" : ""}>{label(n.label)}</span>
            </NavLink>
          ))}
        </nav>
      </div>
      <div className="border-t border-white/10 p-4">
        <div className="mb-3 flex cursor-pointer items-center gap-3 rounded-xl p-1 hover:bg-white/5" data-testid="sidebar-profile" onClick={() => { nav("/profile"); onNavigate?.(); }} title="My profile">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#4E8D68] font-display font-semibold">{user?.name?.[0]}</div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{user?.name}</div>
            <div className="truncate text-xs text-emerald-200/80">{user?.employee_id || user?.farmer_id} · {user?.institution?.code || t("farmer")}</div>
          </div>
        </div>
        {(role === "farmer" || role === "insurance") && (
          <button data-testid="save-helpline-button" onClick={() => { setHelp(true); onNavigate?.(); }} className="mb-2 flex w-full items-center justify-center gap-2 rounded-xl bg-[#4E8D68]/30 px-3 py-2 text-sm font-semibold text-emerald-50 transition-colors hover:bg-[#4E8D68]/50">
            <Headset className="h-4 w-4" /> Save Helpline Contact
          </button>
        )}
        <HelplineDialog open={help} onClose={() => setHelp(false)} type={role === "farmer" ? "farmer" : "insurance"} />
        <button data-testid="logout-button" onClick={async () => { await logout(); nav("/"); }}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 px-3 py-2 text-sm font-semibold text-emerald-50 transition-colors hover:bg-white/10">
          <LogOut className="h-4 w-4" /> {role === "farmer" ? t("logout") : "Logout"}
        </button>
      </div>
    </div>
  );
}

function BellButton({ role }) {
  const [count, setCount] = useState(0);
  const nav = useNavigate();
  const loc = useLocation();
  const b = PORTALS[role].bell;
  useEffect(() => {
    let live = true;
    api.get(b.url).then((r) => { if (live) setCount(b.count(r.data || [])); }).catch(() => {});
    return () => { live = false; };
  }, [loc.pathname, b]);
  return (
    <button data-testid="header-notifications-button" onClick={() => nav(b.to)} title={`${count} ${b.label}`}
      className="relative rounded-full border border-[#E2E8E5] p-2 text-[#133E2B] transition-colors hover:bg-[#EAF4EE]">
      <Bell className="h-4 w-4" />
      {count > 0 && <span data-testid="header-notifications-count" className="absolute -right-1 -top-1 min-w-[18px] rounded-full bg-[#C62828] px-1 text-center text-[10px] font-bold leading-[18px] text-white">{count}</span>}
    </button>
  );
}

export default function Shell({ role }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const nav = useNavigate();
  const { lang, setLang, t } = useLang();
  const p = PORTALS[role];
  if (!user || user.role !== role) return null;
  return (
    <div className="h-screen overflow-hidden bg-[#F4F6F5]">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[260px] md:block" data-testid="fixed-sidebar"><SideNav role={role} /></aside>
      {open && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-[270px]"><SideNav role={role} onNavigate={() => setOpen(false)} /></div>
          <button className="absolute right-4 top-4 rounded-full bg-white p-2" onClick={() => setOpen(false)} aria-label="Close menu"><X className="h-4 w-4" /></button>
        </div>
      )}
      <header data-testid="fixed-header" className="fixed left-0 right-0 top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-[#E2E8E5] bg-white/95 px-4 backdrop-blur-md md:left-[260px] md:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <button className="rounded-lg p-2 md:hidden" onClick={() => setOpen(true)} data-testid="mobile-menu-button" aria-label="Open menu"><Menu className="h-5 w-5" /></button>
          {p.searchTo ? (
            <form className="relative w-full max-w-md" onSubmit={(e) => { e.preventDefault(); nav(`${p.searchTo}?q=${encodeURIComponent(q)}`); }}>
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5C6B62]" />
              <input data-testid="header-search-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={role === "government" ? "Search village, taluka, gram panchayat…" : "Search farmer, Farmer ID, Farm ID, village…"}
                className="w-full rounded-full border border-[#E2E8E5] bg-[#F4F6F5] py-2 pl-9 pr-3 text-sm outline-none focus:border-[#4E8D68]" />
            </form>
          ) : (
            <div className="font-display text-lg font-semibold text-[#133E2B]">{t("namaste")}, {user.name.split(" ")[0]}</div>
          )}
        </div>
        <div className="flex items-center gap-2">
          {role !== "farmer" && <OnlineBadge />}
          {role === "farmer" && (
            <select data-testid="header-language-select" value={lang} onChange={(e) => setLang(e.target.value)} className="rounded-full border border-[#E2E8E5] bg-white px-3 py-1.5 text-sm font-semibold">
              <option value="hi">हिन्दी</option><option value="mr">मराठी</option><option value="en">English</option>
            </select>
          )}
          <BellButton role={role} />
          <div className="hidden items-center gap-2 rounded-full border border-[#E2E8E5] py-1 pl-1 pr-3 sm:flex" data-testid="header-profile">
            <span className="flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold text-white" style={{ background: p.accent }}>{user.name[0]}</span>
            <span className="max-w-[140px] truncate text-sm font-medium">{user.name}</span>
          </div>
        </div>
      </header>
      <main className="thin-scroll h-screen overflow-y-auto pt-16 md:ml-[260px]" data-testid="main-scroll">
        <div className="mx-auto max-w-[1400px] p-4 md:p-8"><Outlet /></div>
      </main>
    </div>
  );
}

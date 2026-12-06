import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { motion, useMotionValue, useScroll, useSpring, useTransform } from "framer-motion";
import Lenis from "lenis";
import { ArrowDown, ArrowUpRight, Satellite } from "lucide-react";
import { Wordmark } from "@/components/Logo";

const PORTAL_CARDS = [
  { id: "insurance", emoji: "🛡️", name: "Insurance Portal", tint: "#133E2B" },
  { id: "bank", emoji: "🏦", name: "Bank Portal", tint: "#1565C0" },
  { id: "government", emoji: "⚖️", name: "Government Portal", tint: "#8A5A12" },
  { id: "farmer", emoji: "👨‍🌾", name: "Farmer Portal", tint: "#2E7D32" },
];
const LINES = ["Every field,", "watched from orbit.", "Every farmer,", "protected."];
const RIBBON = ["Sentinel-2 optical · NDVI", "Sentinel-1 radar · flood watch", "Nashik grape & onion belt", "Hindi · मराठी voice calls", "Damage alert → consent → claim", "Open-Meteo 4-day forecast"];

function Hero() {
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const y = useTransform(scrollYProgress, [0, 1], ["0%", "18%"]);
  const mx = useMotionValue(0), my = useMotionValue(0);
  const rx = useSpring(useTransform(my, [-0.5, 0.5], [8, -8]), { stiffness: 80, damping: 15 });
  const ry = useSpring(useTransform(mx, [-0.5, 0.5], [-10, 10]), { stiffness: 80, damping: 15 });
  const onMove = (e) => { const r = e.currentTarget.getBoundingClientRect(); mx.set((e.clientX - r.left) / r.width - 0.5); my.set((e.clientY - r.top) / r.height - 0.5); };
  return (
    <section ref={ref} onMouseMove={onMove} className="grain relative overflow-hidden bg-[#0B261A] text-white" data-testid="landing-hero">
      <div className="relative z-10 mx-auto grid max-w-7xl gap-12 px-5 pb-20 pt-28 sm:px-8 lg:grid-cols-[1.15fr_1fr] lg:pb-28 lg:pt-36">
        <div>
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }}
            className="mb-8 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.2em] text-emerald-100">
            <span className="h-2 w-2 animate-pulse rounded-full bg-[#F9A825]" /> Satellite crop intelligence · Nashik, Maharashtra
          </motion.div>
          <h1 className="font-display text-4xl font-semibold leading-[1.02] tracking-tight sm:text-5xl lg:text-6xl xl:text-7xl" data-testid="hero-heading">
            {LINES.map((l, i) => (
              <span key={l} className="block overflow-hidden pb-1">
                <motion.span className={`block ${i % 2 ? "text-[#A7E3BF]" : ""}`} initial={{ y: "105%" }} animate={{ y: 0 }} transition={{ duration: 0.9, delay: 0.15 + i * 0.12, ease: [0.22, 1, 0.36, 1] }}>{l}</motion.span>
              </span>
            ))}
          </h1>
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.8, duration: 0.8 }} className="mt-8 max-w-lg text-base leading-relaxed text-emerald-50/85 md:text-lg">
            CropShield links insurers, banks and the agriculture department to one shared, satellite-monitored farm registry — and reaches farmers by SMS and voice call in Hindi and Marathi.
          </motion.p>
          <motion.a href="#portals" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1 }} data-testid="hero-choose-portal-link"
            className="group mt-10 inline-flex items-center gap-3 rounded-full bg-[#F9A825] px-6 py-3.5 text-sm font-bold text-[#0B261A] transition-transform hover:-translate-y-0.5">
            Choose your portal <ArrowDown className="h-4 w-4 transition-transform group-hover:translate-y-0.5" />
          </motion.a>
        </div>
        <motion.div style={{ rotateX: rx, rotateY: ry, transformPerspective: 1100 }} initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 1.1, delay: 0.3 }} className="relative mx-auto w-full max-w-[520px]">
          <div className="relative aspect-[4/5] overflow-hidden rounded-[2rem] shadow-2xl ring-1 ring-white/10" style={{ clipPath: "polygon(0 6%, 94% 0, 100% 94%, 6% 100%)" }}>
            <motion.img style={{ y, scale: 1.2 }} src="/img/hero.jpg" alt="Aerial view of patchwork farm fields" className="h-full w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B261A]/70 via-transparent to-transparent" />
            <div className="scanline absolute inset-x-0 top-0 h-1/3 bg-gradient-to-b from-transparent via-[#A7E3BF]/20 to-transparent" />
            <div className="absolute bottom-6 left-6 right-6 rounded-2xl border border-white/15 bg-[#0B261A]/60 p-4 backdrop-blur-xl" style={{ transform: "translateZ(40px)" }}>
              <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.18em] text-emerald-100"><span className="flex items-center gap-1.5"><Satellite className="h-3.5 w-3.5" /> Sentinel-2 · NDVI</span><span>Demo</span></div>
              <div className="mt-2 flex items-end justify-between">
                <div className="font-display text-3xl font-semibold">0.31 <span className="text-sm font-normal text-red-200">▼ 55%</span></div>
                <div className="text-right text-xs text-emerald-50/80">FARM-NSK-0001<br />Pimpalgaon Baswant</div>
              </div>
            </div>
          </div>
          <svg viewBox="0 0 200 200" className="orbit pointer-events-none absolute -right-10 -top-10 h-40 w-40 opacity-80" aria-hidden="true">
            <circle cx="100" cy="100" r="90" fill="none" stroke="#A7E3BF" strokeOpacity=".4" strokeDasharray="2 6" />
            <circle cx="190" cy="100" r="6" fill="#F9A825" />
          </svg>
        </motion.div>
      </div>
    </section>
  );
}

function Ribbon() {
  const items = [...RIBBON, ...RIBBON];
  return (
    <div className="overflow-hidden border-y border-[#133E2B]/10 bg-[#EAF4EE] py-5" data-testid="landing-marquee">
      <div className="marquee-track flex w-max gap-12 whitespace-nowrap font-display text-xl text-[#133E2B] sm:text-2xl">
        {items.map((t, i) => <span key={i} className="flex items-center gap-12">{t}<span className="text-[#F9A825]">✦</span></span>)}
      </div>
    </div>
  );
}

function Portals() {
  return (
    <section id="portals" className="bg-[#F4F6F5] px-5 py-24 sm:px-8 lg:py-32" data-testid="portal-selection">
      <div className="mx-auto max-w-3xl text-center">
        <motion.h2 initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.15 }} transition={{ duration: 0.7 }}
          className="font-display text-4xl font-semibold tracking-tight text-[#133E2B] sm:text-5xl lg:text-6xl" data-testid="choose-portal-heading">Choose Your Portal</motion.h2>
        <div className="mx-auto mt-14 grid max-w-2xl grid-cols-2 gap-3 sm:gap-7">
          {PORTAL_CARDS.map((p, i) => (
            <motion.div key={p.id} initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.15 }} transition={{ duration: 0.6, delay: i * 0.08 }}>
              <Link to={`/login/${p.id}`} data-testid={`portal-card-${p.id}`}
                className="group relative flex aspect-square flex-col items-center justify-center gap-3 overflow-hidden rounded-3xl border border-[#E2E8E5] bg-white px-2 text-center transition-[transform,box-shadow,border-color] duration-300 hover:-translate-y-1 hover:border-[#133E2B] hover:shadow-[0_24px_48px_-24px_rgba(19,62,43,0.45)] sm:aspect-[4/3] sm:gap-4">
                <span className="absolute inset-x-0 bottom-0 h-1 origin-left scale-x-0 transition-transform duration-500 group-hover:scale-x-100" style={{ background: p.tint }} />
                <span className="text-5xl transition-transform duration-300 group-hover:scale-110 sm:text-6xl" aria-hidden="true">{p.emoji}</span>
                <span className="font-display text-base font-semibold text-[#18241D] sm:text-2xl">{p.name}</span>
                <ArrowUpRight className="absolute right-5 top-5 h-5 w-5 text-[#4E8D68] opacity-0 transition-opacity group-hover:opacity-100" />
              </Link>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function Landing() {
  useEffect(() => {
    const lenis = new Lenis({ duration: 1.1 });
    let id;
    const raf = (t) => { lenis.raf(t); id = requestAnimationFrame(raf); };
    id = requestAnimationFrame(raf);
    return () => { cancelAnimationFrame(id); lenis.destroy(); };
  }, []);
  return (
    <div className="min-h-screen bg-[#F4F6F5]">
      <header className="absolute inset-x-0 top-0 z-20 mx-auto flex max-w-7xl items-center justify-between px-5 py-5 sm:px-8">
        <Wordmark dark />
        <a href="#portals" className="rounded-full border border-white/20 bg-white/5 px-4 py-2 text-sm font-semibold text-white backdrop-blur transition-colors hover:bg-white/15" data-testid="header-portals-link">Portals</a>
      </header>
      <Hero />
      <Ribbon />
      <Portals />
      <footer className="border-t border-[#E2E8E5] bg-white px-5 py-8 text-center text-xs text-[#5C6B62]">
        CropShield hackathon prototype · Demonstration data is synthetic · Map data © OpenStreetMap, Esri, EOX Sentinel-2 cloudless
      </footer>
    </div>
  );
}

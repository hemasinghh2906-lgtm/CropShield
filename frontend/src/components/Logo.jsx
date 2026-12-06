export const Logo = ({ className = "h-9 w-9" }) => (
  <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
    <path d="M32 4 8 12v18c0 15 10 25 24 30 14-5 24-15 24-30V12L32 4Z" fill="#133E2B" stroke="#7FC29B" strokeWidth="1.5" />
    <path d="M32 46c-8-4-12-11-11-21 8 0 13 4 11 21Z" fill="#7FC29B" />
    <path d="M32 46c8-4 12-11 11-21-8 0-13 4-11 21Z" fill="#4E8D68" />
    <circle cx="46" cy="14" r="4" fill="#F9A825" />
    <path d="M14 22a22 9 -20 0 1 40-6" fill="none" stroke="#F9A825" strokeWidth="2" strokeDasharray="3 3" />
  </svg>
);

export const Wordmark = ({ dark = false }) => (
  <div className="flex items-center gap-2.5" data-testid="brand-wordmark">
    <Logo />
    <span className={`font-display text-xl font-bold tracking-tight ${dark ? "text-white" : "text-[#133E2B]"}`}>
      Crop<span className="text-[#4E8D68]">Shield</span>
    </span>
  </div>
);

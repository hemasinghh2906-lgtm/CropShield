import { AlertTriangle, Banknote, Bell, Briefcase, CreditCard, FileText, HeartPulse, Home, LayoutDashboard, Map, MapPin, Satellite, ShieldCheck, Sprout, UserPlus, Users, CloudSun, BadgeCheck } from "lucide-react";

export const PORTALS = {
  insurance: {
    name: "Insurance Portal", emoji: "🛡️", accent: "#133E2B", searchTo: "/insurance/satellite",
    nav: [
      { to: "/insurance", label: "Overview", icon: LayoutDashboard, end: true },
      { to: "/insurance/farmers", label: "Farmers", icon: Users },
      { to: "/insurance/mapping", label: "Farm Mapping", icon: MapPin },
      { to: "/insurance/satellite", label: "Satellite Monitoring", icon: Satellite },
      { to: "/insurance/alerts", label: "Damage Alerts", icon: AlertTriangle },
      { to: "/insurance/claims", label: "Claims & Payments", icon: CreditCard },
      { to: "/insurance/pilot", label: "Pilot Farmers", icon: BadgeCheck },
      { to: "/insurance/membership", label: "Membership Management", icon: Users, headOnly: true },
      { to: "/insurance/notifications", label: "Notifications", icon: Bell },
    ],
    bell: { url: "/insurance/alerts", count: (d) => d.filter((a) => a.status === "Open").length, to: "/insurance/alerts", label: "open damage alerts" },
  },
  bank: {
    name: "Bank Portal", emoji: "🏦", accent: "#1565C0", searchTo: "/bank/verification",
    nav: [
      { to: "/bank", label: "Overview", icon: LayoutDashboard, end: true },
      { to: "/bank/loans", label: "Loan Applications", icon: FileText },
      { to: "/bank/verification", label: "Farmer & Farm Verification", icon: BadgeCheck },
      { to: "/bank/active", label: "Active Loans", icon: Briefcase },
      { to: "/bank/membership", label: "Membership Management", icon: Users, headOnly: true },
      { to: "/bank/notifications", label: "Notifications", icon: Bell },
    ],
    bell: { url: "/bank/loans", count: (d) => d.filter((l) => ["Submitted", "Under Review", "Additional Verification Required"].includes(l.status)).length, to: "/bank/loans", label: "applications awaiting review" },
  },
  government: {
    name: "Government Portal", emoji: "⚖️", accent: "#8A5A12", searchTo: "/gov/village",
    nav: [
      { to: "/gov", label: "Overview", icon: LayoutDashboard, end: true },
      { to: "/gov/registration", label: "Farmer Registration", icon: UserPlus },
      { to: "/gov/land", label: "Land Verification & Regional Map", icon: Map },
      { to: "/gov/village", label: "Village Monitoring & Disaster Risk", icon: CloudSun },
      { to: "/gov/pilot", label: "Pilot Farmers", icon: BadgeCheck },
      { to: "/gov/membership", label: "Membership Management", icon: Users, headOnly: true },
      { to: "/gov/notifications", label: "Notifications", icon: Bell },
    ],
    bell: { url: "/gov/alerts", count: (d) => d?.regional?.length || 0, to: "/gov/notifications", label: "regional alerts" },
  },
  farmer: {
    name: "Farmer Portal", emoji: "👨‍🌾", accent: "#2E7D32",
    nav: [
      { to: "/farmer", label: "overview", icon: Home, end: true },
      { to: "/farmer/farm", label: "my_farm", icon: Sprout },
      { to: "/farmer/insurance", label: "insurance", icon: ShieldCheck },
      { to: "/farmer/loan", label: "loan", icon: Banknote },
      { to: "/farmer/health", label: "crop_health", icon: HeartPulse },
      { to: "/farmer/notifications", label: "notifications", icon: Bell },
    ],
    bell: { url: "/farmer/notifications", count: (d) => d.length, to: "/farmer/notifications", label: "messages" },
  },
};

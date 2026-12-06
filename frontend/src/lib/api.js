import axios from "axios";

const BASE = process.env.REACT_APP_BACKEND_URL;

export const api = axios.create({ baseURL: BASE ? `${BASE}/api` : "/api" });

api.interceptors.request.use((cfg) => {
  const t = localStorage.getItem("cs_token");
  if (t) cfg.headers.Authorization = `Bearer ${t}`;
  return cfg;
});

api.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err.response?.status === 401 && localStorage.getItem("cs_token") && !err.config.url.includes("/auth/login")) {
      const role = JSON.parse(localStorage.getItem("cs_user") || "{}")?.role;
      localStorage.removeItem("cs_token");
      localStorage.removeItem("cs_user");
      window.location.href = role ? `/login/${role}?expired=1` : "/";
    }
    return Promise.reject(err);
  },
);

export function errMsg(e) {
  const d = e?.response?.data?.detail;
  if (!d) return e?.message || "Something went wrong. Please try again.";
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return d.map((x) => x?.msg || JSON.stringify(x)).join(" ");
  return d.msg || String(d);
}

export const inr = (n) => (n == null ? "—" : `₹${Number(n).toLocaleString("en-IN")}`);
export const fdate = (s) => (s ? new Date(s).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");
export const ha = (n) => (n == null ? "—" : `${Number(n).toFixed(2)} ha`);

export const HEALTH_COLORS = {
  Healthy: "#2E7D32", Normal: "#4E8D68", "Moderate Stress": "#E65100", "Severe Stress": "#C62828", "Insufficient Data": "#7A869A",
};

export const STATUS_TONE = {
  Healthy: "green", Normal: "green", Active: "green", Approved: "green", Verified: "green", Delivered: "green", Completed: "green",
  "Payment Completed": "green", Reviewed: "blue", Submitted: "blue", "Under Review": "blue", "Payment Initiated": "blue", Open: "amber",
  "Moderate Stress": "amber", Draft: "grey", Pending: "amber", "Additional Verification Required": "amber", "Further Verification Required": "amber",
  "Physical Verification Requested": "amber", "Forwarded for Claim": "blue", "Severe Stress": "red", Rejected: "red", Failed: "red",
  High: "red", Medium: "amber", Low: "green", Moderate: "amber", "Insufficient Data": "grey", Initiated: "blue",
  "Farmer Consented - Claim Verification": "blue", "Farmer Declined Claim": "grey", "Callback Scheduled": "amber", "Farmer Requested Assistance": "amber",
};

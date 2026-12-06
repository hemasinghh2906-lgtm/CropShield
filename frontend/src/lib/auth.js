import { createContext, useContext, useEffect, useState } from "react";
import { api } from "@/lib/api";

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem("cs_user") || "null"); } catch { return null; }
  });
  useEffect(() => {
    if (!user) return undefined;
    const t = setInterval(() => { api.post("/auth/refresh").then((r) => localStorage.setItem("cs_token", r.data.token)).catch(() => {}); }, 30 * 60 * 1000);
    return () => clearInterval(t);
  }, [user]);
  const login = async (payload) => {
    const { data } = await api.post("/auth/login", payload);
    localStorage.setItem("cs_token", data.token);
    localStorage.setItem("cs_user", JSON.stringify(data.user));
    setUser(data.user);
    return data.user;
  };
  const refreshUser = async () => {
    const { data } = await api.get("/auth/me");
    localStorage.setItem("cs_user", JSON.stringify(data));
    setUser(data);
    return data;
  };
  const logout = async () => {
    try { await api.post("/auth/logout"); } catch { /* session may already be expired */ }
    localStorage.removeItem("cs_token");
    localStorage.removeItem("cs_user");
    setUser(null);
  };
  return <AuthCtx.Provider value={{ user, login, logout, refreshUser }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);

import { useEffect, useState } from "react";
import { api, errMsg } from "@/lib/api";

const KEY = "cs_sync_queue";
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } };
const write = (q) => { localStorage.setItem(KEY, JSON.stringify(q)); window.dispatchEvent(new Event("cs-queue")); };
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

export function enqueue(url, body, label) {
  const item = { id: uid(), url, body: { ...body, client_ref: body.client_ref || uid() }, label, status: "pending", created_at: new Date().toISOString(), attempts: 0 };
  write([...read(), item]);
  return item;
}

export async function submitOrQueue(url, body, label) {
  const payload = { ...body, client_ref: body.client_ref || uid() };
  if (!navigator.onLine) return { queued: true, item: enqueue(url, payload, label) };
  try { return { data: (await api.post(url, payload)).data }; } catch (e) {
    if (!e.response) return { queued: true, item: enqueue(url, payload, label) };
    throw e;
  }
}

let syncing = false;
export async function syncAll() {
  if (syncing || !navigator.onLine) return;
  syncing = true;
  const q = read();
  for (const it of q.filter((x) => x.status === "pending")) {
    it.attempts += 1;
    try {
      const { data } = await api.post(it.url, it.body);
      Object.assign(it, { status: "synced", result: data.id || data.farm_id, duplicate: !!data.synced_duplicate, synced_at: new Date().toISOString() });
    } catch (e) {
      if (e.response) Object.assign(it, { status: "conflict", error: errMsg(e) });
    }
  }
  write(q);
  syncing = false;
}

export const dismiss = (id) => write(read().filter((x) => x.id !== id));

export function useOnline() {
  const [on, setOn] = useState(navigator.onLine);
  useEffect(() => {
    const up = () => { setOn(true); syncAll(); };
    const down = () => setOn(false);
    window.addEventListener("online", up); window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);
  return on;
}

export function useQueue() {
  const [q, setQ] = useState(read);
  useEffect(() => { const h = () => setQ(read()); window.addEventListener("cs-queue", h); return () => window.removeEventListener("cs-queue", h); }, []);
  return q;
}

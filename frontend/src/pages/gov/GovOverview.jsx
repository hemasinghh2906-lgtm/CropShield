import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, CloudRain, Droplets, Leaf, Map as MapIcon, MapPinned, Siren, Users } from "lucide-react";
import { api, ha, HEALTH_COLORS } from "@/lib/api";
import { Badge, Card, DataTable, DemoTag, PageHeader } from "@/components/kit";
import OverviewBoard from "@/components/OverviewBoard";
import GeoMap from "@/components/GeoMap";
import { downloadCSV, ExportBtns, printReport } from "@/lib/exporting";

const LINE = ["#133E2B", "#4E8D68", "#F9A825", "#1565C0", "#E65100", "#C62828", "#8A5A12", "#7A869A", "#2E7D32", "#6D4C9E"];
const vCols = [{ key: "village", label: "Village" }, { key: "taluka", label: "Taluka" }, { key: "farmers", label: "Farmers" }, { key: "farms", label: "Farms" }, { key: "area_ha", label: "Area", render: (r) => ha(r.area_ha) }, { key: "avg_ndvi", label: "Avg NDVI" }, { key: "deviation_pct", label: "Rain dev.", render: (r) => `${r.deviation_pct > 0 ? "+" : ""}${r.deviation_pct}%` }, { key: "drought", label: "Drought", render: (r) => <Badge value={r.drought} /> }, { key: "flood", label: "Flood", render: (r) => <Badge value={r.flood} /> }];
const fCols = [{ key: "farm_id", label: "Farm ID" }, { key: "farmer", label: "Farmer" }, { key: "village", label: "Village" }, { key: "crop", label: "Crop" }, { key: "area_ha", label: "Area", render: (r) => ha(r.area_ha) }, { key: "health", label: "Condition", render: (r) => <Badge value={r.health} /> }];

export default function GovOverview() {
  const [d, setD] = useState(null);
  const [focus, setFocus] = useState(null);
  const [sel, setSel] = useState(null);
  const nav = useNavigate();
  useEffect(() => { api.get("/gov/overview").then((r) => setD(r.data)).catch(() => setD(false)); }, []);
  if (!d) return <p className="text-sm text-[#5C6B62]">{d === false ? "Could not load overview." : "Loading…"}</p>;
  const s = d.stats;
  const cards = [
    { key: "farmers", label: "Registered farmers", value: s.farmers, icon: Users }, { key: "villages", label: "Registered villages", value: s.villages, icon: MapPinned },
    { key: "area", label: "Monitored area", value: `${s.area} ha`, icon: MapIcon }, { key: "attention", label: "Farms need attention", value: s.attention, icon: AlertTriangle, tone: "#E65100" },
    { key: "conditions", label: "Crop condition classes", value: s.conditions, icon: Leaf }, { key: "drought", label: "Drought-risk regions", value: s.drought, icon: Droplets, tone: "#C62828" },
    { key: "flood", label: "Flood-risk regions", value: s.flood, icon: CloudRain, tone: "#1565C0" }, { key: "env_alerts", label: "Environmental alerts", value: s.env_alerts, icon: Siren, tone: "#E65100" },
  ];
  const columns = {
    farmers: [{ key: "farmer_id", label: "Farmer ID" }, { key: "farmer", label: "Name" }, { key: "village", label: "Village" }, { key: "taluka", label: "Taluka" }, { key: "language", label: "Language" }],
    villages: vCols, drought: vCols, flood: vCols, area: fCols, attention: fCols, conditions: [{ key: "category", label: "Condition" }, { key: "farms", label: "Farms" }],
    env_alerts: [{ key: "village", label: "Village" }, { key: "type", label: "Alert" }, { key: "level", label: "Level", render: (r) => <Badge value={r.level} /> }, { key: "detail", label: "Detail" }, { key: "basis", label: "Basis" }],
  };
  const villages = [...new Set(d.trend.flatMap((t) => Object.keys(t).filter((k) => k !== "month")))];
  const shownV = focus ? [focus] : villages;
  const onRow = (k, r) => (r.village_id ? nav(`/gov/village?v=${r.village_id}`) : r.farm_id ? nav(`/gov/land?q=${r.farm_id}`) : r.farmer_id ? nav(`/gov/land?farmer=${r.farmer_id}`) : r.village ? nav(`/gov/village?q=${r.village}`) : null);
  return (
    <div className="space-y-6">
      <PageHeader back={false} title="Government overview" subtitle="Nashik district agricultural & environmental monitoring · every card and chart is clickable">
        <ExportBtns testid="district-report" onCsv={() => downloadCSV("district-agri-risk", d.village_rows, [["village", "Village"], ["taluka", "Taluka"], ["farms", "Farms"], ["area_ha", "Area ha"], ["avg_ndvi", "Avg NDVI"], ["deviation_pct", "Rain deviation %"], ["drought", "Drought risk"], ["flood", "Flood risk"], ["stressed", "Stressed farms"]])}
          onPdf={() => printReport({ title: "Regional drought monitoring · Nashik district", reference: "Nashik district, Maharashtra", source: "Sentinel-2 NDVI (demo values), seasonal rainfall (demo record)", observed: d.trend.slice(-1)[0]?.month,
            assessment: `${d.lists.drought.length} village(s) at drought risk, ${d.lists.flood.length} at flood risk, ${d.stats.attention} farms need attention.`,
            sections: [{ title: "Villages", rows: d.village_rows.map((v) => [v.village, v.taluka, v.avg_ndvi, `${v.deviation_pct}%`, v.drought, v.flood]) }, { title: "Taluka crop health", rows: d.talukas.map((t) => [t.taluka, t.avg_ndvi, t.farms]) }] })} />
      </PageHeader>
      <OverviewBoard cards={cards} lists={d.lists} columns={columns} onRow={onRow} />
      <Card title="Vegetation health trend · monthly mean NDVI by village" subtitle="Click a village in the legend to isolate it · click again to show all" action={<DemoTag text="SYNTHETIC SENTINEL-2 VALUES" />} testid="gov-veg-trend">
        <div className="h-72"><ResponsiveContainer><LineChart data={d.trend}><CartesianGrid vertical={false} stroke="#EEF2EF" /><XAxis dataKey="month" /><YAxis domain={[0.2, 0.9]} /><Tooltip /><Legend onClick={(e) => setFocus(focus === e.dataKey ? null : e.dataKey)} wrapperStyle={{ cursor: "pointer", fontSize: 12 }} />
          {villages.map((v, i) => <Line key={v} dataKey={v} stroke={LINE[i % LINE.length]} strokeWidth={shownV.includes(v) ? 2.5 : 0.6} strokeOpacity={shownV.includes(v) ? 1 : 0.25} dot={false} />)}</LineChart></ResponsiveContainer></div>
      </Card>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Regional crop conditions" subtitle="Click a segment" testid="gov-conditions-chart"><div className="h-60"><ResponsiveContainer><PieChart><Pie data={d.conditions} dataKey="value" nameKey="name" innerRadius={50} outerRadius={85} cursor="pointer" onClick={(e) => setSel({ t: "cond", v: e.name })}>{d.conditions.map((c) => <Cell key={c.name} fill={HEALTH_COLORS[c.name]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer></div></Card>
        <Card title="Village-level crop condition (avg NDVI)" subtitle="Click a bar" testid="gov-village-chart"><div className="h-60"><ResponsiveContainer><BarChart data={d.village_rows} layout="vertical"><XAxis type="number" domain={[0, 1]} /><YAxis type="category" dataKey="village" width={115} tick={{ fontSize: 11 }} /><Tooltip /><Bar dataKey="avg_ndvi" radius={[0, 6, 6, 0]} cursor="pointer" onClick={(e) => setSel({ t: "village", v: e.village })}>{d.village_rows.map((v) => <Cell key={v.village} fill={v.avg_ndvi < 0.45 ? "#E65100" : "#4E8D68"} />)}</Bar></BarChart></ResponsiveContainer></div></Card>
        <Card title="Taluka-wise crop health · Nashik district" subtitle="Click a bar" testid="gov-taluka-chart"><div className="h-60"><ResponsiveContainer><BarChart data={d.talukas}><CartesianGrid vertical={false} stroke="#EEF2EF" /><XAxis dataKey="taluka" tick={{ fontSize: 10 }} /><YAxis domain={[0, 1]} /><Tooltip /><Bar dataKey="avg_ndvi" fill="#133E2B" radius={[6, 6, 0, 0]} cursor="pointer" onClick={(e) => setSel({ t: "taluka", v: e.taluka })} /></BarChart></ResponsiveContainer></div></Card>
      </div>
      {sel && <Card title={`Farms · ${sel.v}`} action={<button className="text-sm font-semibold text-[#4E8D68]" onClick={() => setSel(null)} data-testid="gov-clear-selection">Clear</button>} testid="gov-chart-selection">
        <DataTable testid="gov-selection-table" rowKey="farm_id" columns={fCols} onRow={(r) => nav(`/gov/land?q=${r.farm_id}`)} rows={d.lists.area.filter((f) => (sel.t === "cond" ? f.health === sel.v : sel.t === "village" ? f.village === sel.v : d.map.find((m) => m.farm_id === f.farm_id) && d.village_rows.find((v) => v.village === f.village)?.taluka === sel.v))} />
      </Card>}
      <Card title="Agricultural region map · Nashik district" subtitle="Farm parcels coloured by condition; dots are village centres (red = drought risk, blue = flood risk)" testid="gov-map-card">
        <GeoMap farms={d.map} height={460} onSelect={(f) => nav(`/gov/land?q=${f.farm_id}`)} villages={d.village_rows.map((v) => ({ ...v, color: v.drought !== "Low" ? "#C62828" : v.flood !== "Low" ? "#1565C0" : "#133E2B" }))} onVillage={(v) => nav(`/gov/village?v=${v.village_id}`)} />
      </Card>
    </div>
  );
}

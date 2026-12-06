const Z = 16;
const TILE = "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g";

const proj = (lon, lat) => {
  const n = 256 * 2 ** Z;
  const s = Math.sin((lat * Math.PI) / 180);
  return [((lon + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
};

export function ndviColor(v) {
  if (v == null) return "#7A869A";
  const stops = [[0.1, [165, 0, 38]], [0.3, [244, 109, 67]], [0.45, [254, 224, 139]], [0.6, [145, 207, 96]], [0.8, [26, 152, 80]]];
  if (v <= stops[0][0]) return "rgb(165,0,38)";
  for (let i = 1; i < stops.length; i++) {
    if (v <= stops[i][0]) {
      const [a, ca] = stops[i - 1], [b, cb] = stops[i];
      const t = (v - a) / (b - a);
      return `rgb(${ca.map((c, j) => Math.round(c + (cb[j] - c) * t)).join(",")})`;
    }
  }
  return "rgb(26,152,80)";
}

const FILTERS = {
  optical: "none", ndvi: "grayscale(0.85) brightness(0.55)", radar: "grayscale(1) contrast(1.7) brightness(0.75)",
  landsat: "blur(1.2px) saturate(0.85)",
};

export default function SatTile({ geometry, mode = "optical", ndvi, cloud, vv, testid, className = "" }) {
  const ring = geometry?.coordinates?.[0] || [];
  if (!ring.length) return <div className={`aspect-square rounded-xl bg-slate-200 ${className}`} />;
  const pts = ring.map(([lon, lat]) => proj(lon, lat));
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const ox = cx - 128, oy = cy - 128;
  const tiles = [];
  for (let tx = Math.floor(ox / 256); tx <= Math.floor((ox + 256) / 256); tx++)
    for (let ty = Math.floor(oy / 256); ty <= Math.floor((oy + 256) / 256); ty++) tiles.push([tx, ty]);
  const poly = pts.map(([x, y]) => `${x - ox},${y - oy}`).join(" ");
  const water = mode === "radar" && vv != null && vv <= -17;
  return (
    <svg viewBox="0 0 256 256" className={`aspect-square w-full rounded-xl bg-slate-800 ${className}`} data-testid={testid} preserveAspectRatio="xMidYMid slice">
      <g style={{ filter: FILTERS[mode] }}>
        {tiles.map(([tx, ty]) => <image key={`${tx}-${ty}`} href={`${TILE}/${Z}/${ty}/${tx}.jpg`} x={tx * 256 - ox} y={ty * 256 - oy} width="256" height="256" />)}
      </g>
      {mode === "ndvi" && <polygon points={poly} fill={ndviColor(ndvi)} fillOpacity="0.85" />}
      {mode === "radar" && <polygon points={poly} fill={water ? "#0a1a3a" : "#9aa4ad"} fillOpacity={water ? 0.85 : 0.35} />}
      <polygon points={poly} fill="none" stroke={mode === "optical" ? "#F9A825" : "#fff"} strokeWidth="2" strokeDasharray={mode === "radar" ? "4 3" : undefined} />
      {cloud > 0 && mode !== "radar" && <rect width="256" height="256" fill="#fff" opacity={Math.min(0.85, cloud / 100)} />}
    </svg>
  );
}

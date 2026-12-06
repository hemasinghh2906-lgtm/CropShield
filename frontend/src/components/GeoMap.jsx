import { useEffect, useRef } from "react";
import { GeoJSON, LayersControl, MapContainer, Marker, Polygon, TileLayer, Tooltip, useMap } from "react-leaflet";
import L from "leaflet";
import { HEALTH_COLORS } from "@/lib/api";

export const NASHIK = [20.05, 73.95];
export const LAYERS = {
  street: { name: "Street map", url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", attr: "© OpenStreetMap contributors", max: 19 },
  sat: { name: "Satellite (Esri World Imagery)", url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", attr: "Imagery © Esri, Maxar, Earthstar", max: 19 },
  s2: { name: "Sentinel-2 cloudless 2020 (EOX)", url: "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg", attr: "Sentinel-2 cloudless © EOX (Copernicus data 2020)", max: 17 },
};
const LABELS = "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}";

export const dotIcon = (color = "#F9A825") => L.divIcon({
  className: "", iconSize: [16, 16], iconAnchor: [8, 8],
  html: `<span style="display:block;width:16px;height:16px;border-radius:50%;background:${color};border:3px solid white;box-shadow:0 0 0 2px ${color}55"></span>`,
});

function Fit({ farms, selected }) {
  const map = useMap();
  const latest = useRef(farms);
  latest.current = farms;
  const key = `${selected || ""}|${farms.map((f) => f.farm_id || f.id).join(",")}`;
  useEffect(() => {
    const list = latest.current;
    const sel = selected ? list.find((f) => f.farm_id === selected || f.id === selected) : null;
    if (sel?.geometry) {
      map.flyToBounds(L.geoJSON(sel.geometry).getBounds(), { maxZoom: 17, duration: 0.8 });
      return;
    }
    const withGeom = list.filter((f) => f.geometry);
    if (withGeom.length) map.fitBounds(L.geoJSON({ type: "FeatureCollection", features: withGeom.map((f) => ({ type: "Feature", geometry: f.geometry })) }).getBounds(), { padding: [30, 30], maxZoom: 16 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map]);
  return null;
}

export default function GeoMap({ farms = [], selected, onSelect, height = 420, base = "street", villages = [], onVillage, children, testid = "geo-map", center = NASHIK, zoom = 10, fit = true }) {
  const list = Array.isArray(farms) ? farms : [];
  return (
    <div style={{ height }} className="overflow-hidden rounded-2xl border border-[#E2E8E5]" data-testid={testid}>
      <MapContainer center={center} zoom={zoom} scrollWheelZoom style={{ height: "100%", width: "100%" }}>
        <LayersControl position="topright">
          {Object.entries(LAYERS).map(([k, l]) => (
            <LayersControl.BaseLayer key={k} checked={k === base} name={l.name}>
              <TileLayer url={l.url} attribution={l.attr} maxZoom={l.max} maxNativeZoom={k === "s2" ? 16 : 19} />
            </LayersControl.BaseLayer>
          ))}
          <LayersControl.Overlay checked={base !== "street"} name="Place names & boundaries">
            <TileLayer url={LABELS} attribution="Labels © Esri" />
          </LayersControl.Overlay>
        </LayersControl>
        {list.filter((f) => f.geometry).map((f) => {
          const id = f.farm_id || f.id;
          const color = HEALTH_COLORS[f.health] || HEALTH_COLORS[f.health?.category] || "#F9A825";
          const isSel = selected === id;
          return (
            <GeoJSON key={`${id}-${isSel}`} data={f.geometry} eventHandlers={{ click: () => onSelect?.(f) }}
              style={{ color: isSel ? "#F9A825" : color, weight: isSel ? 4 : 2, fillColor: color, fillOpacity: isSel ? 0.45 : 0.3 }}>
              <Tooltip sticky>{id} · {f.farmer || f.farmer_name || ""} · {f.crop}{f.village ? ` · ${f.village}` : ""}</Tooltip>
            </GeoJSON>
          );
        })}
        {list.filter((f) => !f.geometry && f.centroid).map((f) => (
          <Marker key={f.farm_id || f.id} position={f.centroid} icon={dotIcon()} eventHandlers={{ click: () => onSelect?.(f) }} />
        ))}
        {villages.map((v) => (
          <Marker key={v.id || v.village_id} position={[v.lat, v.lon]} icon={dotIcon(v.color || "#133E2B")} eventHandlers={{ click: () => onVillage?.(v) }}>
            <Tooltip direction="top">{v.name || v.village}</Tooltip>
          </Marker>
        ))}
        {fit && list.length > 0 && <Fit farms={list} selected={selected} />}
        {children}
      </MapContainer>
    </div>
  );
}

export { Polygon, Marker, Tooltip, useMap };

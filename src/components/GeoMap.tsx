import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerCode from 'maplibre-gl/dist/maplibre-gl-worker.mjs?raw';
import {
  AlertTriangle,
  Building2,
  Compass,
  Layers,
  Loader2,
  MapPin,
  RefreshCw,
  RotateCw,
  Route as RouteIcon,
  ShieldAlert,
  Truck,
} from 'lucide-react';
import type { AppState, MapNode, RoadSegment, RouteResult, Vehicle } from '../shared/types.ts';

interface GeoMapProps {
  state: AppState;
  compact?: boolean;
  previewRoute?: RouteResult | null;
  onSelectNode?: (node: MapNode) => void;
}

type SelectedTarget =
  | { kind: 'node' | 'road' | 'vehicle'; id: string }
  | null;

if (typeof window !== 'undefined' && maplibreWorkerCode) {
  const workerBlob = new Blob([maplibreWorkerCode], { type: 'text/javascript' });
  maplibregl.setWorkerUrl(URL.createObjectURL(workerBlob));
}

const DARK_RASTER_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    'carto-dark': {
      type: 'raster',
      tiles: [
        'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
        'https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
        'https://c.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
      ],
      tileSize: 256,
      attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
    },
  },
  layers: [
    {
      id: 'carto-dark-layer',
      type: 'raster',
      source: 'carto-dark',
      minzoom: 0,
      maxzoom: 19,
    },
  ],
};

export function GeoMap({
  state,
  compact = false,
  previewRoute = null,
  onSelectNode,
}: GeoMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);

  const [mapStatus, setMapStatus] = useState<'loading' | 'ready' | 'fallback'>('loading');
  const [mapError, setMapError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const [pitch3D, setPitch3D] = useState(true);

  const [showAffected, setShowAffected] = useState(true);
  const [showWarehouses, setShowWarehouses] = useState(true);
  const [showVehicles, setShowVehicles] = useState(true);
  const [showBlockedRoads, setShowBlockedRoads] = useState(true);
  const [showDeliveryRoutes, setShowDeliveryRoutes] = useState(true);
  const [selectedTarget, setSelectedTarget] = useState<SelectedTarget>(null);

  const stateRef = useRef(state);
  stateRef.current = state;
  const previewRef = useRef(previewRoute);
  previewRef.current = previewRoute;

  // Initialize MapLibre GL map cleanly
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    let disposed = false;
    setMapStatus('loading');
    setMapError(null);

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container,
        style: DARK_RASTER_STYLE,
        center: [81.25, 16.55],
        zoom: compact ? 6.6 : 7.1,
        pitch: 45,
        bearing: -12,
        attributionControl: false,
      });
    } catch (err) {
      setMapError(err instanceof Error ? err.message : 'WebGL map initialization failed');
      setMapStatus('fallback');
      return;
    }

    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    const loadTimer = window.setTimeout(() => {
      if (disposed) return;
      // Ensure map never stays stuck in loading state if external tile server is slow
      setMapStatus((prev) => (prev === 'loading' ? 'ready' : prev));
    }, 3500);

    map.on('load', () => {
      if (disposed) return;
      window.clearTimeout(loadTimer);
      setMapStatus('ready');

      map.addSource('roads-source', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });

      map.addLayer({
        id: 'roads-open',
        type: 'line',
        source: 'roads-source',
        filter: ['==', ['get', 'kind'], 'open'],
        paint: {
          'line-color': '#38bdf8',
          'line-width': 2.5,
          'line-opacity': 0.55,
        },
      });

      map.addLayer({
        id: 'roads-caution',
        type: 'line',
        source: 'roads-source',
        filter: ['==', ['get', 'kind'], 'caution'],
        paint: {
          'line-color': '#f59e0b',
          'line-width': 3,
          'line-dasharray': [2, 2],
        },
      });

      map.addLayer({
        id: 'roads-blocked',
        type: 'line',
        source: 'roads-source',
        filter: ['==', ['get', 'kind'], 'blocked'],
        paint: {
          'line-color': '#ef4444',
          'line-width': 3.5,
          'line-dasharray': [1.5, 1.5],
        },
      });

      map.addLayer({
        id: 'roads-active-route',
        type: 'line',
        source: 'roads-source',
        filter: ['==', ['get', 'kind'], 'active'],
        paint: {
          'line-color': '#22d3ee',
          'line-width': 5.5,
          'line-opacity': 0.95,
        },
      });

      map.resize();
      syncMapOverlays();
    });

    map.on('error', (ev: { error?: { message?: string } }) => {
      if (disposed) return;
      const msg = (ev?.error?.message || '').toLowerCase();
      if (msg.includes('webgl') || msg.includes('context') || msg.includes('worker')) {
        window.clearTimeout(loadTimer);
        setMapError(
          msg.includes('worker')
            ? 'Map background worker unavailable. Switched to interactive fallback view.'
            : 'Browser 3D map context unavailable. Switched to interactive fallback view.'
        );
        setMapStatus('fallback');
      }
    });

    const resizeObs = new ResizeObserver(() => {
      if (!disposed) map.resize();
    });
    resizeObs.observe(container);

    return () => {
      disposed = true;
      window.clearTimeout(loadTimer);
      resizeObs.disconnect();
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, [compact, retryToken]);

  function syncMapOverlays() {
    const map = mapRef.current;
    if (!map) return;

    const currentState = stateRef.current;
    const currentPreview = previewRef.current;
    const nodeMap = new Map(currentState.nodes.map((n) => [n.id, n]));

    const activeDeliveries = currentState.deliveries.filter(
      (d) => d.status === 'Proposed' || d.status === 'Approved' || d.status === 'On the Way'
    );
    const activeRouteRoadIds = new Set(activeDeliveries.flatMap((d) => d.routeRoadIds));
    const previewRoadIds = new Set(currentPreview?.found ? currentPreview.roadIds : []);

    // Update GeoJSON road & route layers
    const source = map.getSource('roads-source') as maplibregl.GeoJSONSource | undefined;
    if (source) {
      const features: {
        type: 'Feature';
        properties: { id: string; kind: string };
        geometry: { type: 'LineString'; coordinates: [number, number][] };
      }[] = [];
      for (const road of currentState.roads) {
        const from = nodeMap.get(road.fromId);
        const to = nodeMap.get(road.toId);
        if (!from || !to) continue;

        if (road.status === 'Blocked' && !showBlockedRoads) continue;

        const isActive =
          showDeliveryRoutes && (activeRouteRoadIds.has(road.id) || previewRoadIds.has(road.id));
        const kind =
          road.status === 'Blocked'
            ? 'blocked'
            : isActive
              ? 'active'
              : road.status === 'Caution'
                ? 'caution'
                : 'open';

        features.push({
          type: 'Feature',
          properties: { id: road.id, kind },
          geometry: {
            type: 'LineString',
            coordinates: [
              [from.lng, from.lat],
              [to.lng, to.lat],
            ],
          },
        });
      }
      source.setData({ type: 'FeatureCollection', features });
    }

    // Rebuild clickable markers
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    for (const node of currentState.nodes) {
      const isWarehouse = node.nodeType === 'Warehouse';
      const isAffected = node.affectedPeople > 0;
      if (isWarehouse && !showWarehouses) continue;
      if (!isWarehouse && isAffected && !showAffected) continue;
      if (node.nodeType === 'Junction') continue;

      const activeReq = currentState.requests.find(
        (r) => r.areaId === node.id && r.status !== 'Delivered' && r.status !== 'Cancelled'
      );

      const el = document.createElement('button');
      el.type = 'button';
      el.setAttribute('aria-label', `${node.name} (${node.nodeType})`);
      const color = isWarehouse
        ? '#06b6d4'
        : activeReq?.urgency === 'Critical' || node.dangerLevel === 'High'
          ? '#ef4444'
          : activeReq
            ? '#f59e0b'
            : '#10b981';

      el.style.cssText = `
        width: ${isWarehouse ? '24px' : '18px'};
        height: ${isWarehouse ? '24px' : '18px'};
        border-radius: ${isWarehouse ? '6px' : '9999px'};
        background: ${color};
        border: 2px solid #ffffff;
        box-shadow: 0 0 12px ${color};
        color: #04101f;
        font-weight: 700;
        font-size: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      `;
      el.textContent = isWarehouse ? 'W' : '';

      el.addEventListener('click', () => {
        setSelectedTarget({ kind: 'node', id: node.id });
        onSelectNode?.(node);
      });

      const popupEl = document.createElement('div');
      popupEl.style.fontSize = '12px';
      const titleEl = document.createElement('div');
      titleEl.style.fontWeight = '700';
      titleEl.style.color = '#ffffff';
      titleEl.textContent = node.name;
      const subEl = document.createElement('div');
      subEl.style.color = '#94a3b8';
      subEl.style.marginTop = '2px';
      subEl.textContent = `${node.nodeType} · ${node.district}`;
      const detailEl = document.createElement('div');
      detailEl.style.color = '#cbd5e1';
      detailEl.style.marginTop = '4px';
      detailEl.textContent = `Danger: ${node.dangerLevel} · Affected: ${node.affectedPeople}`;
      popupEl.append(titleEl, subEl, detailEl);

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([node.lng, node.lat])
        .setPopup(new maplibregl.Popup({ offset: 14 }).setDOMContent(popupEl))
        .addTo(map);
      markersRef.current.push(marker);
    }

    if (showVehicles) {
      for (const v of currentState.vehicles) {
        const el = document.createElement('button');
        el.type = 'button';
        el.setAttribute('aria-label', `${v.name} (${v.status})`);
        const color =
          v.status === 'On the Way'
            ? '#10b981'
            : v.status === 'Under Repair'
              ? '#ef4444'
              : v.status === 'Assigned'
                ? '#f59e0b'
                : '#38bdf8';

        el.style.cssText = `
          width: 20px;
          height: 20px;
          border-radius: 5px;
          background: #071329;
          border: 2px solid ${color};
          box-shadow: 0 0 10px ${color};
          color: #ffffff;
          font-weight: 700;
          font-size: 9px;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
        `;
        el.textContent = 'V';
        el.addEventListener('click', () => setSelectedTarget({ kind: 'vehicle', id: v.id }));

        const popupEl = document.createElement('div');
        popupEl.style.fontSize = '12px';
        const titleEl = document.createElement('div');
        titleEl.style.fontWeight = '700';
        titleEl.style.color = '#ffffff';
        titleEl.textContent = v.name;
        const subEl = document.createElement('div');
        subEl.style.color = '#94a3b8';
        subEl.textContent = `${v.type} · ${v.status}`;
        const posEl = document.createElement('div');
        posEl.style.color = '#cbd5e1';
        posEl.style.marginTop = '4px';
        posEl.textContent = v.trackingAuthorized ? `GPS (${v.lat}, ${v.lng})` : 'Hub location only';
        popupEl.append(titleEl, subEl, posEl);

        const marker = new maplibregl.Marker({ element: el })
          .setLngLat([v.lng, v.lat])
          .setPopup(new maplibregl.Popup({ offset: 12 }).setDOMContent(popupEl))
          .addTo(map);
        markersRef.current.push(marker);
      }
    }
  }

  useEffect(() => {
    if (mapStatus === 'ready') {
      syncMapOverlays();
    }
  }, [mapStatus, state, previewRoute, showAffected, showWarehouses, showVehicles, showBlockedRoads, showDeliveryRoutes]);

  function togglePitch() {
    const next = !pitch3D;
    setPitch3D(next);
    mapRef.current?.easeTo({ pitch: next ? 45 : 0, duration: 450 });
  }

  function rotateView() {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ bearing: map.getBearing() + 35, duration: 450 });
  }

  function resetCamera() {
    setPitch3D(true);
    mapRef.current?.easeTo({
      center: [81.25, 16.55],
      zoom: compact ? 6.6 : 7.1,
      pitch: 45,
      bearing: -12,
      duration: 550,
    });
  }

  const nodeMap = new Map(state.nodes.map((n) => [n.id, n]));
  const selectedNode =
    selectedTarget?.kind === 'node' ? state.nodes.find((n) => n.id === selectedTarget.id) ?? null : null;
  const selectedRoad =
    selectedTarget?.kind === 'road' ? state.roads.find((r) => r.id === selectedTarget.id) ?? null : null;
  const selectedVehicle =
    selectedTarget?.kind === 'vehicle' ? state.vehicles.find((v) => v.id === selectedTarget.id) ?? null : null;
  const selected = selectedNode
    ? { kind: 'node' as const, item: selectedNode }
    : selectedRoad
      ? { kind: 'road' as const, item: selectedRoad }
      : selectedVehicle
        ? { kind: 'vehicle' as const, item: selectedVehicle }
        : null;
  const activeDeliveries = state.deliveries.filter(
    (d) => d.status === 'Proposed' || d.status === 'Approved' || d.status === 'On the Way'
  );
  const activeRouteRoadIds = new Set(activeDeliveries.flatMap((d) => d.routeRoadIds));
  const previewRoadIds = new Set(previewRoute?.found ? previewRoute.roadIds : []);

  return (
    <div className="glass-panel rounded-2xl overflow-hidden">
      {/* Toolbar & Layer Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-cyan-400/15 px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold text-white">
            Regional Operations Map
          </h3>
          <p className="text-xs text-slate-400">
            {mapStatus === 'fallback'
              ? 'Interactive fallback corridor view · Click any node, road, or vehicle'
              : 'MapLibre 3D Map · Drag to pan, right-drag or tilt to rotate, scroll to zoom'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!compact && (
            <>
              <button
                type="button"
                onClick={() => setShowAffected((v) => !v)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  showAffected
                    ? 'bg-red-500/20 text-red-200 border border-red-400/35'
                    : 'bg-slate-800/70 text-slate-400'
                }`}
              >
                Emergency Areas
              </button>
              <button
                type="button"
                onClick={() => setShowWarehouses((v) => !v)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  showWarehouses
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/35'
                    : 'bg-slate-800/70 text-slate-400'
                }`}
              >
                Warehouses
              </button>
              <button
                type="button"
                onClick={() => setShowVehicles((v) => !v)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  showVehicles
                    ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                    : 'bg-slate-800/70 text-slate-400'
                }`}
              >
                Vehicles
              </button>
              <button
                type="button"
                onClick={() => setShowBlockedRoads((v) => !v)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  showBlockedRoads
                    ? 'bg-amber-500/20 text-amber-200 border border-amber-400/35'
                    : 'bg-slate-800/70 text-slate-400'
                }`}
              >
                Blocked Roads
              </button>
              <button
                type="button"
                onClick={() => setShowDeliveryRoutes((v) => !v)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  showDeliveryRoutes
                    ? 'bg-cyan-500 text-slate-950 font-semibold'
                    : 'bg-slate-800/70 text-slate-400'
                }`}
              >
                Routes
              </button>
            </>
          )}
        </div>
      </div>

      <div className={`grid ${compact ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-4'}`}>
        {/* Map Canvas Container */}
        <div className={`${compact ? '' : 'lg:col-span-3'} relative bg-[#050c1d]`}>
          {mapStatus === 'fallback' ? (
            /* Guaranteed non-blank interactive SVG fallback if WebGL fails */
            <div className="relative">
              {mapError && (
                <div className="flex items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-950/50 px-4 py-2 text-xs text-amber-200">
                  <span>{mapError}</span>
                  <button
                    type="button"
                    onClick={() => setRetryToken((t) => t + 1)}
                    className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-2.5 py-1 font-medium text-amber-100 hover:bg-amber-500/30"
                  >
                    <RefreshCw className="h-3 w-3" /> Retry Map
                  </button>
                </div>
              )}
              <svg
                viewBox="0 0 960 560"
                className={`w-full ${compact ? 'h-64' : 'h-[480px]'} select-none`}
                role="img"
                aria-label="Fallback relief network map"
              >
                <rect width="960" height="560" fill="#050c1d" />
                {state.roads.map((road) => {
                  const from = nodeMap.get(road.fromId);
                  const to = nodeMap.get(road.toId);
                  if (!from || !to) return null;
                  if (road.status === 'Blocked' && !showBlockedRoads) return null;
                  const isActive =
                    showDeliveryRoutes && (activeRouteRoadIds.has(road.id) || previewRoadIds.has(road.id));
                  const stroke =
                    road.status === 'Blocked'
                      ? '#ef4444'
                      : isActive
                        ? '#22d3ee'
                        : road.status === 'Caution'
                          ? '#f59e0b'
                          : '#334155';
                  return (
                    <line
                      key={road.id}
                      x1={from.x}
                      y1={from.y}
                      x2={to.x}
                      y2={to.y}
                      stroke={stroke}
                      strokeWidth={isActive ? 5 : 2.5}
                      strokeDasharray={road.status === 'Blocked' ? '6 5' : undefined}
                      className="cursor-pointer"
                      onClick={() => setSelectedTarget({ kind: 'road', id: road.id })}
                    />
                  );
                })}
                {state.nodes.map((node) => {
                  if (node.nodeType === 'Junction') return null;
                  const isWh = node.nodeType === 'Warehouse';
                  if (isWh && !showWarehouses) return null;
                  if (!isWh && node.affectedPeople > 0 && !showAffected) return null;
                  return (
                    <g
                      key={node.id}
                      transform={`translate(${node.x}, ${node.y})`}
                      onClick={() => setSelectedTarget({ kind: 'node', id: node.id })}
                      className="cursor-pointer"
                    >
                      <circle
                        r={isWh ? 10 : 8}
                        fill={isWh ? '#06b6d4' : node.dangerLevel === 'High' ? '#ef4444' : '#f59e0b'}
                        stroke="#ffffff"
                        strokeWidth={2}
                      />
                      <text y={-14} textAnchor="middle" className="fill-slate-200 text-[11px] font-medium">
                        {node.name}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          ) : (
            <div className="relative">
              <div
                ref={mapContainerRef}
                className={`w-full ${compact ? 'h-72' : 'h-[480px]'}`}
              />

              {mapStatus === 'loading' && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#050c1d]/75">
                  <div className="flex items-center gap-2 rounded-lg border border-cyan-400/25 bg-[#09142b] px-4 py-2 text-xs text-cyan-200">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading geographical map...
                  </div>
                </div>
              )}

              {/* Camera 3D Tilt / Rotate / Retry Controls */}
              <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={togglePitch}
                  className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/25 bg-[#071228]/90 px-2.5 py-1.5 text-xs font-medium text-cyan-100 hover:bg-[#0d1e40]"
                >
                  <Layers className="h-3.5 w-3.5 text-cyan-400" />
                  {pitch3D ? '2D Top' : '3D Tilt'}
                </button>
                <button
                  type="button"
                  onClick={rotateView}
                  className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/25 bg-[#071228]/90 px-2.5 py-1.5 text-xs font-medium text-cyan-100 hover:bg-[#0d1e40]"
                >
                  <RotateCw className="h-3.5 w-3.5 text-cyan-400" />
                  Rotate
                </button>
                <button
                  type="button"
                  onClick={resetCamera}
                  className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/25 bg-[#071228]/90 px-2.5 py-1.5 text-xs font-medium text-cyan-100 hover:bg-[#0d1e40]"
                >
                  <Compass className="h-3.5 w-3.5 text-cyan-400" />
                  Reset
                </button>
                <button
                  type="button"
                  onClick={() => setRetryToken((t) => t + 1)}
                  title="Reload map layers"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-600/50 bg-[#071228]/90 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh
                </button>
              </div>
            </div>
          )}

          {/* Legend */}
          <div className="flex flex-wrap items-center gap-4 border-t border-cyan-400/15 bg-[#071126] px-4 py-2 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5 text-cyan-400" /> Warehouse (W)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 text-red-400" /> High Danger
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-amber-400" /> Moderate Area
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Truck className="h-3.5 w-3.5 text-emerald-400" /> Vehicle (V)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <RouteIcon className="h-3.5 w-3.5 text-cyan-400" /> Active Route
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldAlert className="h-3.5 w-3.5 text-red-400" /> Blocked Road
            </span>
          </div>
        </div>

        {/* Selection Inspector */}
        {!compact && (
          <div className="border-t border-cyan-400/15 p-4 lg:border-t-0 lg:border-l">
            <h4 className="text-sm font-semibold text-white">Map Inspector</h4>
            {!selected && (
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                Click any warehouse, emergency area, or vehicle marker on the map to view live coordinates, capacity, and status.
              </p>
            )}

            {selected?.kind === 'node' && (
              <div className="mt-3 space-y-2 text-xs">
                <div className="font-semibold text-cyan-200">{selected.item.name}</div>
                <div className="text-slate-400">
                  {selected.item.nodeType} · {selected.item.district} District
                </div>
                <div className="border-t border-slate-800 pt-2 space-y-1 tabular-nums">
                  <div>
                    Danger Level:{' '}
                    <span
                      className={`font-semibold ${
                        selected.item.dangerLevel === 'High'
                          ? 'text-red-400'
                          : selected.item.dangerLevel === 'Moderate'
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                      }`}
                    >
                      {selected.item.dangerLevel}
                    </span>
                  </div>
                  <div>Affected People: {selected.item.affectedPeople}</div>
                  <div className="font-mono text-slate-400">
                    {selected.item.lat.toFixed(4)}, {selected.item.lng.toFixed(4)}
                  </div>
                </div>
              </div>
            )}

            {selected?.kind === 'road' && (
              <div className="mt-3 space-y-2 text-xs">
                <div className="font-semibold text-cyan-200">
                  {selected.item.fromName} → {selected.item.toName}
                </div>
                <div className="tabular-nums text-slate-400">
                  {selected.item.distanceKm} km · {selected.item.baseTimeMin} min
                </div>
                <div className="border-t border-slate-800 pt-2 space-y-1">
                  <div>Status: <strong className="text-white">{selected.item.status}</strong></div>
                  <div>Weather Risk: {selected.item.weatherRisk}</div>
                  {selected.item.blockReason && (
                    <div className="text-red-400">Reason: {selected.item.blockReason}</div>
                  )}
                </div>
              </div>
            )}

            {selected?.kind === 'vehicle' && (
              <div className="mt-3 space-y-2 text-xs">
                <div className="font-semibold text-cyan-200">{selected.item.name}</div>
                <div className="text-slate-400">
                  {selected.item.type} · {selected.item.callsign || 'Fleet Unit'}
                </div>
                <div className="border-t border-slate-800 pt-2 space-y-1 tabular-nums">
                  <div>Status: <strong className="text-white">{selected.item.status}</strong></div>
                  <div>
                    Load: {selected.item.assignedSuppliesKg} / {selected.item.maxCapacityKg} kg
                  </div>
                  <div>
                    Tracking:{' '}
                    <span className={selected.item.trackingAuthorized ? 'text-emerald-400' : 'text-slate-400'}>
                      {selected.item.trackingAuthorized ? `Authorized (${selected.item.trackingSource})` : 'Paused'}
                    </span>
                  </div>
                  <div className="font-mono text-slate-400">
                    {selected.item.lat.toFixed(4)}, {selected.item.lng.toFixed(4)}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

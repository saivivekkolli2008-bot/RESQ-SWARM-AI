import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Navigation, ShieldAlert } from 'lucide-react';
import { apiRequest, ApiPayload } from '../api.ts';
import { GeoMap } from '../components/GeoMap.tsx';
import type { AppState, RouteResult } from '../shared/types.ts';

interface LiveMapPageProps {
  state: AppState;
  onStateUpdate: (payload: ApiPayload) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function LiveMapPage({ state, onStateUpdate, onNotify }: LiveMapPageProps) {
  const [startNodeId, setStartNodeId] = useState(state.nodes[0]?.id ?? 'node-vijayawada');
  const [endNodeId, setEndNodeId] = useState('node-avanigadda');
  const [previewRoute, setPreviewRoute] = useState<RouteResult | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleFindRoute() {
    setBusy(true);
    try {
      const res = await apiRequest<{ route: RouteResult }>('/api/routes/find', {
        method: 'POST',
        body: JSON.stringify({ startNodeId, endNodeId }),
      });
      setPreviewRoute(res.route);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to find route', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleRoadToggle(roadId: string, nextStatus: 'Open' | 'Caution' | 'Blocked') {
    setBusy(true);
    try {
      const payload = await apiRequest<ApiPayload>(`/api/roads/${roadId}/status`, {
        method: 'POST',
        body: JSON.stringify({
          status: nextStatus,
          reason: nextStatus === 'Blocked' ? 'Floodwater / Road closure' : undefined,
        }),
      });
      onStateUpdate(payload);
      if (previewRoute) {
        const res = await apiRequest<{ route: RouteResult }>('/api/routes/find', {
          method: 'POST',
          body: JSON.stringify({ startNodeId, endNodeId }),
        });
        setPreviewRoute(res.route);
      }
      onNotify(
        nextStatus === 'Blocked'
          ? `Road blocked. ${payload.reroutedCount ?? 0} active delivery route(s) recalculated.`
          : `Road marked ${nextStatus}.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update road status', true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white">Live Map & Road Network</h2>
        <p className="text-sm text-slate-400">
          Interactive 3D geographical map with zoom, tilt, rotation, clickable markers, and automatic blocked-road rerouting.
        </p>
      </div>

      <GeoMap state={state} previewRoute={previewRoute} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Route Finder Calculator */}
        <section className="glass-panel rounded-xl p-5">
          <h3 className="flex items-center gap-2 text-base font-semibold text-white">
            <Navigation className="h-4 w-4 text-cyan-400" />
            Route Finder
          </h3>
          <p className="mt-1 text-xs text-slate-400">
            Calculate the shortest open path while avoiding blocked roads and accounting for weather conditions.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="route-start" className="block text-xs font-medium text-slate-300">
                Starting Location
              </label>
              <select
                id="route-start"
                value={startNodeId}
                onChange={(e) => setStartNodeId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
              >
                {state.nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name} ({n.nodeType})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="route-end" className="block text-xs font-medium text-slate-300">
                Destination
              </label>
              <select
                id="route-end"
                value={endNodeId}
                onChange={(e) => setEndNodeId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
              >
                {state.nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name} ({n.nodeType})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleFindRoute}
            className="mt-4 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
          >
            Calculate Route
          </button>

          {previewRoute && (
            <div className="mt-4 rounded-lg border border-slate-800 bg-[#060E20] p-4 text-xs">
              {!previewRoute.found ? (
                <div className="flex items-start gap-2 text-rose-400">
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">No Route Available</div>
                    <p className="mt-1">{previewRoute.warning}</p>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="font-semibold text-white">{previewRoute.nodeNames.join(' → ')}</div>
                  <div className="flex flex-wrap gap-4 tabular-nums text-slate-300">
                    <span>Distance: {previewRoute.distanceKm} km</span>
                    <span>Travel Time: ~{previewRoute.estimatedMinutes} min</span>
                    <span>
                      Danger Level:{' '}
                      <strong
                        className={
                          previewRoute.dangerLevel === 'High'
                            ? 'text-rose-400'
                            : previewRoute.dangerLevel === 'Moderate'
                              ? 'text-amber-300'
                              : 'text-emerald-400'
                        }
                      >
                        {previewRoute.dangerLevel}
                      </strong>
                    </span>
                  </div>
                  {previewRoute.knownRisks.length > 0 && (
                    <div className="text-amber-300">Risks: {previewRoute.knownRisks.join(' · ')}</div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Road Conditions */}
        <section className="glass-panel rounded-xl p-5">
          <h3 className="text-base font-semibold text-white">Road Conditions</h3>
          <p className="mt-1 text-xs text-slate-400">
            Block or reopen roads to watch active deliveries recalculate safe alternative routes automatically.
          </p>

          <div className="mt-4 max-h-72 overflow-y-auto divide-y divide-slate-800">
            {state.roads.map((road) => (
              <div key={road.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                <div>
                  <div className="font-medium text-slate-100">
                    {road.fromName} ↔ {road.toName}
                  </div>
                  <div className="tabular-nums text-slate-400">
                    {road.distanceKm} km · {road.baseTimeMin} min · Weather risk: {road.weatherRisk}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 font-semibold mr-2 ${
                      road.status === 'Blocked'
                        ? 'text-rose-400'
                        : road.status === 'Caution'
                          ? 'text-amber-300'
                          : 'text-emerald-400'
                    }`}
                  >
                    {road.status === 'Open' ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    )}
                    {road.status}
                  </span>

                  <button
                    type="button"
                    disabled={busy || road.status === 'Open'}
                    onClick={() => handleRoadToggle(road.id, 'Open')}
                    className="rounded border border-slate-700 px-2 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40"
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    disabled={busy || road.status === 'Blocked'}
                    onClick={() => handleRoadToggle(road.id, 'Blocked')}
                    className="rounded border border-rose-500/35 bg-rose-500/15 px-2 py-1 text-xs font-medium text-rose-200 hover:bg-rose-500/25 disabled:opacity-40"
                  >
                    Block
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Info,
  LocateFixed,
  Plus,
  ShieldCheck,
  ShieldOff,
  Truck,
  Wrench,
} from 'lucide-react';
import { apiRequest, ApiPayload } from '../api.ts';
import { recommendReplacementVehicle } from '../shared/logic.ts';
import type { AppState, Vehicle, VehicleType } from '../shared/types.ts';

interface VehiclesPageProps {
  state: AppState;
  onStateUpdate: (payload: ApiPayload) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function VehiclesPage({ state, onStateUpdate, onNotify }: VehiclesPageProps) {
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const selectedVehicle = state.vehicles.find((v) => v.id === selectedVehicleId) ?? null;
  const [busy, setBusy] = useState(false);

  // Registration form state
  const [regName, setRegName] = useState('');
  const [regType, setRegType] = useState<VehicleType>('Van');
  const [regHubId, setRegHubId] = useState(state.nodes[0]?.id ?? 'node-vijayawada');
  const [regCapacity, setRegCapacity] = useState(1200);
  const [regCallsign, setRegCallsign] = useState('');
  const [regDriver, setRegDriver] = useState('');
  const [regAuthorized, setRegAuthorized] = useState(true);

  async function handleRegisterVehicle(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = await apiRequest<ApiPayload>('/api/vehicles', {
        method: 'POST',
        body: JSON.stringify({
          name: regName,
          type: regType,
          hubNodeId: regHubId,
          maxCapacityKg: regCapacity,
          callsign: regCallsign,
          driverName: regDriver,
          trackingAuthorized: regAuthorized,
        }),
      });
      onStateUpdate(payload);
      onNotify(`Registered ${regName} into active fleet.`);
      setRegName('');
      setRegCallsign('');
      setRegDriver('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to register vehicle', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleTracking(v: Vehicle) {
    setBusy(true);
    try {
      const payload = await apiRequest<ApiPayload>(`/api/vehicles/${v.id}/tracking`, {
        method: 'POST',
        body: JSON.stringify({ authorized: !v.trackingAuthorized }),
      });
      onStateUpdate(payload);
      onNotify(
        !v.trackingAuthorized
          ? `Location tracking authorized for ${v.name}.`
          : `Location tracking paused for ${v.name}.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update tracking permission', true);
    } finally {
      setBusy(false);
    }
  }

  function handleShareBrowserGps(v: Vehicle) {
    if (!v.trackingAuthorized) {
      onNotify(`Authorize location tracking for ${v.name} first.`, true);
      return;
    }
    if (!navigator.geolocation) {
      onNotify('Browser geolocation is unavailable on this device.', true);
      return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const payload = await apiRequest<ApiPayload>(`/api/vehicles/${v.id}/location`, {
            method: 'POST',
            body: JSON.stringify({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              source: 'Authorized GPS',
              locationLabel: 'Live GPS Position',
            }),
          });
          onStateUpdate(payload);
          onNotify(`Updated ${v.name} coordinates from authorized device GPS.`);
        } catch (err) {
          onNotify(err instanceof Error ? err.message : 'GPS update failed', true);
        } finally {
          setBusy(false);
        }
      },
      (geoErr) => {
        setBusy(false);
        onNotify(`GPS permission declined or unavailable (${geoErr.message}).`, true);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  async function handleCheckpointPing(v: Vehicle) {
    if (!v.trackingAuthorized) {
      onNotify(`Authorize location tracking for ${v.name} first.`, true);
      return;
    }
    setBusy(true);
    const activeDel = v.currentDeliveryId
      ? state.deliveries.find((d) => d.id === v.currentDeliveryId)
      : undefined;
    const targetNode =
      (activeDel && state.nodes.find((n) => n.id === activeDel.areaId)) ||
      state.nodes.find((n) => n.id !== v.currentLocationId && n.affectedPeople > 0) ||
      state.nodes[0];
    const nextLat = (v.lat + targetNode.lat) / 2;
    const nextLng = (v.lng + targetNode.lng) / 2;
    try {
      const payload = await apiRequest<ApiPayload>(`/api/vehicles/${v.id}/location`, {
        method: 'POST',
        body: JSON.stringify({
          lat: nextLat,
          lng: nextLng,
          source: 'Route Telemetry',
          locationLabel: `En route near ${targetNode.name}`,
        }),
      });
      onStateUpdate(payload);
      onNotify(`Logged authorized route ping for ${v.name}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to log ping', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleBreakdown(v: Vehicle) {
    setBusy(true);
    try {
      const payload = await apiRequest<ApiPayload>(`/api/vehicles/${v.id}/breakdown`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Engine warning light & tire damage' }),
      });
      onStateUpdate(payload);
      onNotify(payload.message || `${v.name} marked Under Repair.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to mark breakdown', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleRepair(v: Vehicle) {
    setBusy(true);
    try {
      const payload = await apiRequest<ApiPayload>(`/api/vehicles/${v.id}/repair`, {
        method: 'POST',
      });
      onStateUpdate(payload);
      onNotify(`${v.name} repaired and now Available.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to repair vehicle', true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white">Vehicles & Authorized Tracking</h2>
        <p className="text-sm text-slate-400">
          Register relief vehicles, authorize live GPS tracking with explicit consent, prevent overloading, and handle breakdowns.
        </p>
      </div>

      {/* Vehicle Registration Form */}
      <form onSubmit={handleRegisterVehicle} className="glass-panel rounded-xl p-5 space-y-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
          <Plus className="h-4 w-4 text-cyan-400" />
          Register New Vehicle
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6 items-end">
          <div className="lg:col-span-2">
            <label htmlFor="veh-name" className="block text-xs font-medium text-slate-300">
              Vehicle Name
            </label>
            <input
              id="veh-name"
              type="text"
              required
              value={regName}
              onChange={(e) => setRegName(e.target.value)}
              placeholder="e.g., Delta Response Van 07"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label htmlFor="veh-type" className="block text-xs font-medium text-slate-300">
              Type
            </label>
            <select
              id="veh-type"
              value={regType}
              onChange={(e) => setRegType(e.target.value as VehicleType)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
            >
              <option value="Truck">Truck</option>
              <option value="Van">Van</option>
              <option value="Ambulance">Ambulance</option>
              <option value="Utility">Utility</option>
            </select>
          </div>
          <div>
            <label htmlFor="veh-hub" className="block text-xs font-medium text-slate-300">
              Starting Hub
            </label>
            <select
              id="veh-hub"
              value={regHubId}
              onChange={(e) => setRegHubId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
            >
              {state.nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="veh-cap" className="block text-xs font-medium text-slate-300">
              Capacity (kg)
            </label>
            <input
              id="veh-cap"
              type="number"
              min={100}
              max={50000}
              required
              value={regCapacity}
              onChange={(e) => setRegCapacity(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-white"
            />
          </div>
          <div>
            <label htmlFor="veh-driver" className="block text-xs font-medium text-slate-300">
              Driver / Crew
            </label>
            <input
              id="veh-driver"
              type="text"
              value={regDriver}
              onChange={(e) => setRegDriver(e.target.value)}
              placeholder="Crew name"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={regAuthorized}
              onChange={(e) => setRegAuthorized(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900 text-cyan-500"
            />
            Authorize live GPS location tracking for this vehicle
          </label>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" /> Register Vehicle
          </button>
        </div>
      </form>

      {/* Fleet Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {state.vehicles.map((v) => {
          const loadPct = Math.min(100, Math.round((v.assignedSuppliesKg / v.maxCapacityKg) * 100));
          const activeDel = state.deliveries.find((d) => d.id === v.currentDeliveryId);
          const replacement =
            v.status === 'Under Repair'
              ? recommendReplacementVehicle(state.vehicles, v.id, 600, v.currentLocationId)
              : null;

          return (
            <article
              key={v.id}
              className="glass-panel rounded-xl p-5 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="flex items-center gap-2 text-base font-semibold text-white">
                      <Truck className="h-4 w-4 text-cyan-400" />
                      {v.name}
                    </h3>
                    <p className="text-xs text-slate-400">
                      {v.type} · {v.callsign || 'Fleet'} · {v.currentLocationName}
                    </p>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1 text-xs font-semibold ${
                      v.status === 'Available'
                        ? 'text-emerald-400'
                        : v.status === 'Under Repair'
                          ? 'text-rose-400'
                          : v.status === 'On the Way'
                            ? 'text-cyan-300'
                            : 'text-amber-300'
                    }`}
                  >
                    {v.status === 'Under Repair' ? (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    {v.status}
                  </span>
                </div>

                <div className="mt-4 space-y-2 text-xs tabular-nums">
                  <div className="flex justify-between text-slate-300">
                    <span>Assigned Load</span>
                    <span className="font-semibold">
                      {v.assignedSuppliesKg} / {v.maxCapacityKg} kg ({loadPct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full ${loadPct > 90 ? 'bg-amber-400' : 'bg-cyan-400'}`}
                      style={{ width: `${loadPct}%` }}
                    />
                  </div>

                  {/* Authorized Location Status */}
                  <div className="flex items-center justify-between pt-1 text-slate-300">
                    <span className="inline-flex items-center gap-1">
                      {v.trackingAuthorized ? (
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <ShieldOff className="h-3.5 w-3.5 text-slate-500" />
                      )}
                      {v.trackingAuthorized ? `Authorized (${v.trackingSource})` : 'Tracking Paused'}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {v.lat.toFixed(3)}, {v.lng.toFixed(3)}
                    </span>
                  </div>

                  {activeDel && (
                    <div className="text-cyan-200">
                      Delivery: <strong>{activeDel.areaName}</strong> · Expected arrival {v.expectedArrival || activeDel.expectedArrival}
                    </div>
                  )}
                  {replacement && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-amber-200">
                      {replacement.reason}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-800 pt-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleToggleTracking(v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                >
                  {v.trackingAuthorized ? 'Pause Tracking' : 'Authorize Tracking'}
                </button>
                {v.trackingAuthorized && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleShareBrowserGps(v)}
                      title="Update position using this device's authorized GPS"
                      className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20"
                    >
                      <LocateFixed className="h-3.5 w-3.5" /> GPS Ping
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleCheckpointPing(v)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                    >
                      <Compass className="h-3.5 w-3.5" /> Move
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedVehicleId(selectedVehicleId === v.id ? null : v.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                >
                  <Info className="h-3.5 w-3.5" /> Details
                </button>
                {v.status !== 'Under Repair' ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleBreakdown(v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                  >
                    <Wrench className="h-3.5 w-3.5" /> Breakdown
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRepair(v)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                  >
                    Mark Repaired
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {selectedVehicle && (
        <div className="glass-panel rounded-xl p-5 text-sm">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-white">Vehicle Details: {selectedVehicle.name}</h3>
            <button
              type="button"
              onClick={() => setSelectedVehicleId(null)}
              className="text-xs text-slate-400 hover:underline"
            >
              Close
            </button>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-5 tabular-nums">
            <div>
              <dt className="text-slate-400">Type / Callsign</dt>
              <dd className="font-semibold text-white">{selectedVehicle.type} · {selectedVehicle.callsign}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Crew</dt>
              <dd className="font-semibold text-white">{selectedVehicle.driverName || 'Assigned Crew'}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Location</dt>
              <dd className="font-semibold text-white">{selectedVehicle.currentLocationName}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Max Capacity</dt>
              <dd className="font-semibold text-white">{selectedVehicle.maxCapacityKg} kg</dd>
            </div>
            <div>
              <dt className="text-slate-400">Coordinates</dt>
              <dd className="font-mono font-semibold text-cyan-300">
                {selectedVehicle.lat.toFixed(4)}, {selectedVehicle.lng.toFixed(4)}
              </dd>
            </div>
          </dl>
          {selectedVehicle.issueNote && (
            <p className="mt-2 text-xs text-rose-400">Maintenance note: {selectedVehicle.issueNote}</p>
          )}
        </div>
      )}
    </div>
  );
}

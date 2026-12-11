import { useState } from 'react';
import { Eye, Pencil, Plus, Truck, XCircle } from 'lucide-react';
import { apiRequest, ApiPayload } from '../api.ts';
import type { AppState, DisasterType, EmergencyRequest, UrgencyLevel } from '../shared/types.ts';

interface HelpRequestsPageProps {
  state: AppState;
  onStateUpdate: (payload: ApiPayload) => void;
  onNotify: (msg: string, isError?: boolean) => void;
  onPlannedNavigate: () => void;
}

export function HelpRequestsPage({
  state,
  onStateUpdate,
  onNotify,
  onPlannedNavigate,
}: HelpRequestsPageProps) {
  const areaOptions = state.nodes.filter((n) => n.nodeType !== 'Warehouse');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [viewingReqId, setViewingReqId] = useState<string | null>(null);
  const viewingReq = state.requests.find((r) => r.id === viewingReqId) ?? null;
  const [areaId, setAreaId] = useState(areaOptions[0]?.id ?? 'node-avanigadda');
  const [disasterType, setDisasterType] = useState<DisasterType>('Flood');
  const [affectedPeople, setAffectedPeople] = useState(250);
  const [vulnerablePeople, setVulnerablePeople] = useState(60);
  const [foodPackets, setFoodPackets] = useState(300);
  const [drinkingWater, setDrinkingWater] = useState(400);
  const [medicines, setMedicines] = useState(50);
  const [emergencyKits, setEmergencyKits] = useState(40);
  const [urgency, setUrgency] = useState<UrgencyLevel>('High');
  const [notes, setNotes] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('All');
  const [busy, setBusy] = useState(false);

  function loadForEdit(req: EmergencyRequest) {
    setEditingId(req.id);
    setAreaId(req.areaId);
    setDisasterType(req.disasterType);
    setAffectedPeople(req.affectedPeople);
    setVulnerablePeople(req.vulnerablePeople);
    setFoodPackets(req.suppliesNeeded.foodPackets);
    setDrinkingWater(req.suppliesNeeded.drinkingWater);
    setMedicines(req.suppliesNeeded.medicines);
    setEmergencyKits(req.suppliesNeeded.emergencyKits);
    setUrgency(req.urgency);
    setNotes(req.notes);
  }

  function resetForm() {
    setEditingId(null);
    setAffectedPeople(250);
    setVulnerablePeople(60);
    setFoodPackets(300);
    setDrinkingWater(400);
    setMedicines(50);
    setEmergencyKits(40);
    setUrgency('High');
    setNotes('');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const body = {
        areaId,
        disasterType,
        affectedPeople,
        vulnerablePeople,
        suppliesNeeded: {
          foodPackets,
          drinkingWater,
          medicines,
          emergencyKits,
          firstAidKits: Math.round(medicines * 0.5),
          blankets: Math.round(vulnerablePeople * 0.8),
        },
        urgency,
        notes,
      };

      const payload = editingId
        ? await apiRequest<ApiPayload>(`/api/requests/${editingId}`, {
            method: 'PATCH',
            body: JSON.stringify(body),
          })
        : await apiRequest<ApiPayload>('/api/requests', {
            method: 'POST',
            body: JSON.stringify(body),
          });

      onStateUpdate(payload);
      onNotify(editingId ? 'Help request updated.' : 'Emergency help request added and prioritized.');
      resetForm();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save request', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelRequest(id: string) {
    setBusy(true);
    try {
      const payload = await apiRequest<ApiPayload>(`/api/requests/${id}/cancel`, {
        method: 'POST',
      });
      if (editingId === id) resetForm();
      onStateUpdate(payload);
      onNotify('Request cancelled.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to cancel request', true);
    } finally {
      setBusy(false);
    }
  }

  async function handlePlanDelivery(requestId: string) {
    setBusy(true);
    try {
      const payload = await apiRequest<ApiPayload>('/api/deliveries/plan', {
        method: 'POST',
        body: JSON.stringify({ requestId }),
      });
      onStateUpdate(payload);
      onNotify('Delivery plan created and waiting for your approval.');
      onPlannedNavigate();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not plan delivery', true);
    } finally {
      setBusy(false);
    }
  }

  const sortedRequests = [...state.requests]
    .filter((r) => filterStatus === 'All' || r.status === filterStatus)
    .sort((a, b) => b.priorityScore - a.priorityScore);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white">Help Requests</h2>
        <p className="text-sm text-slate-400">
          Create and prioritize community relief requests using transparent urgency, population, vulnerability, and wait-time scoring.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 items-start">
        {/* Request Form */}
        <form onSubmit={handleSubmit} className="glass-panel rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-white">
              {editingId ? 'Edit Help Request' : 'Add Help Request'}
            </h3>
            {editingId && (
              <button type="button" onClick={resetForm} className="text-xs font-medium text-cyan-300 hover:underline">
                Reset
              </button>
            )}
          </div>

          <div>
            <label htmlFor="req-area" className="block text-xs font-medium text-slate-300">
              Village or Area Name
            </label>
            <select
              id="req-area"
              disabled={Boolean(editingId)}
              value={areaId}
              onChange={(e) => setAreaId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white disabled:opacity-60"
            >
              {areaOptions.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name} ({n.district})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="req-disaster" className="block text-xs font-medium text-slate-300">
                Disaster Type
              </label>
              <select
                id="req-disaster"
                value={disasterType}
                onChange={(e) => setDisasterType(e.target.value as DisasterType)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
              >
                <option value="Flood">Flood</option>
                <option value="Cyclone">Cyclone</option>
                <option value="Storm Surge">Storm Surge</option>
                <option value="Heavy Rain">Heavy Rain</option>
                <option value="Landslide">Landslide</option>
              </select>
            </div>
            <div>
              <label htmlFor="req-urgency" className="block text-xs font-medium text-slate-300">
                Urgency Level
              </label>
              <select
                id="req-urgency"
                value={urgency}
                onChange={(e) => setUrgency(e.target.value as UrgencyLevel)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
              >
                <option value="Critical">Critical</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="req-affected" className="block text-xs font-medium text-slate-300">
                Affected People
              </label>
              <input
                id="req-affected"
                type="number"
                min={1}
                required
                value={affectedPeople}
                onChange={(e) => setAffectedPeople(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-white"
              />
            </div>
            <div>
              <label htmlFor="req-vulnerable" className="block text-xs font-medium text-slate-300">
                Vulnerable People
              </label>
              <input
                id="req-vulnerable"
                type="number"
                min={0}
                value={vulnerablePeople}
                onChange={(e) => setVulnerablePeople(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="req-food" className="block text-xs font-medium text-slate-300">
                Food Packets
              </label>
              <input
                id="req-food"
                type="number"
                min={0}
                value={foodPackets}
                onChange={(e) => setFoodPackets(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-white"
              />
            </div>
            <div>
              <label htmlFor="req-water" className="block text-xs font-medium text-slate-300">
                Drinking Water (L)
              </label>
              <input
                id="req-water"
                type="number"
                min={0}
                value={drinkingWater}
                onChange={(e) => setDrinkingWater(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-white"
              />
            </div>
            <div>
              <label htmlFor="req-med" className="block text-xs font-medium text-slate-300">
                Medicines (Kits)
              </label>
              <input
                id="req-med"
                type="number"
                min={0}
                value={medicines}
                onChange={(e) => setMedicines(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-white"
              />
            </div>
            <div>
              <label htmlFor="req-kits" className="block text-xs font-medium text-slate-300">
                Emergency Kits
              </label>
              <input
                id="req-kits"
                type="number"
                min={0}
                value={emergencyKits}
                onChange={(e) => setEmergencyKits(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-white"
              />
            </div>
          </div>

          <div>
            <label htmlFor="req-notes" className="block text-xs font-medium text-slate-300">
              Additional Information
            </label>
            <textarea
              id="req-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Road access, shelter details, or medical notes..."
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            {editingId ? 'Save Request Changes' : 'Add Request'}
          </button>
        </form>

        {/* Requests List */}
        <div className="lg:col-span-2 space-y-4">
          <div className="flex flex-wrap gap-1 rounded-lg bg-slate-900/80 p-1 w-fit border border-slate-800">
            {['All', 'Pending', 'Planned', 'Approved', 'On the Way', 'Delivered', 'Cancelled'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilterStatus(st)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  filterStatus === st
                    ? 'bg-cyan-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          {sortedRequests.length === 0 ? (
            <div className="glass-panel rounded-xl p-8 text-center text-sm text-slate-400">
              No requests match the selected filter.
            </div>
          ) : (
            <div className="space-y-3">
              {sortedRequests.map((req) => (
                <article key={req.id} className="glass-panel rounded-xl p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-base font-semibold text-white">{req.areaName}</h4>
                        <span
                          className={`text-xs font-semibold ${
                            req.urgency === 'Critical'
                              ? 'text-rose-400'
                              : req.urgency === 'High'
                                ? 'text-amber-300'
                                : 'text-cyan-300'
                          }`}
                        >
                          {req.urgency} Urgency
                        </span>
                        <span className="text-xs text-slate-500">·</span>
                        <span className="text-xs font-medium text-slate-300">Status: {req.status}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-400 tabular-nums">
                        {req.disasterType} · {req.affectedPeople} affected ({req.vulnerablePeople} vulnerable) · Priority Score:{' '}
                        <strong className="text-cyan-300">{req.priorityScore}/100</strong>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setViewingReqId(viewingReqId === req.id ? null : req.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                      >
                        <Eye className="h-3.5 w-3.5" /> View
                      </button>
                      {req.status !== 'Delivered' && req.status !== 'Cancelled' && (
                        <>
                          <button
                            type="button"
                            onClick={() => loadForEdit(req)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                          >
                            <Pencil className="h-3.5 w-3.5" /> Edit
                          </button>
                          {req.status === 'Pending' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handlePlanDelivery(req.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                            >
                              <Truck className="h-3.5 w-3.5" /> Plan Delivery
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleCancelRequest(req.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 px-2.5 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/15"
                          >
                            <XCircle className="h-3.5 w-3.5" /> Cancel
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-slate-800 pt-2.5 text-xs tabular-nums text-slate-300">
                    <span>Food: {req.suppliesNeeded.foodPackets} pkts</span>
                    <span>Water: {req.suppliesNeeded.drinkingWater} L</span>
                    <span>Medicines: {req.suppliesNeeded.medicines} kits</span>
                    <span>Emergency Kits: {req.suppliesNeeded.emergencyKits} kits</span>
                  </div>
                </article>
              ))}
            </div>
          )}

          {viewingReq && (
            <div className="glass-panel rounded-xl p-4 border-cyan-400/40">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-white">Request Details: {viewingReq.areaName}</h4>
                <button type="button" onClick={() => setViewingReqId(null)} className="text-xs text-slate-400 hover:underline">
                  Close
                </button>
              </div>
              <p className="mt-2 text-xs text-slate-300">
                Notes: {viewingReq.notes || 'No extra notes provided.'}
              </p>
              <div className="mt-2 text-xs tabular-nums text-cyan-200">
                <strong>Priority Score Breakdown ({viewingReq.priorityScore}/100):</strong> Urgency ({viewingReq.priorityBreakdown.urgencyPoints}) + Population ({viewingReq.priorityBreakdown.populationPoints}) + Vulnerable ({viewingReq.priorityBreakdown.vulnerabilityPoints}) + Wait Time ({viewingReq.priorityBreakdown.waitingPoints})
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

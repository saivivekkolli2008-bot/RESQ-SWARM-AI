import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Eye,
  MessageSquare,
  Play,
  Route,
  Truck,
  X,
} from 'lucide-react';
import { apiRequest, ApiPayload } from '../api.ts';
import { SUPPLY_KEYS, SUPPLY_LABELS } from '../shared/logic.ts';
import type { AppState, DeliveryPlan } from '../shared/types.ts';

interface DeliveriesPageProps {
  state: AppState;
  geminiConfigured: boolean;
  onStateUpdate: (payload: ApiPayload) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function DeliveriesPage({
  state,
  geminiConfigured,
  onStateUpdate,
  onNotify,
}: DeliveriesPageProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [progressTargetId, setProgressTargetId] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>('All');

  async function runDeliveryAction(
    deliveryId: string,
    endpoint: 'approve' | 'reject' | 'reroute' | 'start' | 'complete' | 'cancel',
    successMsg: string
  ) {
    setBusyId(deliveryId);
    try {
      const payload = await apiRequest<ApiPayload>(`/api/deliveries/${deliveryId}/${endpoint}`, {
        method: 'POST',
      });
      onStateUpdate(payload);
      onNotify(successMsg);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Action failed', true);
    } finally {
      setBusyId(null);
    }
  }

  async function handlePlanTop() {
    setBusyId('plan-new');
    try {
      const payload = await apiRequest<ApiPayload>('/api/deliveries/plan', { method: 'POST' });
      onStateUpdate(payload);
      onNotify('Prepared new delivery plan for the highest-priority community.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to create delivery plan', true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleExplain(deliveryId: string) {
    setBusyId(deliveryId);
    try {
      const payload = await apiRequest<ApiPayload & { explanation: string; source: string }>(
        `/api/deliveries/${deliveryId}/explain`,
        { method: 'POST' }
      );
      onStateUpdate(payload);
      onNotify(`Explanation ready (${payload.source}).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to explain plan', true);
    } finally {
      setBusyId(null);
    }
  }

  const deliveries = state.deliveries.filter((d) => filter === 'All' || d.status === filter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white">Deliveries</h2>
          <p className="text-sm text-slate-400">
            Review routes and supplies, then approve before dispatch.
          </p>
        </div>

        <button
          type="button"
          disabled={busyId === 'plan-new'}
          onClick={handlePlanTop}
          className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
        >
          <Truck className="h-4 w-4" />
          Plan Next Delivery
        </button>
      </div>

      <div className="flex flex-wrap gap-1 rounded-lg bg-slate-900/80 p-1 w-fit border border-slate-800">
        {['All', 'Proposed', 'Approved', 'On the Way', 'Delivered', 'Rejected', 'Cancelled'].map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              filter === tab ? 'bg-cyan-500 text-slate-950 font-semibold' : 'text-slate-300 hover:text-white'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {deliveries.length === 0 ? (
        <div className="glass-panel rounded-xl p-8 text-center text-sm text-slate-400">
          No delivery plans in this view yet. Click <strong className="text-white">Plan Next Delivery</strong> to create a coordinated plan.
        </div>
      ) : (
        <div className="space-y-4">
          {deliveries.map((plan) => {
            const isBusy = busyId === plan.id;
            return (
              <article key={plan.id} className="glass-panel rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-semibold text-white">Delivery to {plan.areaName}</h3>
                      <span
                        className={`text-xs font-semibold ${
                          plan.status === 'Delivered'
                            ? 'text-emerald-400'
                            : plan.status === 'On the Way'
                              ? 'text-cyan-300'
                              : plan.status === 'Approved'
                                ? 'text-indigo-300'
                                : plan.status === 'Proposed'
                                  ? 'text-amber-300'
                                  : 'text-slate-400'
                        }`}
                      >
                        Status: {plan.status}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-400 tabular-nums">
                      From {plan.warehouseName} · Vehicle: <strong className="text-slate-200">{plan.vehicleName}</strong> ({plan.totalWeightKg} kg) · Expected Arrival:{' '}
                      <strong className="text-cyan-300">{plan.expectedArrival}</strong>
                    </p>
                  </div>

                  <div className="text-xs font-semibold text-slate-300">
                    Danger Level:{' '}
                    <span
                      className={
                        plan.dangerLevel === 'High'
                          ? 'text-rose-400'
                          : plan.dangerLevel === 'Moderate'
                            ? 'text-amber-300'
                            : 'text-emerald-400'
                      }
                    >
                      {plan.dangerLevel}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 border-t border-b border-slate-800 py-3 text-xs md:grid-cols-2">
                  <div>
                    <div className="font-semibold text-slate-300">
                      Recommended Route ({plan.distanceKm} km · ~{plan.estimatedMinutes} min)
                    </div>
                    <p className="mt-1 text-white">{plan.routeNodeNames.join(' → ')}</p>
                    {plan.knownRisks.length > 0 && (
                      <p className="mt-1 text-amber-300">Known risks: {plan.knownRisks.join(' · ')}</p>
                    )}
                  </div>
                  <div>
                    <div className="font-semibold text-slate-300">Required Supplies</div>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 tabular-nums text-slate-300">
                      {SUPPLY_KEYS.filter((k) => plan.supplies[k] > 0).map((k) => (
                        <span key={k}>
                          {SUPPLY_LABELS[k].label}: <strong className="text-white">{plan.supplies[k]}</strong>
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="text-xs text-slate-300">
                  <strong className="text-white">Reason:</strong> {plan.reason}
                  {plan.shortageWarning && (
                    <div className="mt-1 text-amber-300">
                      <AlertTriangle className="inline h-3.5 w-3.5 mr-1" />
                      {plan.shortageWarning} {plan.alternativeWarehouseNote}
                    </div>
                  )}
                </div>

                {plan.aiExplanation && (
                  <div className="rounded-lg border border-cyan-500/25 bg-[#060E20] p-3 text-xs text-slate-300">
                    <div className="font-semibold text-cyan-300">Explanation ({plan.aiSource})</div>
                    <p className="mt-1 leading-relaxed">{plan.aiExplanation}</p>
                  </div>
                )}

                {(plan.status === 'On the Way' || plan.status === 'Delivered') && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs tabular-nums text-slate-400">
                      <span>Delivery Progress</span>
                      <span>{plan.progressPct}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full transition-all ${plan.status === 'Delivered' ? 'bg-emerald-400' : 'bg-cyan-400'}`}
                        style={{ width: `${plan.progressPct}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {plan.status === 'Proposed' && (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runDeliveryAction(plan.id, 'approve', `Approved delivery to ${plan.areaName}.`)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" /> Approve Delivery
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runDeliveryAction(plan.id, 'reject', 'Delivery plan rejected.')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/15 disabled:opacity-50"
                      >
                        <X className="h-3.5 w-3.5" /> Reject Delivery
                      </button>
                    </>
                  )}

                  {plan.status === 'Approved' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => runDeliveryAction(plan.id, 'start', `${plan.vehicleName} is now on the way to ${plan.areaName}.`)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5" /> Start Delivery
                    </button>
                  )}

                  {plan.status === 'On the Way' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => runDeliveryAction(plan.id, 'complete', `Delivery to ${plan.areaName} completed!`)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Complete Delivery
                    </button>
                  )}

                  {(plan.status === 'Proposed' || plan.status === 'Approved' || plan.status === 'On the Way') && (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runDeliveryAction(plan.id, 'reroute', 'Route Finder calculated another open route.')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                      >
                        <Route className="h-3.5 w-3.5" /> Find Another Route
                      </button>
                      <button
                        type="button"
                        onClick={() => setProgressTargetId(progressTargetId === plan.id ? null : plan.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
                      >
                        <Eye className="h-3.5 w-3.5" /> View Progress
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runDeliveryAction(plan.id, 'cancel', 'Delivery cancelled and reserved resources released.')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
                      >
                        Cancel Delivery
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleExplain(plan.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    {geminiConfigured ? 'Explain with AI' : 'Explain Plan'}
                  </button>
                </div>

                {progressTargetId === plan.id && (
                  <div className="rounded-lg border border-slate-800 bg-[#060E20] p-3 text-xs tabular-nums">
                    <div className="font-semibold text-white">Delivery Progress Tracker</div>
                    <ol className="mt-2 space-y-1 text-slate-300">
                      <li>1. Plan Created: {new Date(plan.createdAt).toLocaleTimeString()}</li>
                      <li>2. Human Approval: {plan.approvedAt ? new Date(plan.approvedAt).toLocaleTimeString() : 'Waiting for approval'}</li>
                      <li>3. Dispatched: {plan.startedAt ? new Date(plan.startedAt).toLocaleTimeString() : 'Not departed yet'}</li>
                      <li>4. Completed: {plan.completedAt ? new Date(plan.completedAt).toLocaleTimeString() : 'In progress'}</li>
                    </ol>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

import { useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  PackageMinus,
  Pause,
  Play,
  PlusCircle,
  RotateCcw,
  ShieldAlert,
  StepForward,
  Wrench,
} from 'lucide-react';
import { apiRequest, ApiPayload } from '../api.ts';
import type { AppState, SimulationScenario } from '../shared/types.ts';

interface TryDisasterPageProps {
  state: AppState;
  onStateUpdate: (payload: ApiPayload) => void;
  onNotify: (msg: string, isError?: boolean) => void;
  onGoToDeliveries: () => void;
}

const SCENARIOS: { name: SimulationScenario; summary: string }[] = [
  {
    name: 'Flood Emergency',
    summary: 'Heavy flood hits Avanigadda & Krishna delta. Communities urgently need food, water, and medicines.',
  },
  {
    name: 'Cyclone Emergency',
    summary: 'Strong 95 km/h coastal winds hit Machilipatnam and coastal shelters, slowing coastal roads.',
  },
  {
    name: 'Road Blocked',
    summary: 'A primary delivery road is submerged, triggering Route Finder to compute another safe route.',
  },
  {
    name: 'Vehicle Breakdown',
    summary: 'An assigned truck suffers mechanical failure and Vehicle Manager recommends a replacement.',
  },
  {
    name: 'Supply Shortage',
    summary: 'Vijayawada depot drops low on water so Supply Finder recommends an alternative warehouse.',
  },
  {
    name: 'Urgent Medical Request',
    summary: 'A Critical medical request arrives from Bapatla Coast and jumps to top priority.',
  },
];

export function TryDisasterPage({
  state,
  onStateUpdate,
  onNotify,
  onGoToDeliveries,
}: TryDisasterPageProps) {
  const [selectedScenario, setSelectedScenario] = useState<SimulationScenario>('Flood Emergency');
  const [busy, setBusy] = useState(false);

  async function callSim(endpoint: string, body?: object, fallbackMsg?: string) {
    setBusy(true);
    try {
      const payload = await apiRequest<ApiPayload>(`/api/simulation/${endpoint}`, {
        method: 'POST',
        body: body ? JSON.stringify(body) : undefined,
      });
      onStateUpdate(payload);
      if (payload.message || fallbackMsg) {
        onNotify(payload.message || fallbackMsg!);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Simulation step failed', true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold text-white">Try a Disaster</h2>
        <p className="mt-1 text-sm text-slate-400">
          Pick a scenario and step through live coordination changes—from alert to approval, disruption recovery, and delivery completion.
        </p>
      </div>

      {/* Scenario Picker */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {SCENARIOS.map((sc) => {
          const active = selectedScenario === sc.name;
          return (
            <button
              key={sc.name}
              type="button"
              onClick={() => setSelectedScenario(sc.name)}
              className={`rounded-xl border p-4 text-left transition-all ${
                active
                  ? 'border-cyan-400/70 bg-cyan-500/15 shadow-[0_0_24px_rgba(34,211,238,0.12)]'
                  : 'border-slate-700/60 bg-slate-900/60 hover:border-cyan-500/35 hover:bg-slate-900/85'
              }`}
            >
              <div className="text-sm font-semibold text-white">{sc.name}</div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{sc.summary}</p>
            </button>
          );
        })}
      </div>

      {/* Main Demo Controls */}
      <section className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-white">
              Demonstration Controls
            </h3>
            <p className="text-xs text-slate-400">
              {state.simulation.active
                ? `Running: ${state.simulation.scenario}${state.simulation.paused ? ' (Paused)' : ''}`
                : 'Select a scenario above and click Start Demo.'}
            </p>
          </div>

          <button
            type="button"
            onClick={onGoToDeliveries}
            className="text-xs font-semibold text-cyan-300 hover:text-cyan-200 hover:underline whitespace-nowrap"
          >
            Open Deliveries to Approve Plans →
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              callSim('start', { scenario: selectedScenario }, `Started ${selectedScenario} demo.`)
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50 whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" /> Start Demo
          </button>
          <button
            type="button"
            disabled={busy || !state.simulation.active || state.simulation.paused}
            onClick={() => callSim('next')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-white disabled:opacity-40 whitespace-nowrap"
          >
            <StepForward className="h-3.5 w-3.5" /> Next Step
          </button>
          {!state.simulation.paused ? (
            <button
              type="button"
              disabled={busy || !state.simulation.active}
              onClick={() => callSim('pause', undefined, 'Demo paused.')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-cyan-400/50 disabled:opacity-40 whitespace-nowrap"
            >
              <Pause className="h-3.5 w-3.5" /> Pause
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => callSim('resume', undefined, 'Demo resumed.')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-cyan-400/50 disabled:opacity-40 whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5" /> Resume
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => callSim('reset', undefined, 'Demo reset to initial state.')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-cyan-400/50 disabled:opacity-40 whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset Demo
          </button>
        </div>

        {/* Disruption & Recovery Triggers */}
        <div className="border-t border-slate-800/80 pt-4">
          <div className="mb-2.5 text-xs font-semibold text-slate-300">
            Test Live Problems & Automatic Recovery
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => callSim('block-road')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50 whitespace-nowrap"
            >
              <ShieldAlert className="h-3.5 w-3.5" /> Block a Road
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => callSim('breakdown-vehicle')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50 whitespace-nowrap"
            >
              <Wrench className="h-3.5 w-3.5" /> Break Down a Vehicle
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => callSim('reduce-supplies')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50 whitespace-nowrap"
            >
              <PackageMinus className="h-3.5 w-3.5" /> Reduce Supplies
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => callSim('urgent-medical')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50 whitespace-nowrap"
            >
              <PlusCircle className="h-3.5 w-3.5" /> Add Urgent Request
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => callSim('complete-delivery', undefined, 'Delivery completed!')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/20 disabled:opacity-50 whitespace-nowrap"
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> Complete Delivery
            </button>
          </div>
        </div>
      </section>

      {/* Event Timeline */}
      <section className="glass-panel rounded-2xl p-5">
        <h3 className="font-display text-base font-semibold text-white">
          What Happened (Live Event Timeline)
        </h3>
        {state.simulation.timeline.length === 0 ? (
          <p className="mt-2 text-xs text-slate-400">
            Click <strong className="text-slate-200">Start Demo</strong> and then{' '}
            <strong className="text-slate-200">Next Step</strong> to watch the six assistants coordinate a relief delivery step by step.
          </p>
        ) : (
          <ol className="mt-4 space-y-2.5">
            {state.simulation.timeline.map((ev) => (
              <li
                key={ev.id}
                className="flex items-start justify-between gap-3 border-b border-slate-800/80 pb-2.5 text-xs last:border-0"
              >
                <div className="flex items-start gap-2.5">
                  <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
                  <div>
                    <span className="font-semibold text-slate-100">
                      Step {ev.stepNumber} · {ev.actor}:
                    </span>{' '}
                    <span className="text-slate-300">{ev.message}</span>
                  </div>
                </div>
                <span className="shrink-0 font-mono tabular-nums text-[11px] text-slate-400">
                  {new Date(ev.timestamp).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

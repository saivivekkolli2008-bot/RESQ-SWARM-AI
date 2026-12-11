import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CloudRain,
  Package,
  Play,
  PlusCircle,
  RefreshCw,
  Thermometer,
  Truck,
  Users,
  Wind,
} from 'lucide-react';
import { apiRequest, ApiPayload } from '../api.ts';
import { Earth3D } from '../components/Earth3D.tsx';
import { GeoMap } from '../components/GeoMap.tsx';
import { Lang, PageId, UI_COPY } from '../i18n.ts';
import { getLowStockItems, SUPPLY_LABELS } from '../shared/logic.ts';
import type { AppState, DashboardSummary } from '../shared/types.ts';

interface HomePageProps {
  state: AppState;
  summary: DashboardSummary;
  lang: Lang;
  busy: boolean;
  onNavigate: (page: PageId) => void;
  onStateUpdate: (payload: ApiPayload) => void;
  onNotify: (msg: string, isError?: boolean) => void;
  onStartDemo: () => void;
  onPlanDeliveries: () => void;
}

export function HomePage({
  state,
  summary,
  lang,
  busy,
  onNavigate,
  onStateUpdate,
  onNotify,
  onStartDemo,
  onPlanDeliveries,
}: HomePageProps) {
  const [weatherRegionId, setWeatherRegionId] = useState(state.nodes[0]?.id ?? 'node-vijayawada');
  const [refreshingWeather, setRefreshingWeather] = useState(false);

  const lowStockList = state.warehouses.flatMap((wh) =>
    getLowStockItems(wh).map((item) => ({
      warehouse: wh.name,
      item: SUPPLY_LABELS[item].label,
      available: wh.stock[item] - wh.reserved[item],
      unit: SUPPLY_LABELS[item].unit,
    }))
  );

  async function handleRefreshWeather(nodeId?: string) {
    setRefreshingWeather(true);
    try {
      const payload = await apiRequest<ApiPayload>('/api/weather/refresh', {
        method: 'POST',
        body: JSON.stringify({ nodeId: nodeId || weatherRegionId }),
      });
      onStateUpdate(payload);
      if (payload.message) onNotify(payload.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to fetch live weather', true);
    } finally {
      setRefreshingWeather(false);
    }
  }

  const cards = [
    {
      label: UI_COPY.summaryLabels.areasNeedingHelp[lang],
      value: summary.areasNeedingHelp,
      tone: summary.areasNeedingHelp > 0 ? 'text-rose-400' : 'text-emerald-400',
    },
    {
      label: UI_COPY.summaryLabels.peopleAffected[lang],
      value: summary.peopleAffected.toLocaleString(),
      tone: 'text-white',
    },
    {
      label: UI_COPY.summaryLabels.urgentRequests[lang],
      value: summary.urgentRequests,
      tone: summary.urgentRequests > 0 ? 'text-rose-400' : 'text-white',
    },
    {
      label: UI_COPY.summaryLabels.availableSupplies[lang],
      value: summary.availableSupplyUnits.toLocaleString(),
      tone: 'text-cyan-300',
    },
    {
      label: UI_COPY.summaryLabels.availableVehicles[lang],
      value: summary.availableVehicles,
      tone: 'text-emerald-300',
    },
    {
      label: UI_COPY.summaryLabels.deliveriesOnTheWay[lang],
      value: summary.deliveriesOnTheWay,
      tone: 'text-amber-300',
    },
    {
      label: UI_COPY.summaryLabels.completedDeliveries[lang],
      value: summary.completedDeliveries,
      tone: 'text-emerald-400',
    },
    {
      label: UI_COPY.summaryLabels.weatherWarnings[lang],
      value: summary.weatherWarnings,
      tone: summary.weatherWarnings > 0 ? 'text-amber-300' : 'text-emerald-400',
    },
  ];

  return (
    <div className="space-y-6">
      {/* 3D Earth Hero + Mission Summary */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12 items-stretch">
        <div className="xl:col-span-5 glass-panel rounded-2xl p-6 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <p className="text-xs font-semibold tracking-wide text-cyan-300">
              {UI_COPY.tagline[lang]}
            </p>
            <h2
              className="text-2xl sm:text-3xl font-bold tracking-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              RESQ Swarm AI
            </h2>
            <p className="text-sm leading-relaxed text-slate-300">
              {UI_COPY.homeIntro[lang]}
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={onStartDemo}
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-cyan-400 disabled:opacity-50 whitespace-nowrap"
            >
              <Play className="h-4 w-4" />
              {UI_COPY.startDemo[lang]}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('requests')}
              className="inline-flex items-center gap-2 rounded-lg border border-cyan-400/30 bg-slate-900/70 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:border-cyan-300/60 hover:bg-slate-800 whitespace-nowrap"
            >
              <PlusCircle className="h-4 w-4 text-rose-400" />
              {UI_COPY.requestHelp[lang]}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onPlanDeliveries}
              className="inline-flex items-center gap-2 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-4 py-2.5 text-sm font-medium text-emerald-200 transition-colors hover:bg-emerald-500/20 disabled:opacity-50 whitespace-nowrap"
            >
              <Truck className="h-4 w-4" />
              {UI_COPY.planDeliveries[lang]}
            </button>
          </div>

          {/* Live Weather Card inside Hero */}
          <div className="rounded-xl border border-cyan-400/15 bg-[#060E20]/80 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <CloudRain className="h-4 w-4 text-cyan-400" />
                <span>{state.weather.locationName}</span>
              </div>
              <span
                className={`text-xs font-semibold ${
                  state.weather.warningLevel === 'Warning'
                    ? 'text-rose-400'
                    : state.weather.warningLevel === 'Watch'
                      ? 'text-amber-300'
                      : 'text-emerald-400'
                }`}
              >
                {state.weather.warningLevel} · {state.weather.condition}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums text-slate-300">
              <span className="inline-flex items-center gap-1">
                <Thermometer className="h-3.5 w-3.5 text-cyan-400" />
                {state.weather.temperatureC}°C
              </span>
              <span className="inline-flex items-center gap-1">
                <CloudRain className="h-3.5 w-3.5 text-cyan-400" />
                {state.weather.rainfallMmHr} mm
              </span>
              <span className="inline-flex items-center gap-1">
                <Wind className="h-3.5 w-3.5 text-cyan-400" />
                {state.weather.windSpeedKmh} km/h
              </span>
              <span>Humidity: {state.weather.humidityPct}%</span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <select
                  aria-label="Select region for live weather"
                  value={weatherRegionId}
                  onChange={(e) => {
                    setWeatherRegionId(e.target.value);
                    handleRefreshWeather(e.target.value);
                  }}
                  className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200"
                >
                  {state.nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={refreshingWeather}
                  onClick={() => handleRefreshWeather()}
                  className="inline-flex items-center gap-1 rounded-md border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-1 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${refreshingWeather ? 'animate-spin' : ''}`} />
                  {refreshingWeather ? 'Updating...' : 'Live Weather'}
                </button>
              </div>
              <span className="text-[11px] text-slate-400">{state.weather.dataSource}</span>
            </div>
          </div>
        </div>

        {/* Interactive 3D Earth */}
        <div className="xl:col-span-7">
          <Earth3D state={state} heightClass="h-[430px] xl:h-full min-h-[400px]" />
        </div>
      </section>

      {/* 8 Dynamic Summary Metric Cards */}
      <section aria-label="Emergency Summary Metrics" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {cards.map((card) => (
          <div key={card.label} className="glass-panel rounded-xl p-4">
            <div className="text-xs font-medium text-slate-400">{card.label}</div>
            <div className={`mt-1.5 text-2xl font-bold tabular-nums ${card.tone}`}>{card.value}</div>
          </div>
        ))}
      </section>

      {/* Geographical Map Preview + Shortage & Delivery Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 items-start">
        <div className="lg:col-span-2 space-y-3">
          <GeoMap state={state} compact />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => onNavigate('map')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-cyan-300 hover:underline"
            >
              Open 3D Geographical Map & Route Finder <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="space-y-4">
          <div className="glass-panel rounded-xl p-4">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                <Package className="h-4 w-4 text-cyan-400" />
                Supply Warnings
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('supplies')}
                className="text-xs font-medium text-cyan-300 hover:underline"
              >
                Manage
              </button>
            </div>
            {lowStockList.length === 0 ? (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                All warehouses are above low-stock thresholds.
              </p>
            ) : (
              <ul className="mt-2 space-y-2">
                {lowStockList.slice(0, 4).map((w, i) => (
                  <li key={`${w.warehouse}-${w.item}-${i}`} className="flex items-center justify-between text-xs text-amber-300">
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      {w.warehouse}: {w.item}
                    </span>
                    <span className="font-mono tabular-nums font-semibold">
                      {w.available} {w.unit}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="glass-panel rounded-xl p-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-white">
                <Users className="h-4 w-4 text-cyan-400" />
                AI Team Activity
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('ai-team')}
                className="text-xs font-medium text-cyan-300 hover:underline"
              >
                View team
              </button>
            </div>
            <ul className="mt-2.5 space-y-2">
              {state.assistants.slice(0, 4).map((a) => (
                <li key={a.id} className="text-xs">
                  <div className="font-semibold text-slate-100">{a.name}</div>
                  <div className="text-slate-400">{a.statusMessage}</div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Latest Deliveries & Activity History */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="glass-panel rounded-xl p-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="text-sm font-semibold text-white">Latest Deliveries</h3>
            <button
              type="button"
              onClick={() => onNavigate('deliveries')}
              className="text-xs font-medium text-cyan-300 hover:underline"
            >
              View all
            </button>
          </div>
          {state.deliveries.length === 0 ? (
            <p className="mt-3 text-xs text-slate-400">
              No delivery plans yet. Click "Plan Deliveries" or "Start Demo" to create a relief plan.
            </p>
          ) : (
            <ul className="mt-3 space-y-3">
              {state.deliveries.slice(0, 3).map((d) => (
                <li key={d.id} className="space-y-1.5 border-b border-slate-800/80 pb-2.5 last:border-0 last:pb-0">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">{d.areaName}</span>
                    <span className="font-medium text-cyan-300">{d.status}</span>
                  </div>
                  <div className="text-xs text-slate-400">
                    {d.vehicleName} · Expected arrival {d.expectedArrival}
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full transition-all ${d.status === 'Delivered' ? 'bg-emerald-400' : 'bg-cyan-400'}`}
                      style={{ width: `${d.progressPct}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="glass-panel rounded-xl p-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="text-sm font-semibold text-white">Recent Updates</h3>
            <span className="text-xs text-slate-400">Activity History</span>
          </div>
          <ul className="mt-3 space-y-2.5 max-h-52 overflow-y-auto pr-1">
            {state.activityHistory.slice(0, 6).map((act) => (
              <li key={act.id} className="text-xs border-b border-slate-800/80 pb-2 last:border-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-100">{act.title}</span>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                    {new Date(act.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <p className="mt-0.5 text-slate-400">{act.description}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

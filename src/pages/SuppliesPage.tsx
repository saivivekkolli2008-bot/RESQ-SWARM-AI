import { useState } from 'react';
import { AlertTriangle, CheckCircle2, History, PackagePlus, Search } from 'lucide-react';
import { apiRequest, ApiPayload } from '../api.ts';
import {
  findBestWarehouseForRequest,
  getAvailableStock,
  getLowStockItems,
  SUPPLY_KEYS,
  SUPPLY_LABELS,
} from '../shared/logic.ts';
import type { AppState, SupplyQuantities, Warehouse } from '../shared/types.ts';

interface SuppliesPageProps {
  state: AppState;
  onStateUpdate: (payload: ApiPayload) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function SuppliesPage({ state, onStateUpdate, onNotify }: SuppliesPageProps) {
  const [search, setSearch] = useState('');
  const [selectedWhId, setSelectedWhId] = useState(state.warehouses[0]?.id ?? 'wh-vijayawada');
  const [selectedItem, setSelectedItem] = useState<keyof SupplyQuantities>('foodPackets');
  const [mode, setMode] = useState<'add' | 'set'>('add');
  const [amount, setAmount] = useState(100);
  const [historyWhId, setHistoryWhId] = useState<string | null>(null);
  const historyWh = state.warehouses.find((w) => w.id === historyWhId) ?? null;
  const [busy, setBusy] = useState(false);

  const pendingRequests = state.requests.filter((r) => r.status === 'Pending' || r.status === 'Planned');

  async function handleStockSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = await apiRequest<ApiPayload>(`/api/warehouses/${selectedWhId}/stock`, {
        method: 'POST',
        body: JSON.stringify({
          item: selectedItem,
          mode,
          amount,
        }),
      });
      onStateUpdate(payload);
      onNotify(`Updated ${SUPPLY_LABELS[selectedItem].label} stock.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Stock update failed', true);
    } finally {
      setBusy(false);
    }
  }

  const filteredWarehouses = state.warehouses.filter((wh) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      wh.name.toLowerCase().includes(q) ||
      wh.location.toLowerCase().includes(q) ||
      SUPPLY_KEYS.some((k) => SUPPLY_LABELS[k].label.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white">Supplies & Warehouses</h2>
          <p className="text-sm text-slate-400">
            Track regional relief warehouses, reserved stock, and automatic shortage recommendations.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search warehouse or supply..."
            aria-label="Search warehouses or supplies"
            className="w-full rounded-lg border border-slate-700 bg-slate-900 py-2 pl-9 pr-3 text-sm text-white"
          />
        </div>
      </div>

      {/* Update Stock Form */}
      <form onSubmit={handleStockSubmit} className="glass-panel rounded-xl p-5">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
          <PackagePlus className="h-4 w-4 text-cyan-400" />
          Add or Update Warehouse Stock
        </h3>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-5 items-end">
          <div className="sm:col-span-2">
            <label htmlFor="sup-wh" className="block text-xs font-medium text-slate-300">
              Warehouse
            </label>
            <select
              id="sup-wh"
              value={selectedWhId}
              onChange={(e) => setSelectedWhId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
            >
              {state.warehouses.map((wh) => (
                <option key={wh.id} value={wh.id}>
                  {wh.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="sup-item" className="block text-xs font-medium text-slate-300">
              Supply Item
            </label>
            <select
              id="sup-item"
              value={selectedItem}
              onChange={(e) => setSelectedItem(e.target.value as keyof SupplyQuantities)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
            >
              {SUPPLY_KEYS.map((k) => (
                <option key={k} value={k}>
                  {SUPPLY_LABELS[k].label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="sup-mode" className="block text-xs font-medium text-slate-300">
              Action
            </label>
            <select
              id="sup-mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as 'add' | 'set')}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
            >
              <option value="add">Add Quantity</option>
              <option value="set">Set Total Stock</option>
            </select>
          </div>
          <div className="flex gap-2">
            <div className="flex-1">
              <label htmlFor="sup-qty" className="block text-xs font-medium text-slate-300">
                Quantity
              </label>
              <input
                id="sup-qty"
                type="number"
                min={0}
                required
                value={amount}
                onChange={(e) => setAmount(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm tabular-nums text-white"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="self-end rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
            >
              Save
            </button>
          </div>
        </div>
      </form>

      {/* Warehouse Inventory Cards */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {filteredWarehouses.map((wh) => {
          const avail = getAvailableStock(wh);
          const lowItems = getLowStockItems(wh);

          return (
            <section key={wh.id} className="glass-panel rounded-xl p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-white">{wh.name}</h3>
                  <p className="text-xs text-slate-400">{wh.location}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setHistoryWhId(historyWhId === wh.id ? null : wh.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800"
                >
                  <History className="h-3.5 w-3.5" /> History
                </button>
              </div>

              {lowItems.length > 0 && (
                <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Low stock warning: {lowItems.map((k) => SUPPLY_LABELS[k].label).join(', ')}
                </div>
              )}

              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-2 font-medium">Item</th>
                      <th className="py-2 text-right font-medium">Available</th>
                      <th className="py-2 text-right font-medium">Reserved</th>
                      <th className="py-2 text-right font-medium">Total Stock</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 tabular-nums">
                    {SUPPLY_KEYS.map((key) => {
                      const isLow = lowItems.includes(key);
                      return (
                        <tr key={key}>
                          <td className="py-2 font-medium text-slate-200">{SUPPLY_LABELS[key].label}</td>
                          <td className={`py-2 text-right font-semibold ${isLow ? 'text-amber-300' : 'text-emerald-400'}`}>
                            {avail[key].toLocaleString()} {SUPPLY_LABELS[key].unit}
                          </td>
                          <td className="py-2 text-right text-slate-400">{wh.reserved[key].toLocaleString()}</td>
                          <td className="py-2 text-right text-slate-300">{wh.stock[key].toLocaleString()}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {historyWh?.id === wh.id && (
                <div className="mt-4 border-t border-slate-800 pt-3">
                  <h4 className="text-xs font-semibold text-white">Supply History</h4>
                  <ul className="mt-2 max-h-36 overflow-y-auto space-y-1.5 text-xs text-slate-400">
                    {wh.history.slice(0, 8).map((h) => (
                      <li key={h.id} className="flex justify-between gap-2">
                        <span>
                          <strong className="text-slate-200">{h.action}:</strong> {h.note}
                        </span>
                        <span className="font-mono tabular-nums shrink-0 text-slate-500">
                          {new Date(h.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          );
        })}
      </div>

      {pendingRequests.length > 0 && (
        <section className="glass-panel rounded-xl p-5">
          <h3 className="text-sm font-semibold text-white">
            Automatic Warehouse Matching for Active Requests
          </h3>
          <div className="mt-3 space-y-2.5">
            {pendingRequests.map((req) => {
              const match = findBestWarehouseForRequest(state.warehouses, state.nodes, state.roads, req);
              if (!match) return null;
              return (
                <div
                  key={req.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2.5 text-xs last:border-0"
                >
                  <div className="text-slate-300">
                    <span className="font-semibold text-white">{req.areaName}:</span> Recommended warehouse is{' '}
                    <strong className="text-cyan-200">{match.warehouse.name}</strong>
                    {match.shortageSummary && <span className="text-amber-300"> · {match.shortageSummary}</span>}
                    {match.alternativeNote && <span className="text-cyan-300"> · {match.alternativeNote}</span>}
                  </div>
                  <span className={`inline-flex items-center gap-1 font-semibold ${match.fulfillment.canFulfillAll ? 'text-emerald-400' : 'text-amber-300'}`}>
                    {match.fulfillment.canFulfillAll ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" /> Full Stock Available
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="h-3.5 w-3.5" /> Partial Stock
                      </>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

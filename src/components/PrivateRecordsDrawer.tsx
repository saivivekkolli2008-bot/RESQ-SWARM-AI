import { useState } from 'react';
import { Cloud, Database, Download, Lock, Plus, Trash2, X } from 'lucide-react';
import type { SavedOperationalRecord, OperationalRecordType } from '../firebase.ts';
import type { AppState } from '../shared/types.ts';

interface PrivateRecordsDrawerProps {
  open: boolean;
  onClose: () => void;
  userName: string;
  userEmail: string;
  records: SavedOperationalRecord[];
  saving: boolean;
  onSaveSnapshot: (title: string, recordType: OperationalRecordType) => Promise<void>;
  onLoadSnapshot: (record: SavedOperationalRecord) => void;
  onDeleteRecord: (recordId: string) => Promise<void>;
  currentState: AppState;
}

export function PrivateRecordsDrawer({
  open,
  onClose,
  userName,
  userEmail,
  records,
  saving,
  onSaveSnapshot,
  onLoadSnapshot,
  onDeleteRecord,
  currentState,
}: PrivateRecordsDrawerProps) {
  const [title, setTitle] = useState('');
  const [recordType, setRecordType] = useState<OperationalRecordType>('snapshot');

  if (!open) return null;

  const activeReqs = currentState.requests.filter((r) => r.status !== 'Delivered' && r.status !== 'Cancelled').length;
  const activeDeliveries = currentState.deliveries.filter((d) => d.status === 'On the Way' || d.status === 'Approved').length;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const label =
      title.trim() ||
      `Relief Snapshot (${activeReqs} active requests, ${activeDeliveries} active deliveries)`;
    await onSaveSnapshot(label, recordType);
    setTitle('');
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs">
      <div
        role="dialog"
        aria-label="Private Firestore Operational Records"
        className="w-full max-w-lg h-full overflow-y-auto border-l border-cyan-500/20 bg-[#071126] p-6 text-slate-100 shadow-2xl flex flex-col justify-between gap-6"
      >
        <div className="space-y-5">
          <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <div className="flex items-center gap-2 text-cyan-300 text-xs font-semibold">
                <Lock className="h-3.5 w-3.5" />
                Private Coordinator Storage (Firestore)
              </div>
              <h2 className="mt-1 font-display text-lg font-bold text-white">
                Cloud Operational Records
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Signed in as <span className="text-slate-200 font-medium">{userName}</span>
                {userEmail ? ` (${userEmail})` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close private records drawer"
              className="rounded-lg border border-slate-700/80 p-1.5 text-slate-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="rounded-xl border border-cyan-500/20 bg-cyan-950/25 p-3 text-xs text-slate-300 leading-relaxed">
            Records saved here are encrypted in transit and protected by owner-only Firestore security rules. Public visitors explore the demo workspace without accessing any private records.
          </div>

          <form onSubmit={handleSubmit} className="glass-panel rounded-xl p-4 space-y-3">
            <div className="text-xs font-semibold text-white">Save Current Operational State</div>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              placeholder="e.g., Krishna Delta Evening Dispatch Plan"
              className="w-full rounded-lg border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs text-white placeholder:text-slate-500"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <select
                aria-label="Record category"
                value={recordType}
                onChange={(e) => setRecordType(e.target.value as OperationalRecordType)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="snapshot">Operational Snapshot</option>
                <option value="request">Help Request Log</option>
                <option value="dispatch">Dispatch Plan Record</option>
              </select>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                {saving ? 'Saving...' : 'Save to Firestore'}
              </button>
            </div>
          </form>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="font-semibold text-slate-200">Saved Private Records ({records.length})</span>
              <span className="inline-flex items-center gap-1 text-emerald-300">
                <Cloud className="h-3.5 w-3.5" /> Live Sync
              </span>
            </div>

            {records.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 text-xs text-slate-400">
                No private Firestore records saved yet. Save a snapshot above or update requests/deliveries while signed in.
              </div>
            ) : (
              <ul className="space-y-2.5">
                {records.map((rec) => (
                  <li
                    key={rec.id}
                    className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-white">{rec.title}</div>
                        <div className="text-[11px] text-cyan-300/80 capitalize">
                          {rec.id === 'workspace-main' ? 'Auto-Synced Workspace' : rec.recordType} ·{' '}
                          {new Date(rec.updatedAtIso).toLocaleString()}
                        </div>
                      </div>
                      <span className="text-[11px] font-medium text-emerald-300">{rec.status}</span>
                    </div>
                    {rec.summary && (
                      <p className="text-xs text-slate-400 leading-relaxed">{rec.summary}</p>
                    )}
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onLoadSnapshot(rec)}
                        className="inline-flex items-center gap-1 rounded-md border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20"
                      >
                        <Download className="h-3 w-3" /> Load View
                      </button>
                      {rec.id !== 'workspace-main' && (
                        <button
                          type="button"
                          onClick={() => onDeleteRecord(rec.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20"
                        >
                          <Trash2 className="h-3 w-3" /> Delete
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="border-t border-slate-800 pt-3 flex items-center justify-between text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <Database className="h-3.5 w-3.5 text-cyan-400" />
            Development Fallback: Local Demo Storage
          </span>
          <span>Owner-Scoped UID Rules</span>
        </div>
      </div>
    </div>
  );
}

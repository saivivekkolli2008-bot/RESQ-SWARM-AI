import { useState } from 'react';
import {
  CloudRain,
  Compass,
  HeartHandshake,
  MessageSquareText,
  PackageSearch,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { apiRequest } from '../api.ts';
import type { AppState, AssistantId } from '../shared/types.ts';

interface AITeamPageProps {
  state: AppState;
  geminiConfigured: boolean;
  onPlanTopDelivery: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const ASSISTANT_ICONS: Record<AssistantId, typeof CloudRain> = {
  weather: CloudRain,
  help: HeartHandshake,
  supply: PackageSearch,
  vehicle: Truck,
  route: Compass,
  leader: ShieldCheck,
};

export function AITeamPage({
  state,
  geminiConfigured,
  onPlanTopDelivery,
  onNotify,
}: AITeamPageProps) {
  const [briefing, setBriefing] = useState<{ summary: string; source: 'Gemini' | 'Rule-based'; cached: boolean } | null>(null);
  const [loadingBriefing, setLoadingBriefing] = useState(false);

  async function handleGenerateBriefing() {
    setLoadingBriefing(true);
    try {
      const res = await apiRequest<{ summary: string; source: 'Gemini' | 'Rule-based'; cached: boolean }>(
        '/api/ai/team-briefing',
        { method: 'POST' }
      );
      setBriefing(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to generate team summary', true);
    } finally {
      setLoadingBriefing(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white">AI Team</h2>
          <p className="text-sm text-slate-400">
            Six specialized assistants coordinate weather, requests, supplies, vehicles, and routes for your approval.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={loadingBriefing}
            onClick={handleGenerateBriefing}
            className="inline-flex items-center gap-2 rounded-lg border border-cyan-400/30 bg-slate-900/70 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <MessageSquareText className="h-4 w-4 text-cyan-400" />
            {loadingBriefing
              ? 'Summarizing...'
              : geminiConfigured
                ? 'Summarize Team Findings (Gemini)'
                : 'Summarize Team Findings'}
          </button>
          <button
            type="button"
            onClick={onPlanTopDelivery}
            className="rounded-lg bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
          >
            Prepare Delivery Plan
          </button>
        </div>
      </div>

      {briefing && (
        <section className="glass-panel rounded-xl border-cyan-400/35 p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-cyan-300">Combined AI Team Summary</span>
            <span className="text-slate-400">
              Source: {briefing.source}
              {briefing.cached ? ' (cached)' : ''}
            </span>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-slate-200">{briefing.summary}</p>
        </section>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {state.assistants.map((assistant) => {
          const Icon = ASSISTANT_ICONS[assistant.id];
          const tone =
            assistant.alertLevel === 'Urgent'
              ? 'text-rose-400'
              : assistant.alertLevel === 'Attention'
                ? 'text-amber-300'
                : 'text-emerald-400';

          return (
            <article key={assistant.id} className="glass-panel rounded-xl p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-cyan-400/20 bg-cyan-500/10 text-cyan-300">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-white">{assistant.name}</h3>
                    <p className="text-xs text-slate-400">{assistant.role}</p>
                  </div>
                </div>

                <div className="mt-4 space-y-2.5 text-xs">
                  <div>
                    <span className="text-slate-400">Status: </span>
                    <span className={`font-semibold ${tone}`}>{assistant.statusMessage}</span>
                  </div>
                  <div>
                    <div className="font-medium text-slate-300">Latest finding</div>
                    <p className="mt-0.5 text-slate-400">{assistant.latestFinding}</p>
                  </div>
                  <div>
                    <div className="font-medium text-slate-300">Recommendation</div>
                    <p className="mt-0.5 text-slate-200">{assistant.recommendation}</p>
                  </div>
                </div>
              </div>

              <div className="mt-4 border-t border-slate-800 pt-3 text-[11px] text-slate-400">
                <div>{assistant.explanation}</div>
                <div className="mt-1 font-mono tabular-nums text-slate-500">
                  Updated {new Date(assistant.lastUpdated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

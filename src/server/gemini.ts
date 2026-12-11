import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { AppState, DeliveryPlan } from '../shared/types.ts';
import {
  answerOperationalQuestionRuleBased,
  computeDashboardSummary,
  getAvailableStock,
} from '../shared/logic.ts';

const responseCache = new Map<string, { answer: string; source: 'Gemini' | 'Rule-based'; cachedAt: number }>();
const CACHE_MAX = 60;

function getClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function isGeminiConfigured(): boolean {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  return Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
}

function setCached(key: string, value: { answer: string; source: 'Gemini' | 'Rule-based' }) {
  if (responseCache.size >= CACHE_MAX) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey) responseCache.delete(oldestKey);
  }
  responseCache.set(key, { ...value, cachedAt: Date.now() });
}

function buildCompactStateContext(state: AppState): string {
  const summary = computeDashboardSummary(state);
  const requests = state.requests
    .filter((r) => r.status !== 'Cancelled')
    .slice(0, 6)
    .map(
      (r) =>
        `${r.areaName} (${r.disasterType}, ${r.urgency}, score ${r.priorityScore}, status ${r.status}, ${r.affectedPeople} people)`
    );
  const warehouses = state.warehouses.map((w) => {
    const avail = getAvailableStock(w);
    return `${w.name}: food=${avail.foodPackets}, water=${avail.drinkingWater}L, med=${avail.medicines}`;
  });
  const vehicles = state.vehicles.map(
    (v) => `${v.name} (${v.type}, ${v.maxCapacityKg}kg, ${v.status}, at ${v.currentLocationName})`
  );
  const blockedRoads = state.roads
    .filter((r) => r.status === 'Blocked')
    .map((r) => `${r.fromName}-${r.toName}`);
  const deliveries = state.deliveries.slice(0, 5).map(
    (d) =>
      `${d.areaName} from ${d.warehouseName} via ${d.vehicleName} (${d.routeNodeNames.join('->')}, ${d.distanceKm}km, ~${d.estimatedMinutes}m, status ${d.status})`
  );

  return JSON.stringify({
    summary,
    weather: {
      condition: state.weather.condition,
      rainfallMmHr: state.weather.rainfallMmHr,
      windSpeedKmh: state.weather.windSpeedKmh,
      warningLevel: state.weather.warningLevel,
    },
    requests,
    warehouses,
    vehicles,
    blockedRoads,
    deliveries,
  });
}

async function callGeminiWithTimeout(prompt: string, systemInstruction: string): Promise<string> {
  const ai = getClient();
  if (!ai) {
    throw new Error('GEMINI_NOT_CONFIGURED');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });
    const text = response.text?.trim();
    if (!text) {
      throw new Error('EMPTY_GEMINI_RESPONSE');
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
}

export async function askOperationalAI(
  state: AppState,
  question: string
): Promise<{ answer: string; source: 'Gemini' | 'Rule-based'; cached: boolean; note?: string }> {
  const cleanQuestion = question.trim().slice(0, 500);
  const cacheKey = `ask:${state.lastUpdated}:${cleanQuestion.toLowerCase()}`;
  const hit = responseCache.get(cacheKey);
  if (hit) {
    return { answer: hit.answer, source: hit.source, cached: true };
  }

  const fallbackAnswer = answerOperationalQuestionRuleBased(state, cleanQuestion);

  if (!isGeminiConfigured()) {
    setCached(cacheKey, { answer: fallbackAnswer, source: 'Rule-based' });
    return {
      answer: fallbackAnswer,
      source: 'Rule-based',
      cached: false,
      note: 'Using rule-based operational lookup (Gemini API key not configured).',
    };
  }

  try {
    const contextJson = buildCompactStateContext(state);
    const systemInstruction =
      'You are the RESQ Swarm AI emergency relief assistant. Answer in plain, friendly English under 180 words. Only state facts present in the provided JSON operational data. Never invent locations, counts, or routes. Never guarantee real-world road safety.';
    const prompt = `Operational Data:\n${contextJson}\n\nUser Question: ${cleanQuestion}`;
    const text = await callGeminiWithTimeout(prompt, systemInstruction);
    setCached(cacheKey, { answer: text, source: 'Gemini' });
    return { answer: text, source: 'Gemini', cached: false };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'AI request unavailable';
    return {
      answer: fallbackAnswer,
      source: 'Rule-based',
      cached: false,
      note: `Fallback to rule-based answer (${reason}).`,
    };
  }
}

export async function explainDeliveryPlanWithAI(
  state: AppState,
  plan: DeliveryPlan
): Promise<{ explanation: string; source: 'Gemini' | 'Rule-based'; cached: boolean }> {
  const cacheKey = `plan:${plan.id}:${plan.routeRoadIds.join(',')}:${plan.vehicleId}:${plan.status}`;
  const hit = responseCache.get(cacheKey);
  if (hit) {
    return { explanation: hit.answer, source: hit.source, cached: true };
  }

  const ruleExplanation = `${plan.reason} Route uses ${plan.routeNodeNames.join(' → ')} with ${plan.dangerLevel} danger level.${
    plan.shortageWarning ? ` Note: ${plan.shortageWarning}` : ''
  } Human approval is required before dispatch.`;

  if (!isGeminiConfigured()) {
    setCached(cacheKey, { answer: ruleExplanation, source: 'Rule-based' });
    return { explanation: ruleExplanation, source: 'Rule-based', cached: false };
  }

  try {
    const systemInstruction =
      'You are explaining an emergency relief delivery plan to a human coordinator in simple, non-technical English under 120 words. Summarize why this warehouse, vehicle, and route were picked, mention any risks, and remind the user to double-check real road conditions.';
    const prompt = JSON.stringify({
      area: plan.areaName,
      warehouse: plan.warehouseName,
      vehicle: plan.vehicleName,
      weightKg: plan.totalWeightKg,
      route: plan.routeNodeNames,
      distanceKm: plan.distanceKm,
      estimatedMinutes: plan.estimatedMinutes,
      dangerLevel: plan.dangerLevel,
      knownRisks: plan.knownRisks,
      weather: state.weather.condition,
      shortageWarning: plan.shortageWarning,
    });
    const text = await callGeminiWithTimeout(prompt, systemInstruction);
    setCached(cacheKey, { answer: text, source: 'Gemini' });
    return { explanation: text, source: 'Gemini', cached: false };
  } catch {
    return { explanation: ruleExplanation, source: 'Rule-based', cached: false };
  }
}

export async function generateTeamBriefingWithAI(
  state: AppState
): Promise<{ summary: string; source: 'Gemini' | 'Rule-based'; cached: boolean }> {
  const cacheKey = `brief:${state.lastUpdated}`;
  const hit = responseCache.get(cacheKey);
  if (hit) {
    return { summary: hit.answer, source: hit.source, cached: true };
  }

  const ruleSummary = answerOperationalQuestionRuleBased(state, 'summarize today emergency operations');
  if (!isGeminiConfigured()) {
    setCached(cacheKey, { answer: ruleSummary, source: 'Rule-based' });
    return { summary: ruleSummary, source: 'Rule-based', cached: false };
  }

  try {
    const systemInstruction =
      'Summarize the combined findings of the 6 RESQ Swarm AI assistants (Weather Watcher, Help Planner, Supply Finder, Vehicle Manager, Route Finder, Team Leader) in 3-4 simple sentences under 150 words. Use only facts in the provided JSON.';
    const prompt = JSON.stringify({
      assistants: state.assistants.map((a) => ({
        name: a.name,
        finding: a.latestFinding,
        recommendation: a.recommendation,
      })),
      summary: computeDashboardSummary(state),
    });
    const text = await callGeminiWithTimeout(prompt, systemInstruction);
    setCached(cacheKey, { answer: text, source: 'Gemini' });
    return { summary: text, source: 'Gemini', cached: false };
  } catch {
    return { summary: ruleSummary, source: 'Rule-based', cached: false };
  }
}

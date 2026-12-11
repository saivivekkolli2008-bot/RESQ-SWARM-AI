import { AppState, DashboardSummary } from './shared/types.ts';

export interface ApiPayload {
  state: AppState;
  summary: DashboardSummary;
  geminiConfigured: boolean;
  googleMapsConfigured: boolean;
  message?: string;
  reroutedCount?: number;
  warnings?: string[];
}

export async function apiRequest<T = ApiPayload>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

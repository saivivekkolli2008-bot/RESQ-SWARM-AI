import type { WeatherStatus } from '../shared/types.ts';

interface CachedWeather {
  weather: WeatherStatus;
  expiresAt: number;
}

const weatherCache = new Map<string, CachedWeather>();
const CACHE_TTL_MS = 10 * 60 * 1000;

function decodeWmoWeather(code: number): { condition: string; riskBoost: number } {
  if (code === 0) return { condition: 'Clear Sky', riskBoost: 0 };
  if (code <= 3) return { condition: 'Partly Cloudy', riskBoost: 0 };
  if (code === 45 || code === 48) return { condition: 'Dense Fog', riskBoost: 1 };
  if (code >= 51 && code <= 57) return { condition: 'Drizzle', riskBoost: 1 };
  if (code >= 61 && code <= 67) return { condition: 'Steady Rain', riskBoost: 2 };
  if (code >= 71 && code <= 77) return { condition: 'Snow / Sleet', riskBoost: 2 };
  if (code >= 80 && code <= 82) return { condition: 'Heavy Rain Showers', riskBoost: 2 };
  if (code >= 95) return { condition: 'Thunderstorm & Lightning', riskBoost: 3 };
  return { condition: 'Cloudy Conditions', riskBoost: 0 };
}

export async function fetchLiveWeather(
  locationName: string,
  lat: number,
  lng: number,
  affectedAreas: string[]
): Promise<{ weather: WeatherStatus; live: boolean; error?: string }> {
  const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const cached = weatherCache.get(key);
  if (cached && Date.now() < cached.expiresAt) {
    return { weather: { ...cached.weather, locationName, affectedAreas }, live: true };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}` +
      `&longitude=${encodeURIComponent(lng)}` +
      `&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m` +
      `&timezone=auto`;

    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Weather API responded with ${res.status}`);
    }
    const data = (await res.json()) as {
      current?: {
        temperature_2m?: number;
        relative_humidity_2m?: number;
        precipitation?: number;
        weather_code?: number;
        wind_speed_10m?: number;
      };
    };

    const current = data.current;
    if (!current) {
      throw new Error('Missing current weather reading');
    }

    const temp = Math.round(Number(current.temperature_2m ?? 28));
    const humidity = Math.round(Number(current.relative_humidity_2m ?? 75));
    const rain = Math.round((Number(current.precipitation ?? 0) + Number.EPSILON) * 10) / 10;
    const wind = Math.round(Number(current.wind_speed_10m ?? 12));
    const code = Number(current.weather_code ?? 1);
    const decoded = decodeWmoWeather(code);

    let warningLevel: 'Normal' | 'Watch' | 'Warning' = 'Normal';
    if (rain >= 15 || wind >= 50 || decoded.riskBoost >= 3) {
      warningLevel = 'Warning';
    } else if (rain >= 3 || wind >= 30 || decoded.riskBoost >= 1) {
      warningLevel = 'Watch';
    }

    const summary =
      warningLevel === 'Warning'
        ? `Live conditions in ${locationName}: ${decoded.condition} (${rain} mm rain, ${wind} km/h wind). Dispatch teams should monitor low-lying roads.`
        : warningLevel === 'Watch'
          ? `Live conditions in ${locationName}: ${decoded.condition} (${temp}°C, ${wind} km/h wind). Moderate caution advised on coastal routes.`
          : `Live conditions in ${locationName}: ${decoded.condition} (${temp}°C, ${humidity}% humidity, ${wind} km/h wind). Roads are clear of severe weather.`;

    const weather: WeatherStatus = {
      locationName,
      lat,
      lng,
      condition: decoded.condition,
      temperatureC: temp,
      humidityPct: humidity,
      rainfallMmHr: rain,
      windSpeedKmh: wind,
      warningLevel,
      affectedAreas,
      summary,
      updatedAt: new Date().toISOString(),
      dataSource: 'Live Weather · Open-Meteo',
    };

    weatherCache.set(key, { weather, expiresAt: Date.now() + CACHE_TTL_MS });
    return { weather, live: true };
  } catch (err) {
    return {
      weather: {
        locationName,
        lat,
        lng,
        condition: 'Coastal Monsoon & Gusts',
        temperatureC: 28,
        humidityPct: 84,
        rainfallMmHr: 42,
        windSpeedKmh: 58,
        warningLevel: 'Warning',
        affectedAreas,
        summary: `Unable to reach live weather feed; showing fallback conditions for ${locationName}.`,
        updatedAt: new Date().toISOString(),
        dataSource: 'Simulated Weather Feed',
      },
      live: false,
      error: err instanceof Error ? err.message : 'Weather feed unreachable',
    };
  } finally {
    clearTimeout(timer);
  }
}

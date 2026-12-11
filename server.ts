import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { EmergencyStore } from './src/server/store.ts';
import {
  askOperationalAI,
  explainDeliveryPlanWithAI,
  generateTeamBriefingWithAI,
  isGeminiConfigured,
} from './src/server/gemini.ts';
import { fetchLiveWeather } from './src/server/weather.ts';
import { computeDashboardSummary, findShortestRoute } from './src/shared/logic.ts';
import type { SimulationScenario, VehicleType } from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfigured = fs.existsSync(path.join(__dirname, 'firebase-applet-config.json'));

const app = express();
app.set('trust proxy', 1);
const store = new EmergencyStore(path.join(__dirname, '.resq-state.json'));

app.use(express.json({ limit: '256kb' }));
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

function createRateLimiter(maxRequests: number, windowMs: number, message: string) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || 'local';
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || now > entry.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (entry.count >= maxRequests) {
      return res.status(429).json({ error: message });
    }
    entry.count += 1;
    return next();
  };
}

const apiRateLimiter = createRateLimiter(
  120,
  60_000,
  'Too many API requests in a short window. Please wait a moment and try again.'
);
const aiRateLimiter = createRateLimiter(
  25,
  60_000,
  'Too many AI requests in a short time. Please wait a minute before asking again.'
);
const weatherRateLimiter = createRateLimiter(
  20,
  60_000,
  'Weather refresh limit reached for this minute. Showing latest cached weather.'
);

app.use('/api', apiRateLimiter, (_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

function buildPayload() {
  const state = store.getState();
  return {
    state,
    summary: computeDashboardSummary(state),
    geminiConfigured: isGeminiConfigured(),
    googleMapsConfigured: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY?.trim()),
  };
}

// Health check for Cloud Run
app.get('/api/health', (_req: Request, res: Response) => {
  const state = store.getState();
  res.json({
    status: 'ok',
    service: 'RESQ Swarm AI',
    storageMode: state.storageMode,
    firebaseConfigured,
    geminiConfigured: isGeminiConfigured(),
    googleMapsConfigured: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY?.trim()),
    timestamp: new Date().toISOString(),
  });
});

// Get full application state
app.get('/api/state', (_req: Request, res: Response) => {
  res.json(buildPayload());
});

// Live Weather (Open-Meteo with cached/simulated fallback)
app.post('/api/weather/refresh', weatherRateLimiter, async (req: Request, res: Response) => {
  const state = store.getState();
  const nodeId = req.body?.nodeId ? String(req.body.nodeId) : undefined;
  const node = nodeId ? state.nodes.find((n) => n.id === nodeId) : undefined;
  const lat = Number(req.body?.lat ?? node?.lat ?? state.weather.lat);
  const lng = Number(req.body?.lng ?? node?.lng ?? state.weather.lng);
  const locationName = String(req.body?.locationName || node?.name || state.weather.locationName);
  const affectedAreas = state.requests
    .filter((r) => r.status !== 'Delivered' && r.status !== 'Cancelled')
    .map((r) => r.areaName);

  const weatherRes = await fetchLiveWeather(locationName, lat, lng, affectedAreas);
  store.setWeather(weatherRes.weather);
  return res.json({
    ...buildPayload(),
    live: weatherRes.live,
    message: weatherRes.live
      ? `Live weather updated for ${locationName}.`
      : `Weather feed unavailable (${weatherRes.error || 'offline'}); using fallback data.`,
  });
});

// Reset demo state
app.post('/api/reset', (_req: Request, res: Response) => {
  store.resetAll();
  res.json(buildPayload());
});

// Help Requests
app.post('/api/requests', (req: Request, res: Response) => {
  const body = req.body ?? {};
  const result = store.addRequest({
    areaId: String(body.areaId || ''),
    disasterType: body.disasterType || 'Flood',
    affectedPeople: Number(body.affectedPeople),
    vulnerablePeople: Number(body.vulnerablePeople || 0),
    suppliesNeeded: body.suppliesNeeded || {},
    urgency: body.urgency || 'High',
    notes: body.notes ? String(body.notes) : '',
  });
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.status(201).json({ ...buildPayload(), request: result.request });
});

app.patch('/api/requests/:id', (req: Request, res: Response) => {
  const result = store.updateRequest(String(req.params.id), req.body ?? {});
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.json({ ...buildPayload(), request: result.request });
});

app.post('/api/requests/:id/cancel', (req: Request, res: Response) => {
  const result = store.cancelRequest(String(req.params.id));
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.json(buildPayload());
});

// Supplies / Warehouses
app.post('/api/warehouses/:id/stock', (req: Request, res: Response) => {
  const body = req.body ?? {};
  const mode = body.mode === 'set' ? 'set' : 'add';
  const result = store.updateWarehouseStock(
    String(req.params.id),
    body.item,
    mode,
    Number(body.amount),
    body.note ? String(body.note) : undefined
  );
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.json(buildPayload());
});

// Vehicles: Registration, Tracking Authorization, Live Position, Breakdown & Repair
app.post('/api/vehicles', (req: Request, res: Response) => {
  const body = req.body ?? {};
  const result = store.registerVehicle({
    name: String(body.name || ''),
    type: (body.type || 'Van') as VehicleType,
    hubNodeId: String(body.hubNodeId || ''),
    maxCapacityKg: Number(body.maxCapacityKg),
    callsign: body.callsign ? String(body.callsign) : undefined,
    driverName: body.driverName ? String(body.driverName) : undefined,
    trackingAuthorized: Boolean(body.trackingAuthorized),
  });
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.status(201).json({ ...buildPayload(), vehicle: result.vehicle });
});

app.post('/api/vehicles/:id/tracking', (req: Request, res: Response) => {
  const result = store.setVehicleTrackingAuth(String(req.params.id), Boolean(req.body?.authorized));
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.json(buildPayload());
});

app.post('/api/vehicles/:id/location', (req: Request, res: Response) => {
  const body = req.body ?? {};
  const result = store.updateVehicleLocation(
    String(req.params.id),
    Number(body.lat),
    Number(body.lng),
    body.source === 'Route Telemetry' ? 'Route Telemetry' : body.source === 'Hub Base' ? 'Hub Base' : 'Authorized GPS',
    body.locationLabel ? String(body.locationLabel) : undefined
  );
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.json(buildPayload());
});

app.post('/api/vehicles/:id/breakdown', (req: Request, res: Response) => {
  const result = store.breakDownVehicle(
    String(req.params.id),
    req.body?.reason ? String(req.body.reason) : undefined
  );
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.json({ ...buildPayload(), message: result.replacementNote });
});

app.post('/api/vehicles/:id/repair', (req: Request, res: Response) => {
  const result = store.repairVehicle(String(req.params.id));
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.json(buildPayload());
});

// Roads & Route Finding
app.post('/api/roads/:id/status', (req: Request, res: Response) => {
  const status = req.body?.status;
  if (status !== 'Open' && status !== 'Caution' && status !== 'Blocked') {
    return res.status(400).json({ error: 'Road status must be Open, Caution, or Blocked.' });
  }
  const result = store.setRoadStatus(
    String(req.params.id),
    status,
    req.body?.reason ? String(req.body.reason) : undefined
  );
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.json({ ...buildPayload(), reroutedCount: result.reroutedCount, warnings: result.warnings });
});

app.post('/api/routes/find', (req: Request, res: Response) => {
  const { startNodeId, endNodeId, excludeRoadIds } = req.body ?? {};
  const state = store.getState();
  const route = findShortestRoute(
    state.nodes,
    state.roads,
    String(startNodeId || ''),
    String(endNodeId || ''),
    Array.isArray(excludeRoadIds) ? excludeRoadIds.map(String) : []
  );
  return res.json({ route });
});

// Deliveries
app.post('/api/deliveries/plan', (req: Request, res: Response) => {
  const requestId = req.body?.requestId ? String(req.body.requestId) : undefined;
  const result = store.planDelivery(requestId);
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.status(201).json({ ...buildPayload(), plans: result.plans });
});

app.post('/api/deliveries/:id/approve', (req: Request, res: Response) => {
  const result = store.approveDelivery(String(req.params.id));
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.json(buildPayload());
});

app.post('/api/deliveries/:id/reject', (req: Request, res: Response) => {
  const result = store.rejectDelivery(String(req.params.id));
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.json(buildPayload());
});

app.post('/api/deliveries/:id/reroute', (req: Request, res: Response) => {
  const result = store.findAnotherRoute(String(req.params.id));
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.json(buildPayload());
});

app.post('/api/deliveries/:id/start', (req: Request, res: Response) => {
  const result = store.startDelivery(String(req.params.id));
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.json(buildPayload());
});

app.post('/api/deliveries/:id/complete', (req: Request, res: Response) => {
  const result = store.completeDelivery(String(req.params.id));
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.json(buildPayload());
});

app.post('/api/deliveries/:id/cancel', (req: Request, res: Response) => {
  const result = store.cancelDelivery(String(req.params.id));
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.json(buildPayload());
});

app.post('/api/deliveries/:id/explain', aiRateLimiter, async (req: Request, res: Response) => {
  const state = store.getState();
  const plan = state.deliveries.find((d) => d.id === String(req.params.id));
  if (!plan) {
    return res.status(404).json({ error: 'Delivery plan not found.' });
  }
  const aiRes = await explainDeliveryPlanWithAI(state, plan);
  store.attachAiExplanation(plan.id, aiRes.explanation, aiRes.source);
  return res.json({ ...buildPayload(), explanation: aiRes.explanation, source: aiRes.source, cached: aiRes.cached });
});

// Try a Disaster Simulation
app.post('/api/simulation/start', (req: Request, res: Response) => {
  const scenario = (req.body?.scenario || 'Flood Emergency') as SimulationScenario;
  store.startSimulation(scenario);
  return res.json(buildPayload());
});

app.post('/api/simulation/next', (_req: Request, res: Response) => {
  const result = store.nextSimulationStep();
  return res.json({ ...buildPayload(), message: result.message });
});

app.post('/api/simulation/pause', (_req: Request, res: Response) => {
  store.pauseSimulation();
  return res.json(buildPayload());
});

app.post('/api/simulation/resume', (_req: Request, res: Response) => {
  store.resumeSimulation();
  return res.json(buildPayload());
});

app.post('/api/simulation/reset', (_req: Request, res: Response) => {
  store.resetAll();
  return res.json(buildPayload());
});

app.post('/api/simulation/block-road', (_req: Request, res: Response) => {
  const result = store.blockActiveRoad();
  return res.json({ ...buildPayload(), message: result.message });
});

app.post('/api/simulation/breakdown-vehicle', (_req: Request, res: Response) => {
  const result = store.breakDownActiveVehicle();
  return res.json({ ...buildPayload(), message: result.message });
});

app.post('/api/simulation/reduce-supplies', (_req: Request, res: Response) => {
  const result = store.reduceActiveWarehouseSupplies();
  return res.json({ ...buildPayload(), message: result.message });
});

app.post('/api/simulation/urgent-medical', (_req: Request, res: Response) => {
  const result = store.addUrgentMedicalRequest();
  return res.json({ ...buildPayload(), message: result.message });
});

app.post('/api/simulation/complete-delivery', (_req: Request, res: Response) => {
  const state = store.getState();
  const target =
    state.deliveries.find((d) => d.status === 'On the Way') ||
    state.deliveries.find((d) => d.status === 'Approved');
  if (!target) {
    return res.status(400).json({ error: 'No approved or active delivery is ready to complete.' });
  }
  const result = store.completeDelivery(target.id);
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.json(buildPayload());
});

// Ask AI & Team Briefing
app.post('/api/ai/ask', aiRateLimiter, async (req: Request, res: Response) => {
  const question = String(req.body?.question || '').trim();
  if (!question) {
    return res.status(400).json({ error: 'Please enter a question.' });
  }
  const result = await askOperationalAI(store.getState(), question);
  return res.json(result);
});

app.post('/api/ai/team-briefing', aiRateLimiter, async (_req: Request, res: Response) => {
  const result = await generateTeamBriefingWithAI(store.getState());
  return res.json(result);
});

async function startServer() {
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '1h',
        immutable: true,
      })
    );
    app.use(express.static(distDir, { maxAge: '5m' }));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`RESQ Swarm AI server running on http://0.0.0.0:${port}`);
  });

  const shutdown = () => {
    server.close(() => {
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

export default app;

if (process.env.VERCEL !== '1') {
  startServer();
}

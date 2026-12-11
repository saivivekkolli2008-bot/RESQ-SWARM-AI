import type {
  AppState,
  AssistantStatus,
  DangerLevel,
  DashboardSummary,
  DeliveryPlan,
  EmergencyRequest,
  MapNode,
  PriorityBreakdown,
  RoadSegment,
  RouteResult,
  SupplyQuantities,
  UrgencyLevel,
  Vehicle,
  Warehouse,
} from './types.ts';

export const SUPPLY_LABELS: Record<keyof SupplyQuantities, { label: string; unit: string; weightKg: number }> = {
  foodPackets: { label: 'Food Packets', unit: 'packets', weightKg: 0.5 },
  drinkingWater: { label: 'Drinking Water', unit: 'liters', weightKg: 1.0 },
  medicines: { label: 'Medicines', unit: 'kits', weightKg: 0.3 },
  firstAidKits: { label: 'First-Aid Kits', unit: 'kits', weightKg: 1.0 },
  blankets: { label: 'Blankets', unit: 'units', weightKg: 1.2 },
  emergencyKits: { label: 'Emergency Kits', unit: 'kits', weightKg: 2.0 },
};

export const SUPPLY_KEYS = Object.keys(SUPPLY_LABELS) as (keyof SupplyQuantities)[];

export function calculateSupplyWeightKg(supplies: SupplyQuantities): number {
  let total = 0;
  for (const key of SUPPLY_KEYS) {
    const qty = Math.max(0, Number(supplies[key]) || 0);
    total += qty * SUPPLY_LABELS[key].weightKg;
  }
  return Math.round(total * 10) / 10;
}

export function calculatePriorityScore(
  req: Pick<EmergencyRequest, 'urgency' | 'affectedPeople' | 'vulnerablePeople' | 'createdAt'>,
  nowMs: number = Date.now()
): PriorityBreakdown {
  const urgencyMap: Record<UrgencyLevel, number> = {
    Critical: 45,
    High: 30,
    Medium: 18,
    Low: 8,
  };
  const urgencyPoints = urgencyMap[req.urgency] ?? 10;
  const populationPoints = Math.min(25, Math.round((Math.max(0, req.affectedPeople) / 1000) * 25));
  const vulnerabilityPoints = Math.min(20, Math.round((Math.max(0, req.vulnerablePeople) / 150) * 20));
  const createdMs = new Date(req.createdAt).getTime();
  const waitMinutes = Number.isFinite(createdMs) ? Math.max(0, (nowMs - createdMs) / 60000) : 0;
  const waitingPoints = Math.min(10, Math.round(waitMinutes / 5));

  return {
    urgencyPoints,
    populationPoints,
    vulnerabilityPoints,
    waitingPoints,
    total: urgencyPoints + populationPoints + vulnerabilityPoints + waitingPoints,
  };
}

export function getAvailableStock(warehouse: Warehouse): SupplyQuantities {
  return {
    foodPackets: Math.max(0, warehouse.stock.foodPackets - warehouse.reserved.foodPackets),
    drinkingWater: Math.max(0, warehouse.stock.drinkingWater - warehouse.reserved.drinkingWater),
    medicines: Math.max(0, warehouse.stock.medicines - warehouse.reserved.medicines),
    firstAidKits: Math.max(0, warehouse.stock.firstAidKits - warehouse.reserved.firstAidKits),
    blankets: Math.max(0, warehouse.stock.blankets - warehouse.reserved.blankets),
    emergencyKits: Math.max(0, warehouse.stock.emergencyKits - warehouse.reserved.emergencyKits),
  };
}

export function getLowStockItems(warehouse: Warehouse): (keyof SupplyQuantities)[] {
  const avail = getAvailableStock(warehouse);
  return SUPPLY_KEYS.filter((k) => avail[k] <= warehouse.lowStockThreshold[k]);
}

export interface WarehouseFulfillmentCheck {
  canFulfillAll: boolean;
  missingItems: Partial<SupplyQuantities>;
  fulfillableSupplies: SupplyQuantities;
}

export function checkWarehouseFulfillment(
  warehouse: Warehouse,
  required: SupplyQuantities
): WarehouseFulfillmentCheck {
  const avail = getAvailableStock(warehouse);
  const missingItems: Partial<SupplyQuantities> = {};
  const fulfillableSupplies: SupplyQuantities = {
    foodPackets: 0,
    drinkingWater: 0,
    medicines: 0,
    firstAidKits: 0,
    blankets: 0,
    emergencyKits: 0,
  };
  let canFulfillAll = true;

  for (const key of SUPPLY_KEYS) {
    const need = Math.max(0, required[key] || 0);
    const have = Math.max(0, avail[key] || 0);
    if (have >= need) {
      fulfillableSupplies[key] = need;
    } else {
      canFulfillAll = false;
      fulfillableSupplies[key] = have;
      missingItems[key] = need - have;
    }
  }

  return { canFulfillAll, missingItems, fulfillableSupplies };
}

export function findShortestRoute(
  nodes: MapNode[],
  roads: RoadSegment[],
  startNodeId: string,
  endNodeId: string,
  excludeRoadIds: string[] = []
): RouteResult {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const startNode = nodeMap.get(startNodeId);
  const endNode = nodeMap.get(endNodeId);

  if (!startNode || !endNode) {
    return {
      found: false,
      startNodeId,
      endNodeId,
      startName: startNode?.name ?? startNodeId,
      endName: endNode?.name ?? endNodeId,
      nodeIds: [],
      nodeNames: [],
      roadIds: [],
      distanceKm: 0,
      estimatedMinutes: 0,
      dangerLevel: 'High',
      knownRisks: ['Starting location or destination was not found on the road network.'],
      warning: 'Invalid start or destination node.',
    };
  }

  if (startNodeId === endNodeId) {
    return {
      found: true,
      startNodeId,
      endNodeId,
      startName: startNode.name,
      endName: endNode.name,
      nodeIds: [startNodeId],
      nodeNames: [startNode.name],
      roadIds: [],
      distanceKm: 0,
      estimatedMinutes: 0,
      dangerLevel: 'Low',
      knownRisks: [],
    };
  }

  const excluded = new Set(excludeRoadIds);
  const adjacency = new Map<string, { neighborId: string; road: RoadSegment; weight: number }[]>();

  for (const n of nodes) {
    adjacency.set(n.id, []);
  }

  for (const road of roads) {
    if (road.status === 'Blocked' || excluded.has(road.id)) {
      continue;
    }
    const weatherPenalty =
      road.weatherRisk === 'High' ? 25 : road.weatherRisk === 'Moderate' ? 10 : 0;
    const cautionPenalty = road.status === 'Caution' ? 15 : 0;
    const weight = road.baseTimeMin + weatherPenalty + cautionPenalty;

    adjacency.get(road.fromId)?.push({ neighborId: road.toId, road, weight });
    adjacency.get(road.toId)?.push({ neighborId: road.fromId, road, weight });
  }

  const dist = new Map<string, number>();
  const prevNode = new Map<string, string>();
  const prevRoad = new Map<string, RoadSegment>();
  const visited = new Set<string>();

  for (const n of nodes) {
    dist.set(n.id, Infinity);
  }
  dist.set(startNodeId, 0);

  while (visited.size < nodes.length) {
    let current: string | null = null;
    let smallest = Infinity;
    for (const [id, d] of dist.entries()) {
      if (!visited.has(id) && d < smallest) {
        smallest = d;
        current = id;
      }
    }
    if (current === null || smallest === Infinity) break;
    if (current === endNodeId) break;

    visited.add(current);
    const neighbors = adjacency.get(current) || [];
    for (const edge of neighbors) {
      if (visited.has(edge.neighborId)) continue;
      const alt = smallest + edge.weight;
      if (alt < (dist.get(edge.neighborId) ?? Infinity)) {
        dist.set(edge.neighborId, alt);
        prevNode.set(edge.neighborId, current);
        prevRoad.set(edge.neighborId, edge.road);
      }
    }
  }

  if ((dist.get(endNodeId) ?? Infinity) === Infinity) {
    return {
      found: false,
      startNodeId,
      endNodeId,
      startName: startNode.name,
      endName: endNode.name,
      nodeIds: [],
      nodeNames: [],
      roadIds: [],
      distanceKm: 0,
      estimatedMinutes: 0,
      dangerLevel: 'High',
      knownRisks: ['All connecting roads are currently blocked.'],
      warning: `No open route is currently available from ${startNode.name} to ${endNode.name}.`,
    };
  }

  const nodeIds: string[] = [];
  const roadIds: string[] = [];
  const usedRoads: RoadSegment[] = [];
  let step: string | undefined = endNodeId;
  while (step) {
    nodeIds.unshift(step);
    const road = prevRoad.get(step);
    if (road) {
      roadIds.unshift(road.id);
      usedRoads.unshift(road);
    }
    step = prevNode.get(step);
  }

  let distanceKm = 0;
  let estimatedMinutes = 0;
  let maxDanger: DangerLevel = 'Low';
  const risks = new Set<string>();

  for (const r of usedRoads) {
    distanceKm += r.distanceKm;
    const weatherDelay = r.weatherRisk === 'High' ? 18 : r.weatherRisk === 'Moderate' ? 8 : 0;
    const cautionDelay = r.status === 'Caution' ? 10 : 0;
    estimatedMinutes += r.baseTimeMin + weatherDelay + cautionDelay;

    if (r.weatherRisk === 'High' || r.status === 'Caution') {
      if (maxDanger !== 'High' && r.weatherRisk === 'High') maxDanger = 'High';
      else if (maxDanger === 'Low') maxDanger = 'Moderate';
      risks.add(`${r.fromName} to ${r.toName}: ${r.status === 'Caution' ? 'Waterlogged / Caution' : 'Heavy rain risk'}`);
    } else if (r.weatherRisk === 'Moderate') {
      if (maxDanger === 'Low') maxDanger = 'Moderate';
      risks.add(`${r.fromName} to ${r.toName}: Moderate coastal wind`);
    }
  }

  const destNode = nodeMap.get(endNodeId);
  if (destNode && destNode.dangerLevel === 'High') {
    maxDanger = 'High';
    risks.add(`${destNode.name} is currently marked High danger (${destNode.disasterType ?? 'Disaster'}).`);
  }

  return {
    found: true,
    startNodeId,
    endNodeId,
    startName: startNode.name,
    endName: endNode.name,
    nodeIds,
    nodeNames: nodeIds.map((id) => nodeMap.get(id)?.name ?? id),
    roadIds,
    distanceKm,
    estimatedMinutes,
    dangerLevel: maxDanger,
    knownRisks: Array.from(risks),
  };
}

export interface WarehouseMatchResult {
  warehouse: Warehouse;
  route: RouteResult;
  fulfillment: WarehouseFulfillmentCheck;
  alternativeNote?: string;
  shortageSummary?: string;
}

export function findBestWarehouseForRequest(
  warehouses: Warehouse[],
  nodes: MapNode[],
  roads: RoadSegment[],
  request: EmergencyRequest
): WarehouseMatchResult | null {
  const candidates: WarehouseMatchResult[] = [];

  for (const wh of warehouses) {
    const fulfillment = checkWarehouseFulfillment(wh, request.suppliesNeeded);
    const route = findShortestRoute(nodes, roads, wh.nodeId, request.areaId);
    candidates.push({ warehouse: wh, route, fulfillment });
  }

  // Prefer warehouses that can fulfill 100% AND have an open route, sorted by shortest travel time
  const fullWithRoute = candidates
    .filter((c) => c.fulfillment.canFulfillAll && c.route.found)
    .sort((a, b) => a.route.estimatedMinutes - b.route.estimatedMinutes);

  if (fullWithRoute.length > 0) {
    return fullWithRoute[0];
  }

  // Otherwise pick one with an open route and highest fulfillment coverage
  const withRoute = candidates
    .filter((c) => c.route.found)
    .sort((a, b) => {
      const aTotal = SUPPLY_KEYS.reduce((s, k) => s + a.fulfillment.fulfillableSupplies[k], 0);
      const bTotal = SUPPLY_KEYS.reduce((s, k) => s + b.fulfillment.fulfillableSupplies[k], 0);
      if (bTotal !== aTotal) return bTotal - aTotal;
      return a.route.estimatedMinutes - b.route.estimatedMinutes;
    });

  if (withRoute.length > 0) {
    const chosen = withRoute[0];
    const missingEntries = Object.entries(chosen.fulfillment.missingItems)
      .filter(([, v]) => (v ?? 0) > 0)
      .map(([k, v]) => `${v} ${SUPPLY_LABELS[k as keyof SupplyQuantities].label}`);

    const backup = candidates.find(
      (c) => c.warehouse.id !== chosen.warehouse.id && c.route.found && c.fulfillment.canFulfillAll
    );
    const partialBackup = candidates.find(
      (c) =>
        c.warehouse.id !== chosen.warehouse.id &&
        c.route.found &&
        Object.keys(chosen.fulfillment.missingItems).every(
          (k) =>
            getAvailableStock(c.warehouse)[k as keyof SupplyQuantities] >=
            (chosen.fulfillment.missingItems[k as keyof SupplyQuantities] ?? 0)
        )
    );

    chosen.shortageSummary =
      missingEntries.length > 0
        ? `${chosen.warehouse.name} is short by: ${missingEntries.join(', ')}.`
        : undefined;

    if (backup) {
      chosen.alternativeNote = `Recommend switching to ${backup.warehouse.name}, which has full stock available.`;
    } else if (partialBackup) {
      chosen.alternativeNote = `Remaining shortage can be covered by ${partialBackup.warehouse.name}.`;
    } else if (missingEntries.length > 0) {
      chosen.alternativeNote = 'No single warehouse has the full missing amount; restock or split across depots.';
    }
    return chosen;
  }

  return candidates[0] ?? null;
}

export function selectSuitableVehicle(
  vehicles: Vehicle[],
  requiredWeightKg: number,
  preferredNodeId: string,
  urgency: UrgencyLevel,
  medicineHeavy: boolean
): { vehicle: Vehicle | null; reason: string } {
  const available = vehicles.filter((v) => v.status === 'Available' && !v.currentDeliveryId);
  if (available.length === 0) {
    return { vehicle: null, reason: 'No vehicles are currently available.' };
  }

  const capable = available.filter((v) => v.maxCapacityKg >= requiredWeightKg);
  if (capable.length === 0) {
    const maxCap = Math.max(...available.map((v) => v.maxCapacityKg));
    return {
      vehicle: null,
      reason: `Load weight (${requiredWeightKg} kg) exceeds the largest available vehicle (${maxCap} kg). Reduce load or wait for a large truck.`,
    };
  }

  // Score candidates: prefer same hub, prefer Ambulance if medical/critical and fits, avoid huge waste
  const scored = capable
    .map((v) => {
      let score = 0;
      if (v.currentLocationId === preferredNodeId) score += 50;
      if (medicineHeavy && urgency === 'Critical' && v.type === 'Ambulance') score += 35;
      // Fit efficiency: tighter capacity fit gets higher bonus
      const utilization = requiredWeightKg / v.maxCapacityKg;
      score += Math.round(utilization * 25);
      return { vehicle: v, score };
    })
    .sort((a, b) => b.score - a.score);

  const best = scored[0].vehicle;
  return {
    vehicle: best,
    reason: `Selected ${best.name} (${best.type}, ${best.maxCapacityKg} kg limit) for ${requiredWeightKg} kg load.`,
  };
}

export function recommendReplacementVehicle(
  vehicles: Vehicle[],
  brokenVehicleId: string,
  requiredWeightKg: number,
  preferredNodeId: string
): { vehicle: Vehicle | null; reason: string } {
  const candidates = vehicles.filter(
    (v) => v.id !== brokenVehicleId && v.status === 'Available' && !v.currentDeliveryId && v.maxCapacityKg >= requiredWeightKg
  );
  if (candidates.length === 0) {
    return {
      vehicle: null,
      reason: `No available replacement vehicle can carry ${requiredWeightKg} kg safely.`,
    };
  }
  const sameHub = candidates.find((v) => v.currentLocationId === preferredNodeId);
  const chosen = sameHub ?? candidates.sort((a, b) => a.maxCapacityKg - b.maxCapacityKg)[0];
  return {
    vehicle: chosen,
    reason: `Recommended replacement: ${chosen.name} (${chosen.type}, ${chosen.maxCapacityKg} kg capacity) at ${chosen.currentLocationName}.`,
  };
}

export function formatExpectedArrival(minutesFromNow: number, nowMs: number = Date.now()): string {
  const eta = new Date(nowMs + Math.max(1, minutesFromNow) * 60000);
  return eta.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

export function computeDashboardSummary(state: AppState): DashboardSummary {
  const activeRequests = state.requests.filter(
    (r) => r.status !== 'Delivered' && r.status !== 'Cancelled'
  );
  const uniqueAreas = new Set(activeRequests.map((r) => r.areaId));
  const peopleAffected = activeRequests.reduce((sum, r) => sum + r.affectedPeople, 0);
  const urgentRequests = activeRequests.filter(
    (r) => r.urgency === 'Critical' || r.urgency === 'High'
  ).length;

  const availableSupplyUnits = state.warehouses.reduce((total, wh) => {
    const avail = getAvailableStock(wh);
    return (
      total +
      avail.foodPackets +
      avail.drinkingWater +
      avail.medicines +
      avail.firstAidKits +
      avail.blankets +
      avail.emergencyKits
    );
  }, 0);

  const availableVehicles = state.vehicles.filter((v) => v.status === 'Available').length;
  const deliveriesOnTheWay = state.deliveries.filter((d) => d.status === 'On the Way').length;
  const completedDeliveries = state.deliveries.filter((d) => d.status === 'Delivered').length;
  const blockedOrCautionRoads = state.roads.filter((r) => r.status !== 'Open').length;
  const weatherWarnings =
    (state.weather.warningLevel === 'Warning' || state.weather.warningLevel === 'Watch' ? 1 : 0) +
    (blockedOrCautionRoads > 0 ? 1 : 0);

  return {
    areasNeedingHelp: uniqueAreas.size,
    peopleAffected,
    urgentRequests,
    availableSupplyUnits,
    availableVehicles,
    deliveriesOnTheWay,
    completedDeliveries,
    weatherWarnings,
  };
}

export function refreshRequestPriorities(requests: EmergencyRequest[], nowMs: number = Date.now()): EmergencyRequest[] {
  return requests.map((req) => {
    const breakdown = calculatePriorityScore(req, nowMs);
    return {
      ...req,
      priorityScore: breakdown.total,
      priorityBreakdown: breakdown,
    };
  });
}

export function evaluateAssistants(state: AppState, nowIso: string = new Date().toISOString()): AssistantStatus[] {
  const pendingRequests = [...state.requests]
    .filter((r) => r.status === 'Pending' || r.status === 'Planned')
    .sort((a, b) => b.priorityScore - a.priorityScore);

  const topRequest = pendingRequests[0];
  const blockedRoads = state.roads.filter((r) => r.status === 'Blocked');
  const cautionRoads = state.roads.filter((r) => r.status === 'Caution');
  const availableVehicles = state.vehicles.filter((v) => v.status === 'Available');
  const brokenVehicles = state.vehicles.filter((v) => v.status === 'Under Repair');
  const proposedPlans = state.deliveries.filter((d) => d.status === 'Proposed');
  const activeDeliveries = state.deliveries.filter((d) => d.status === 'On the Way');

  const lowStockWarnings = state.warehouses.flatMap((wh) =>
    getLowStockItems(wh).map((item) => `${wh.name}: low ${SUPPLY_LABELS[item].label}`)
  );

  // Best warehouse & route check for top pending request
  const topMatch = topRequest
    ? findBestWarehouseForRequest(state.warehouses, state.nodes, state.roads, topRequest)
    : null;
  const topWeight = topRequest ? calculateSupplyWeightKg(topRequest.suppliesNeeded) : 0;
  const topVehicleMatch =
    topRequest && topMatch
      ? selectSuitableVehicle(
          state.vehicles,
          topWeight,
          topMatch.warehouse.nodeId,
          topRequest.urgency,
          topRequest.suppliesNeeded.medicines > 50
        )
      : null;

  return [
    {
      id: 'weather',
      name: 'Weather Watcher',
      role: 'Monitors rain, wind, and storm warnings',
      statusMessage:
        state.weather.warningLevel === 'Warning'
          ? 'Checking weather conditions — heavy storm warning active.'
          : 'Checking weather conditions.',
      latestFinding: `${state.weather.condition}: ${state.weather.rainfallMmHr} mm/hr rain, ${state.weather.windSpeedKmh} km/h winds.`,
      recommendation:
        state.weather.affectedAreas.length > 0
          ? `Advise caution near ${state.weather.affectedAreas.join(', ')}.`
          : 'Weather is calm across delivery corridors.',
      explanation: 'Watches rainfall and wind speed to flag risky roads before vehicles depart.',
      lastUpdated: nowIso,
      alertLevel: state.weather.warningLevel === 'Warning' ? 'Urgent' : state.weather.warningLevel === 'Watch' ? 'Attention' : 'Normal',
    },
    {
      id: 'help',
      name: 'Help Planner',
      role: 'Ranks emergency requests by urgency and need',
      statusMessage: topRequest
        ? `Prioritized ${pendingRequests.length} active help request${pendingRequests.length === 1 ? '' : 's'}.`
        : 'All current help requests are fulfilled or underway.',
      latestFinding: topRequest
        ? `${topRequest.areaName} ranks highest (score ${topRequest.priorityScore}/100, ${topRequest.urgency} urgency, ${topRequest.affectedPeople} people).`
        : 'No pending community requests waiting.',
      recommendation: topRequest
        ? `Serve ${topRequest.areaName} first with ${topRequest.suppliesNeeded.foodPackets} food packets and ${topRequest.suppliesNeeded.drinkingWater}L water.`
        : 'Monitor for incoming community requests.',
      explanation: 'Scores requests transparently using urgency, population, vulnerable people, and wait time.',
      lastUpdated: nowIso,
      alertLevel: topRequest?.urgency === 'Critical' ? 'Urgent' : topRequest ? 'Attention' : 'Normal',
    },
    {
      id: 'supply',
      name: 'Supply Finder',
      role: 'Locates available food, water, and medicines',
      statusMessage: topRequest
        ? 'Looking for available food and water.'
        : 'Checking warehouse reserves.',
      latestFinding:
        lowStockWarnings.length > 0
          ? `Low stock alert: ${lowStockWarnings[0]}${lowStockWarnings.length > 1 ? ` (+${lowStockWarnings.length - 1} more)` : ''}.`
          : topMatch
            ? `${topMatch.warehouse.name} can supply ${topMatch.fulfillment.canFulfillAll ? 'all requested items' : 'partial items'} for ${topRequest?.areaName}.`
            : 'All 4 Andhra Pradesh depots are stocked and ready.',
      recommendation: topMatch?.alternativeNote
        ? topMatch.alternativeNote
        : topMatch
          ? `Draw supplies from ${topMatch.warehouse.name}.`
          : 'Keep reserves balanced across depots.',
      explanation: 'Tracks available minus reserved stock so supplies are never promised twice.',
      lastUpdated: nowIso,
      alertLevel: lowStockWarnings.length > 0 || (topMatch && !topMatch.fulfillment.canFulfillAll) ? 'Attention' : 'Normal',
    },
    {
      id: 'vehicle',
      name: 'Vehicle Manager',
      role: 'Matches safe vehicles without overloading',
      statusMessage:
        brokenVehicles.length > 0
          ? `Handling breakdown on ${brokenVehicles[0].name}.`
          : 'Finding a suitable vehicle.',
      latestFinding: `${availableVehicles.length} of ${state.vehicles.length} vehicles available${brokenVehicles.length > 0 ? ` · ${brokenVehicles.length} under repair` : ''}.`,
      recommendation:
        topVehicleMatch?.vehicle
          ? `Assign ${topVehicleMatch.vehicle.name} (${topWeight} kg load / ${topVehicleMatch.vehicle.maxCapacityKg} kg max).`
          : topVehicleMatch?.reason ?? 'All active deliveries have assigned vehicles.',
      explanation: 'Checks capacity limits, vehicle type, and prevents double-booking.',
      lastUpdated: nowIso,
      alertLevel: brokenVehicles.length > 0 || (topRequest && !topVehicleMatch?.vehicle) ? 'Urgent' : 'Normal',
    },
    {
      id: 'route',
      name: 'Route Finder',
      role: 'Finds shortest open roads avoiding blockages',
      statusMessage:
        blockedRoads.length > 0
          ? `Avoiding ${blockedRoads.length} blocked road${blockedRoads.length > 1 ? 's' : ''}.`
          : 'Checking available roads.',
      latestFinding:
        blockedRoads.length > 0
          ? `Blocked: ${blockedRoads.map((r) => `${r.fromName}–${r.toName}`).join(', ')}.`
          : `${cautionRoads.length} caution road${cautionRoads.length === 1 ? '' : 's'} monitored; main corridors open.`,
      recommendation:
        topMatch && topMatch.route.found
          ? `Route via ${topMatch.route.nodeNames.join(' → ')} (${topMatch.route.distanceKm} km, ~${topMatch.route.estimatedMinutes} min).`
          : topMatch?.route.warning ?? 'Road network ready for route planning.',
      explanation: 'Uses shortest-path routing while excluding blocked segments and factoring weather delays.',
      lastUpdated: nowIso,
      alertLevel: blockedRoads.length > 0 || (topMatch && !topMatch.route.found) ? 'Urgent' : cautionRoads.length > 0 ? 'Attention' : 'Normal',
    },
    {
      id: 'leader',
      name: 'Team Leader',
      role: 'Combines all recommendations for human approval',
      statusMessage:
        proposedPlans.length > 0
          ? 'Delivery plan ready for approval.'
          : activeDeliveries.length > 0
            ? `Monitoring ${activeDeliveries.length} active deliver${activeDeliveries.length === 1 ? 'y' : 'ies'}.`
            : 'Preparing your delivery plan.',
      latestFinding: `${proposedPlans.length} plan${proposedPlans.length === 1 ? '' : 's'} waiting for approval · ${activeDeliveries.length} on the way.`,
      recommendation:
        proposedPlans.length > 0
          ? `Review plan for ${proposedPlans[0].areaName} and approve when ready.`
          : topRequest
            ? `Click "Plan Deliveries" to generate a coordinated plan for ${topRequest.areaName}.`
            : 'Operations are up to date.',
      explanation: 'Collects all 5 assistant findings, prevents conflicts, and asks you before dispatching.',
      lastUpdated: nowIso,
      alertLevel: proposedPlans.length > 0 ? 'Attention' : 'Normal',
    },
  ];
}

export function buildDeliveryPlanForRequest(
  state: AppState,
  request: EmergencyRequest,
  nowIso: string = new Date().toISOString()
): { plan: DeliveryPlan | null; error?: string } {
  if (request.status === 'Delivered' || request.status === 'Cancelled') {
    return { plan: null, error: `Request for ${request.areaName} is already ${request.status}.` };
  }

  const existingActive = state.deliveries.find(
    (d) =>
      d.requestId === request.id &&
      (d.status === 'Proposed' || d.status === 'Approved' || d.status === 'On the Way')
  );
  if (existingActive) {
    return {
      plan: null,
      error: `A delivery plan (${existingActive.status}) already exists for ${request.areaName}.`,
    };
  }

  const match = findBestWarehouseForRequest(state.warehouses, state.nodes, state.roads, request);
  if (!match) {
    return { plan: null, error: 'No warehouse is configured in the system.' };
  }
  if (!match.route.found) {
    return {
      plan: null,
      error: match.route.warning ?? `No open road connects any warehouse to ${request.areaName}.`,
    };
  }

  const suppliesToSend = match.fulfillment.fulfillableSupplies;
  const totalWeightKg = calculateSupplyWeightKg(suppliesToSend);
  if (totalWeightKg <= 0) {
    return {
      plan: null,
      error: `All warehouses lack available stock for ${request.areaName}'s request.`,
    };
  }

  const vehiclePick = selectSuitableVehicle(
    state.vehicles,
    totalWeightKg,
    match.warehouse.nodeId,
    request.urgency,
    suppliesToSend.medicines >= 50
  );

  if (!vehiclePick.vehicle) {
    return { plan: null, error: vehiclePick.reason };
  }

  const plan: DeliveryPlan = {
    id: `del-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    requestId: request.id,
    areaId: request.areaId,
    areaName: request.areaName,
    warehouseId: match.warehouse.id,
    warehouseName: match.warehouse.name,
    supplies: suppliesToSend,
    totalWeightKg,
    vehicleId: vehiclePick.vehicle.id,
    vehicleName: vehiclePick.vehicle.name,
    routeNodeIds: match.route.nodeIds,
    routeNodeNames: match.route.nodeNames,
    routeRoadIds: match.route.roadIds,
    distanceKm: match.route.distanceKm,
    estimatedMinutes: match.route.estimatedMinutes,
    expectedArrival: formatExpectedArrival(match.route.estimatedMinutes),
    dangerLevel: match.route.dangerLevel,
    knownRisks: match.route.knownRisks,
    reason: `${match.warehouse.name} is the closest depot with supplies (${match.route.distanceKm} km, ~${match.route.estimatedMinutes} min). ${vehiclePick.reason}`,
    shortageWarning: match.shortageSummary,
    alternativeWarehouseNote: match.alternativeNote,
    aiSource: 'Rule-based',
    status: 'Proposed',
    progressPct: 0,
    createdAt: nowIso,
  };

  return { plan };
}

export function answerOperationalQuestionRuleBased(state: AppState, question: string): string {
  const q = question.toLowerCase();
  const summary = computeDashboardSummary(state);
  const pending = [...state.requests]
    .filter((r) => r.status !== 'Delivered' && r.status !== 'Cancelled')
    .sort((a, b) => b.priorityScore - a.priorityScore);

  if (q.includes('first') || q.includes('priority') || q.includes('urgent') || q.includes('which village')) {
    if (pending.length === 0) {
      return 'There are no pending help requests right now. All active communities have been served or cancelled.';
    }
    const top = pending[0];
    return `${top.areaName} needs help first (Priority Score: ${top.priorityScore}/100). It is facing a ${top.disasterType} with ${top.urgency} urgency, ${top.affectedPeople} affected people, and ${top.vulnerablePeople} vulnerable residents.`;
  }

  if (q.includes('water') || q.includes('supply') || q.includes('food') || q.includes('medicine') || q.includes('warehouse')) {
    const lines = state.warehouses.map((wh) => {
      const avail = getAvailableStock(wh);
      return `${wh.name}: ${avail.drinkingWater}L water, ${avail.foodPackets} food packets, ${avail.medicines} medicine kits`;
    });
    return `Available warehouse supplies (excluding reserved stock):\n• ${lines.join('\n• ')}`;
  }

  if (q.includes('vehicle') || q.includes('truck') || q.includes('van') || q.includes('ambulance')) {
    const avail = state.vehicles.filter((v) => v.status === 'Available');
    const busy = state.vehicles.filter((v) => v.status !== 'Available');
    const availText =
      avail.length > 0
        ? avail.map((v) => `${v.name} (${v.type}, ${v.maxCapacityKg} kg at ${v.currentLocationName})`).join(', ')
        : 'None right now';
    return `${avail.length} vehicle(s) are currently available: ${availText}. ${busy.length} vehicle(s) are assigned, on the way, or under repair.`;
  }

  if (q.includes('route') || q.includes('blocked') || q.includes('road')) {
    const blocked = state.roads.filter((r) => r.status === 'Blocked');
    const activePlan = state.deliveries.find((d) => d.status === 'Proposed' || d.status === 'Approved' || d.status === 'On the Way');
    const blockedText =
      blocked.length > 0
        ? `Currently blocked roads: ${blocked.map((r) => `${r.fromName} to ${r.toName}`).join(', ')}. When a road is blocked, Route Finder automatically removes it and recalculates the shortest open path.`
        : 'No roads are currently blocked. If a road becomes blocked, Route Finder excludes it and finds the fastest safe alternative.';
    const routeText = activePlan
      ? ` Active route to ${activePlan.areaName}: ${activePlan.routeNodeNames.join(' → ')} (${activePlan.distanceKm} km, ~${activePlan.estimatedMinutes} min, danger level: ${activePlan.dangerLevel}).`
      : '';
    return blockedText + routeText;
  }

  if (q.includes('completed') || q.includes('how many deliveries') || q.includes('delivered')) {
    return `${summary.completedDeliveries} delivery/deliveries completed so far, ${summary.deliveriesOnTheWay} currently on the way, and ${state.deliveries.filter((d) => d.status === 'Proposed').length} waiting for approval.`;
  }

  return `Summary of current operations: ${summary.areasNeedingHelp} area(s) need help (${summary.peopleAffected} people affected, ${summary.urgentRequests} urgent requests). ${summary.availableVehicles} vehicles and ${summary.availableSupplyUnits.toLocaleString()} total supply units are available across ${state.warehouses.length} warehouses. ${summary.deliveriesOnTheWay} deliveries are on the way and ${summary.completedDeliveries} are completed.`;
}

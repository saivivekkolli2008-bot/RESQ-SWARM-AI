import fs from 'fs';
import path from 'path';
import {
  createInitialActivity,
  createInitialAssistants,
  createInitialDeliveries,
  createInitialNodes,
  createInitialRoads,
  createInitialRequests,
  createInitialVehicles,
  createInitialWarehouses,
  createInitialWeather,
  EMPTY_SUPPLIES,
} from '../shared/seedData.ts';
import {
  buildDeliveryPlanForRequest,
  calculatePriorityScore,
  calculateSupplyWeightKg,
  checkWarehouseFulfillment,
  evaluateAssistants,
  findShortestRoute,
  formatExpectedArrival,
  recommendReplacementVehicle,
  refreshRequestPriorities,
  SUPPLY_KEYS,
  SUPPLY_LABELS,
} from '../shared/logic.ts';
import type {
  ActivityLogEntry,
  AppState,
  DeliveryPlan,
  DisasterType,
  EmergencyRequest,
  SimulationScenario,
  SupplyQuantities,
  UrgencyLevel,
  Vehicle,
  VehicleType,
  WeatherStatus,
} from '../shared/types.ts';

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}

export class EmergencyStore {
  private state: AppState;
  private persistFilePath?: string;

  constructor(persistFilePath?: string) {
    this.persistFilePath = persistFilePath;
    this.state = this.loadInitialState();
  }

  private loadInitialState(): AppState {
    if (this.persistFilePath) {
      try {
        if (fs.existsSync(this.persistFilePath)) {
          const raw = fs.readFileSync(this.persistFilePath, 'utf8');
          const parsed = JSON.parse(raw) as AppState;
          if (
            parsed &&
            Array.isArray(parsed.nodes) &&
            Array.isArray(parsed.roads) &&
            Array.isArray(parsed.warehouses) &&
            Array.isArray(parsed.vehicles) &&
            Array.isArray(parsed.requests) &&
            Array.isArray(parsed.deliveries) &&
            parsed.weather
          ) {
            return parsed;
          }
        }
      } catch {
        // Fall back to fresh initial state if persisted snapshot is unreadable
      }
    }
    return this.buildInitialState();
  }

  private persist() {
    if (!this.persistFilePath) return;
    try {
      fs.mkdirSync(path.dirname(this.persistFilePath), { recursive: true });
      fs.writeFileSync(this.persistFilePath, JSON.stringify(this.state), 'utf8');
    } catch {
      // Ignore write failures on read-only environments
    }
  }

  private buildInitialState(): AppState {
    const nowIso = new Date().toISOString();
    const initialRequests = refreshRequestPriorities(createInitialRequests(nowIso));
    const baseState: AppState = {
      nodes: createInitialNodes(),
      roads: createInitialRoads(),
      warehouses: createInitialWarehouses(nowIso),
      vehicles: createInitialVehicles(),
      requests: initialRequests,
      deliveries: createInitialDeliveries(),
      assistants: createInitialAssistants(nowIso),
      weather: createInitialWeather(nowIso),
      activityHistory: createInitialActivity(nowIso),
      simulation: {
        active: false,
        paused: false,
        scenario: null,
        stepIndex: 0,
        timeline: [],
      },
      storageMode: 'Local Demo Storage',
      lastUpdated: nowIso,
    };
    baseState.assistants = evaluateAssistants(baseState, nowIso);
    return baseState;
  }

  private touch(category?: ActivityLogEntry['category'], title?: string, description?: string, actor = 'Coordinator') {
    const nowIso = new Date().toISOString();
    this.state.requests = refreshRequestPriorities(this.state.requests);
    this.state.assistants = evaluateAssistants(this.state, nowIso);
    this.state.lastUpdated = nowIso;

    if (category && title && description) {
      this.state.activityHistory.unshift({
        id: uid('act'),
        timestamp: nowIso,
        category,
        title,
        description,
        actor,
      });
      if (this.state.activityHistory.length > 60) {
        this.state.activityHistory = this.state.activityHistory.slice(0, 60);
      }
    }
    this.persist();
  }

  private pushSimTimeline(actor: string, message: string) {
    const nextStep = this.state.simulation.timeline.length + 1;
    this.state.simulation.timeline.push({
      id: uid('sim'),
      timestamp: new Date().toISOString(),
      stepNumber: nextStep,
      actor,
      message,
    });
  }

  getState(): AppState {
    return this.state;
  }

  resetAll(): AppState {
    this.state = this.buildInitialState();
    this.persist();
    return this.state;
  }

  // ---- HELP REQUESTS ----
  addRequest(input: {
    areaId: string;
    disasterType: DisasterType;
    affectedPeople: number;
    vulnerablePeople: number;
    suppliesNeeded: Partial<SupplyQuantities>;
    urgency: UrgencyLevel;
    notes?: string;
  }): { request?: EmergencyRequest; error?: string } {
    const areaNode = this.state.nodes.find((n) => n.id === input.areaId);
    if (!areaNode) return { error: 'Selected village or area was not found.' };

    const affectedPeople = Math.max(1, Math.floor(Number(input.affectedPeople) || 0));
    const vulnerablePeople = Math.max(0, Math.min(affectedPeople, Math.floor(Number(input.vulnerablePeople) || 0)));

    const suppliesNeeded: SupplyQuantities = {
      foodPackets: Math.max(0, Math.floor(Number(input.suppliesNeeded.foodPackets) || 0)),
      drinkingWater: Math.max(0, Math.floor(Number(input.suppliesNeeded.drinkingWater) || 0)),
      medicines: Math.max(0, Math.floor(Number(input.suppliesNeeded.medicines) || 0)),
      firstAidKits: Math.max(0, Math.floor(Number(input.suppliesNeeded.firstAidKits) || 0)),
      blankets: Math.max(0, Math.floor(Number(input.suppliesNeeded.blankets) || 0)),
      emergencyKits: Math.max(0, Math.floor(Number(input.suppliesNeeded.emergencyKits) || 0)),
    };

    const totalItems = SUPPLY_KEYS.reduce((sum, k) => sum + suppliesNeeded[k], 0);
    if (totalItems <= 0) {
      return { error: 'Please request at least one supply item.' };
    }

    const nowIso = new Date().toISOString();
    const breakdown = calculatePriorityScore({
      urgency: input.urgency,
      affectedPeople,
      vulnerablePeople,
      createdAt: nowIso,
    });

    const newReq: EmergencyRequest = {
      id: uid('req'),
      areaId: areaNode.id,
      areaName: areaNode.name,
      disasterType: input.disasterType,
      affectedPeople,
      vulnerablePeople,
      suppliesNeeded,
      urgency: input.urgency,
      notes: (input.notes || '').trim(),
      status: 'Pending',
      createdAt: nowIso,
      priorityScore: breakdown.total,
      priorityBreakdown: breakdown,
    };

    areaNode.affectedPeople = Math.max(areaNode.affectedPeople, affectedPeople);
    areaNode.disasterType = input.disasterType;
    if (input.urgency === 'Critical') areaNode.dangerLevel = 'High';

    this.state.requests.unshift(newReq);
    this.touch(
      'Request',
      `New ${input.urgency} Request: ${areaNode.name}`,
      `${affectedPeople} people affected by ${input.disasterType}. Needs ${suppliesNeeded.foodPackets} food, ${suppliesNeeded.drinkingWater}L water, ${suppliesNeeded.medicines} medicines.`,
      'Help Planner'
    );
    return { request: newReq };
  }

  updateRequest(
    id: string,
    patch: Partial<{
      disasterType: DisasterType;
      affectedPeople: number;
      vulnerablePeople: number;
      suppliesNeeded: Partial<SupplyQuantities>;
      urgency: UrgencyLevel;
      notes: string;
    }>
  ): { request?: EmergencyRequest; error?: string } {
    const req = this.state.requests.find((r) => r.id === id);
    if (!req) return { error: 'Request not found.' };
    if (req.status === 'Delivered' || req.status === 'Cancelled') {
      return { error: `Cannot edit a request that is already ${req.status}.` };
    }

    if (patch.disasterType) req.disasterType = patch.disasterType;
    if (patch.affectedPeople !== undefined) req.affectedPeople = Math.max(1, Math.floor(patch.affectedPeople));
    if (patch.vulnerablePeople !== undefined) {
      req.vulnerablePeople = Math.max(0, Math.min(req.affectedPeople, Math.floor(patch.vulnerablePeople)));
    }
    if (patch.urgency) req.urgency = patch.urgency;
    if (patch.notes !== undefined) req.notes = patch.notes.trim();
    if (patch.suppliesNeeded) {
      const nextSupplies = { ...req.suppliesNeeded };
      for (const k of SUPPLY_KEYS) {
        if (patch.suppliesNeeded[k] !== undefined) {
          nextSupplies[k] = Math.max(0, Math.floor(Number(patch.suppliesNeeded[k]) || 0));
        }
      }
      const totalItems = SUPPLY_KEYS.reduce((sum, k) => sum + nextSupplies[k], 0);
      if (totalItems <= 0) {
        return { error: 'Please keep at least one supply item in the request.' };
      }
      req.suppliesNeeded = nextSupplies;
    }

    this.touch('Request', `Updated Request: ${req.areaName}`, `Details updated (${req.urgency} urgency).`, 'Coordinator');
    return { request: req };
  }

  cancelRequest(id: string): { request?: EmergencyRequest; error?: string } {
    const req = this.state.requests.find((r) => r.id === id);
    if (!req) return { error: 'Request not found.' };
    if (req.status === 'Delivered') return { error: 'Completed requests cannot be cancelled.' };

    // Cancel any active deliveries tied to this request and release reserved resources
    for (const del of this.state.deliveries) {
      if (del.requestId === id && (del.status === 'Proposed' || del.status === 'Approved' || del.status === 'On the Way')) {
        this.cancelDelivery(del.id);
      }
    }

    req.status = 'Cancelled';
    this.touch('Request', `Cancelled Request: ${req.areaName}`, 'Help request was marked cancelled.', 'Coordinator');
    return { request: req };
  }

  // ---- SUPPLIES ----
  updateWarehouseStock(
    warehouseId: string,
    item: keyof SupplyQuantities,
    mode: 'add' | 'set',
    amount: number,
    note?: string
  ): { error?: string } {
    const wh = this.state.warehouses.find((w) => w.id === warehouseId);
    if (!wh) return { error: 'Warehouse not found.' };
    if (!SUPPLY_KEYS.includes(item)) return { error: 'Invalid supply item.' };

    const numeric = Math.floor(Number(amount));
    if (!Number.isFinite(numeric)) return { error: 'Please enter a valid number.' };

    const nextStock = mode === 'add' ? wh.stock[item] + numeric : numeric;
    if (nextStock < 0) {
      return { error: 'Stock cannot be negative.' };
    }
    if (nextStock < wh.reserved[item]) {
      return {
        error: `Cannot reduce ${SUPPLY_LABELS[item].label} below ${wh.reserved[item]} reserved units for active deliveries.`,
      };
    }

    const diff = nextStock - wh.stock[item];
    wh.stock[item] = nextStock;
    wh.history.unshift({
      id: uid('hist'),
      timestamp: new Date().toISOString(),
      action: mode === 'add' && diff >= 0 ? 'Added' : diff < 0 ? 'Reduced' : 'Updated',
      item,
      amountChange: diff,
      note: note?.trim() || `${SUPPLY_LABELS[item].label} updated to ${nextStock}.`,
    });

    this.touch(
      'Supply',
      `Stock Updated at ${wh.name}`,
      `${SUPPLY_LABELS[item].label} ${diff >= 0 ? `increased by ${diff}` : `reduced by ${Math.abs(diff)}`} (now ${nextStock}).`,
      'Supply Finder'
    );
    return {};
  }

  // ---- VEHICLES ----
  breakDownVehicle(vehicleId: string, reason = 'Engine failure reported during operation'): {
    replacementNote?: string;
    error?: string;
  } {
    const vehicle = this.state.vehicles.find((v) => v.id === vehicleId);
    if (!vehicle) return { error: 'Vehicle not found.' };
    if (vehicle.status === 'Under Repair') return { error: `${vehicle.name} is already under repair.` };

    const activeDeliveryId = vehicle.currentDeliveryId;
    vehicle.status = 'Under Repair';
    vehicle.issueNote = reason;

    let replacementNote = 'Vehicle marked Under Repair.';

    if (activeDeliveryId) {
      const del = this.state.deliveries.find((d) => d.id === activeDeliveryId);
      if (del && (del.status === 'Approved' || del.status === 'On the Way' || del.status === 'Proposed')) {
        const wh = this.state.warehouses.find((w) => w.id === del.warehouseId);
        const rec = recommendReplacementVehicle(
          this.state.vehicles,
          vehicle.id,
          del.totalWeightKg,
          wh?.nodeId ?? 'node-vijayawada'
        );

        vehicle.currentDeliveryId = null;
        vehicle.assignedSuppliesKg = 0;
        vehicle.expectedArrival = null;

        if (rec.vehicle) {
          const replacement = rec.vehicle;
          del.vehicleId = replacement.id;
          del.vehicleName = replacement.name;
          del.reason += ` Reassigned after ${vehicle.name} breakdown.`;
          if (del.status === 'Approved' || del.status === 'On the Way') {
            replacement.status = del.status === 'On the Way' ? 'On the Way' : 'Assigned';
            replacement.currentDeliveryId = del.id;
            replacement.assignedSuppliesKg = del.totalWeightKg;
            replacement.expectedArrival = del.expectedArrival;
          }
          replacementNote = `${vehicle.name} broke down. ${rec.reason} Automatically reassigned to delivery for ${del.areaName}.`;
        } else {
          del.knownRisks.push(`Vehicle ${vehicle.name} broke down and no replacement is available.`);
          replacementNote = `${vehicle.name} broke down. ${rec.reason}`;
        }
      }
    }

    this.touch('Vehicle', `Vehicle Breakdown: ${vehicle.name}`, replacementNote, 'Vehicle Manager');
    return { replacementNote };
  }

  repairVehicle(vehicleId: string): { error?: string } {
    const vehicle = this.state.vehicles.find((v) => v.id === vehicleId);
    if (!vehicle) return { error: 'Vehicle not found.' };
    vehicle.status = 'Available';
    vehicle.assignedSuppliesKg = 0;
    vehicle.currentDeliveryId = null;
    vehicle.expectedArrival = null;
    vehicle.issueNote = undefined;

    this.touch('Vehicle', `Vehicle Repaired: ${vehicle.name}`, `${vehicle.name} is back in service and Available.`, 'Vehicle Manager');
    return {};
  }

  registerVehicle(input: {
    name: string;
    type: VehicleType;
    hubNodeId: string;
    maxCapacityKg: number;
    callsign?: string;
    driverName?: string;
    trackingAuthorized?: boolean;
  }): { vehicle?: Vehicle; error?: string } {
    const cleanName = (input.name || '').trim();
    if (!cleanName) return { error: 'Vehicle name is required.' };

    const hub = this.state.nodes.find((n) => n.id === input.hubNodeId);
    if (!hub) return { error: 'Home hub location was not found.' };

    const capacity = Math.floor(Number(input.maxCapacityKg));
    if (!Number.isFinite(capacity) || capacity < 100 || capacity > 50000) {
      return { error: 'Vehicle capacity must be between 100 kg and 50,000 kg.' };
    }

    const nowIso = new Date().toISOString();
    const newVehicle: Vehicle = {
      id: uid('veh'),
      name: cleanName,
      type: input.type || 'Van',
      callsign: (input.callsign || '').trim() || `AP-RSQ-${Math.floor(100 + Math.random() * 899)}`,
      driverName: (input.driverName || '').trim() || 'Assigned Crew',
      currentLocationId: hub.id,
      currentLocationName: hub.name,
      lat: hub.lat,
      lng: hub.lng,
      trackingAuthorized: Boolean(input.trackingAuthorized),
      trackingSource: 'Hub Base',
      lastPingAt: nowIso,
      maxCapacityKg: capacity,
      assignedSuppliesKg: 0,
      status: 'Available',
      currentDeliveryId: null,
      expectedArrival: null,
    };

    this.state.vehicles.unshift(newVehicle);
    this.touch(
      'Vehicle',
      `Vehicle Registered: ${newVehicle.name}`,
      `${newVehicle.type} (${capacity} kg) registered at ${hub.name}${newVehicle.trackingAuthorized ? ' with location tracking authorized.' : '.'}`,
      'Vehicle Manager'
    );
    return { vehicle: newVehicle };
  }

  setVehicleTrackingAuth(vehicleId: string, authorized: boolean): { vehicle?: Vehicle; error?: string } {
    const vehicle = this.state.vehicles.find((v) => v.id === vehicleId);
    if (!vehicle) return { error: 'Vehicle not found.' };
    vehicle.trackingAuthorized = Boolean(authorized);
    vehicle.lastPingAt = new Date().toISOString();
    this.touch(
      'Vehicle',
      `Tracking ${authorized ? 'Authorized' : 'Revoked'}: ${vehicle.name}`,
      authorized
        ? `${vehicle.name} is now authorized to share GPS coordinates.`
        : `${vehicle.name} location tracking was paused by coordinator.`,
      'Vehicle Manager'
    );
    return { vehicle };
  }

  updateVehicleLocation(
    vehicleId: string,
    lat: number,
    lng: number,
    source: 'Authorized GPS' | 'Route Telemetry' | 'Hub Base' = 'Authorized GPS',
    locationLabel?: string
  ): { vehicle?: Vehicle; error?: string } {
    const vehicle = this.state.vehicles.find((v) => v.id === vehicleId);
    if (!vehicle) return { error: 'Vehicle not found.' };
    if (!vehicle.trackingAuthorized) {
      return { error: `Location tracking is not authorized for ${vehicle.name}. Authorize tracking first.` };
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return { error: 'Invalid latitude or longitude coordinates.' };
    }

    vehicle.lat = Math.round(lat * 10000) / 10000;
    vehicle.lng = Math.round(lng * 10000) / 10000;
    vehicle.trackingSource = source;
    vehicle.lastPingAt = new Date().toISOString();
    if (locationLabel?.trim()) {
      vehicle.currentLocationName = locationLabel.trim();
    }

    this.touch(
      'Vehicle',
      `Location Updated: ${vehicle.name}`,
      `${vehicle.name} reported position (${vehicle.lat}, ${vehicle.lng}) via ${source}.`,
      vehicle.name
    );
    return { vehicle };
  }

  setWeather(weather: WeatherStatus) {
    this.state.weather = weather;
    this.touch(
      'Weather',
      `Weather Refreshed: ${weather.locationName}`,
      `${weather.condition} (${weather.temperatureC}°C, wind ${weather.windSpeedKmh} km/h, ${weather.rainfallMmHr} mm rain). Source: ${weather.dataSource}.`,
      'Weather Watcher'
    );
  }

  // ---- ROADS & ROUTING ----
  setRoadStatus(roadId: string, status: 'Open' | 'Caution' | 'Blocked', reason?: string): {
    reroutedCount: number;
    warnings: string[];
    error?: string;
  } {
    const road = this.state.roads.find((r) => r.id === roadId);
    if (!road) return { reroutedCount: 0, warnings: [], error: 'Road segment not found.' };

    road.status = status;
    road.blockReason = status === 'Blocked' ? reason || 'Floodwater / Fallen trees blocking road' : undefined;

    let reroutedCount = 0;
    const warnings: string[] = [];

    if (status === 'Blocked') {
      // Automatically recalculate any Proposed, Approved, or On the Way deliveries using this road
      for (const del of this.state.deliveries) {
        if (
          (del.status === 'Proposed' || del.status === 'Approved' || del.status === 'On the Way') &&
          del.routeRoadIds.includes(road.id)
        ) {
          const wh = this.state.warehouses.find((w) => w.id === del.warehouseId);
          if (!wh) continue;
          const newRoute = findShortestRoute(this.state.nodes, this.state.roads, wh.nodeId, del.areaId);
          if (newRoute.found) {
            del.routeNodeIds = newRoute.nodeIds;
            del.routeNodeNames = newRoute.nodeNames;
            del.routeRoadIds = newRoute.roadIds;
            del.distanceKm = newRoute.distanceKm;
            del.estimatedMinutes = newRoute.estimatedMinutes;
            del.expectedArrival = formatExpectedArrival(newRoute.estimatedMinutes);
            del.dangerLevel = newRoute.dangerLevel;
            del.knownRisks = newRoute.knownRisks;
            del.reason = `Rerouted around blocked road (${road.fromName}–${road.toName}) via ${newRoute.nodeNames.join(' → ')}.`;
            reroutedCount++;
            const veh = this.state.vehicles.find((v) => v.id === del.vehicleId);
            if (veh) veh.expectedArrival = del.expectedArrival;
          } else {
            const warn = `No open alternative route to ${del.areaName} while ${road.fromName}–${road.toName} is blocked.`;
            del.knownRisks.push(warn);
            del.dangerLevel = 'High';
            warnings.push(warn);
          }
        }
      }
    }

    this.touch(
      'Route',
      `Road ${status}: ${road.fromName} – ${road.toName}`,
      status === 'Blocked'
        ? `Road blocked (${road.blockReason}). ${reroutedCount} delivery route(s) automatically updated.`
        : `Road marked ${status}.`,
      'Route Finder'
    );

    return { reroutedCount, warnings };
  }

  // ---- DELIVERIES ----
  planDelivery(requestId?: string): { plans: DeliveryPlan[]; error?: string } {
    const targets = requestId
      ? this.state.requests.filter((r) => r.id === requestId)
      : [...this.state.requests]
          .filter((r) => r.status === 'Pending')
          .sort((a, b) => b.priorityScore - a.priorityScore)
          .slice(0, 1);

    if (targets.length === 0) {
      return { plans: [], error: 'No pending emergency requests need planning right now.' };
    }

    const created: DeliveryPlan[] = [];
    for (const req of targets) {
      const { plan, error } = buildDeliveryPlanForRequest(this.state, req);
      if (!plan) {
        return { plans: created, error: error || 'Unable to build delivery plan.' };
      }
      this.state.deliveries.unshift(plan);
      req.status = 'Planned';
      created.push(plan);
      this.touch(
        'Delivery',
        `Delivery Plan Created for ${plan.areaName}`,
        `Team Leader proposed ${plan.vehicleName} from ${plan.warehouseName} via ${plan.routeNodeNames.join(' → ')}. Waiting for approval.`,
        'Team Leader'
      );
    }

    return { plans: created };
  }

  approveDelivery(deliveryId: string): { plan?: DeliveryPlan; error?: string } {
    const del = this.state.deliveries.find((d) => d.id === deliveryId);
    if (!del) return { error: 'Delivery plan not found.' };
    if (del.status !== 'Proposed') {
      return { error: `This delivery cannot be approved because its status is already "${del.status}".` };
    }

    const wh = this.state.warehouses.find((w) => w.id === del.warehouseId);
    if (!wh) return { error: 'Assigned warehouse was not found.' };

    const check = checkWarehouseFulfillment(wh, del.supplies);
    if (!check.canFulfillAll) {
      return { error: `Insufficient available supplies at ${wh.name}. Please adjust stock or warehouse.` };
    }

    const vehicle = this.state.vehicles.find((v) => v.id === del.vehicleId);
    if (!vehicle) return { error: 'Assigned vehicle not found.' };
    if (vehicle.status !== 'Available' || vehicle.currentDeliveryId) {
      return { error: `${vehicle.name} is no longer available (${vehicle.status}).` };
    }
    if (del.totalWeightKg > vehicle.maxCapacityKg) {
      return { error: `Load (${del.totalWeightKg} kg) exceeds ${vehicle.name} limit (${vehicle.maxCapacityKg} kg).` };
    }

    // Reserve supplies
    for (const k of SUPPLY_KEYS) {
      wh.reserved[k] += del.supplies[k];
    }
    wh.history.unshift({
      id: uid('hist'),
      timestamp: new Date().toISOString(),
      action: 'Reserved',
      item: 'Multiple',
      amountChange: SUPPLY_KEYS.reduce((s, k) => s + del.supplies[k], 0),
      note: `Reserved for approved delivery to ${del.areaName}.`,
    });

    // Assign vehicle
    vehicle.status = 'Assigned';
    vehicle.currentDeliveryId = del.id;
    vehicle.assignedSuppliesKg = del.totalWeightKg;
    vehicle.expectedArrival = del.expectedArrival;

    del.status = 'Approved';
    del.approvedAt = new Date().toISOString();

    const req = this.state.requests.find((r) => r.id === del.requestId);
    if (req) req.status = 'Approved';

    this.touch(
      'Delivery',
      `Delivery Approved: ${del.areaName}`,
      `Supplies reserved at ${wh.name} and ${vehicle.name} assigned for dispatch.`,
      'Coordinator'
    );
    return { plan: del };
  }

  rejectDelivery(deliveryId: string): { plan?: DeliveryPlan; error?: string } {
    const del = this.state.deliveries.find((d) => d.id === deliveryId);
    if (!del) return { error: 'Delivery plan not found.' };
    if (del.status !== 'Proposed') {
      return { error: `Only proposed plans can be rejected (current status: ${del.status}).` };
    }
    del.status = 'Rejected';
    const req = this.state.requests.find((r) => r.id === del.requestId);
    if (req && req.status === 'Planned') req.status = 'Pending';

    this.touch('Delivery', `Plan Rejected: ${del.areaName}`, 'Proposed plan was rejected by coordinator.', 'Coordinator');
    return { plan: del };
  }

  findAnotherRoute(deliveryId: string): { plan?: DeliveryPlan; error?: string } {
    const del = this.state.deliveries.find((d) => d.id === deliveryId);
    if (!del) return { error: 'Delivery plan not found.' };
    if (del.status === 'Delivered' || del.status === 'Cancelled' || del.status === 'Rejected') {
      return { error: `Cannot change route for a ${del.status} delivery.` };
    }

    const wh = this.state.warehouses.find((w) => w.id === del.warehouseId);
    if (!wh) return { error: 'Warehouse not found.' };

    // Try finding a path excluding at least the first segment of the current route to find a genuinely different path,
    // or if none exists, compute best open route avoiding blocked roads.
    let altRoute =
      del.routeRoadIds.length > 0
        ? findShortestRoute(this.state.nodes, this.state.roads, wh.nodeId, del.areaId, [del.routeRoadIds[0]])
        : findShortestRoute(this.state.nodes, this.state.roads, wh.nodeId, del.areaId);

    if (!altRoute.found) {
      altRoute = findShortestRoute(this.state.nodes, this.state.roads, wh.nodeId, del.areaId);
    }

    if (!altRoute.found) {
      return { error: altRoute.warning || `No alternative open route is available to ${del.areaName}.` };
    }

    del.routeNodeIds = altRoute.nodeIds;
    del.routeNodeNames = altRoute.nodeNames;
    del.routeRoadIds = altRoute.roadIds;
    del.distanceKm = altRoute.distanceKm;
    del.estimatedMinutes = altRoute.estimatedMinutes;
    del.expectedArrival = formatExpectedArrival(altRoute.estimatedMinutes);
    del.dangerLevel = altRoute.dangerLevel;
    del.knownRisks = altRoute.knownRisks;
    del.reason = `Updated route: ${altRoute.nodeNames.join(' → ')} (${altRoute.distanceKm} km, ~${altRoute.estimatedMinutes} min).`;

    const veh = this.state.vehicles.find((v) => v.id === del.vehicleId);
    if (veh) veh.expectedArrival = del.expectedArrival;

    this.touch(
      'Route',
      `Alternative Route Found: ${del.areaName}`,
      `Route updated to ${del.routeNodeNames.join(' → ')} (${del.distanceKm} km, ~${del.estimatedMinutes} min).`,
      'Route Finder'
    );

    return { plan: del };
  }

  startDelivery(deliveryId: string): { plan?: DeliveryPlan; error?: string } {
    const del = this.state.deliveries.find((d) => d.id === deliveryId);
    if (!del) return { error: 'Delivery plan not found.' };
    if (del.status !== 'Approved') {
      return { error: 'Human approval is required before starting a delivery.' };
    }

    // Ensure route still has no blocked roads
    const hasBlocked = del.routeRoadIds.some(
      (rid) => this.state.roads.find((r) => r.id === rid)?.status === 'Blocked'
    );
    if (hasBlocked) {
      return { error: 'Selected route includes a blocked road. Click "Find Another Route" first.' };
    }

    const vehicle = this.state.vehicles.find((v) => v.id === del.vehicleId);
    if (!vehicle || vehicle.status === 'Under Repair') {
      return { error: 'Assigned vehicle is under repair or unavailable.' };
    }

    del.status = 'On the Way';
    del.progressPct = 40;
    del.startedAt = new Date().toISOString();
    del.expectedArrival = formatExpectedArrival(Math.max(5, Math.round(del.estimatedMinutes * 0.6)));

    vehicle.status = 'On the Way';
    vehicle.expectedArrival = del.expectedArrival;
    if (vehicle.trackingAuthorized && del.routeNodeIds.length >= 2) {
      const startN = this.state.nodes.find((n) => n.id === del.routeNodeIds[0]);
      const nextN = this.state.nodes.find((n) => n.id === del.routeNodeIds[1]);
      if (startN && nextN) {
        vehicle.lat = Math.round(((startN.lat + nextN.lat) / 2) * 10000) / 10000;
        vehicle.lng = Math.round(((startN.lng + nextN.lng) / 2) * 10000) / 10000;
        vehicle.trackingSource = 'Route Telemetry';
        vehicle.lastPingAt = new Date().toISOString();
      }
    }

    const req = this.state.requests.find((r) => r.id === del.requestId);
    if (req) req.status = 'On the Way';

    this.touch(
      'Delivery',
      `Delivery Started: ${del.areaName}`,
      `${vehicle.name} departed ${del.warehouseName}. Expected arrival at ${del.expectedArrival}.`,
      vehicle.name
    );
    return { plan: del };
  }

  completeDelivery(deliveryId: string): { plan?: DeliveryPlan; error?: string } {
    const del = this.state.deliveries.find((d) => d.id === deliveryId);
    if (!del) return { error: 'Delivery plan not found.' };
    if (del.status !== 'On the Way' && del.status !== 'Approved') {
      return { error: `Cannot complete delivery in "${del.status}" status.` };
    }

    const wh = this.state.warehouses.find((w) => w.id === del.warehouseId);
    if (wh) {
      for (const k of SUPPLY_KEYS) {
        wh.reserved[k] = Math.max(0, wh.reserved[k] - del.supplies[k]);
        wh.stock[k] = Math.max(0, wh.stock[k] - del.supplies[k]);
      }
      wh.history.unshift({
        id: uid('hist'),
        timestamp: new Date().toISOString(),
        action: 'Delivered',
        item: 'Multiple',
        amountChange: -SUPPLY_KEYS.reduce((s, k) => s + del.supplies[k], 0),
        note: `Dispatched and delivered to ${del.areaName}.`,
      });
    }

    const vehicle = this.state.vehicles.find((v) => v.id === del.vehicleId);
    if (vehicle) {
      vehicle.status = 'Available';
      vehicle.assignedSuppliesKg = 0;
      vehicle.currentDeliveryId = null;
      vehicle.expectedArrival = null;
      vehicle.currentLocationId = wh?.nodeId ?? vehicle.currentLocationId;
      vehicle.currentLocationName = wh?.name.replace('Central Relief Depot ', '').replace(' District Supply Center', ' Hub') ?? vehicle.currentLocationName;
      const hubNode = this.state.nodes.find((n) => n.id === vehicle.currentLocationId);
      if (hubNode) {
        vehicle.currentLocationName = hubNode.name;
        vehicle.lat = hubNode.lat;
        vehicle.lng = hubNode.lng;
        vehicle.trackingSource = 'Hub Base';
        vehicle.lastPingAt = new Date().toISOString();
      }
    }

    del.status = 'Delivered';
    del.progressPct = 100;
    del.completedAt = new Date().toISOString();

    const req = this.state.requests.find((r) => r.id === del.requestId);
    if (req) req.status = 'Delivered';

    this.touch(
      'Delivery',
      `Delivery Completed: ${del.areaName}`,
      `${del.vehicleName} delivered all relief supplies to ${del.areaName}. Stock and vehicle availability updated.`,
      'Team Leader'
    );
    return { plan: del };
  }

  cancelDelivery(deliveryId: string): { plan?: DeliveryPlan; error?: string } {
    const del = this.state.deliveries.find((d) => d.id === deliveryId);
    if (!del) return { error: 'Delivery plan not found.' };
    if (del.status === 'Delivered' || del.status === 'Cancelled') {
      return { error: `Delivery is already ${del.status}.` };
    }

    if (del.status === 'Approved' || del.status === 'On the Way') {
      const wh = this.state.warehouses.find((w) => w.id === del.warehouseId);
      if (wh) {
        for (const k of SUPPLY_KEYS) {
          wh.reserved[k] = Math.max(0, wh.reserved[k] - del.supplies[k]);
        }
        wh.history.unshift({
          id: uid('hist'),
          timestamp: new Date().toISOString(),
          action: 'Released',
          item: 'Multiple',
          amountChange: SUPPLY_KEYS.reduce((s, k) => s + del.supplies[k], 0),
          note: `Released reservation from cancelled delivery to ${del.areaName}.`,
        });
      }

      const vehicle = this.state.vehicles.find((v) => v.id === del.vehicleId);
      if (vehicle && vehicle.currentDeliveryId === del.id) {
        vehicle.status = 'Available';
        vehicle.assignedSuppliesKg = 0;
        vehicle.currentDeliveryId = null;
        vehicle.expectedArrival = null;
      }
    }

    del.status = 'Cancelled';
    const req = this.state.requests.find((r) => r.id === del.requestId);
    if (req && req.status !== 'Delivered' && req.status !== 'Cancelled') {
      req.status = 'Pending';
    }

    this.touch('Delivery', `Delivery Cancelled: ${del.areaName}`, 'Reserved supplies and vehicle released.', 'Coordinator');
    return { plan: del };
  }

  attachAiExplanation(deliveryId: string, explanation: string, source: 'Gemini' | 'Rule-based') {
    const del = this.state.deliveries.find((d) => d.id === deliveryId);
    if (del) {
      del.aiExplanation = explanation;
      del.aiSource = source;
      this.persist();
    }
  }

  // ---- DETERMINISTIC DISASTER DEMONSTRATION ENGINE ----
  startSimulation(scenario: SimulationScenario = 'Flood Emergency'): AppState {
    this.resetAll();
    this.state.simulation = {
      active: true,
      paused: false,
      scenario,
      stepIndex: 1,
      timeline: [],
    };

    if (scenario === 'Flood Emergency') {
      this.state.weather.condition = 'Severe Monsoon Flood Alert';
      this.state.weather.rainfallMmHr = 68;
      this.state.weather.windSpeedKmh = 52;
      this.state.weather.warningLevel = 'Warning';
      this.pushSimTimeline('Weather Watcher', 'Severe flood rainfall (68 mm/hr) reported in Avanigadda Island & Krishna delta.');
      this.pushSimTimeline('Help Planner', 'Identified Avanigadda Island as top priority (480 people, Critical flood urgency).');
    } else if (scenario === 'Cyclone Emergency') {
      this.state.weather.condition = 'Coastal Cyclone Warning';
      this.state.weather.rainfallMmHr = 75;
      this.state.weather.windSpeedKmh = 95;
      this.state.weather.warningLevel = 'Warning';
      this.state.weather.affectedAreas = ['Machilipatnam', 'Kakinada Port', 'Bapatla Coast'];
      const machi = this.state.requests.find((r) => r.areaId === 'node-machilipatnam');
      if (machi) {
        machi.urgency = 'Critical';
        machi.disasterType = 'Cyclone';
      }
      this.pushSimTimeline('Weather Watcher', 'Cyclone gusts (95 km/h) hitting Machilipatnam and coastal Andhra Pradesh.');
      this.pushSimTimeline('Help Planner', 'Elevated Machilipatnam relief request to Critical urgency.');
    } else if (scenario === 'Road Blocked') {
      const targetReq = this.state.requests.find((r) => r.areaId === 'node-avanigadda') ?? this.state.requests[0];
      if (targetReq) {
        const { plans } = this.planDelivery(targetReq.id);
        if (plans[0]) this.approveDelivery(plans[0].id);
      }
      this.blockActiveRoad();
      this.pushSimTimeline('Route Finder', 'Main road blocked during active plan; calculated shortest open alternative route.');
    } else if (scenario === 'Vehicle Breakdown') {
      const targetReq = this.state.requests[0];
      if (targetReq) {
        const { plans } = this.planDelivery(targetReq.id);
        if (plans[0]) {
          this.approveDelivery(plans[0].id);
          this.breakDownVehicle(plans[0].vehicleId, 'Simulated axle failure during dispatch');
        }
      }
      this.pushSimTimeline('Vehicle Manager', 'Primary truck broke down; automatically recommended and assigned replacement vehicle.');
    } else if (scenario === 'Supply Shortage') {
      this.updateWarehouseStock('wh-vijayawada', 'drinkingWater', 'set', 120, 'Simulated depot shortage');
      this.pushSimTimeline('Supply Finder', 'Vijayawada drinking water dropped to 120L; recommending Guntur District Supply Center.');
    } else if (scenario === 'Urgent Medical Request') {
      this.addUrgentMedicalRequest();
    }

    this.touch('AI Team', `Demo Started: ${scenario}`, `Interactive demonstration running for ${scenario}.`, 'Team Leader');
    return this.state;
  }

  nextSimulationStep(): { message: string } {
    if (!this.state.simulation.active) {
      this.startSimulation('Flood Emergency');
      return { message: 'Started Flood Emergency demonstration.' };
    }
    if (this.state.simulation.paused) {
      return { message: 'Demonstration is paused. Click Resume to continue.' };
    }

    const step = this.state.simulation.stepIndex;
    this.state.simulation.stepIndex = step + 1;

    // Look for proposed -> approved -> on the way -> delivered progression, or create a plan
    const proposed = this.state.deliveries.find((d) => d.status === 'Proposed');
    const approved = this.state.deliveries.find((d) => d.status === 'Approved');
    const onTheWay = this.state.deliveries.find((d) => d.status === 'On the Way');

    if (step === 1 && !proposed && !approved && !onTheWay) {
      const { plans, error } = this.planDelivery();
      if (plans[0]) {
        const p = plans[0];
        this.pushSimTimeline('Supply Finder', `Located ${p.supplies.foodPackets} food packets & ${p.supplies.drinkingWater}L water at ${p.warehouseName}.`);
        this.pushSimTimeline('Vehicle Manager', `Selected ${p.vehicleName} (${p.totalWeightKg} kg load).`);
        this.pushSimTimeline('Route Finder', `Calculated route: ${p.routeNodeNames.join(' → ')} (${p.distanceKm} km, ~${p.estimatedMinutes} min).`);
        this.pushSimTimeline('Team Leader', `Delivery plan for ${p.areaName} prepared. Waiting for your approval.`);
        return { message: `Prepared delivery plan for ${p.areaName}. Click Approve Delivery or Next Step.` };
      }
      return { message: error || 'No pending requests to plan.' };
    }

    if (proposed) {
      this.approveDelivery(proposed.id);
      this.pushSimTimeline('Coordinator', `Approved delivery plan for ${proposed.areaName}. Supplies reserved & ${proposed.vehicleName} assigned.`);
      return { message: `Approved delivery for ${proposed.areaName}.` };
    }

    if (approved) {
      this.startDelivery(approved.id);
      this.pushSimTimeline(approved.vehicleName, `Departed ${approved.warehouseName} on route to ${approved.areaName}.`);
      return { message: `Started delivery to ${approved.areaName}.` };
    }

    if (onTheWay) {
      this.completeDelivery(onTheWay.id);
      this.pushSimTimeline('Team Leader', `Delivery completed at ${onTheWay.areaName}. Supplies, vehicle, and dashboard updated.`);
      return { message: `Completed delivery to ${onTheWay.areaName}.` };
    }

    // Otherwise plan next pending request
    const { plans } = this.planDelivery();
    if (plans[0]) {
      this.pushSimTimeline('Team Leader', `Prepared next delivery plan for ${plans[0].areaName}. Waiting for approval.`);
      return { message: `Prepared next delivery plan for ${plans[0].areaName}.` };
    }

    return { message: 'All demonstration emergency requests are delivered! Reset Demo to replay.' };
  }

  pauseSimulation(): AppState {
    this.state.simulation.paused = true;
    this.pushSimTimeline('Coordinator', 'Demonstration paused.');
    this.touch();
    return this.state;
  }

  resumeSimulation(): AppState {
    this.state.simulation.paused = false;
    this.pushSimTimeline('Coordinator', 'Demonstration resumed.');
    this.touch();
    return this.state;
  }

  blockActiveRoad(): { message: string } {
    const activeDel = this.state.deliveries.find(
      (d) => d.status === 'Proposed' || d.status === 'Approved' || d.status === 'On the Way'
    );
    const roadToBlock =
      (activeDel && activeDel.routeRoadIds.map((id) => this.state.roads.find((r) => r.id === id)).find((r) => r && r.status !== 'Blocked')) ||
      this.state.roads.find((r) => r.id === 'road-vja-mac' && r.status !== 'Blocked') ||
      this.state.roads.find((r) => r.status !== 'Blocked');

    if (!roadToBlock) {
      return { message: 'All roads are already blocked.' };
    }

    const res = this.setRoadStatus(roadToBlock.id, 'Blocked', 'Flash flood submerged highway');
    const msg = `Blocked ${roadToBlock.fromName}–${roadToBlock.toName}. ${res.reroutedCount} active route(s) recalculated.`;
    this.pushSimTimeline('Route Finder', msg);
    return { message: msg };
  }

  breakDownActiveVehicle(): { message: string } {
    const activeDel = this.state.deliveries.find(
      (d) => d.status === 'Approved' || d.status === 'On the Way'
    );
    const targetVehicle =
      (activeDel && this.state.vehicles.find((v) => v.id === activeDel.vehicleId)) ||
      this.state.vehicles.find((v) => v.status === 'Available');

    if (!targetVehicle) {
      return { message: 'No active or available vehicle found to simulate breakdown.' };
    }
    const res = this.breakDownVehicle(targetVehicle.id, 'Simulated mechanical breakdown');
    const msg = res.replacementNote || `${targetVehicle.name} marked Under Repair.`;
    this.pushSimTimeline('Vehicle Manager', msg);
    return { message: msg };
  }

  reduceActiveWarehouseSupplies(): { message: string } {
    const wh = this.state.warehouses[0];
    this.updateWarehouseStock(wh.id, 'drinkingWater', 'set', Math.max(wh.reserved.drinkingWater, 80), 'Simulated emergency depletion');
    this.updateWarehouseStock(wh.id, 'foodPackets', 'set', Math.max(wh.reserved.foodPackets, 100), 'Simulated emergency depletion');
    const msg = `Reduced stock at ${wh.name}; Supply Finder now recommends alternative depots when needed.`;
    this.pushSimTimeline('Supply Finder', msg);
    return { message: msg };
  }

  addUrgentMedicalRequest(): { message: string } {
    const res = this.addRequest({
      areaId: 'node-bapatla',
      disasterType: 'Cyclone',
      affectedPeople: 310,
      vulnerablePeople: 90,
      suppliesNeeded: {
        foodPackets: 120,
        drinkingWater: 200,
        medicines: 140,
        firstAidKits: 75,
        blankets: 50,
        emergencyKits: 40,
      },
      urgency: 'Critical',
      notes: 'Urgent medical camp shortage of insulin, antibiotics, and trauma kits.',
    });
    const msg = res.request
      ? `Added Critical medical request for ${res.request.areaName} (Priority Score: ${res.request.priorityScore}/100).`
      : res.error || 'Could not add medical request.';
    this.pushSimTimeline('Help Planner', msg);
    return { message: msg };
  }
}

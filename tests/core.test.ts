import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { EmergencyStore } from '../src/server/store.ts';
import {
  calculatePriorityScore,
  calculateSupplyWeightKg,
  checkWarehouseFulfillment,
  computeDashboardSummary,
  findShortestRoute,
  getAvailableStock,
  selectSuitableVehicle,
} from '../src/shared/logic.ts';

test('1. Emergency request priority calculation scores Critical higher than Low', () => {
  const now = Date.now();
  const critical = calculatePriorityScore(
    {
      urgency: 'Critical',
      affectedPeople: 600,
      vulnerablePeople: 120,
      createdAt: new Date(now - 30 * 60000).toISOString(),
    },
    now
  );
  const low = calculatePriorityScore(
    {
      urgency: 'Low',
      affectedPeople: 100,
      vulnerablePeople: 10,
      createdAt: new Date(now).toISOString(),
    },
    now
  );

  assert.ok(critical.total > low.total);
  assert.equal(critical.urgencyPoints, 45);
  assert.equal(low.urgencyPoints, 8);
});

test('2. Supply availability subtracts reserved stock from total stock', () => {
  const store = new EmergencyStore();
  const { plans } = store.planDelivery();
  assert.equal(plans.length, 1);

  const wh = store.getState().warehouses.find((w) => w.id === plans[0].warehouseId)!;
  const initialAvail = getAvailableStock(wh).foodPackets;

  store.approveDelivery(plans[0].id);

  const afterAvail = getAvailableStock(wh).foodPackets;
  assert.equal(afterAvail, initialAvail - plans[0].supplies.foodPackets);
});

test('3. Negative stock prevention rejects negative or below-reserved updates', () => {
  const store = new EmergencyStore();
  const negRes = store.updateWarehouseStock('wh-vijayawada', 'foodPackets', 'set', -10);
  assert.ok(negRes.error);

  const { plans } = store.planDelivery();
  store.approveDelivery(plans[0].id);
  const belowReserved = store.updateWarehouseStock(plans[0].warehouseId, 'foodPackets', 'set', 1);
  assert.ok(belowReserved.error);
});

test('4. Vehicle capacity prevents overloading', () => {
  const store = new EmergencyStore();
  const vehicles = store.getState().vehicles;
  const excessiveWeight = 50000;
  const pick = selectSuitableVehicle(vehicles, excessiveWeight, 'node-vijayawada', 'Critical', false);
  assert.equal(pick.vehicle, null);
  assert.match(pick.reason, /exceeds/i);
});

test('5. Duplicate vehicle assignment prevention keeps busy vehicles out of pool', () => {
  const store = new EmergencyStore();
  const firstPlan = store.planDelivery('req-avanigadda');
  assert.ok(firstPlan.plans[0]);
  const assignedVehicleId = firstPlan.plans[0].vehicleId;

  const approveRes = store.approveDelivery(firstPlan.plans[0].id);
  assert.equal(approveRes.error, undefined);

  const secondPlan = store.planDelivery('req-machilipatnam');
  assert.ok(secondPlan.plans[0]);
  assert.notEqual(secondPlan.plans[0].vehicleId, assignedVehicleId);
});

test('6. Route finding calculates shortest open path using Dijkstra', () => {
  const store = new EmergencyStore();
  const state = store.getState();
  const route = findShortestRoute(state.nodes, state.roads, 'node-vijayawada', 'node-avanigadda');
  assert.equal(route.found, true);
  assert.equal(route.nodeIds[0], 'node-vijayawada');
  assert.equal(route.nodeIds[route.nodeIds.length - 1], 'node-avanigadda');
  assert.ok(route.distanceKm > 0);
});

test('7. Blocked road avoidance excludes blocked roads and warns if unreachable', () => {
  const store = new EmergencyStore();
  const state = store.getState();
  // Block direct road Vijayawada -> Machilipatnam
  store.setRoadStatus('road-vja-mac', 'Blocked', 'Flooded bridge');
  const route = findShortestRoute(state.nodes, state.roads, 'node-vijayawada', 'node-machilipatnam');
  assert.equal(route.found, true);
  assert.equal(route.roadIds.includes('road-vja-mac'), false);

  // Block all roads into Ongole South
  store.setRoadStatus('road-bap-ong', 'Blocked');
  store.setRoadStatus('road-gun-ong', 'Blocked');
  const isolated = findShortestRoute(state.nodes, state.roads, 'node-vijayawada', 'node-ongole');
  assert.equal(isolated.found, false);
  assert.ok(isolated.warning);
});

test('8. Alternative route calculation reroutes active delivery when road becomes blocked', () => {
  const store = new EmergencyStore();
  const { plans } = store.planDelivery('req-machilipatnam');
  const plan = plans[0];
  assert.ok(plan);
  const originalRoadId = plan.routeRoadIds[0];

  const blockRes = store.setRoadStatus(originalRoadId, 'Blocked', 'Landslide');
  assert.ok(blockRes.reroutedCount >= 1);
  assert.equal(plan.routeRoadIds.includes(originalRoadId), false);
});

test('9. Vehicle breakdown recovery reassigns an available replacement vehicle', () => {
  const store = new EmergencyStore();
  const { plans } = store.planDelivery('req-avanigadda');
  const plan = plans[0];
  store.approveDelivery(plan.id);
  const brokenId = plan.vehicleId;

  const res = store.breakDownVehicle(brokenId, 'Axle failure');
  assert.ok(res.replacementNote);
  assert.notEqual(plan.vehicleId, brokenId);
  assert.equal(store.getState().vehicles.find((v) => v.id === brokenId)?.status, 'Under Repair');
});

test('10 & 11. Delivery approval and duplicate approval prevention', () => {
  const store = new EmergencyStore();
  const { plans } = store.planDelivery('req-avanigadda');
  const plan = plans[0];

  const firstApproval = store.approveDelivery(plan.id);
  assert.equal(firstApproval.error, undefined);
  assert.equal(plan.status, 'Approved');

  const duplicateApproval = store.approveDelivery(plan.id);
  assert.ok(duplicateApproval.error);
});

test('12. Delivery completion updates request, supplies, vehicle, and dashboard summary', () => {
  const store = new EmergencyStore();
  const { plans } = store.planDelivery('req-avanigadda');
  const plan = plans[0];
  const wh = store.getState().warehouses.find((w) => w.id === plan.warehouseId)!;
  const stockBefore = wh.stock.foodPackets;

  store.approveDelivery(plan.id);
  store.startDelivery(plan.id);
  store.completeDelivery(plan.id);

  assert.equal(plan.status, 'Delivered');
  assert.equal(wh.stock.foodPackets, stockBefore - plan.supplies.foodPackets);
  assert.equal(wh.reserved.foodPackets, 0);
  assert.equal(store.getState().vehicles.find((v) => v.id === plan.vehicleId)?.status, 'Available');
  assert.equal(store.getState().requests.find((r) => r.id === plan.requestId)?.status, 'Delivered');
  assert.equal(computeDashboardSummary(store.getState()).completedDeliveries, 1);
});

test('13. Simulation reset restores clean initial state', () => {
  const store = new EmergencyStore();
  store.startSimulation('Cyclone Emergency');
  store.nextSimulationStep();
  assert.equal(store.getState().simulation.active, true);

  store.resetAll();
  assert.equal(store.getState().simulation.active, false);
  assert.equal(store.getState().deliveries.length, 0);
});

test('14. Invalid user inputs are safely rejected', () => {
  const store = new EmergencyStore();
  const missingArea = store.addRequest({
    areaId: 'non-existent-node',
    disasterType: 'Flood',
    affectedPeople: 100,
    vulnerablePeople: 10,
    suppliesNeeded: { foodPackets: 50 },
    urgency: 'High',
  });
  assert.ok(missingArea.error);

  const zeroSupplies = store.addRequest({
    areaId: 'node-avanigadda',
    disasterType: 'Flood',
    affectedPeople: 100,
    vulnerablePeople: 10,
    suppliesNeeded: {},
    urgency: 'High',
  });
  assert.ok(zeroSupplies.error);

  const whCheck = checkWarehouseFulfillment(store.getState().warehouses[0], {
    foodPackets: 999999,
    drinkingWater: 0,
    medicines: 0,
    firstAidKits: 0,
    blankets: 0,
    emergencyKits: 0,
  });
  assert.equal(whCheck.canFulfillAll, false);
  assert.ok(calculateSupplyWeightKg({ foodPackets: 10, drinkingWater: 5, medicines: 0, firstAidKits: 0, blankets: 0, emergencyKits: 0 }) > 0);
});

test('15. Vehicle registration and authorized location tracking enforce permissions and coordinate bounds', () => {
  const store = new EmergencyStore();
  const initialCount = store.getState().vehicles.length;

  const reg = store.registerVehicle({
    name: 'Coastal Rescue Van 9',
    type: 'Van',
    hubNodeId: 'node-vijayawada',
    maxCapacityKg: 1400,
    callsign: 'AP-16-RSQ-909',
    driverName: 'Team Delta',
    trackingAuthorized: false,
  });
  assert.ok(reg.vehicle);
  assert.equal(store.getState().vehicles.length, initialCount + 1);
  assert.equal(reg.vehicle.trackingAuthorized, false);

  // Reject GPS ping while unauthorized
  const blockedPing = store.updateVehicleLocation(reg.vehicle.id, 16.51, 80.65, 'Authorized GPS');
  assert.ok(blockedPing.error);

  // Authorize tracking and update valid coordinates
  const auth = store.setVehicleTrackingAuth(reg.vehicle.id, true);
  assert.equal(auth.vehicle?.trackingAuthorized, true);

  const validPing = store.updateVehicleLocation(reg.vehicle.id, 16.5123, 80.6543, 'Authorized GPS', 'Highway Checkpoint');
  assert.equal(validPing.error, undefined);
  assert.equal(validPing.vehicle?.lat, 16.5123);
  assert.equal(validPing.vehicle?.lng, 80.6543);
  assert.equal(validPing.vehicle?.currentLocationName, 'Highway Checkpoint');

  // Reject out-of-bounds coordinates
  const badCoords = store.updateVehicleLocation(reg.vehicle.id, 120, 80.65, 'Authorized GPS');
  assert.ok(badCoords.error);
});

test('16. Live weather updates overwrite weather status and recalculate dashboard warnings', () => {
  const store = new EmergencyStore();
  store.setWeather({
    locationName: 'Machilipatnam Coast',
    lat: 16.1875,
    lng: 81.1389,
    condition: 'Heavy Tropical Rain',
    temperatureC: 27,
    humidityPct: 91,
    rainfallMmHr: 42,
    windSpeedKmh: 58,
    warningLevel: 'Warning',
    affectedAreas: ['Machilipatnam', 'Avanigadda Island'],
    summary: 'Heavy tropical rain and coastal wind advisory across Krishna delta.',
    dataSource: 'Live Weather · Open-Meteo',
    updatedAt: new Date().toISOString(),
  });

  const state = store.getState();
  assert.equal(state.weather.locationName, 'Machilipatnam Coast');
  assert.equal(state.weather.dataSource, 'Live Weather · Open-Meteo');
  assert.equal(computeDashboardSummary(state).weatherWarnings, 2);
});

test('17. File persistence restores state across restarts and request cancel releases On the Way resources', () => {
  const tmpFile = path.join(os.tmpdir(), `resq-test-${Date.now()}.json`);
  try {
    const store1 = new EmergencyStore(tmpFile);
    const { plans } = store1.planDelivery('req-avanigadda');
    const plan = plans[0];
    assert.ok(plan);
    store1.approveDelivery(plan.id);
    store1.startDelivery(plan.id);
    assert.equal(plan.status, 'On the Way');

    // Reload from disk into a fresh store instance
    const store2 = new EmergencyStore(tmpFile);
    const reloadedPlan = store2.getState().deliveries.find((d) => d.id === plan.id);
    assert.equal(reloadedPlan?.status, 'On the Way');

    // Cancelling the parent request while On the Way releases reserved stock & vehicle
    store2.cancelRequest('req-avanigadda');
    const wh = store2.getState().warehouses.find((w) => w.id === plan.warehouseId)!;
    const veh = store2.getState().vehicles.find((v) => v.id === plan.vehicleId)!;
    assert.equal(wh.reserved.foodPackets, 0);
    assert.equal(veh.status, 'Available');
    assert.equal(reloadedPlan?.status, 'Cancelled');
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});



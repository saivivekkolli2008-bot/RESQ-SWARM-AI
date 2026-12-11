export type UrgencyLevel = 'Critical' | 'High' | 'Medium' | 'Low';

export type RequestStatus =
  | 'Pending'
  | 'Planned'
  | 'Approved'
  | 'On the Way'
  | 'Delivered'
  | 'Cancelled';

export type DisasterType =
  | 'Flood'
  | 'Cyclone'
  | 'Storm Surge'
  | 'Heavy Rain'
  | 'Landslide';

export type VehicleType = 'Truck' | 'Van' | 'Ambulance' | 'Utility';

export type VehicleStatus =
  | 'Available'
  | 'Assigned'
  | 'On the Way'
  | 'Delivered'
  | 'Under Repair';

export type RoadStatus = 'Open' | 'Caution' | 'Blocked';

export type DangerLevel = 'Low' | 'Moderate' | 'High';

export type DeliveryStatus =
  | 'Proposed'
  | 'Approved'
  | 'On the Way'
  | 'Delivered'
  | 'Rejected'
  | 'Cancelled';

export type AssistantId =
  | 'weather'
  | 'help'
  | 'supply'
  | 'vehicle'
  | 'route'
  | 'leader';

export interface SupplyQuantities {
  foodPackets: number;
  drinkingWater: number;
  medicines: number;
  firstAidKits: number;
  blankets: number;
  emergencyKits: number;
}

export interface SupplyHistoryEntry {
  id: string;
  timestamp: string;
  action: 'Added' | 'Updated' | 'Reserved' | 'Released' | 'Delivered' | 'Reduced';
  item: keyof SupplyQuantities | 'Multiple';
  amountChange: number;
  note: string;
}

export interface MapNode {
  id: string;
  name: string;
  district: string;
  nodeType: 'Warehouse' | 'Village' | 'Relief Camp' | 'Coastal Town' | 'Junction';
  x: number;
  y: number;
  lat: number;
  lng: number;
  affectedPeople: number;
  disasterType?: DisasterType;
  dangerLevel: DangerLevel;
}

export interface RoadSegment {
  id: string;
  fromId: string;
  toId: string;
  fromName: string;
  toName: string;
  distanceKm: number;
  baseTimeMin: number;
  status: RoadStatus;
  weatherRisk: DangerLevel;
  blockReason?: string;
}

export interface Warehouse {
  id: string;
  nodeId: string;
  name: string;
  location: string;
  district: string;
  stock: SupplyQuantities;
  reserved: SupplyQuantities;
  lowStockThreshold: SupplyQuantities;
  history: SupplyHistoryEntry[];
}

export interface Vehicle {
  id: string;
  name: string;
  type: VehicleType;
  callsign?: string;
  driverName?: string;
  currentLocationId: string;
  currentLocationName: string;
  lat: number;
  lng: number;
  trackingAuthorized: boolean;
  trackingSource: 'Hub Base' | 'Authorized GPS' | 'Route Telemetry';
  lastPingAt?: string;
  maxCapacityKg: number;
  assignedSuppliesKg: number;
  status: VehicleStatus;
  currentDeliveryId: string | null;
  expectedArrival: string | null;
  issueNote?: string;
}

export interface PriorityBreakdown {
  urgencyPoints: number;
  populationPoints: number;
  vulnerabilityPoints: number;
  waitingPoints: number;
  total: number;
}

export interface EmergencyRequest {
  id: string;
  areaId: string;
  areaName: string;
  disasterType: DisasterType;
  affectedPeople: number;
  vulnerablePeople: number;
  suppliesNeeded: SupplyQuantities;
  urgency: UrgencyLevel;
  notes: string;
  status: RequestStatus;
  createdAt: string;
  priorityScore: number;
  priorityBreakdown: PriorityBreakdown;
}

export interface RouteResult {
  found: boolean;
  startNodeId: string;
  endNodeId: string;
  startName: string;
  endName: string;
  nodeIds: string[];
  nodeNames: string[];
  roadIds: string[];
  distanceKm: number;
  estimatedMinutes: number;
  dangerLevel: DangerLevel;
  knownRisks: string[];
  warning?: string;
}

export interface DeliveryPlan {
  id: string;
  requestId: string;
  areaId: string;
  areaName: string;
  warehouseId: string;
  warehouseName: string;
  supplies: SupplyQuantities;
  totalWeightKg: number;
  vehicleId: string;
  vehicleName: string;
  routeNodeIds: string[];
  routeNodeNames: string[];
  routeRoadIds: string[];
  distanceKm: number;
  estimatedMinutes: number;
  expectedArrival: string;
  dangerLevel: DangerLevel;
  knownRisks: string[];
  reason: string;
  shortageWarning?: string;
  alternativeWarehouseNote?: string;
  aiExplanation?: string;
  aiSource: 'Gemini' | 'Rule-based';
  status: DeliveryStatus;
  progressPct: number;
  createdAt: string;
  approvedAt?: string;
  startedAt?: string;
  completedAt?: string;
}

export interface AssistantStatus {
  id: AssistantId;
  name: string;
  role: string;
  statusMessage: string;
  latestFinding: string;
  recommendation: string;
  explanation: string;
  lastUpdated: string;
  alertLevel: 'Normal' | 'Attention' | 'Urgent';
}

export interface WeatherStatus {
  locationName: string;
  lat: number;
  lng: number;
  condition: string;
  temperatureC: number;
  humidityPct: number;
  rainfallMmHr: number;
  windSpeedKmh: number;
  warningLevel: 'Normal' | 'Watch' | 'Warning';
  affectedAreas: string[];
  summary: string;
  updatedAt: string;
  dataSource: 'Live Weather · Open-Meteo' | 'Simulated Weather Feed';
}

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  category: 'Request' | 'Supply' | 'Vehicle' | 'Route' | 'Delivery' | 'Weather' | 'AI Team';
  title: string;
  description: string;
  actor: string;
}

export type SimulationScenario =
  | 'Flood Emergency'
  | 'Cyclone Emergency'
  | 'Road Blocked'
  | 'Vehicle Breakdown'
  | 'Supply Shortage'
  | 'Urgent Medical Request';

export interface SimulationEvent {
  id: string;
  timestamp: string;
  stepNumber: number;
  actor: string;
  message: string;
}

export interface SimulationState {
  active: boolean;
  paused: boolean;
  scenario: SimulationScenario | null;
  stepIndex: number;
  timeline: SimulationEvent[];
}

export interface AppState {
  nodes: MapNode[];
  roads: RoadSegment[];
  warehouses: Warehouse[];
  vehicles: Vehicle[];
  requests: EmergencyRequest[];
  deliveries: DeliveryPlan[];
  assistants: AssistantStatus[];
  weather: WeatherStatus;
  activityHistory: ActivityLogEntry[];
  simulation: SimulationState;
  storageMode: 'Local Demo Storage' | 'Firestore';
  lastUpdated: string;
}

export interface DashboardSummary {
  areasNeedingHelp: number;
  peopleAffected: number;
  urgentRequests: number;
  availableSupplyUnits: number;
  availableVehicles: number;
  deliveriesOnTheWay: number;
  completedDeliveries: number;
  weatherWarnings: number;
}

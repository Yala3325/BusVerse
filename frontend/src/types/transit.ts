export type Language = 'en' | 'te';
export type ThemeMode = 'dark' | 'light';
export type ViewMode = '2d' | '3d';
export type NavTab = 'journey' | 'radar' | 'explorer' | 'nearby' | 'saved';

export type GpsFreshness = 'fresh' | 'stale' | 'unavailable';
export type FeedConnectionState =
  | 'loading'
  | 'online'
  | 'reconnecting'
  | 'degraded'
  | 'unavailable';
export type FeedSourceKind = 'primary' | 'failover' | 'cache' | 'none';
export type CircuitState = 'closed' | 'open' | 'half_open';
export type FrontendErrorKind =
  | 'offline'
  | 'timeout'
  | 'http_403'
  | 'http_404'
  | 'http_429'
  | 'http_500'
  | 'http_503'
  | 'payload_limit'
  | 'server_error'
  | 'network_error'
  | 'invalid_payload';

export type BusCategory =
  | 'pallevelugu'
  | 'express'
  | 'ultra_deluxe'
  | 'super_luxury'
  | 'indra'
  | 'garuda'
  | 'garuda_plus'
  | 'amaravathi'
  | 'night_rider'
  | 'metro_express'
  | 'city_ordinary'
  | 'vennela'
  | 'dolphin_cruise'
  | 'metro_luxury'
  | 'electric'
  | 'unclassified';

export interface RecentJourneySearch {
  fromQuery: string;
  toQuery: string;
  fromStopId: string | null;
  toStopId: string | null;
  searchedAt: string;
}

export interface FeedStatus {
  state: 'online' | 'degraded' | 'unavailable';
  provider?: string;
  sourceUrl: string;
  activeSource?: FeedSourceKind;
  usingCachedSnapshot?: boolean;
  fetchedAt?: string;
  latestFixAt?: string | null;
  cacheTtlSeconds?: number;
  cacheAgeSeconds?: number;
  dataFreshness?: GpsFreshness;
  consecutiveFailures?: number;
  circuitState?: CircuitState;
  retryInSeconds?: number | null;
  lastErrorCode?: string | null;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  reportedVehicleCount: number | null;
  freshVehicleCount: number;
  staleVehicleCount: number;
  unavailableVehicleCount: number;
  newestFixAgeSeconds: number | null;
  payloadBytes?: number;
  message: string | null;
}

export interface VehicleObservation {
  vehicleId: string;
  registrationNumber: string | null;
  tripId: string | null;
  routeId: string | null;
  serviceNumber: string | null;
  busCategory: BusCategory;
  rawServiceType?: string | null;
  ac: boolean | null;
  lowFloor?: boolean | null;
  operator?: string | null;
  vehicleStatus?: string | null;
  depot: string | null;
  startDate?: string | null;
  scheduleRelationship?: string | null;
  occupancyStatus?: string | null;
  isPassengerService?: boolean;
  seatsFree?: number | null;
  seatsTotal?: number | null;
  latitude: number | null;
  longitude: number | null;
  bearing: number | null;
  speedKmh: number | null;
  observedAt: string | null;
  receivedAt: string;
  freshness: GpsFreshness;
  currentStatus: string | null;
  currentStopSequence: number | null;
  upcomingStopId: string | null;
  upcomingStopDelaySec: number | null;
  scheduledArrivalAt?: string | null;
  upcomingEtaAt: string | null;
  etaSource: 'official_schedule' | 'provider_estimate' | 'ml_prediction' | null;
  upcomingStopName?: string | null;
  routeOrigin?: string | null;
  routeDestination?: string | null;
  isInterpolated?: boolean;
  isRoadMatched?: boolean;
}

export interface VehiclesPayload {
  status: FeedStatus;
  vehicles: VehicleObservation[];
}

export interface SavedItem {
  id: string;
  kind: 'route' | 'bus' | 'journey';
  label: string;
  subtitle: string;
  fromStopId?: string | null;
  toStopId?: string | null;
  fromName?: string | null;
  toName?: string | null;
  category?: BusCategory | null;
  savedAt: string;
}

export interface GtfsStatus {
  available: boolean;
  routeCount: number;
  stopCount: number;
  tripCount: number;
  feedVersion: string | null;
  message: string | null;
}

export interface RouteSummary {
  routeId: string;
  shortName: string;
  longName: string;
  routeDesc: string;
  tripCount: number;
  originStop?: string | null;
  destinationStop?: string | null;
}

export interface OrderedStop {
  stopId: string;
  stopName: string;
  stopSequence: number;
  latitude: number;
  longitude: number;
  arrivalTime: string | null;
  departureTime: string | null;
}

export interface RouteDetail {
  route: RouteSummary;
  sampleTripId: string | null;
  headsign: string | null;
  geometry: Array<[number, number]>;
  stops: OrderedStop[];
  scheduleSource: string;
}

export interface StopSummary {
  stopId: string;
  stopName: string;
  latitude: number;
  longitude: number;
  distanceKm: number | null;
}

export interface StopArrivalItem {
  tripId: string;
  routeId: string;
  shortName: string;
  longName: string;
  headsign: string | null;
  scheduledArrival: string | null;
  scheduledDeparture: string | null;
  source: 'official_schedule' | 'provider_estimate';
  liveVehicleId: string | null;
  providerEtaAt: string | null;
  delaySeconds: number | null;
}

export interface NearbyStopDetail {
  stop: StopSummary;
  arrivals: StopArrivalItem[];
}

export type AvailabilityStatus =
  | 'LIVE_APPROACHING'
  | 'SCHEDULED'
  | 'SCHEDULED_UNCONFIRMED'
  | 'DELAYED'
  | 'TRACKING_UNAVAILABLE'
  | 'PASSED_BOARDING_STOP'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'UNVERIFIED';

export interface JourneyLeg {
  mode?: 'bus' | 'walk';
  routeId: string;
  shortName: string;
  longName: string;
  tripId: string;
  fromStopId: string;
  fromStopName: string;
  toStopId: string;
  toStopName: string;
  fromStopSequence?: number | null;
  toStopSequence?: number | null;
  departureTime: string | null;
  arrivalTime: string | null;
  delayedDepartureTime?: string | null;
  durationMinutes: number | null;
  stopCount: number;
  serviceNumber?: string | null;
  busCategory?: string | null;
  serviceDate?: string | null;
  boardingDate?: string | null;
  availabilityStatus?: AvailabilityStatus;
  scheduleConfirmed?: boolean;
  occupancyStatus?: string | null;
  seatsFree?: number | null;
  seatsTotal?: number | null;
  liveVehicleId?: string | null;
  liveRegistration?: string | null;
  liveSpeedKmh?: number | null;
  liveFreshness?: string | null;
  liveObservedAt?: string | null;
  delaySeconds?: number | null;
  everyMinutes?: number | null;
  alternativeRoutes?: string[];
}

export interface JourneyOption {
  kind: 'direct' | 'transfer';
  label?: string | null;
  totalDurationMinutes: number | null;
  transferWaitMinutes: number | null;
  walkMinutes?: number | null;
  rideMinutes?: number | null;
  availabilityStatus?: AvailabilityStatus;
  scheduleConfirmed?: boolean;
  legs: JourneyLeg[];
  scheduleSource: string;
}

export interface JourneySearchCounts {
  liveApproachingCount: number;
  upcomingScheduledCount: number;
  unconfirmedTimetableCount: number;
  connectingCount: number;
  directTotalCount: number;
}

export interface JourneySearchResponse {
  journeyDate: string;
  searchTimeIst: string;
  calendarReliability: string;
  directOptions: JourneyOption[];
  transferOptions: JourneyOption[];
  counts: JourneySearchCounts;
  attribution?: string;
}

export interface NearbyBusItem {
  distanceKm: number;
  vehicleId: string;
  registrationNumber: string | null;
  serviceNumber: string | null;
  routeId: string | null;
  busCategory: BusCategory;
  speedKmh: number | null;
  freshness: GpsFreshness;
  observedAt: string | null;
  latitude: number;
  longitude: number;
}

export interface UnifiedSearchResults {
  query: string;
  buses: VehicleObservation[];
  routes: RouteSummary[];
  stops: StopSummary[];
}

export interface ShapFactor {
  feature: string;
  impactMinutes: number;
}

export interface DelayPrediction {
  available: boolean;
  source: 'ml_prediction';
  reasonCode?: 'untrained' | 'failed_gate' | 'missing_ml_deps' | null;
  predictedDelayMinutes: number | null;
  topFactors: ShapFactor[];
  evaluation: {
    modelName: string;
    maeMinutes: number;
    rmseMinutes: number;
    baselineMaeMinutes: number;
    trainSamples: number;
    testSamples: number;
    trainedAt: string;
  } | null;
  message: string | null;
}

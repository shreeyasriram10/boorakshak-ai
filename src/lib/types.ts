import type { Band, RiskResult, Soil } from './risk.js';

export type Station = {
  id: string; name: string; district: string; region: string;
  lat: number; lon: number;
  soil: Soil; vegetation: number;
  siteAssumed: boolean; // soil and vegetation have not been checked by a person
  slopeOverride?: number;
  enabled: boolean; custom?: boolean;
};
export type Reading = {
  t: number[]; rain: number[]; soilWater: number[]; temp: number[]; // hourly
  current: { time: number; temp: number; humidity: number; wind: number; rain: number; code: number };
  elevation: number; fetchedAt: number; snow24?: number;
};
export type Assessment = {
  stationId: string;
  now: RiskResult; nowIdx: number; window: number;
  rain24: number; rain72: number; saturation: number; slope: number; slopeKnown: boolean;
  t: number[]; scores: number[]; // same length as the reading
  peak: { score: number; band: Band; t: number }; // forecast, next 72 h
  change24: number;
  status: 'live' | 'stale' | 'offline';
  fetchedAt: number;
};
export type Severity = 'critical' | 'warning' | 'info';
export type Anomaly = {
  id: string; stationId?: string; severity: Severity;
  kind: 'observed' | 'forecast'; title: string; why: string; lat?: number; lon?: number;
};
export type Quake = { id: string; mag: number; place: string; time: number; lat: number; lon: number; depth: number; url: string };
export type IncidentStatus = 'Reported' | 'Acknowledged' | 'Investigating' | 'Response approved' | 'Resolved';
export type TimelineEntry = { ts: number; by: string; kind: string; text: string };
export type Incident = {
  id: string; type: string; description: string; reporter: string; place: string;
  lat?: number; lon?: number; stationId?: string;
  severity: 1 | 2 | 3 | 4; status: IncidentStatus; team?: string; escalation: number;
  created: number; timeline: TimelineEntry[];
};
export type Notice = {
  id: string; ts: number; severity: Severity; title: string; body: string; link: string;
  read: boolean; acked?: { by: string; ts: number };
};
export type Team = { id: string; team: string; location: string; status: string; personnel: number; vehicle: string; equipment: string; sample: boolean };
export type Camp = { id: string; name: string; capacity: number; occupied: number; food: string; medical: string; water: string; sample: boolean };
export type Role = 'viewer' | 'operator' | 'commander';
export type Session = { id: string; name: string; email: string; role: Role };
export type AuditEntry = { ts: number; by: string; action: string };
export type FeedName = 'weather' | 'elevation' | 'quakes' | 'terrain' | 'history';
export type FeedState = { state: 'idle' | 'loading' | 'ok' | 'error'; ms?: number; at?: number; error?: string };
export type ReportRecord = { id: string; ts: number; kind: string; by: string };
export type Settings = {
  operator: string; refreshMin: number; escalateMin: number;
  notifyFrom: Severity; browserAlerts: boolean; dailyBrief: boolean; voiceReplies: boolean;
  widgets: string[]; hiddenWidgets: string[];
};

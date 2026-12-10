import type { MarineInput } from "../lib/warningMessage";
import type { PredictionInput, ReportResponse, HistoryResponse, AckInput, ActiveReportResponse, PersonalWarningResponse, BeachLocation } from '../types/api';
import type { FishermanProfile } from '../lib/profile';

import { API_BASE_URL } from '../config';
import { loadRegistration } from '../lib/registration';

/** Wave height and BMKG's high-wave warning for a beach's sea area (backend /api/bmkg/:beach/waves). */
export interface WaveInfo {
  area: string;
  areaName: string;
  height: number | null;
  category: string | null;
  slotTime: number | null;
  /** Sea wind of the current slot, knots (display only, 7 Dec 2026). */
  windKt?: number | null;
  gustKt?: number | null;
  windFrom?: string | null;
  issued: number | null;
  station?: string | null;
  warning: { category: string; validFrom: number | null; validUntil: number | null; synoptic: string | null } | null;
  warningPeriod: { validFrom: number | null; validUntil: number | null; synoptic: string | null } | null;
  /** Every forecast slot (hourly on day 1, then every 3 hours). */
  slots?: { time: number; height: number | null; category: string | null; windKt?: number | null; gustKt?: number | null; windFrom?: string | null }[];
}

export interface BmkgData {
  beach: string;
  weather: string;
  windSpeed: number;
  humidity?: number;
  windDirection: string;
  temperature: number;
  isSafe: boolean;
  fetchedAt: number;
  /** Start of the forecast slot these values are for (ms). */
  slotTime?: number | null;
  /** Forecast window with bad weather (ms), when the current slot is unsafe. */
  periodStart?: number | null;
  periodEnd?: number | null;
}

export interface AlertFeedItem {
  alertId: string;
  beachLocation: string;
  riskLevel: string;
  reporterCount: number;
  actionRecommendation: string;
  triggeredCodes: string[];
  serverTimestamp: number;
}

export class ApiError extends Error {
  statusCode?: number;
  details?: unknown;

  constructor(message: string, statusCode?: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

async function handleResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let errorMessage = `Request failed with status ${response.status}`;
    try {
      const errorData = await response.json();
      errorMessage = errorData.message || errorData.error || errorMessage;
    } catch {
      // If we can't parse the error response, use the default message
    }
    throw new ApiError(errorMessage, response.status);
  }
  
  // Handle 204 No Content or empty responses
  if (response.status === 204 || response.headers.get('content-length') === '0') {
    return {} as T;
  }
  
  return response.json();
}

export const reportService = {
  async submitReport(data: PredictionInput): Promise<ReportResponse> {
    // The fisherman's token goes in the header and in the body: a report queued offline by the
    // service worker is replayed from its body.
    const token = loadRegistration()?.token;
    const response = await fetch(`${API_BASE_URL}/api/report`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { 'X-Fisherman-Token': token } : {}),
      },
      body: JSON.stringify(token ? { ...data, fishermanToken: token } : data),
    });

    return handleResponse<ReportResponse>(response);
  },

  async getHistory(limit: number = 20, mine: boolean = true): Promise<HistoryResponse> {
    const params = new URLSearchParams({
      limit: limit.toString(),
      mine: mine.toString(),
    });

    const response = await fetch(`${API_BASE_URL}/api/history?${params}`, {
      method: 'GET',
    });

    return handleResponse<HistoryResponse>(response);
  },

  async getActiveReports(beachLocation: string): Promise<ActiveReportResponse> {
    const response = await fetch(`${API_BASE_URL}/api/reports/active?beach_location=${encodeURIComponent(beachLocation)}`, {
      method: 'GET',
    });

    return handleResponse<ActiveReportResponse>(response);
  },

  async getPersonalWarning(beachLocation: BeachLocation, profile: FishermanProfile): Promise<PersonalWarningResponse> {
    // Registered: the server uses his adaptive profile (answers raised by his activity).
    const token = loadRegistration()?.token;
    const response = await fetch(`${API_BASE_URL}/api/warning/personal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Fisherman-Token': token } : {}) },
      body: JSON.stringify({ beach_location: beachLocation, fisherman_profile: profile }),
    });
    return handleResponse<PersonalWarningResponse>(response);
  },

  async getBmkg(beachLocation: BeachLocation): Promise<BmkgData | null> {
    const response = await fetch(`${API_BASE_URL}/api/bmkg/${encodeURIComponent(beachLocation)}`);
    const body = await handleResponse<{ ok: boolean; data: BmkgData | null }>(response);
    return body.data ?? null;
  },

  async getWaves(beachLocation: BeachLocation): Promise<WaveInfo | null> {
    const response = await fetch(`${API_BASE_URL}/api/bmkg/${encodeURIComponent(beachLocation)}/waves`);
    const body = await handleResponse<{ ok: boolean; data: WaveInfo | null }>(response);
    return body.data ?? null;
  },

  /** Peta: every beach's level from fishermen's warning and BMKG together (same rule as Beranda). */
  async getMapStatus(): Promise<BeachStatus[]> {
    const response = await fetch(`${API_BASE_URL}/api/map/status`);
    const body = await handleResponse<{ ok: boolean; data: BeachStatus[] }>(response);
    return body.data ?? [];
  },

  async getBmkgAll(): Promise<BmkgData[]> {
    const response = await fetch(`${API_BASE_URL}/api/bmkg`);
    const body = await handleResponse<{ ok: boolean; data: (BmkgData | null)[] }>(response);
    return (body.data ?? []).filter((d): d is BmkgData => d != null);
  },

  async getAlerts(limit: number = 20): Promise<AlertFeedItem[]> {
    const response = await fetch(`${API_BASE_URL}/api/alerts?limit=${limit}`);
    const body = await handleResponse<{ ok: boolean; data: AlertFeedItem[] }>(response);
    return body.data ?? [];
  },

  async sendAck(data: AckInput): Promise<void> {
    const response = await fetch(`${API_BASE_URL}/api/ack`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(data),
    });

    await handleResponse(response);
  },
};

export type BeachStatus = {
  beach: BeachLocation;
  /** Wave height now and BMKG's high-wave warning (map popup, 7 Dec 2026). */
  waves?: WaveInfo | null;
  level: "NORMAL" | "WASPADA" | "SIAGA" | "EKSTREM";
  lik: { level: "NORMAL" | "WASPADA" | "SIAGA" | "EKSTREM"; codes: string[]; triggeredAt: number; endsAt?: number | null; reporters?: number; strategy?: string | null } | null;
  bmkg: {
    level: "NORMAL" | "WASPADA" | "SIAGA" | "EKSTREM";
    forecastLevel?: "NORMAL" | "WASPADA" | "SIAGA" | "EKSTREM";
    periodStart?: number | null;
    periodEnd?: number | null;
    warnings: { event: string; expires: number | null; effective?: number | null; sent?: number | null }[];
    weather: string | null;
    windSpeed: number | null;
    windDirection: string | null;
    temperature: number | null;
    /** BMKG Maritim level and final-card input (8 Dec 2026). */
    marineLevel?: "NORMAL" | "WASPADA" | "SIAGA" | "EKSTREM";
    marine?: MarineInput | null;
  };
};

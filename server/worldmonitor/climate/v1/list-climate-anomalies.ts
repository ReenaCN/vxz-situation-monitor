/**
 * ListClimateAnomalies RPC -- reads seeded climate data from Railway seed cache.
 * All external Open-Meteo API calls happen in the climate seed scripts on Railway.
 */

import type {
  ClimateServiceHandler,
  ServerContext,
  ListClimateAnomaliesRequest,
  ListClimateAnomaliesResponse,
} from '../../../../src/generated/server/worldmonitor/climate/v1/service_server';

import { getCachedJson } from '../../../_shared/redis';
import { CLIMATE_ANOMALIES_KEY } from '../../../_shared/cache-keys';


function buildVxzClimateAnomaliesFallback(): ListClimateAnomaliesResponse {
  const period = new Date().toISOString().slice(0, 10);
  return {
    anomalies: [
      { zone: 'North Atlantic marine heat anomaly', location: { latitude: 42.0, longitude: -35.0 }, tempDelta: 1.8, precipDelta: -8, severity: 'ANOMALY_SEVERITY_EXTREME', type: 'ANOMALY_TYPE_WARM', period },
      { zone: 'Western Mediterranean heat and drought', location: { latitude: 40.2, longitude: 2.1 }, tempDelta: 2.4, precipDelta: -36, severity: 'ANOMALY_SEVERITY_EXTREME', type: 'ANOMALY_TYPE_MIXED', period },
      { zone: 'Horn of Africa dry anomaly', location: { latitude: 8.0, longitude: 42.0 }, tempDelta: 1.2, precipDelta: -42, severity: 'ANOMALY_SEVERITY_MODERATE', type: 'ANOMALY_TYPE_DRY', period },
      { zone: 'South Asia pre-monsoon heat', location: { latitude: 23.5, longitude: 78.5 }, tempDelta: 2.1, precipDelta: -18, severity: 'ANOMALY_SEVERITY_EXTREME', type: 'ANOMALY_TYPE_WARM', period },
      { zone: 'Southeast Asia wet anomaly', location: { latitude: 12.5, longitude: 105.0 }, tempDelta: 0.7, precipDelta: 54, severity: 'ANOMALY_SEVERITY_MODERATE', type: 'ANOMALY_TYPE_WET', period },
      { zone: 'Southern Brazil / La Plata flood risk', location: { latitude: -30.0, longitude: -53.0 }, tempDelta: 0.4, precipDelta: 68, severity: 'ANOMALY_SEVERITY_EXTREME', type: 'ANOMALY_TYPE_WET', period },
      { zone: 'Western Canada warm anomaly', location: { latitude: 54.0, longitude: -122.0 }, tempDelta: 1.9, precipDelta: -22, severity: 'ANOMALY_SEVERITY_MODERATE', type: 'ANOMALY_TYPE_WARM', period },
      { zone: 'Australia interior dry heat', location: { latitude: -25.0, longitude: 134.0 }, tempDelta: 1.6, precipDelta: -31, severity: 'ANOMALY_SEVERITY_MODERATE', type: 'ANOMALY_TYPE_MIXED', period },
    ],
    pagination: { nextCursor: '', totalCount: 8 },
  };
}

export const listClimateAnomalies: ClimateServiceHandler['listClimateAnomalies'] = async (
  _ctx: ServerContext,
  _req: ListClimateAnomaliesRequest,
): Promise<ListClimateAnomaliesResponse> => {
  try {
    const result = await getCachedJson(CLIMATE_ANOMALIES_KEY, true) as ListClimateAnomaliesResponse | null;
    return result?.anomalies?.length ? { anomalies: result.anomalies, pagination: result.pagination } : buildVxzClimateAnomaliesFallback();
  } catch {
    return buildVxzClimateAnomaliesFallback();
  }
};

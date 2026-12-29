import INDIAN_CITIES from '../data/indianCities.js';
import WeatherReport from '../models/WeatherReport.js';
import { isMongoConnected } from '../config/db.js';
import { isLocalStoreAllowed, localReports } from './localStore.js';

/**
 * Maps WMO weather interpretation codes to human-readable descriptions.
 */
export function getWeatherCondition(code) {
  const map = {
    0: 'Clear sky',
    1: 'Mainly clear',
    2: 'Partly cloudy',
    3: 'Overcast',
    45: 'Fog',
    48: 'Depositing rime fog',
    51: 'Light drizzle',
    53: 'Moderate drizzle',
    55: 'Dense drizzle',
    56: 'Light freezing drizzle',
    57: 'Dense freezing drizzle',
    61: 'Slight rain',
    63: 'Moderate rain',
    65: 'Heavy rain',
    66: 'Light freezing rain',
    67: 'Heavy freezing rain',
    71: 'Slight snow fall',
    73: 'Moderate snow fall',
    75: 'Heavy snow fall',
    77: 'Snow grains',
    80: 'Slight rain showers',
    81: 'Moderate rain showers',
    82: 'Violent rain showers',
    85: 'Slight snow showers',
    86: 'Heavy snow showers',
    95: 'Thunderstorm',
    96: 'Thunderstorm with slight hail',
    99: 'Thunderstorm with heavy hail'
  };
  return map[code] || 'Weather observation';
}

/**
 * Maps WMO code + live temperature to accurate platform eventType categories.
 */
export function mapWmoToEventType(code, temperatureC) {
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 67) return 'rainfall';
  if (code >= 80 && code <= 82) return code === 82 ? 'heavy_rain' : 'rainfall';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snowfall';
  if (code >= 95 && code <= 99) return 'thunderstorm';
  if (typeof temperatureC === 'number') {
    if (temperatureC >= 40) return 'heatwave';
    if (temperatureC <= 4) return 'cold_wave';
  }
  return 'weather_observation';
}

function buildNormalizedReport(cityMeta, payload) {
  const current = payload?.current || {};
  const units = payload?.current_units || {};

  const condition = getWeatherCondition(current.weather_code);
  const rawTemp = current.temperature_2m;
  const temp = rawTemp !== undefined ? `${rawTemp}${units.temperature_2m || '°C'}` : 'N/A';
  const humidity = current.relative_humidity_2m !== undefined ? `${current.relative_humidity_2m}${units.relative_humidity_2m || '%'}` : 'N/A';
  const windSpeed = current.wind_speed_10m !== undefined ? `${current.wind_speed_10m} ${units.wind_speed_10m || 'km/h'}` : 'N/A';
  const precipitation = current.precipitation !== undefined ? `${current.precipitation} ${units.precipitation || 'mm'}` : '0 mm';

  const eventType = mapWmoToEventType(current.weather_code, rawTemp);
  const summary = `${condition}, Temperature: ${temp}, Humidity: ${humidity}, Wind Speed: ${windSpeed}, Precipitation: ${precipitation}`;

  // Open-Meteo returns local IST timestamp like "2026-12-28T00:30" when timezone=Asia/Kolkata
  let reportedAt = new Date();
  if (current.time) {
    const withOffset = /Z|[+-]\d{2}:\d{2}$/.test(current.time) ? current.time : `${current.time}+05:30`;
    const parsedTime = new Date(withOffset);
    if (!Number.isNaN(parsedTime.getTime())) {
      reportedAt = parsedTime;
    }
  }

  return {
    userId: null,
    userName: 'Open-Meteo Live Station',
    userEmail: '',
    sourceType: 'weather_api',
    sourceName: 'Open-Meteo',
    sourceId: `open-meteo:${cityMeta.city.toLowerCase().replace(/\s+/g, '-')}`,
    eventType,
    description: summary,
    content: {
      text: summary,
      mediaUrl: ''
    },
    city: cityMeta.city,
    state: cityMeta.state,
    latitude: cityMeta.latitude,
    longitude: cityMeta.longitude,
    reportedAt,
    verificationStatus: 'verified',
    aiClassification: eventType,
    aiConfidence: 0.96,
    isDuplicate: false,
    temp,
    humidity,
    windSpeed,
    precipitation
  };
}

/**
 * Fetches live, authentic weather data for all configured Indian cities from Open-Meteo
 * in a single batched HTTP request, and persists/upserts them into MongoDB or localStore.
 */
export async function syncLiveWeatherReports(cities = INDIAN_CITIES, { removeLegacySeed = true } = {}) {
  const lats = cities.map((c) => c.latitude).join(',');
  const lons = cities.map((c) => c.longitude).join(',');

  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', lats);
  url.searchParams.set('longitude', lons);
  url.searchParams.set('current', 'temperature_2m,relative_humidity_2m,precipitation,rain,weather_code,wind_speed_10m');
  url.searchParams.set('timezone', 'Asia/Kolkata');

  const response = await fetch(url.toString(), {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(12000)
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Open-Meteo returned ${response.status}: ${errText.slice(0, 120)}`);
  }

  const rawData = await response.json();
  const list = Array.isArray(rawData) ? rawData : [rawData];

  const normalized = cities
    .map((cityMeta, idx) => (list[idx] ? buildNormalizedReport(cityMeta, list[idx]) : null))
    .filter(Boolean);

  if (normalized.length === 0) {
    throw new Error('Open-Meteo returned no observations.');
  }

  const fetchedAt = new Date().toISOString();

  if (isMongoConnected()) {
    const saved = [];
    for (const doc of normalized) {
      const updated = await WeatherReport.findOneAndUpdate(
        { sourceId: doc.sourceId },
        {
          $set: {
            sourceType: doc.sourceType,
            sourceName: doc.sourceName,
            eventType: doc.eventType,
            description: doc.description,
            content: doc.content,
            city: doc.city,
            state: doc.state,
            latitude: doc.latitude,
            longitude: doc.longitude,
            reportedAt: doc.reportedAt,
            verificationStatus: doc.verificationStatus,
            aiClassification: doc.aiClassification,
            aiConfidence: doc.aiConfidence,
            userName: doc.userName,
            isDuplicate: false
          }
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
      );
      saved.push(updated);
    }
    return {
      source: 'Open-Meteo (api.open-meteo.com)',
      storage: 'mongodb',
      fetchedAt,
      count: saved.length,
      reports: saved
    };
  }

  if (isLocalStoreAllowed()) {
    const saved = localReports.upsertLiveReports(normalized, { removeLegacySeed });
    return {
      source: 'Open-Meteo (api.open-meteo.com)',
      storage: 'local-dev-store',
      fetchedAt,
      count: saved.length,
      reports: saved
    };
  }

  throw new Error('No database configured to store live weather reports.');
}

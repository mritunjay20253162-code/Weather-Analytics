import express from 'express';
import WeatherReport from '../models/WeatherReport.js';
import INDIAN_CITIES from '../data/indianCities.js';
import { isMongoConnected } from '../config/db.js';
import { isLocalStoreAllowed, localReports } from '../services/localStore.js';
import { getWeatherCondition, mapWmoToEventType, syncLiveWeatherReports } from '../services/liveWeatherSync.js';
import { processWeatherReport } from '../services/processWeatherReport.js';

const router = express.Router();

/**
 * GET /api/weather-api/cities
 * Returns the list of Indian cities monitored for live Open-Meteo sync.
 */
router.get('/cities', (req, res) => {
  res.status(200).json({
    success: true,
    count: INDIAN_CITIES.length,
    cities: INDIAN_CITIES
  });
});

/**
 * POST /api/weather-api/sync-live
 * Fetches fresh, authentic real-time weather reports for 16 major Indian cities
 * directly from Open-Meteo (https://api.open-meteo.com) and upserts them into storage.
 */
router.post('/sync-live', async (req, res) => {
  try {
    const result = await syncLiveWeatherReports(INDIAN_CITIES, { removeLegacySeed: true });
    return res.status(200).json({
      success: true,
      message: `Synced ${result.count} live weather observations from Open-Meteo`,
      ...result
    });
  } catch (error) {
    console.error('[Weather API] Live sync failed:', error.message);
    return res.status(502).json({
      success: false,
      message: `Unable to fetch live weather data from Open-Meteo: ${error.message}`
    });
  }
});

/**
 * GET /api/weather-api/current
 * Fetches real-time weather for a specific location from Open-Meteo and stores it.
 */
router.get('/current', async (req, res) => {
  const { city, state, latitude, longitude } = req.query;

  if (!city || typeof city !== 'string' || !city.trim()) {
    return res.status(400).json({
      success: false,
      message: 'Validation error: city is required and must be a non-empty string'
    });
  }

  if (!state || typeof state !== 'string' || !state.trim()) {
    return res.status(400).json({
      success: false,
      message: 'Validation error: state is required and must be a non-empty string'
    });
  }

  const parsedLatitude = Number(latitude);
  if (latitude === undefined || latitude === null || latitude === '' || isNaN(parsedLatitude) || parsedLatitude < -90 || parsedLatitude > 90) {
    return res.status(400).json({
      success: false,
      message: 'Validation error: latitude must be a valid number between -90 and 90'
    });
  }

  const parsedLongitude = Number(longitude);
  if (longitude === undefined || longitude === null || longitude === '' || isNaN(parsedLongitude) || parsedLongitude < -180 || parsedLongitude > 180) {
    return res.status(400).json({
      success: false,
      message: 'Validation error: longitude must be a valid number between -180 and 180'
    });
  }

  let weatherData;
  try {
    const openMeteoUrl = new URL('https://api.open-meteo.com/v1/forecast');
    openMeteoUrl.searchParams.set('latitude', parsedLatitude.toString());
    openMeteoUrl.searchParams.set('longitude', parsedLongitude.toString());
    openMeteoUrl.searchParams.set(
      'current',
      'temperature_2m,relative_humidity_2m,precipitation,rain,weather_code,wind_speed_10m'
    );
    openMeteoUrl.searchParams.set('timezone', 'Asia/Kolkata');

    const response = await fetch(openMeteoUrl.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000)
    });

    if (!response.ok) {
      return res.status(502).json({
        success: false,
        message: 'Failed to fetch weather data from external provider (Open-Meteo)'
      });
    }

    weatherData = await response.json();
  } catch (apiError) {
    console.error('Error connecting to Open-Meteo API:', apiError);
    return res.status(502).json({
      success: false,
      message: 'Bad gateway: Unable to connect to Open-Meteo weather service'
    });
  }

  try {
    const current = weatherData.current || {};
    const units = weatherData.current_units || {};

    const condition = getWeatherCondition(current.weather_code);
    const rawTemp = current.temperature_2m;
    const temp = rawTemp !== undefined ? `${rawTemp}${units.temperature_2m || '°C'}` : 'N/A';
    const humidity = current.relative_humidity_2m !== undefined ? `${current.relative_humidity_2m}${units.relative_humidity_2m || '%'}` : 'N/A';
    const windSpeed = current.wind_speed_10m !== undefined ? `${current.wind_speed_10m} ${units.wind_speed_10m || 'km/h'}` : 'N/A';
    const precipitation = current.precipitation !== undefined ? `${current.precipitation} ${units.precipitation || 'mm'}` : '0 mm';

    const eventType = mapWmoToEventType(current.weather_code, rawTemp);
    const summary = `${condition}, Temperature: ${temp}, Humidity: ${humidity}, Wind Speed: ${windSpeed}, Precipitation: ${precipitation}`;

    let reportedAt = new Date();
    if (current.time) {
      const withOffset = /Z|[+-]\d{2}:\d{2}$/.test(current.time) ? current.time : `${current.time}+05:30`;
      const parsedTime = new Date(withOffset);
      if (!isNaN(parsedTime.getTime())) {
        reportedAt = parsedTime;
      }
    }

    const docData = {
      userId: null,
      userName: 'Open-Meteo Live Station',
      userEmail: '',
      sourceType: 'weather_api',
      sourceName: 'Open-Meteo',
      sourceId: `open-meteo:${city.trim().toLowerCase().replace(/\s+/g, '-')}`,
      eventType,
      description: summary,
      content: { text: summary, mediaUrl: '' },
      city: city.trim(),
      state: state.trim(),
      latitude: parsedLatitude,
      longitude: parsedLongitude,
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

    if (isMongoConnected()) {
      const report = await WeatherReport.create(docData);
      const processedReport = await processWeatherReport(report);
      return res.status(200).json({
        success: true,
        message: 'Live weather data fetched and stored successfully',
        report: processedReport
      });
    }

    if (isLocalStoreAllowed()) {
      const [saved] = localReports.upsertLiveReports([docData]);
      return res.status(200).json({
        success: true,
        message: 'Live weather data fetched and stored successfully',
        report: saved
      });
    }

    return res.status(503).json({
      success: false,
      message: 'Database is unavailable. Please configure MONGODB_URI.'
    });
  } catch (dbError) {
    console.error('Error saving weather data:', dbError);
    return res.status(500).json({
      success: false,
      message: 'Internal server error: Failed to store weather report'
    });
  }
});

export default router;

import express from 'express';
import WeatherReport from '../models/WeatherReport.js';
import { isMongoConnected } from '../config/db.js';
import { isLocalStoreAllowed, localReports } from '../services/localStore.js';

const router = express.Router();

function getLocalReportsIfAllowed(res) {
  if (isLocalStoreAllowed()) {
    return localReports.findAllSorted();
  }
  res.status(503).json({
    success: false,
    message: 'Database is unavailable. Please configure MONGODB_URI.'
  });
  return null;
}

/**
 * GET /api/analytics/summary
 * Aggregate metrics across all weather data streams.
 */
router.get('/summary', async (req, res) => {
  try {
    if (!isMongoConnected()) {
      const all = getLocalReportsIfAllowed(res);
      if (!all) return;
      return res.status(200).json({
        success: true,
        summary: {
          totalReports: all.length,
          citizenReports: all.filter((r) => !r.sourceType || r.sourceType === 'citizen').length,
          weatherApiReports: all.filter((r) => r.sourceType === 'weather_api').length,
          socialReports: all.filter((r) => r.sourceType === 'social').length,
          publicDatasetReports: all.filter((r) => r.sourceType === 'public_dataset').length,
          verifiedReports: all.filter((r) => r.verificationStatus === 'verified').length,
          pendingReports: all.filter((r) => !r.verificationStatus || r.verificationStatus === 'pending').length,
          rejectedReports: all.filter((r) => r.verificationStatus === 'rejected').length,
          duplicateReports: all.filter((r) => r.isDuplicate === true).length
        }
      });
    }

    const [summaryResult] = await WeatherReport.aggregate([
      {
        $facet: {
          total: [{ $count: 'count' }],
          citizen: [{ $match: { sourceType: 'citizen' } }, { $count: 'count' }],
          weatherApi: [{ $match: { sourceType: 'weather_api' } }, { $count: 'count' }],
          social: [{ $match: { sourceType: 'social' } }, { $count: 'count' }],
          publicDataset: [{ $match: { sourceType: 'public_dataset' } }, { $count: 'count' }],
          verified: [{ $match: { verificationStatus: 'verified' } }, { $count: 'count' }],
          pending: [{ $match: { verificationStatus: 'pending' } }, { $count: 'count' }],
          rejected: [{ $match: { verificationStatus: 'rejected' } }, { $count: 'count' }],
          duplicate: [{ $match: { isDuplicate: true } }, { $count: 'count' }]
        }
      }
    ]);

    const summary = {
      totalReports: summaryResult?.total[0]?.count || 0,
      citizenReports: summaryResult?.citizen[0]?.count || 0,
      weatherApiReports: summaryResult?.weatherApi[0]?.count || 0,
      socialReports: summaryResult?.social[0]?.count || 0,
      publicDatasetReports: summaryResult?.publicDataset[0]?.count || 0,
      verifiedReports: summaryResult?.verified[0]?.count || 0,
      pendingReports: summaryResult?.pending[0]?.count || 0,
      rejectedReports: summaryResult?.rejected[0]?.count || 0,
      duplicateReports: summaryResult?.duplicate[0]?.count || 0
    };

    return res.status(200).json({
      success: true,
      summary
    });
  } catch (error) {
    console.error('Error fetching analytics summary:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve analytics summary'
    });
  }
});

/**
 * GET /api/analytics/events
 * Aggregates reports by eventType sorted descending by frequency.
 */
router.get('/events', async (req, res) => {
  try {
    if (!isMongoConnected()) {
      const all = getLocalReportsIfAllowed(res);
      if (!all) return;
      const counts = new Map();
      for (const r of all) {
        const key = r.eventType || 'other';
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      const events = [...counts.entries()]
        .map(([eventType, count]) => ({ eventType, count }))
        .sort((a, b) => b.count - a.count);
      return res.status(200).json({ success: true, events });
    }

    const events = await WeatherReport.aggregate([
      {
        $group: {
          _id: { $ifNull: ['$eventType', 'other'] },
          count: { $sum: 1 }
        }
      },
      { $sort: { count: -1 } },
      {
        $project: {
          _id: 0,
          eventType: '$_id',
          count: 1
        }
      }
    ]);

    return res.status(200).json({
      success: true,
      events
    });
  } catch (error) {
    console.error('Error fetching event analytics:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve event statistics'
    });
  }
});

/**
 * GET /api/analytics/sources
 * Aggregates reports grouped by sourceType.
 */
router.get('/sources', async (req, res) => {
  try {
    if (!isMongoConnected()) {
      const all = getLocalReportsIfAllowed(res);
      if (!all) return;
      const counts = new Map();
      for (const r of all) {
        const key = r.sourceType || 'citizen';
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      const sources = [...counts.entries()]
        .map(([sourceType, count]) => ({ sourceType, count }))
        .sort((a, b) => b.count - a.count);
      return res.status(200).json({ success: true, sources });
    }

    const sources = await WeatherReport.aggregate([
      {
        $group: {
          _id: { $ifNull: ['$sourceType', 'citizen'] },
          count: { $sum: 1 }
        }
      },
      { $sort: { count: -1 } },
      {
        $project: {
          _id: 0,
          sourceType: '$_id',
          count: 1
        }
      }
    ]);

    return res.status(200).json({
      success: true,
      sources
    });
  } catch (error) {
    console.error('Error fetching source analytics:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve source statistics'
    });
  }
});

/**
 * GET /api/analytics/locations
 * Aggregates reports grouped by state with city breakdown.
 */
router.get('/locations', async (req, res) => {
  try {
    const titleCase = (s) =>
      s
        ? s
            .split(' ')
            .filter(Boolean)
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
            .join(' ')
        : 'Unknown';

    if (!isMongoConnected()) {
      const all = getLocalReportsIfAllowed(res);
      if (!all) return;
      const grouped = new Map();
      for (const r of all) {
        const state = String(r.state || '').trim();
        if (!state) continue;
        const key = state.toLowerCase();
        if (!grouped.has(key)) {
          grouped.set(key, { state: titleCase(state), count: 0, cities: new Set() });
        }
        const entry = grouped.get(key);
        entry.count++;
        const city = String(r.city || '').trim();
        if (city) entry.cities.add(city);
      }
      const locations = [...grouped.values()]
        .map((loc) => ({ ...loc, cities: [...loc.cities] }))
        .sort((a, b) => b.count - a.count);
      return res.status(200).json({ success: true, locations });
    }

    const rawLocations = await WeatherReport.aggregate([
      {
        $match: {
          state: { $nin: ['', null] }
        }
      },
      {
        $project: {
          normalizedState: {
            $trim: { input: '$state' }
          },
          city: '$city'
        }
      },
      {
        $match: {
          normalizedState: { $ne: '' }
        }
      },
      {
        $group: {
          _id: { $toLower: '$normalizedState' },
          sampleName: { $first: '$normalizedState' },
          count: { $sum: 1 },
          cities: { $addToSet: '$city' }
        }
      },
      { $sort: { count: -1 } },
      {
        $project: {
          _id: 0,
          state: '$sampleName',
          count: 1,
          cities: {
            $filter: {
              input: '$cities',
              as: 'c',
              cond: { $and: [{ $ne: ['$$c', ''] }, { $ne: ['$$c', null] }] }
            }
          }
        }
      }
    ]);

    const locations = rawLocations.map((loc) => ({
      ...loc,
      state: titleCase(loc.state)
    }));

    return res.status(200).json({
      success: true,
      locations
    });
  } catch (error) {
    console.error('Error fetching location analytics:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve location statistics'
    });
  }
});

/**
 * GET /api/analytics/trends
 * Aggregates report volumes grouped chronologically by date.
 */
router.get('/trends', async (req, res) => {
  try {
    if (!isMongoConnected()) {
      const all = getLocalReportsIfAllowed(res);
      if (!all) return;
      const counts = new Map();
      for (const r of all) {
        const dt = new Date(r.reportedAt || r.createdAt || Date.now());
        if (Number.isNaN(dt.getTime())) continue;
        const key = dt.toISOString().slice(0, 10);
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      const trends = [...counts.entries()]
        .map(([date, count]) => ({ date, count }))
        .sort((a, b) => a.date.localeCompare(b.date));
      return res.status(200).json({ success: true, trends });
    }

    const trends = await WeatherReport.aggregate([
      {
        $project: {
          date: {
            $dateToString: {
              format: '%Y-%m-%d',
              date: { $ifNull: ['$reportedAt', '$createdAt'] }
            }
          }
        }
      },
      {
        $group: {
          _id: '$date',
          count: { $sum: 1 }
        }
      },
      { $sort: { _id: 1 } },
      {
        $project: {
          _id: 0,
          date: '$_id',
          count: 1
        }
      }
    ]);

    return res.status(200).json({
      success: true,
      trends
    });
  } catch (error) {
    console.error('Error fetching trend analytics:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve trend statistics'
    });
  }
});

/**
 * GET /api/analytics/map
 * Delivers geo-spatial weather reports for interactive GIS map visualization.
 */
router.get('/map', async (req, res) => {
  try {
    if (!isMongoConnected()) {
      const all = getLocalReportsIfAllowed(res);
      if (!all) return;
      const reports = all
        .filter(
          (r) =>
            r.latitude !== null &&
            r.latitude !== undefined &&
            r.longitude !== null &&
            r.longitude !== undefined &&
            Number(r.latitude) >= -90 &&
            Number(r.latitude) <= 90 &&
            Number(r.longitude) >= -180 &&
            Number(r.longitude) <= 180
        )
        .map((r) => ({
          _id: r._id,
          eventType: r.eventType,
          aiClassification: r.aiClassification,
          aiConfidence: r.aiConfidence,
          city: r.city,
          state: r.state,
          latitude: Number(r.latitude),
          longitude: Number(r.longitude),
          verificationStatus: r.verificationStatus,
          isDuplicate: r.isDuplicate,
          sourceType: r.sourceType,
          reportedAt: r.reportedAt,
          createdAt: r.createdAt,
          description: r.description
        }));
      return res.status(200).json({
        success: true,
        count: reports.length,
        reports
      });
    }

    const reports = await WeatherReport.find({
      latitude: { $ne: null, $gte: -90, $lte: 90 },
      longitude: { $ne: null, $gte: -180, $lte: 180 }
    })
      .select('_id eventType aiClassification aiConfidence city state latitude longitude verificationStatus isDuplicate sourceType reportedAt createdAt description')
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: reports.length,
      reports
    });
  } catch (error) {
    console.error('Error fetching map data:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve map geospatial reports'
    });
  }
});

export default router;

import express from 'express';
import mongoose from 'mongoose';
import { verifyFirebaseToken, requireAdmin } from '../middleware/authMiddleware.js';
import User from '../models/User.js';
import WeatherReport from '../models/WeatherReport.js';
import { isMongoConnected } from '../config/db.js';
import { isLocalStoreAllowed, localReports, localUsers } from '../services/localStore.js';
import { processWeatherReport } from '../services/processWeatherReport.js';
import { classifyWeatherText } from '../services/weatherClassifier.js';
import { findDuplicateInCandidates } from '../services/duplicateDetector.js';

const router = express.Router();

/**
 * POST /api/weather-reports
 * Authenticated via local JWT or Firebase ID token.
 * Submits a new ground-truth weather report.
 * Reporter identity is strictly retrieved from the authenticated user record.
 */
router.post('/', verifyFirebaseToken, async (req, res) => {
  try {
    const uid = req.user?.uid;
    const isLocalAuth = req.user?.authType === 'local';

    if (!uid) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized: Missing authenticated user identity'
      });
    }

    const useMongo = isMongoConnected();
    if (!useMongo && !isLocalStoreAllowed()) {
      return res.status(503).json({
        success: false,
        message: 'Database is unavailable. Please configure MONGODB_URI.'
      });
    }

    // Lookup authenticated user
    let user = null;
    if (useMongo) {
      user = isLocalAuth
        ? await User.findById(req.user.userId).catch(() => null)
        : await User.findOne({ firebaseUid: uid });

      if (!user && !isLocalAuth) {
        try {
          user = await User.create({
            firebaseUid: uid,
            name: req.user?.name || 'Observer',
            email: req.user?.email || '',
            photoURL: req.user?.picture || '',
            authProvider: 'google',
            role: 'user'
          });
        } catch {
          user = await User.findOne({ firebaseUid: uid });
        }
      }
    } else {
      user = isLocalAuth
        ? localUsers.findById(req.user.userId)
        : localUsers.findByFirebaseUid(uid);

      if (!user && !isLocalAuth) {
        user = localUsers.create({
          firebaseUid: uid,
          name: req.user?.name || 'Observer',
          email: req.user?.email || '',
          photoURL: req.user?.picture || '',
          authProvider: 'google',
          role: 'user'
        });
      }
    }

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User profile not found in database. Please log in or sync your account first.'
      });
    }

    const {
      eventType,
      description,
      city,
      state,
      latitude,
      longitude,
      content,
      sourceName,
      sourceId
    } = req.body || {};

    if (!eventType || typeof eventType !== 'string' || !eventType.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Validation error: eventType is required and must be a non-empty string'
      });
    }

    const reportText = (typeof description === 'string' && description.trim())
      ? description.trim()
      : (content && typeof content.text === 'string' ? content.text.trim() : '');

    if (!reportText) {
      return res.status(400).json({
        success: false,
        message: 'Validation error: description is required and must be a non-empty string'
      });
    }

    const mediaUrl = (content && typeof content.mediaUrl === 'string')
      ? content.mediaUrl.trim()
      : '';

    let parsedLatitude = null;
    if (latitude !== undefined && latitude !== null && latitude !== '') {
      parsedLatitude = Number(latitude);
      if (isNaN(parsedLatitude) || parsedLatitude < -90 || parsedLatitude > 90) {
        return res.status(400).json({
          success: false,
          message: 'Validation error: latitude must be a valid number between -90 and 90'
        });
      }
    }

    let parsedLongitude = null;
    if (longitude !== undefined && longitude !== null && longitude !== '') {
      parsedLongitude = Number(longitude);
      if (isNaN(parsedLongitude) || parsedLongitude < -180 || parsedLongitude > 180) {
        return res.status(400).json({
          success: false,
          message: 'Validation error: longitude must be a valid number between -180 and 180'
        });
      }
    }

    const basePayload = {
      userId: user.firebaseUid || String(user._id),
      userName: user.name || '',
      userEmail: user.email || '',
      sourceType: 'citizen',
      sourceName: (typeof sourceName === 'string' && sourceName.trim()) ? sourceName.trim() : 'Citizen Report',
      sourceId: (typeof sourceId === 'string' && sourceId.trim()) ? sourceId.trim() : null,
      eventType: eventType.trim(),
      description: reportText,
      content: {
        text: reportText,
        mediaUrl
      },
      city: typeof city === 'string' ? city.trim() : '',
      state: typeof state === 'string' ? state.trim() : '',
      latitude: parsedLatitude,
      longitude: parsedLongitude,
      reportedAt: new Date(),
      verificationStatus: 'pending',
      aiClassification: null,
      aiConfidence: null,
      isDuplicate: false
    };

    if (useMongo) {
      const report = await WeatherReport.create(basePayload);
      const processedReport = await processWeatherReport(report);
      return res.status(201).json({
        success: true,
        message: 'Weather report submitted successfully',
        report: processedReport
      });
    }

    // Local dev store path with full AI classification & duplicate detection
    const { classification, confidence } = classifyWeatherText(reportText);
    const created = localReports.create({
      ...basePayload,
      eventType: classification || basePayload.eventType,
      aiClassification: classification,
      aiConfidence: confidence
    });

    const candidates = localReports.findAllSorted().filter((r) => String(r._id) !== String(created._id));
    const dupResult = findDuplicateInCandidates(created, candidates);
    const processedLocal = localReports.updateById(created._id, {
      isDuplicate: dupResult.isDuplicate,
      duplicateOf: dupResult.duplicateOf,
      similarityScore: dupResult.similarity
    });

    return res.status(201).json({
      success: true,
      message: 'Weather report submitted successfully',
      report: processedLocal
    });
  } catch (error) {
    console.error('Error submitting weather report:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error while submitting weather report'
    });
  }
});

/**
 * GET /api/weather-reports
 * Public endpoint for viewing crowdsourced weather reports.
 * Sorted newest first, excluding sensitive authentication fields (userId, userEmail).
 */
router.get('/', async (req, res) => {
  try {
    let reports = [];
    if (isMongoConnected()) {
      reports = await WeatherReport.find()
        .sort({ createdAt: -1 })
        .select('-userId -userEmail -__v')
        .lean();
    } else if (isLocalStoreAllowed()) {
      reports = localReports.findAllSorted().map(({ userId: _u, userEmail: _e, ...rest }) => rest);
    } else {
      return res.status(503).json({
        success: false,
        message: 'Database is unavailable. Please configure MONGODB_URI.'
      });
    }

    const sanitizedReports = reports.map((report) => ({
      ...report,
      sourceType: report.sourceType || 'citizen',
      sourceName: report.sourceName || 'Citizen Report',
      sourceId: report.sourceId ?? null,
      content: report.content || {
        text: report.description || '',
        mediaUrl: ''
      }
    }));

    return res.status(200).json({
      success: true,
      count: sanitizedReports.length,
      reports: sanitizedReports
    });
  } catch (error) {
    console.error('Error fetching weather reports:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error while retrieving weather reports'
    });
  }
});

/**
 * PATCH /api/weather-reports/:id/status
 * Protected by auth + admin role authorization.
 * Updates verification status of a report (pending | verified | rejected).
 */
router.patch('/:id/status', verifyFirebaseToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body || {};

    if (!status || !['pending', 'verified', 'rejected'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid status. Must be pending, verified, or rejected.'
      });
    }

    if (isMongoConnected()) {
      if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid report ID format'
        });
      }

      const report = await WeatherReport.findByIdAndUpdate(
        id,
        { verificationStatus: status },
        { returnDocument: 'after' }
      ).select('-userId -userEmail -__v');

      if (!report) {
        return res.status(404).json({
          success: false,
          message: 'Weather report not found'
        });
      }

      return res.status(200).json({
        success: true,
        message: `Report marked as ${status}`,
        report
      });
    }

    if (isLocalStoreAllowed()) {
      const updated = localReports.updateById(id, { verificationStatus: status });
      if (!updated) {
        return res.status(404).json({
          success: false,
          message: 'Weather report not found'
        });
      }
      const { userId: _u, userEmail: _e, ...safe } = updated;
      return res.status(200).json({
        success: true,
        message: `Report marked as ${status}`,
        report: safe
      });
    }

    return res.status(503).json({
      success: false,
      message: 'Database is unavailable. Please configure MONGODB_URI.'
    });
  } catch (error) {
    console.error('Error updating weather report status:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error while updating status'
    });
  }
});

export default router;

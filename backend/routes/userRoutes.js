import express from 'express';
import { verifyFirebaseToken } from '../middleware/authMiddleware.js';
import User from '../models/User.js';
import { isMongoConnected } from '../config/db.js';
import { isLocalStoreAllowed, localUsers } from '../services/localStore.js';
import { sanitizeUser } from '../utils/authCrypto.js';

const router = express.Router();

/**
 * POST /api/users/sync
 * Authenticated via Firebase ID token or local JWT.
 * Syncs the authenticated user with MongoDB (or local dev store when offline).
 * Enforces role: 'user' for new accounts and never permits role modification by client.
 */
router.post('/sync', verifyFirebaseToken, async (req, res) => {
  try {
    // Local email/phone users are already stored in the database
    if (req.user?.authType === 'local') {
      const localUser = isMongoConnected()
        ? await User.findById(req.user.userId).catch(() => null)
        : isLocalStoreAllowed()
        ? localUsers.findById(req.user.userId)
        : null;

      if (!localUser) {
        return res.status(404).json({
          success: false,
          message: 'User profile not found.'
        });
      }

      return res.status(200).json({
        success: true,
        user: sanitizeUser(localUser)
      });
    }

    const { uid, email, name, picture } = req.user;
    const userName = req.body?.name || name || '';
    const userEmail = String(email || req.body?.email || '').trim().toLowerCase();
    const userPhoto = req.body?.photoURL || picture || '';

    if (isMongoConnected()) {
      let user = await User.findOne({ firebaseUid: uid });

      if (!user) {
        // Link to existing local account if email matches
        if (userEmail) {
          const byEmail = await User.findOne({ email: userEmail });
          if (byEmail) {
            byEmail.firebaseUid = uid;
            byEmail.authProvider = byEmail.passwordHash ? 'both' : 'google';
            if (!byEmail.name && userName) byEmail.name = userName;
            if (!byEmail.photoURL && userPhoto) byEmail.photoURL = userPhoto;
            await byEmail.save();
            user = byEmail;
          }
        }
      }

      if (!user) {
        user = await User.create({
          firebaseUid: uid,
          name: userName,
          email: userEmail,
          photoURL: userPhoto,
          authProvider: 'google',
          role: 'user'
        });
        console.log(`New user created in MongoDB: ${user.email || user.firebaseUid}`);
      } else {
        let updated = false;
        if (!user.name && userName) {
          user.name = userName;
          updated = true;
        }
        if (!user.photoURL && userPhoto) {
          user.photoURL = userPhoto;
          updated = true;
        }
        if (updated) {
          await user.save();
        }
      }

      return res.status(200).json({
        success: true,
        user: sanitizeUser(user)
      });
    }

    if (isLocalStoreAllowed()) {
      let user = localUsers.findByFirebaseUid(uid);
      if (!user && userEmail) {
        const byEmail = localUsers.findByEmail(userEmail);
        if (byEmail) {
          user = localUsers.updateById(byEmail._id, {
            firebaseUid: uid,
            authProvider: byEmail.passwordHash ? 'both' : 'google',
            name: byEmail.name || userName,
            photoURL: byEmail.photoURL || userPhoto
          });
        }
      }
      if (!user) {
        user = localUsers.create({
          firebaseUid: uid,
          name: userName,
          email: userEmail,
          photoURL: userPhoto,
          authProvider: 'google',
          role: 'user'
        });
      }
      return res.status(200).json({
        success: true,
        user: sanitizeUser(user)
      });
    }

    return res.status(503).json({
      success: false,
      message: 'Database is unavailable. Please configure MONGODB_URI.'
    });
  } catch (error) {
    console.error('Error syncing user with database:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to sync user with database'
    });
  }
});

export default router;

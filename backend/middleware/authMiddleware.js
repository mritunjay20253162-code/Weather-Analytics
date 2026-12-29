import admin from '../config/firebaseAdmin.js';
import User from '../models/User.js';
import { isMongoConnected } from '../config/db.js';
import { isLocalStoreAllowed, localUsers } from '../services/localStore.js';
import { verifyToken } from '../utils/authCrypto.js';

/**
 * verifyFirebaseToken / verifyAuthToken Middleware
 * Accepts either:
 *   1. An application-signed HMAC JWT (from /api/auth/login or /api/auth/register)
 *   2. A Firebase ID token (from Google OAuth sign-in)
 */
export const verifyFirebaseToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Unauthorized: Missing or malformed Authorization header'
    });
  }

  const token = authHeader.split('Bearer ')[1]?.trim();

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Unauthorized: No token provided'
    });
  }

  // 1. Check local HMAC-signed JWT first
  const localPayload = verifyToken(token);
  if (localPayload && localPayload.sub) {
    req.user = {
      uid: String(localPayload.sub),
      userId: String(localPayload.sub),
      email: localPayload.email || '',
      phone: localPayload.phone || '',
      name: localPayload.name || '',
      role: localPayload.role || 'user',
      authType: 'local'
    };
    return next();
  }

  // 2. Fall back to Firebase ID token verification
  try {
    const decodedToken = await admin.auth().verifyIdToken(token);
    req.user = {
      ...decodedToken,
      authType: 'firebase'
    };
    return next();
  } catch (error) {
    console.error('Token verification error:', error.message);
    return res.status(401).json({
      success: false,
      message: 'Unauthorized: Invalid or expired token'
    });
  }
};

export const verifyAuthToken = verifyFirebaseToken;

/**
 * requireAdmin Middleware
 * Verifies that the authenticated user possesses the 'admin' role in the database.
 * Rejects unauthenticated requests with 401 and non-admin requests with 403.
 * Never trusts a client-supplied role.
 */
export const requireAdmin = async (req, res, next) => {
  const uid = req.user?.uid;

  if (!uid) {
    return res.status(401).json({
      success: false,
      message: 'Unauthorized: Authentication required'
    });
  }

  try {
    let user = null;
    if (isMongoConnected()) {
      user = req.user?.authType === 'local'
        ? await User.findById(req.user.userId).catch(() => null)
        : await User.findOne({ firebaseUid: uid });
    } else if (isLocalStoreAllowed()) {
      user = req.user?.authType === 'local'
        ? localUsers.findById(req.user.userId)
        : localUsers.findByFirebaseUid(uid);
    }

    if (!user) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: User not registered in system'
      });
    }

    if (user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Admin access required'
      });
    }

    req.mongoUser = user;
    next();
  } catch (error) {
    console.error('Admin authorization verification error:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error verifying authorization'
    });
  }
};

import express from 'express';
import User from '../models/User.js';
import { isMongoConnected } from '../config/db.js';
import { isLocalStoreAllowed, localUsers } from '../services/localStore.js';
import { verifyFirebaseToken } from '../middleware/authMiddleware.js';
import {
  parseIdentifier,
  hashPassword,
  verifyPassword,
  generateResetCode,
  hashResetCode,
  verifyResetCode,
  signToken,
  sanitizeUser
} from '../utils/authCrypto.js';

const router = express.Router();

const RESET_TTL_MS = 15 * 60 * 1000; // 15 minutes

function shouldUseMongo() {
  return isMongoConnected();
}

function canUseStorage(res) {
  if (shouldUseMongo() || isLocalStoreAllowed()) return true;
  res.status(503).json({
    success: false,
    message: 'Database is currently unavailable. Please configure MONGODB_URI.'
  });
  return false;
}

async function findUserByIdentifier(parsed) {
  if (shouldUseMongo()) {
    const query = parsed.type === 'email' ? { email: parsed.value } : { phone: parsed.value };
    return User.findOne(query);
  }
  return parsed.type === 'email'
    ? localUsers.findByEmail(parsed.value)
    : localUsers.findByPhone(parsed.value);
}

async function findUserById(id) {
  if (shouldUseMongo()) {
    return User.findById(id).catch(() => null);
  }
  return localUsers.findById(id);
}

function issueAuthResponse(user) {
  const safeUser = sanitizeUser(user);
  const token = signToken({
    sub: safeUser.id,
    email: safeUser.email,
    phone: safeUser.phone,
    name: safeUser.name,
    role: safeUser.role,
    authType: 'local'
  });
  return { token, user: safeUser };
}

/**
 * POST /api/auth/register
 * Registers a new user with Full Name, Email or Phone Number, and Password.
 */
router.post('/register', async (req, res) => {
  if (!canUseStorage(res)) return;

  try {
    const { name, identifier, email, phone, password } = req.body || {};
    const trimmedName = String(name || '').trim();
    const rawIdentifier = identifier || email || phone || '';
    const parsed = parseIdentifier(rawIdentifier);

    if (!trimmedName || trimmedName.length < 2) {
      return res.status(400).json({
        success: false,
        message: 'Please enter your full name (at least 2 characters).'
      });
    }

    if (!parsed.type) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid email address or phone number.'
      });
    }

    if (!password || typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long.'
      });
    }

    const existing = await findUserByIdentifier(parsed);
    if (existing) {
      const label = parsed.type === 'email' ? 'email address' : 'phone number';
      return res.status(409).json({
        success: false,
        message: `An account with this ${label} already exists. Please sign in instead.`
      });
    }

    const { hash, salt } = hashPassword(password);
    const payload = {
      name: trimmedName,
      email: parsed.type === 'email' ? parsed.value : '',
      phone: parsed.type === 'phone' ? parsed.value : '',
      passwordHash: hash,
      passwordSalt: salt,
      authProvider: 'local',
      role: 'user'
    };

    const user = shouldUseMongo() ? await User.create(payload) : localUsers.create(payload);
    const { token, user: safeUser } = issueAuthResponse(user);

    return res.status(201).json({
      success: true,
      message: 'Account created successfully.',
      token,
      user: safeUser
    });
  } catch (error) {
    console.error('Register error:', error);
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email or phone number already exists.'
      });
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to create account. Please try again.'
    });
  }
});

/**
 * POST /api/auth/login
 * Authenticates a user using Name (optional/profile hint), Email or Phone Number, and Password.
 */
router.post('/login', async (req, res) => {
  if (!canUseStorage(res)) return;

  try {
    const { name, identifier, email, phone, password } = req.body || {};
    const trimmedName = String(name || '').trim();
    const rawIdentifier = identifier || email || phone || '';
    const parsed = parseIdentifier(rawIdentifier);

    if (!parsed.type) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid email address or phone number.'
      });
    }

    if (!password || typeof password !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'Please enter your password.'
      });
    }

    const user = await findUserByIdentifier(parsed);
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials. No account found for that email or phone number.'
      });
    }

    if (!user.passwordHash || !user.passwordSalt) {
      return res.status(400).json({
        success: false,
        message: 'This account uses Google Sign-In. Please continue with Google or reset your password to set one.'
      });
    }

    const valid = verifyPassword(password, user.passwordSalt, user.passwordHash);
    if (!valid) {
      return res.status(401).json({
        success: false,
        message: 'Incorrect password. Please try again or use Forgot Password.'
      });
    }

    // If the user's stored profile name is blank and they supplied one at login, persist it
    if (!user.name && trimmedName) {
      if (shouldUseMongo()) {
        user.name = trimmedName;
        await user.save();
      } else {
        localUsers.updateById(user._id, { name: trimmedName });
        user.name = trimmedName;
      }
    }

    const { token, user: safeUser } = issueAuthResponse(user);
    return res.status(200).json({
      success: true,
      message: 'Signed in successfully.',
      token,
      user: safeUser
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to sign in. Please try again.'
    });
  }
});

/**
 * POST /api/auth/forgot-password
 * Generates a 6-digit password reset verification code valid for 15 minutes.
 * In development mode (no email/SMS gateway configured), returns devResetCode so
 * the full reset flow can be completed and verified immediately.
 */
router.post('/forgot-password', async (req, res) => {
  if (!canUseStorage(res)) return;

  try {
    const { identifier, email, phone } = req.body || {};
    const parsed = parseIdentifier(identifier || email || phone || '');

    if (!parsed.type) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid registered email address or phone number.'
      });
    }

    const isProd = process.env.NODE_ENV === 'production';
    const user = await findUserByIdentifier(parsed);

    if (!user) {
      if (isProd) {
        return res.status(200).json({
          success: true,
          message: 'If an account exists for that email or phone number, a reset code has been sent.'
        });
      }
      return res.status(404).json({
        success: false,
        message: `No account found with that ${parsed.type === 'email' ? 'email address' : 'phone number'}. Please sign up first.`
      });
    }

    const code = generateResetCode();
    const codeHash = hashResetCode(code);
    const expiresAt = new Date(Date.now() + RESET_TTL_MS);

    if (shouldUseMongo()) {
      user.resetCodeHash = codeHash;
      user.resetCodeExpires = expiresAt;
      await user.save();
    } else {
      localUsers.updateById(user._id, {
        resetCodeHash: codeHash,
        resetCodeExpires: expiresAt.toISOString()
      });
    }

    const channel = parsed.type === 'email' ? 'email' : 'SMS';
    const responseBody = {
      success: true,
      message: isProd
        ? `A 6-digit verification code has been sent via ${channel}.`
        : `Verification code generated (no ${channel.toUpperCase()} provider configured — use the code shown below).`,
      identifierType: parsed.type,
      expiresInMinutes: 15
    };

    if (!isProd) {
      responseBody.devResetCode = code;
      console.log(`[Auth Dev Reset] Code for ${parsed.value}: ${code}`);
    }

    return res.status(200).json(responseBody);
  } catch (error) {
    console.error('Forgot password error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to generate password reset code. Please try again.'
    });
  }
});

/**
 * POST /api/auth/reset-password
 * Validates the 6-digit reset code and updates the user's password hash.
 */
router.post('/reset-password', async (req, res) => {
  if (!canUseStorage(res)) return;

  try {
    const { identifier, email, phone, code, newPassword } = req.body || {};
    const parsed = parseIdentifier(identifier || email || phone || '');

    if (!parsed.type) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid email address or phone number.'
      });
    }

    const cleanCode = String(code || '').trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      return res.status(400).json({
        success: false,
        message: 'Please enter the 6-digit verification code.'
      });
    }

    if (!newPassword || typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'New password must be at least 6 characters long.'
      });
    }

    const user = await findUserByIdentifier(parsed);
    if (!user || !user.resetCodeHash || !user.resetCodeExpires) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired reset request. Please request a new code.'
      });
    }

    const expiresMs = new Date(user.resetCodeExpires).getTime();
    if (Number.isNaN(expiresMs) || Date.now() > expiresMs) {
      return res.status(400).json({
        success: false,
        message: 'This verification code has expired. Please request a new one.'
      });
    }

    if (!verifyResetCode(cleanCode, user.resetCodeHash)) {
      return res.status(400).json({
        success: false,
        message: 'Incorrect verification code. Please double-check and try again.'
      });
    }

    const { hash, salt } = hashPassword(newPassword);
    const updatedProvider = user.authProvider === 'google' ? 'both' : user.authProvider || 'local';

    if (shouldUseMongo()) {
      user.passwordHash = hash;
      user.passwordSalt = salt;
      user.authProvider = updatedProvider;
      user.resetCodeHash = null;
      user.resetCodeExpires = null;
      await user.save();
    } else {
      localUsers.updateById(user._id, {
        passwordHash: hash,
        passwordSalt: salt,
        authProvider: updatedProvider,
        resetCodeHash: null,
        resetCodeExpires: null
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Password reset successfully. You can now sign in with your new password.'
    });
  } catch (error) {
    console.error('Reset password error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to reset password. Please try again.'
    });
  }
});

/**
 * PATCH /api/auth/profile
 * Authenticated endpoint to update safe profile fields (currently photoURL: add/change or remove).
 */
router.patch('/profile', verifyFirebaseToken, async (req, res) => {
  if (!canUseStorage(res)) return;

  try {
    const { photoURL } = req.body || {};

    if (photoURL !== '' && photoURL !== null && photoURL !== undefined) {
      if (typeof photoURL !== 'string') {
        return res.status(400).json({
          success: false,
          message: 'Invalid photo format.'
        });
      }

      const trimmed = photoURL.trim();
      const isDataImage = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed);
      const isHttpsUrl = /^https:\/\/.+/i.test(trimmed);

      if (trimmed !== '' && !isDataImage && !isHttpsUrl) {
        return res.status(400).json({
          success: false,
          message: 'Profile photo must be a valid PNG, JPG, WebP, or GIF image.'
        });
      }

      // Limit base64 payload to ~2.5 MB
      if (trimmed.length > 2_500_000) {
        return res.status(400).json({
          success: false,
          message: 'Profile photo is too large. Please choose a smaller image.'
        });
      }
    }

    const nextPhoto = typeof photoURL === 'string' ? photoURL.trim() : '';

    let user = null;
    if (shouldUseMongo()) {
      user = req.user?.authType === 'local'
        ? await User.findById(req.user.userId).catch(() => null)
        : await User.findOne({ firebaseUid: req.user.uid });

      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'Authenticated user profile not found.'
        });
      }

      user.photoURL = nextPhoto;
      await user.save();
    } else {
      const existing = req.user?.authType === 'local'
        ? localUsers.findById(req.user.userId)
        : localUsers.findByFirebaseUid(req.user.uid);

      if (!existing) {
        return res.status(404).json({
          success: false,
          message: 'Authenticated user profile not found.'
        });
      }

      user = localUsers.updateById(existing._id, { photoURL: nextPhoto });
    }

    return res.status(200).json({
      success: true,
      message: nextPhoto ? 'Profile photo updated.' : 'Profile photo removed.',
      user: sanitizeUser(user)
    });
  } catch (error) {
    console.error('Error updating profile:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update profile photo.'
    });
  }
});

/**
 * GET /api/auth/me
 * Returns the currently authenticated user profile.
 */
router.get('/me', verifyFirebaseToken, async (req, res) => {
  if (!canUseStorage(res)) return;

  try {
    let user = null;
    if (req.user?.authType === 'local' && req.user?.userId) {
      user = await findUserById(req.user.userId);
    } else if (req.user?.uid) {
      user = shouldUseMongo()
        ? await User.findOne({ firebaseUid: req.user.uid })
        : localUsers.findByFirebaseUid(req.user.uid);
    }

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Authenticated user profile not found.'
      });
    }

    return res.status(200).json({
      success: true,
      user: sanitizeUser(user)
    });
  } catch (error) {
    console.error('Error fetching current user:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve user profile.'
    });
  }
});

export default router;

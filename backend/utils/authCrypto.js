import crypto from 'crypto';

const DEFAULT_DEV_SECRET = crypto.randomBytes(32).toString('hex');
let warnedAboutSecret = false;

function getJwtSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16) {
    return process.env.JWT_SECRET.trim();
  }
  if (!warnedAboutSecret) {
    warnedAboutSecret = true;
    console.warn(
      '[Auth] JWT_SECRET not set (or too short). Using an ephemeral runtime secret. ' +
      'Set JWT_SECRET in backend/.env so sessions survive server restarts.'
    );
  }
  return DEFAULT_DEV_SECRET;
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function normalizePhone(phone) {
  const raw = String(phone || '').trim();
  const hasPlus = raw.startsWith('+');
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  return hasPlus ? `+${digits}` : digits;
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function isValidPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

/**
 * Parses a login/signup identifier into either an email or phone number.
 * Returns { type: 'email'|'phone'|null, value: string }.
 */
export function parseIdentifier(rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw) return { type: null, value: '' };

  if (raw.includes('@')) {
    const email = normalizeEmail(raw);
    if (isValidEmail(email)) {
      return { type: 'email', value: email };
    }
    return { type: null, value: raw };
  }

  // Allow digits, spaces, +, -, parentheses
  if (/^[+\d\s\-()]+$/.test(raw)) {
    const phone = normalizePhone(raw);
    if (isValidPhone(phone)) {
      return { type: 'phone', value: phone };
    }
  }

  return { type: null, value: raw };
}

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password, salt, expectedHash) {
  if (!password || !salt || !expectedHash) return false;
  try {
    const derived = crypto.scryptSync(String(password), salt, 64);
    const expected = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function generateResetCode() {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashResetCode(code) {
  return crypto.createHash('sha256').update(String(code).trim()).digest('hex');
}

export function verifyResetCode(code, expectedHash) {
  if (!code || !expectedHash) return false;
  try {
    const candidate = Buffer.from(hashResetCode(code), 'hex');
    const expected = Buffer.from(expectedHash, 'hex');
    if (candidate.length !== expected.length) return false;
    return crypto.timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(str) {
  let padded = str.replace(/-/g, '+').replace(/_/g, '/');
  while (padded.length % 4) padded += '=';
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function signToken(payload, expiresInSeconds = 7 * 24 * 60 * 60) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const body = base64UrlEncode(
    JSON.stringify({
      ...payload,
      iat: now,
      exp: now + expiresInSeconds
    })
  );
  const data = `${header}.${body}`;
  const sig = crypto
    .createHmac('sha256', getJwtSecret())
    .update(data)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return `${data}.${sig}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [header, body, sig] = parts;
  const data = `${header}.${body}`;
  const expectedSig = crypto
    .createHmac('sha256', getJwtSecret())
    .update(data)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(base64UrlDecode(body));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: String(user._id || user.id || ''),
    firebaseUid: user.firebaseUid || null,
    name: user.name || '',
    email: user.email || '',
    phone: user.phone || '',
    photoURL: user.photoURL || '',
    role: user.role || 'user',
    authProvider: user.authProvider || 'local',
    createdAt: user.createdAt,
    updatedAt: user.updatedAt
  };
}

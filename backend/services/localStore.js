import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.join(__dirname, '..', 'data');
const STORE_PATH = path.join(DATA_DIR, 'local-store.json');

/**
 * Lightweight local JSON persistence store.
 * Used ONLY in non-production environments when MONGODB_URI is not configured
 * or MongoDB Atlas is unreachable. Stores real user accounts, user-submitted reports,
 * and live Open-Meteo weather observations (no synthetic mock reports).
 */
export function isLocalStoreAllowed() {
  return process.env.NODE_ENV !== 'production';
}

function emptyStore() {
  return {
    users: [],
    reports: []
  };
}

function loadStore() {
  try {
    if (!existsSync(DATA_DIR)) {
      mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!existsSync(STORE_PATH)) {
      const initial = emptyStore();
      writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
      return initial;
    }
    const raw = readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      reports: Array.isArray(parsed.reports) ? parsed.reports : []
    };
  } catch (err) {
    console.warn('[LocalStore] Failed to load store, starting fresh:', err.message);
    return emptyStore();
  }
}

function saveStore(store) {
  try {
    if (!existsSync(DATA_DIR)) {
      mkdirSync(DATA_DIR, { recursive: true });
    }
    writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch (err) {
    console.error('[LocalStore] Failed to persist store:', err.message);
  }
}

function genId() {
  return crypto.randomBytes(12).toString('hex');
}

// --- Users ---
export const localUsers = {
  findByEmail(email) {
    if (!email) return null;
    const normalized = String(email).trim().toLowerCase();
    return loadStore().users.find((u) => (u.email || '').toLowerCase() === normalized) || null;
  },

  findByPhone(phone) {
    if (!phone) return null;
    const normalized = String(phone).trim();
    return loadStore().users.find((u) => u.phone && u.phone === normalized) || null;
  },

  findById(id) {
    if (!id) return null;
    return loadStore().users.find((u) => String(u._id) === String(id)) || null;
  },

  findByFirebaseUid(uid) {
    if (!uid) return null;
    return loadStore().users.find((u) => u.firebaseUid === uid) || null;
  },

  create(data) {
    const store = loadStore();
    const now = new Date().toISOString();
    const doc = {
      _id: genId(),
      firebaseUid: data.firebaseUid || undefined,
      name: data.name || '',
      email: data.email || '',
      phone: data.phone || '',
      passwordHash: data.passwordHash || '',
      passwordSalt: data.passwordSalt || '',
      authProvider: data.authProvider || 'local',
      resetCodeHash: data.resetCodeHash || null,
      resetCodeExpires: data.resetCodeExpires || null,
      photoURL: data.photoURL || '',
      role: data.role || 'user',
      createdAt: now,
      updatedAt: now
    };
    store.users.push(doc);
    saveStore(store);
    return doc;
  },

  updateById(id, patch) {
    const store = loadStore();
    const idx = store.users.findIndex((u) => String(u._id) === String(id));
    if (idx === -1) return null;
    store.users[idx] = {
      ...store.users[idx],
      ...patch,
      updatedAt: new Date().toISOString()
    };
    saveStore(store);
    return store.users[idx];
  }
};

// --- Weather Reports ---
export const localReports = {
  findAllSorted() {
    return loadStore().reports
      .slice()
      .sort((a, b) => new Date(b.reportedAt || b.createdAt) - new Date(a.reportedAt || a.createdAt));
  },

  findById(id) {
    return loadStore().reports.find((r) => String(r._id) === String(id)) || null;
  },

  create(data) {
    const store = loadStore();
    const now = new Date().toISOString();
    const doc = {
      _id: genId(),
      userId: data.userId ?? null,
      userName: data.userName || '',
      userEmail: data.userEmail || '',
      sourceType: data.sourceType || 'citizen',
      sourceName: data.sourceName || 'Citizen Report',
      sourceId: data.sourceId ?? null,
      eventType: data.eventType || 'other',
      description: data.description || '',
      content: data.content || { text: data.description || '', mediaUrl: '' },
      city: data.city || '',
      state: data.state || '',
      latitude: data.latitude ?? null,
      longitude: data.longitude ?? null,
      reportedAt: data.reportedAt ? new Date(data.reportedAt).toISOString() : now,
      verificationStatus: data.verificationStatus || 'pending',
      aiClassification: data.aiClassification ?? null,
      aiConfidence: data.aiConfidence ?? null,
      isDuplicate: Boolean(data.isDuplicate),
      duplicateOf: data.duplicateOf ?? null,
      similarityScore: data.similarityScore ?? 0,
      createdAt: now,
      updatedAt: now
    };
    store.reports.push(doc);
    saveStore(store);
    return doc;
  },

  /**
   * Upserts live reports by `sourceId`, preserving real user-submitted citizen reports.
   * When `removeLegacySeed` is true, strips reports that have `sourceId === null` and `userId === null`
   * (previous synthetic dev seed entries).
   */
  upsertLiveReports(liveDocs, { removeLegacySeed = false } = {}) {
    const store = loadStore();
    const now = new Date().toISOString();

    let kept = store.reports;
    if (removeLegacySeed) {
      kept = kept.filter((r) => r.userId !== null || (typeof r.sourceId === 'string' && r.sourceId.startsWith('open-meteo:')));
    }

    const bySourceId = new Map(kept.filter((r) => r.sourceId).map((r) => [r.sourceId, r]));
    const others = kept.filter((r) => !r.sourceId);
    const saved = [];

    for (const data of liveDocs) {
      const existing = data.sourceId ? bySourceId.get(data.sourceId) : null;
      const reportedAtIso = data.reportedAt ? new Date(data.reportedAt).toISOString() : now;
      const doc = {
        _id: existing ? existing._id : genId(),
        userId: null,
        userName: data.userName || 'Open-Meteo Live Station',
        userEmail: '',
        sourceType: 'weather_api',
        sourceName: data.sourceName || 'Open-Meteo',
        sourceId: data.sourceId || null,
        eventType: data.eventType || 'weather_observation',
        description: data.description || '',
        content: { text: data.description || '', mediaUrl: '' },
        city: data.city || '',
        state: data.state || '',
        latitude: data.latitude ?? null,
        longitude: data.longitude ?? null,
        reportedAt: reportedAtIso,
        verificationStatus: 'verified',
        aiClassification: data.aiClassification || data.eventType || 'weather_observation',
        aiConfidence: data.aiConfidence ?? 0.96,
        isDuplicate: false,
        duplicateOf: null,
        similarityScore: 0,
        temp: data.temp || null,
        humidity: data.humidity || null,
        windSpeed: data.windSpeed || null,
        precipitation: data.precipitation || null,
        createdAt: reportedAtIso,
        updatedAt: now
      };
      if (doc.sourceId) {
        bySourceId.set(doc.sourceId, doc);
      } else {
        others.push(doc);
      }
      saved.push(doc);
    }

    store.reports = [...bySourceId.values(), ...others];
    saveStore(store);
    return saved;
  },

  updateById(id, patch) {
    const store = loadStore();
    const idx = store.reports.findIndex((r) => String(r._id) === String(id));
    if (idx === -1) return null;
    store.reports[idx] = {
      ...store.reports[idx],
      ...patch,
      updatedAt: new Date().toISOString()
    };
    saveStore(store);
    return store.reports[idx];
  }
};

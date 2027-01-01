import { GoogleGenAI } from '@google/genai'
import { API_BASE_URL, safeFetchJson } from '../config/api'

const BASE_SYSTEM_INSTRUCTION = `You are "Astra", an intelligent AI Weather & Disaster Assistant for the National Weather Big Data Analytics Platform (NWBDAP) in India.
Your mission is to provide accurate, helpful, and concise information regarding:
1. Real-time weather observations, forecasts, and climate trends across Indian states and cities.
2. Ground-truth weather reporting, crowdsourced observation verification, and data reliability scores.
3. INSAT-3D / INSAT-3DR satellite telemetry, Automatic Weather Station (AWS) feeds, and Doppler Weather Radar integration.
4. Severe weather disaster guidelines for flooding, heavy rainfall, heatwaves, cyclones, cold waves, and severe thunderstorms.
5. Direct guidance on using the platform: submitting observation reports, exploring the interactive India weather map (Leaflet + Esri), syncing live Open-Meteo data, and analyzing Recharts visualizations.

Guidelines:
- Keep answers clear, structured, readable, and concise. Use bullet points or short paragraphs when helpful.
- When live report data is provided below, reference those exact readings and mention the source (e.g., Open-Meteo or citizen report).
- Be polite, supportive, and safety-conscious for severe weather questions.
- Remind users to follow official IMD (India Meteorological Department) bulletins for emergency evacuations.`

export function getStoredGeminiApiKey() {
  const key = import.meta.env.VITE_GEMINI_API_KEY
  if (!key || typeof key !== 'string') return ''
  const trimmed = key.trim()
  if (!trimmed || trimmed === 'your_gemini_api_key_here') return ''
  return trimmed
}

export function isGeminiConfigured() {
  return Boolean(getStoredGeminiApiKey())
}

async function fetchLiveReportsContext() {
  try {
    const response = await fetch(`${API_BASE_URL}/api/weather-reports`)
    const res = await safeFetchJson(response)
    if (!res.ok || !Array.isArray(res.data?.reports)) return []
    return res.data.reports
  } catch {
    return []
  }
}

/**
 * Formats chat history so it strictly complies with Gemini multi-turn rules:
 * - Excludes error messages
 * - Starts with a `user` turn (never a leading `model` welcome message)
 * - Alternates user / model cleanly
 */
function buildGeminiContents(historyMessages, userMessage) {
  const filtered = (Array.isArray(historyMessages) ? historyMessages : []).filter(
    (msg) => msg && !msg.isError && typeof msg.text === 'string' && msg.text.trim() !== ''
  )

  // Drop leading AI/model messages (Gemini rejects history starting with 'model')
  const firstUserIdx = filtered.findIndex((msg) => msg.sender === 'user')
  const relevant = firstUserIdx >= 0 ? filtered.slice(firstUserIdx) : []

  const contents = []
  for (const msg of relevant) {
    const role = msg.sender === 'user' ? 'user' : 'model'
    const last = contents[contents.length - 1]
    if (last && last.role === role) {
      last.parts[0].text += `\n${msg.text}`
    } else {
      contents.push({ role, parts: [{ text: msg.text }] })
    }
  }

  const last = contents[contents.length - 1]
  if (last && last.role === 'user') {
    last.parts[0].text += `\n${userMessage}`
  } else {
    contents.push({ role: 'user', parts: [{ text: userMessage }] })
  }

  return contents
}

/**
 * Local live-data fallback responder used only when VITE_GEMINI_API_KEY is not configured.
 * Answers using actual MongoDB / Open-Meteo reports and concise safety/platform guidance.
 */
function buildLiveDataFallbackReply(userMessage, reports) {
  const q = userMessage.toLowerCase()

  // 1. Check if the user asked about a specific city/state present in live reports
  const matchedCity = reports.find((r) => {
    const city = String(r.city || '').toLowerCase()
    const state = String(r.state || '').toLowerCase()
    return (city && q.includes(city)) || (state && state.length > 3 && q.includes(state))
  })

  if (matchedCity) {
    const when = matchedCity.reportedAt
      ? new Date(matchedCity.reportedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
      : 'Recent'
    return (
      `Live weather for **${matchedCity.city}, ${matchedCity.state}** (${matchedCity.sourceName || matchedCity.sourceType}):\n` +
      `• **Condition:** ${matchedCity.description}\n` +
      `• **Event Type:** ${String(matchedCity.eventType || 'observation').replace(/_/g, ' ')}\n` +
      `• **Status:** ${matchedCity.verificationStatus || 'pending'}\n` +
      `• **Observed:** ${when}`
    )
  }

  // 2. Rainfall / flood risk / current alerts summary
  if (q.includes('rain') || q.includes('flood') || q.includes('alert') || q.includes('risk') || q.includes('current')) {
    const risky = reports.filter((r) =>
      ['rainfall', 'heavy_rain', 'flooding', 'thunderstorm', 'heatwave', 'cold_wave', 'fog', 'dust_storm', 'snowfall'].includes(
        String(r.eventType || '').toLowerCase()
      )
    )
    if (reports.length === 0) {
      return 'No live reports are currently loaded. Click **Sync Live Weather** on the dashboard to fetch fresh Open-Meteo observations across India.'
    }
    if (risky.length === 0) {
      const sample = reports.slice(0, 4).map((r) => `• **${r.city}**: ${r.description}`).join('\n')
      return (
        `Across **${reports.length} live observations**, no severe rainfall or flooding is flagged right now. Sample live conditions:\n${sample}\n\n` +
        `Always follow official IMD bulletins for alerts.`
      )
    }
    const lines = risky.slice(0, 6).map((r) => `• **${r.city}** (${String(r.eventType).replace(/_/g, ' ')}): ${r.description}`).join('\n')
    return (
      `Found **${risky.length}** notable weather observations out of **${reports.length}** live reports:\n${lines}\n\n` +
      `Always verify emergency updates with official IMD bulletins.`
    )
  }

  // 3. Severe weather safety
  if (q.includes('safe') || q.includes('precaution') || q.includes('thunder') || q.includes('storm') || q.includes('cyclone') || q.includes('heat')) {
    return (
      `**Severe Weather Safety Guidelines:**\n` +
      `• Stay indoors away from windows and avoid tall trees, open fields, and metal poles during lightning.\n` +
      `• Do not walk or drive through waterlogged or flooded roads.\n` +
      `• Unplug sensitive electronics during heavy thunderstorms.\n` +
      `• Keep a charged phone, drinking water, flashlight, and emergency contacts ready.\n` +
      `• Follow official **IMD** and local disaster management advisories.`
    )
  }

  // 4. INSAT telemetry / radar explanation
  if (q.includes('insat') || q.includes('satellite') || q.includes('radar') || q.includes('telemetry')) {
    return (
      `**How INSAT-3D / AWS Telemetry Integrates with Ground Reports:**\n` +
      `• **INSAT-3D / 3DR** satellites provide wide-area cloud imagery, rainfall estimates, and storm tracking.\n` +
      `• **Weather APIs (Open-Meteo)** supply live temperature, humidity, wind, and precipitation readings across 16 Indian cities.\n` +
      `• **Crowdsourced citizen reports** provide localized ground truth (like waterlogging or dense fog) that satellites can miss.\n` +
      `• Incoming reports go through automated event classification, duplicate checks, and admin verification.`
    )
  }

  // 5. How to submit reports
  if (q.includes('submit') || q.includes('report') || q.includes('how') || q.includes('upload')) {
    return (
      `**How to Submit a Weather Report:**\n` +
      `1. Sign in (or create an account) — Guest mode is read-only.\n` +
      `2. Open the **Dashboard** and go to **Submit Weather Report**.\n` +
      `3. Click **Launch Field Reporting Form**.\n` +
      `4. Select the **Event Type**, enter a clear description, city/state, and click **Use my current location** for GPS coordinates.\n` +
      `5. Submit! Your report is automatically classified, checked for duplicates, and added to the feed, map, and charts.`
    )
  }

  // 6. General live overview
  const cities = reports.slice(0, 5).map((r) => `• **${r.city}**: ${r.description}`).join('\n')
  return (
    reports.length > 0
      ? `Here's a quick live snapshot (**${reports.length}** active reports):\n${cities}\n\nTry asking about a specific Indian city (e.g., *"Delhi weather"*), **rainfall & flood risks**, **severe weather safety**, **INSAT telemetry**, or **how to submit a report**.`
      : 'Ask me about any Indian city weather, rainfall & flood risks, severe weather safety, INSAT telemetry, or how to submit a weather report!'
  )
}

export async function sendMessageToGemini(historyMessages, userMessage) {
  const apiKey = getStoredGeminiApiKey()
  const reports = await fetchLiveReportsContext()

  // Graceful live-data assistant when no Gemini API key is configured
  if (!apiKey) {
    return {
      text: buildLiveDataFallbackReply(userMessage, reports),
      mode: 'fallback'
    }
  }

  const ai = new GoogleGenAI({ apiKey })
  const contents = buildGeminiContents(historyMessages, userMessage)

  const liveSnapshot = reports.slice(0, 16).map(
    (r) => `- ${r.city}, ${r.state} (${r.sourceName || r.sourceType}, ${r.eventType}): ${r.description}`
  ).join('\n')

  const systemInstruction = liveSnapshot
    ? `${BASE_SYSTEM_INSTRUCTION}\n\nCurrent live weather reports in database (${reports.length} total):\n${liveSnapshot}`
    : BASE_SYSTEM_INSTRUCTION

  // Fallback chain across stable and latest Gemini Flash models
  const modelsToTry = ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-3.6-flash']
  let lastError = null

  for (const modelName of modelsToTry) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents,
        config: {
          systemInstruction,
          temperature: 0.7
        }
      })

      if (response && response.text) {
        return { text: response.text, mode: 'gemini' }
      }
    } catch (err) {
      const msg = String(err?.message || err)
      console.warn(`Gemini model ${modelName} failed:`, msg)
      lastError = err
      // Don't keep retrying other models on an invalid API key
      if (msg.includes('API_KEY_INVALID') || msg.includes('API key not valid')) {
        break
      }
    }
  }

  throw lastError || new Error('Failed to generate response from Gemini AI.')
}

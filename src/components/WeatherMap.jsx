import React, { useEffect, useRef, useState, useMemo } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { Filter, Layers, MapPin, RefreshCw, AlertCircle } from 'lucide-react'
import { API_BASE_URL, safeFetchJson } from '../config/api'
import { useTheme } from '../context/ThemeContext'

// Free, no-API-key-required raster basemaps from Esri / ArcGIS (verified zero watermarks)
const TILE_LAYERS = {
  dark: {
    base: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    ref: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noreferrer">Esri</a> &mdash; Esri, DeLorme, NAVTEQ'
  },
  light: {
    base: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    ref: null,
    attribution: 'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noreferrer">Esri</a> &mdash; Source: Esri, TomTom, Garmin, FAO, NOAA, USGS'
  }
}

// Meteorological color accents by event type
const EVENT_COLORS = {
  rainfall: '#38bdf8',
  heavy_rain: '#0284c7',
  thunderstorm: '#c084fc',
  flooding: '#3b82f6',
  heatwave: '#f87171',
  fog: '#94a3b8',
  dust_storm: '#fbbf24',
  strong_wind: '#2dd4bf',
  snowfall: '#67e8f9',
  cold_wave: '#818cf8',
  weather_observation: '#34d399',
  other: '#94a3b8'
}

const formatEventType = (type) => {
  if (!type) return 'Other'
  const map = {
    rainfall: 'Rainfall',
    heavy_rain: 'Heavy Rain',
    thunderstorm: 'Thunderstorm',
    flooding: 'Flooding',
    heatwave: 'Heatwave',
    fog: 'Fog',
    dust_storm: 'Dust Storm',
    strong_wind: 'Strong Wind',
    snowfall: 'Snowfall',
    cold_wave: 'Cold Wave',
    weather_observation: 'Weather Observation',
    other: 'Other'
  }
  return map[String(type).toLowerCase()] || type
}

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

function extractTemp(report) {
  if (report.temp) return String(report.temp)
  const match = String(report.description || '').match(/Temperature:\s*([^,]+)/i)
  return match ? match[1].trim() : ''
}

/**
 * WeatherMap Component
 * Interactive India Weather Map powered by Leaflet + free CARTO raster tiles
 * (zero API keys, zero WebGL requirements, works reliably in all browsers).
 */
export default function WeatherMap({ height = '520px', refreshKey = 0 }) {
  const { theme } = useTheme()
  const mapContainerRef = useRef(null)
  const mapRef = useRef(null)
  const tileLayerGroupRef = useRef(null)
  const markersLayerRef = useRef(null)

  const [mapReports, setMapReports] = useState([])
  const [loading, setLoading] = useState(true)
  const [apiError, setApiError] = useState('')

  // Filter state
  const [selectedEvent, setSelectedEvent] = useState('all')
  const [selectedSource, setSelectedSource] = useState('all')
  const [selectedStatus, setSelectedStatus] = useState('all')

  const fetchMapReports = async () => {
    try {
      setLoading(true)
      setApiError('')
      const response = await fetch(`${API_BASE_URL}/api/analytics/map`)
      const res = await safeFetchJson(response)

      if (!res.ok) {
        throw new Error(res.error || `Failed to fetch map telemetry (${res.status})`)
      }

      if (res.data?.success && Array.isArray(res.data.reports)) {
        setMapReports(res.data.reports)
      } else {
        setMapReports([])
      }
    } catch (err) {
      console.error('Error fetching map points:', err)
      setApiError('Unable to load weather reports.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchMapReports()
  }, [refreshKey])

  const filteredReports = useMemo(() => {
    return mapReports.filter((report) => {
      if (selectedEvent !== 'all') {
        const currentEv = (report.eventType || report.aiClassification || 'other').toLowerCase()
        if (currentEv !== selectedEvent.toLowerCase()) return false
      }
      if (selectedSource !== 'all') {
        if ((report.sourceType || 'citizen') !== selectedSource) return false
      }
      if (selectedStatus !== 'all') {
        if ((report.verificationStatus || 'pending') !== selectedStatus) return false
      }
      return true
    })
  }, [mapReports, selectedEvent, selectedSource, selectedStatus])

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return

    const map = L.map(mapContainerRef.current, {
      center: [22.5937, 78.9629], // Centered on India [lat, lng]
      zoom: 5,
      minZoom: 3,
      maxZoom: 18,
      scrollWheelZoom: false,
      zoomControl: true
    })

    const initialStyle = TILE_LAYERS[theme === 'light' ? 'light' : 'dark']
    const baseGroup = L.layerGroup().addTo(map)
    L.tileLayer(initialStyle.base, {
      attribution: initialStyle.attribution,
      maxZoom: 18,
      zIndex: 1
    }).addTo(baseGroup)
    if (initialStyle.ref) {
      L.tileLayer(initialStyle.ref, {
        maxZoom: 18,
        zIndex: 2
      }).addTo(baseGroup)
    }
    tileLayerGroupRef.current = baseGroup

    markersLayerRef.current = L.layerGroup().addTo(map)

    // Enable scroll-zoom only after user clicks inside the map
    const enableScroll = () => map.scrollWheelZoom.enable()
    const disableScroll = (e) => {
      if (mapContainerRef.current && !mapContainerRef.current.contains(e.target)) {
        map.scrollWheelZoom.disable()
      }
    }
    map.on('click', enableScroll)
    document.addEventListener('click', disableScroll)

    // Ensure proper layout calculation after mount & container resizes
    const resizeTimer = setTimeout(() => map.invalidateSize(), 150)
    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize()
    })
    resizeObserver.observe(mapContainerRef.current)

    mapRef.current = map

    return () => {
      clearTimeout(resizeTimer)
      document.removeEventListener('click', disableScroll)
      resizeObserver.disconnect()
      map.remove()
      mapRef.current = null
      tileLayerGroupRef.current = null
      markersLayerRef.current = null
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Swap basemap tiles cleanly when light/dark theme toggles (keeps camera position!)
  useEffect(() => {
    const map = mapRef.current
    const group = tileLayerGroupRef.current
    if (!map || !group) return
    const next = TILE_LAYERS[theme === 'light' ? 'light' : 'dark']
    group.clearLayers()
    L.tileLayer(next.base, {
      attribution: next.attribution,
      maxZoom: 18,
      zIndex: 1
    }).addTo(group)
    if (next.ref) {
      L.tileLayer(next.ref, {
        maxZoom: 18,
        zIndex: 2
      }).addTo(group)
    }
  }, [theme])

  // Render interactive weather markers & popups whenever filteredReports updates
  useEffect(() => {
    const map = mapRef.current
    const layer = markersLayerRef.current
    if (!map || !layer) return

    layer.clearLayers()

    const isDark = theme !== 'light'
    const ringColor = isDark ? '#0f172a' : '#ffffff'

    const validReports = filteredReports.filter(
      (r) =>
        r &&
        r.latitude !== null &&
        r.latitude !== undefined &&
        r.longitude !== null &&
        r.longitude !== undefined &&
        !isNaN(Number(r.latitude)) &&
        !isNaN(Number(r.longitude))
    )

    validReports.forEach((report) => {
      const lat = Number(report.latitude)
      const lng = Number(report.longitude)
      const evType = (report.eventType || 'other').toLowerCase()
      const color = EVENT_COLORS[evType] || '#38bdf8'
      const tempText = extractTemp(report)

      // Custom glowing weather pin (with live city/temp label on hover)
      const icon = L.divIcon({
        className: 'nwbdap-marker-wrapper',
        html: `
          <div style="
            display: inline-flex;
            align-items: center;
            gap: 4px;
            transform: translate(-50%, -50%);
            cursor: pointer;
          ">
            <span style="
              width: 14px;
              height: 14px;
              border-radius: 9999px;
              background: ${color};
              border: 2.5px solid ${ringColor};
              box-shadow: 0 0 0 3px ${color}40, 0 4px 10px rgba(0,0,0,0.45);
              display: block;
              flex-shrink: 0;
            "></span>
            ${
              tempText
                ? `<span style="
                    background: ${isDark ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.92)'};
                    color: ${isDark ? '#f8fafc' : '#0f172a'};
                    border: 1px solid ${color}88;
                    border-radius: 6px;
                    padding: 1px 5px;
                    font-size: 10px;
                    font-weight: 700;
                    line-height: 1.3;
                    white-space: nowrap;
                    box-shadow: 0 2px 6px rgba(0,0,0,0.3);
                  ">${escapeHtml(tempText)}</span>`
                : ''
            }
          </div>
        `,
        iconSize: [0, 0],
        iconAnchor: [0, 0]
      })

      const reportedDate = report.reportedAt || report.createdAt
        ? new Date(report.reportedAt || report.createdAt).toLocaleString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
          })
        : 'N/A'

      const confidenceText =
        report.aiConfidence !== null &&
        report.aiConfidence !== undefined &&
        !isNaN(Number(report.aiConfidence))
          ? `${Math.round(Number(report.aiConfidence) * 100)}%`
          : 'N/A'

      const statusBadge =
        report.verificationStatus === 'verified'
          ? '<span style="background: rgba(16, 185, 129, 0.2); color: rgb(var(--emerald-400)); padding: 2px 7px; border-radius: 9999px; font-weight: 600; border: 1px solid rgba(16, 185, 129, 0.3);">Verified</span>'
          : report.verificationStatus === 'rejected'
          ? '<span style="background: rgba(244, 63, 94, 0.2); color: rgb(var(--rose-400)); padding: 2px 7px; border-radius: 9999px; font-weight: 600; border: 1px solid rgba(244, 63, 94, 0.3);">Rejected</span>'
          : '<span style="background: rgba(245, 158, 11, 0.2); color: rgb(var(--amber-400)); padding: 2px 7px; border-radius: 9999px; font-weight: 600; border: 1px solid rgba(245, 158, 11, 0.3);">Pending</span>'

      const sourceLabel = report.sourceName || (report.sourceType || 'citizen').replace(/_/g, ' ')

      const popupHTML = `
        <div style="font-family: inherit; min-width: 220px; max-width: 280px; color: rgb(var(--slate-100)); font-size: 12px; line-height: 1.5;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; border-bottom: 1px solid rgb(var(--slate-700)); padding-bottom: 5px;">
            <span style="font-weight: 700; font-size: 13px; color: ${color};">
              ${escapeHtml(formatEventType(report.eventType))}
            </span>
            <span style="font-size: 10px;">${statusBadge}</span>
          </div>
          <div style="margin-bottom: 3px;"><strong>City:</strong> ${escapeHtml(report.city || 'N/A')}</div>
          <div style="margin-bottom: 3px;"><strong>State:</strong> ${escapeHtml(report.state || 'N/A')}</div>
          <div style="margin-bottom: 3px;"><strong>Source:</strong> ${escapeHtml(sourceLabel)}</div>
          <div style="margin-bottom: 3px;"><strong>AI Classification:</strong> ${escapeHtml(formatEventType(report.aiClassification || report.eventType))}</div>
          <div style="margin-bottom: 3px;"><strong>AI Confidence:</strong> ${escapeHtml(confidenceText)}</div>
          <div style="margin-bottom: 4px; color: rgb(var(--slate-400)); font-size: 11px;"><strong>Reported At:</strong> ${escapeHtml(reportedDate)}</div>
          ${
            report.description
              ? `<div style="background: rgb(var(--slate-950) / 0.7); padding: 6px 8px; border-radius: 6px; border: 1px solid rgb(var(--slate-800)); color: rgb(var(--slate-300)); font-style: italic; font-size: 11px; margin-top: 4px;">"${escapeHtml(report.description)}"</div>`
              : ''
          }
        </div>
      `

      const marker = L.marker([lat, lng], { icon })
      marker.bindTooltip(
        `${escapeHtml(report.city || 'Report')}${tempText ? ` • ${escapeHtml(tempText)}` : ''} (${escapeHtml(formatEventType(report.eventType))})`,
        { direction: 'top', offset: [0, -10], className: 'nwbdap-leaflet-tooltip' }
      )
      marker.bindPopup(popupHTML, { className: 'nwbdap-leaflet-popup', maxWidth: 300 })
      marker.addTo(layer)
    })
  }, [filteredReports, theme])

  return (
    <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 backdrop-blur-sm space-y-4">
      {/* Map Header & Multi-Parameter Filter Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <MapPin className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-heading tracking-tight">
                National Weather Intelligence Map
              </h2>
              <p className="text-xs text-slate-400">
                Interactive India live weather map with real-time Open-Meteo markers &amp; AI classification
              </p>
            </div>
          </div>
        </div>

        {/* Filter Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-slate-950/70 border border-slate-800 rounded-lg px-2.5 py-1 text-xs">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={selectedEvent}
              onChange={(e) => setSelectedEvent(e.target.value)}
              className="bg-transparent text-slate-200 focus:outline-none cursor-pointer text-xs"
            >
              <option value="all" className="bg-slate-900 text-heading">All Events</option>
              <option value="rainfall" className="bg-slate-900 text-heading">Rainfall</option>
              <option value="heavy_rain" className="bg-slate-900 text-heading">Heavy Rain</option>
              <option value="thunderstorm" className="bg-slate-900 text-heading">Thunderstorm</option>
              <option value="flooding" className="bg-slate-900 text-heading">Flooding</option>
              <option value="heatwave" className="bg-slate-900 text-heading">Heatwave</option>
              <option value="fog" className="bg-slate-900 text-heading">Fog</option>
              <option value="dust_storm" className="bg-slate-900 text-heading">Dust Storm</option>
              <option value="strong_wind" className="bg-slate-900 text-heading">Strong Wind</option>
              <option value="snowfall" className="bg-slate-900 text-heading">Snowfall</option>
              <option value="cold_wave" className="bg-slate-900 text-heading">Cold Wave</option>
              <option value="weather_observation" className="bg-slate-900 text-heading">Observation</option>
              <option value="other" className="bg-slate-900 text-heading">Other</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-950/70 border border-slate-800 rounded-lg px-2.5 py-1 text-xs">
            <Layers className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={selectedSource}
              onChange={(e) => setSelectedSource(e.target.value)}
              className="bg-transparent text-slate-200 focus:outline-none cursor-pointer text-xs"
            >
              <option value="all" className="bg-slate-900 text-heading">All Sources</option>
              <option value="citizen" className="bg-slate-900 text-heading">Citizen</option>
              <option value="weather_api" className="bg-slate-900 text-heading">Weather API</option>
              <option value="social" className="bg-slate-900 text-heading">Social Media</option>
              <option value="public_dataset" className="bg-slate-900 text-heading">Public Dataset</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-950/70 border border-slate-800 rounded-lg px-2.5 py-1 text-xs">
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="bg-transparent text-slate-200 focus:outline-none cursor-pointer text-xs"
            >
              <option value="all" className="bg-slate-900 text-heading">All Statuses</option>
              <option value="verified" className="bg-slate-900 text-heading">Verified</option>
              <option value="pending" className="bg-slate-900 text-heading">Pending</option>
              <option value="rejected" className="bg-slate-900 text-heading">Rejected</option>
            </select>
          </div>

          <button
            type="button"
            onClick={fetchMapReports}
            disabled={loading}
            title="Refresh map observations"
            className="p-1.5 rounded-lg bg-slate-950/70 border border-slate-800 text-slate-300 hover:text-heading hover:border-slate-700 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Active Telemetry Info */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 px-1">
        <span>
          Rendering <span className="font-semibold text-sky-400 font-mono">{filteredReports.length}</span> of{' '}
          <span className="font-mono text-slate-300">{mapReports.length}</span> weather observations
          {(selectedEvent !== 'all' || selectedSource !== 'all' || selectedStatus !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSelectedEvent('all')
                setSelectedSource('all')
                setSelectedStatus('all')
              }}
              className="ml-2 text-sky-400 hover:text-sky-300 underline cursor-pointer"
            >
              Reset filters
            </button>
          )}
        </span>
        <span className="text-[11px] text-slate-500 font-mono hidden sm:inline">
          Esri World Map • Click map to scroll-zoom
        </span>
      </div>

      {apiError && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{apiError}</span>
          </div>
          <button
            onClick={fetchMapReports}
            className="text-[11px] underline text-rose-300 hover:text-heading cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Interactive Leaflet Map Canvas */}
      <div
        ref={mapContainerRef}
        style={{ height, minHeight: '380px', width: '100%' }}
        className="rounded-xl overflow-hidden border border-slate-800 shadow-inner z-0 bg-slate-950"
      />

      {/* Event Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-400 px-1">
        {[
          { key: 'weather_observation', label: 'Clear / Observation' },
          { key: 'rainfall', label: 'Rainfall' },
          { key: 'thunderstorm', label: 'Thunderstorm' },
          { key: 'flooding', label: 'Flooding' },
          { key: 'fog', label: 'Fog' },
          { key: 'heatwave', label: 'Heatwave' },
          { key: 'cold_wave', label: 'Cold Wave' },
          { key: 'snowfall', label: 'Snowfall' }
        ].map((item) => (
          <span key={item.key} className="inline-flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-full inline-block"
              style={{ backgroundColor: EVENT_COLORS[item.key] }}
            />
            <span>{item.label}</span>
          </span>
        ))}
      </div>

      {/* Theme-aware Leaflet Popup & Tooltip Styling */}
      <style>{`
        .nwbdap-marker-wrapper {
          background: transparent !important;
          border: none !important;
        }
        .nwbdap-leaflet-popup .leaflet-popup-content-wrapper {
          background-color: rgb(var(--slate-900)) !important;
          border: 1px solid rgb(var(--slate-700)) !important;
          border-radius: 12px !important;
          box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.35), 0 8px 10px -6px rgba(0, 0, 0, 0.25) !important;
          color: rgb(var(--slate-100)) !important;
        }
        .nwbdap-leaflet-popup .leaflet-popup-tip {
          background-color: rgb(var(--slate-900)) !important;
          border: 1px solid rgb(var(--slate-700)) !important;
        }
        .nwbdap-leaflet-popup .leaflet-popup-close-button {
          color: rgb(var(--slate-400)) !important;
        }
        .nwbdap-leaflet-popup .leaflet-popup-close-button:hover {
          color: rgb(var(--heading)) !important;
        }
        .nwbdap-leaflet-tooltip {
          background-color: rgb(var(--slate-900)) !important;
          border: 1px solid rgb(var(--slate-700)) !important;
          color: rgb(var(--slate-100)) !important;
          border-radius: 6px !important;
          font-size: 11px !important;
          font-weight: 600 !important;
          padding: 3px 8px !important;
          box-shadow: 0 4px 10px rgba(0,0,0,0.3) !important;
        }
        .nwbdap-leaflet-tooltip::before {
          border-top-color: rgb(var(--slate-700)) !important;
        }
        .leaflet-control-attribution {
          background: rgb(var(--slate-900) / 0.8) !important;
          color: rgb(var(--slate-400)) !important;
          font-size: 10px !important;
        }
        .leaflet-control-attribution a {
          color: rgb(var(--sky-400)) !important;
        }
        .leaflet-control-zoom a {
          background-color: rgb(var(--slate-900)) !important;
          color: rgb(var(--slate-200)) !important;
          border-color: rgb(var(--slate-700)) !important;
        }
        .leaflet-control-zoom a:hover {
          background-color: rgb(var(--slate-800)) !important;
          color: rgb(var(--heading)) !important;
        }
      `}</style>
    </div>
  )
}

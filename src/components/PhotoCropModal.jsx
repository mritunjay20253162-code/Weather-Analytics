import React, { useEffect, useRef, useState } from 'react'
import { X, ZoomIn, ZoomOut, RotateCw, RotateCcw, Check, Move, Loader2, Upload } from 'lucide-react'

const CROP_SIZE = 260 // square interactive viewport (CSS px)
const OUTPUT_SIZE = 640 // high-DPI saved avatar resolution (px)

/**
 * Computes exact draw dimensions and max pan offsets for an image inside CROP_SIZE
 * so the crop area is always completely filled (no blank edges).
 */
function computeLayout(naturalW, naturalH, rotation, zoom) {
  const rotated = rotation % 180 !== 0
  const effW = rotated ? naturalH : naturalW
  const effH = rotated ? naturalW : naturalH
  const baseScale = Math.max(CROP_SIZE / effW, CROP_SIZE / effH)
  const scale = baseScale * zoom
  const drawW = effW * scale
  const drawH = effH * scale
  const maxX = Math.max(0, (drawW - CROP_SIZE) / 2)
  const maxY = Math.max(0, (drawH - CROP_SIZE) / 2)
  return { scale, drawW, drawH, maxX, maxY }
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val))
}

/**
 * PhotoCropModal
 * Allows users to drag, zoom, and rotate their profile photo with live
 * square (dashboard) and circular (navbar) previews before saving.
 */
export default function PhotoCropModal({ imageSrc, onCancel, onSave, onPickNewPhoto, isSaving = false }) {
  const [imgEl, setImgEl] = useState(null)
  const [naturalSize, setNaturalSize] = useState({ w: 0, h: 0 })
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [loadError, setLoadError] = useState('')

  const dragRef = useRef(null)
  const previewCanvasRef = useRef(null)

  // Load image whenever imageSrc changes
  useEffect(() => {
    if (!imageSrc) return
    let active = true
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      if (!active) return
      setImgEl(img)
      setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight })
      setZoom(1)
      setRotation(0)
      // Default vertical alignment slightly toward the top for portrait photos so faces aren't cropped
      const isPortrait = img.naturalHeight > img.naturalWidth
      if (isPortrait) {
        const { maxY } = computeLayout(img.naturalWidth, img.naturalHeight, 0, 1)
        setOffset({ x: 0, y: maxY * 0.65 })
      } else {
        setOffset({ x: 0, y: 0 })
      }
      setLoadError('')
    }
    img.onerror = () => {
      if (!active) return
      setLoadError('Could not load this image. Please try another PNG, JPG, or WebP file.')
    }
    img.src = imageSrc
    return () => {
      active = false
    }
  }, [imageSrc])

  // Render crisp HiDPI live preview (matches saved output pixel-for-pixel)
  useEffect(() => {
    const canvas = previewCanvasRef.current
    if (!canvas || !imgEl || !naturalSize.w || !naturalSize.h) return
    const dpr = Math.min(window.devicePixelRatio || 1, 3)
    const pixelSize = Math.round(CROP_SIZE * dpr)
    if (canvas.width !== pixelSize || canvas.height !== pixelSize) {
      canvas.width = pixelSize
      canvas.height = pixelSize
    }
    const ctx = canvas.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'

    const { scale } = computeLayout(naturalSize.w, naturalSize.h, rotation, zoom)

    ctx.clearRect(0, 0, CROP_SIZE, CROP_SIZE)
    ctx.save()
    ctx.translate(CROP_SIZE / 2 + offset.x, CROP_SIZE / 2 + offset.y)
    ctx.rotate((rotation * Math.PI) / 180)
    ctx.scale(scale, scale)
    ctx.drawImage(imgEl, -naturalSize.w / 2, -naturalSize.h / 2)
    ctx.restore()
  }, [imgEl, naturalSize, zoom, rotation, offset])

  const applyClamped = (nextZoom, nextRotation, nextOffset) => {
    if (!naturalSize.w || !naturalSize.h) return
    const { maxX, maxY } = computeLayout(naturalSize.w, naturalSize.h, nextRotation, nextZoom)
    setZoom(nextZoom)
    setRotation(nextRotation)
    setOffset({
      x: clamp(nextOffset.x, -maxX, maxX),
      y: clamp(nextOffset.y, -maxY, maxY)
    })
  }

  const canPan =
    naturalSize.w > 0 &&
    naturalSize.h > 0 &&
    (() => {
      const { maxX, maxY } = computeLayout(naturalSize.w, naturalSize.h, rotation, zoom)
      return maxX > 0.5 || maxY > 0.5
    })()

  const handlePointerDown = (e) => {
    if (!imgEl || isSaving) return
    e.preventDefault()
    if (typeof e.currentTarget.setPointerCapture === 'function') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        // ignore if unsupported
      }
    }
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y
    }
  }

  const handlePointerMove = (e) => {
    if (!dragRef.current) return
    const dx = e.clientX - dragRef.current.startX
    const dy = e.clientY - dragRef.current.startY
    applyClamped(zoom, rotation, {
      x: dragRef.current.origX + dx,
      y: dragRef.current.origY + dy
    })
  }

  const handlePointerUp = () => {
    dragRef.current = null
  }

  const handleWheel = (e) => {
    if (!imgEl) return
    e.preventDefault()
    const delta = e.deltaY < 0 ? 0.1 : -0.1
    const nextZoom = clamp(Number((zoom + delta).toFixed(2)), 1, 3)
    applyClamped(nextZoom, rotation, offset)
  }

  const handleRotate = () => {
    const nextRot = (rotation + 90) % 360
    applyClamped(zoom, nextRot, { x: 0, y: 0 })
  }

  const handleReset = () => {
    applyClamped(1, 0, { x: 0, y: 0 })
  }

  const handleSave = () => {
    if (!imgEl || !naturalSize.w || !naturalSize.h) return
    const ratio = OUTPUT_SIZE / CROP_SIZE
    const { scale } = computeLayout(naturalSize.w, naturalSize.h, rotation, zoom)

    const out = document.createElement('canvas')
    out.width = OUTPUT_SIZE
    out.height = OUTPUT_SIZE
    const ctx = out.getContext('2d')
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.save()
    ctx.translate((CROP_SIZE / 2 + offset.x) * ratio, (CROP_SIZE / 2 + offset.y) * ratio)
    ctx.rotate((rotation * Math.PI) / 180)
    ctx.scale(scale * ratio, scale * ratio)
    ctx.drawImage(imgEl, -naturalSize.w / 2, -naturalSize.h / 2)
    ctx.restore()

    onSave(out.toDataURL('image/jpeg', 0.94))
  }

  if (!imageSrc) return null

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Adjust profile photo"
    >
      <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div>
            <h2 className="text-base font-bold text-heading">Adjust Profile Photo</h2>
            <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
              <Move className="w-3 h-3 text-sky-400" />
              <span>Drag to reposition, scroll or slide to zoom</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isSaving}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-400 hover:text-heading hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Interactive Crop Canvas */}
        <div className="p-5 flex flex-col items-center gap-4">
          {loadError ? (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs text-center">
              {loadError}
            </div>
          ) : (
            <>
              <div
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onWheel={handleWheel}
                style={{ width: CROP_SIZE, height: CROP_SIZE }}
                className="relative rounded-2xl overflow-hidden border-2 border-sky-500/60 shadow-lg bg-slate-950 cursor-grab active:cursor-grabbing select-none touch-none"
              >
                <canvas
                  ref={previewCanvasRef}
                  style={{ width: CROP_SIZE, height: CROP_SIZE }}
                  className="block pointer-events-none"
                />
                {/* Subtle rule-of-thirds guide */}
                <div className="absolute inset-0 pointer-events-none opacity-25">
                  <div className="w-full h-1/3 border-b border-white/60" />
                  <div className="w-full h-1/3 border-b border-white/60" />
                  <div className="absolute inset-y-0 left-1/3 border-r border-white/60" />
                  <div className="absolute inset-y-0 left-2/3 border-r border-white/60" />
                </div>
              </div>

              {/* Hint when square photo has zero pan room at 1x zoom */}
              {!canPan && (
                <div className="w-full max-w-[290px] px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px] text-center leading-relaxed">
                  Image fills the exact square at <strong>1.0x</strong> — zoom in to drag, or pick your original photo to restore cropped edges.
                </div>
              )}

              {/* Zoom Controls */}
              <div className="w-full max-w-[290px] space-y-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => applyClamped(clamp(Number((zoom - 0.15).toFixed(2)), 1, 3), rotation, offset)}
                    aria-label="Zoom out"
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <input
                    type="range"
                    min="1"
                    max="3"
                    step="0.02"
                    value={zoom}
                    onChange={(e) => applyClamped(Number(e.target.value), rotation, offset)}
                    aria-label="Zoom level"
                    className="flex-1 accent-sky-500 cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() => applyClamped(clamp(Number((zoom + 0.15).toFixed(2)), 1, 3), rotation, offset)}
                    aria-label="Zoom in"
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                  <span className="text-[11px] font-mono text-slate-400 w-9 text-right">
                    {zoom.toFixed(1)}x
                  </span>
                </div>

                {/* Rotate, Reset & Pick New Photo buttons */}
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleRotate}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium transition-colors cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5 text-sky-400" />
                    <span>Rotate 90°</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs font-medium transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
                    <span>Reset</span>
                  </button>
                  {onPickNewPhoto && (
                    <button
                      type="button"
                      onClick={onPickNewPhoto}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 text-sky-300 text-xs font-medium transition-colors cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-sky-400" />
                      <span>Choose Original Photo</span>
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-slate-800 bg-slate-950/40">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSaving}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving || Boolean(loadError) || !imgEl}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white text-xs font-semibold shadow-md shadow-sky-500/20 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Save Photo</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}

import type { ParallaxZoom } from './types'

/** Parse a numeric attribute, clamped, falling back for missing or invalid values. */
export function parseNumber(value: string | null, fallback: number, min: number, max: number): number {
  if (value === null || value.trim() === '')
    return fallback
  const parsed = Number(value)
  return Number.isFinite(parsed)
    ? Math.min(max, Math.max(min, parsed))
    : fallback
}

/** Parse an enumerated attribute, falling back for missing or unknown values. */
export function parseEnum<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  const normalized = value?.trim().toLowerCase()
  return (allowed as readonly string[]).includes(normalized ?? '')
    ? normalized as T
    : fallback
}

/** `width="300"` → `300px`; anything that is not a plain number is ignored, like on `<img>`. */
export function dimensionToCss(value: string | null): string | null {
  if (value === null)
    return null
  const trimmed = value.trim()
  return /^\d+(?:\.\d+)?$/.test(trimmed)
    ? `${trimmed}px`
    : null
}

/** Exponential smoothing factor for a frame of `dt` seconds with time constant `tauMs`. */
export function easeFactor(dt: number, tauMs: number): number {
  if (tauMs <= 0)
    return 1
  return 1 - Math.exp(-dt / (tauMs / 1000))
}

export const clamp1 = (value: number): number => Math.max(-1, Math.min(1, value))

/**
 * Scale from output uv to image uv around the centre (1 = no zoom, below 1 zooms in)
 * that keeps shifted edges inside the image:
 * - `auto`: just enough for the current pointer, so the resting frame matches the plain `<img>`
 * - `fixed`: enough for a full -1..1 pointer whatever the pointer is, so the scale stays put
 * - `none`: no zoom; samples past the edges repeat the nearest edge pixel
 */
export function parallaxZoom(
  mode: ParallaxZoom,
  pointer: readonly [number, number],
  strength: number,
  focus: number,
  aspect: number,
): number {
  if (mode === 'none')
    return 1
  const pull = Math.max(Math.abs(pointer[0]), Math.abs(pointer[1]))
  // A multiplier above 1 can push the pointer past 1: never let that reveal the edges.
  const reach = strength * Math.max(focus, 1 - focus) * (mode === 'fixed'
    ? Math.max(1, pull)
    : pull)
  return 1 - 2 * Math.max(reach / aspect, reach)
}

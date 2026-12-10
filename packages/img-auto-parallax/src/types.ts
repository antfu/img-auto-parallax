// Types only: `img-auto-parallax/types` can be imported anywhere (SSR, framework
// wrappers, config files) without loading the element or its runtime.

import type { DepthModelPreset } from './models'
import type { DepthMapCache, ModelCache } from './storage'

export type { DepthData, DepthProcessor, DepthRefineOptions } from './depth-processor'
export type { ImgAutoParallaxElement } from './element'
export type { FitTransform, ObjectFit, ObjectPosition } from './fit'
export type { GyroPermission } from './gyro'
export type { DepthModelOption, DepthModelPreset, DepthModelSpec } from './models'
export type { ParallaxMotion, ParallaxMotionFrame, ParallaxMotionOptions } from './motion'
export type { ParallaxPipeline } from './pipeline'
export type { PrecompiledFrame, PreparedFrame, PreparedModelInput } from './preprocess'
export type { ColourSource, ColourUploadOptions, ParallaxDrawParams, ParallaxRenderer, RgbaSource } from './renderer'
export type { EstimateOptions, ImgAutoParallaxConfig, ModelProgress, ModelSession } from './runtime'
export type { DepthMapCache, ModelCache } from './storage'
export type { ResolvedTrigger } from './trigger'
export type { ParallaxViewport, ParallaxViewportOptions } from './viewport'

/**
 * - `static`      plain image: disabled, or out of view (GPU resources released)
 * - `loading`     estimating depth for the current image (or loading the model)
 * - `ready`       parallax active
 * - `unsupported` no suitable renderer, or the model failed to load: plain image
 * - `error`       this image could not be used (e.g. cross-origin without CORS): plain image
 */
export type ParallaxState = 'static' | 'loading' | 'ready' | 'unsupported' | 'error'

/**
 * Which rendering backend `<img-auto-parallax>` may use:
 * - `auto` (default): WebGPU when available, falling back to WebGL for `src-depth` on `layer="image"`
 * - `webgpu`: WebGPU only (no WebGL fallback)
 * - `webgl`: WebGL only (requires `src-depth` and `layer="image"` in a secure context)
 * - `static`: plain `<img>` with no GPU work
 */
export type ParallaxRendererOption = 'auto' | 'webgpu' | 'webgl' | 'static'

/** The active rendering backend currently displayed: `webgpu`, `webgl`, or `static` (plain `<img>`). */
export type ParallaxActiveRenderer = 'webgpu' | 'webgl' | 'static'

/**
 * What drives the parallax:
 * - `hover`: the pointer (over this image by default; see `triggerTarget`)
 * - `gyro`: device tilt
 * - `scroll`: scrolling (where this image sits in the viewport by default; see `triggerTarget`)
 * - `manual`: only `setPointer()`
 * - `auto` (default): hover on devices with a hovering pointer. Touch devices
 *   follow scroll position until the first usable gyro reading, unless reduced motion is requested.
 *
 * Combine them with spaces, e.g. `trigger="hover gyro scroll"`.
 *
 * Deprecated, still understood: `self-hover` (use `hover`), `page-hover`
 * (`hover` with `trigger-hover-target="document"`) and `both` (`hover gyro`).
 */
export type ParallaxTrigger = 'auto' | 'hover' | 'gyro' | 'scroll' | 'manual' | 'self-hover' | 'page-hover' | 'both' | (string & {})

/**
 * What `hover` and `scroll` follow:
 * - `self` (default): this image. Hover: the pointer over it. Scroll: where it sits in the viewport.
 * - `document`: the page. Hover: the pointer anywhere, relative to this image, so every
 *   image leans toward it. Scroll: how far the page has scrolled, top to bottom.
 * - a CSS selector, e.g. `#hero`: that element. Hover: the pointer over it. Scroll:
 *   where it sits in the viewport (say, the section a sticky image is pinned in).
 */
export type ParallaxTriggerTarget = 'self' | 'document' | (string & {})

/**
 * Where a movement comes from, for per-source `multiplier`s:
 * - `hover`: the pointer (`self-hover` and `page-hover`)
 * - `gyro`: device tilt
 * - `scroll`: the scroll position (`trigger="scroll"`)
 * - `sway`: the idle drift (`idle="sway"`)
 * - `manual`: `setPointer()`
 */
export type ParallaxSource = 'hover' | 'gyro' | 'scroll' | 'sway' | 'manual'

/** A factor per axis; a missing axis falls back (to the base value, then 1). */
export interface ParallaxAxes {
  x?: number
  y?: number
}

/**
 * Base factors for both axes, plus overrides per input source. A source's own
 * axes win, axis by axis, over the base `x` / `y`; a number sets both.
 *
 * @example { x: 0 } // vertical motion only, from every source
 * @example { x: -1, gyro: { x: 1, y: 2 } } // mirror x, except for tilt, which also moves twice as much vertically
 */
export interface ParallaxMultiplierOptions extends ParallaxAxes {
  hover?: number | ParallaxAxes
  gyro?: number | ParallaxAxes
  scroll?: number | ParallaxAxes
  sway?: number | ParallaxAxes
  manual?: number | ParallaxAxes
}

/**
 * Scales the motion: a number for both axes (`-1` reverses it, `0` stops it), or
 * per axis and per input source. `0` on an axis keeps it still.
 */
export type ParallaxMultiplier = number | ParallaxMultiplierOptions

/** Motion when nobody is interacting. */
export type ParallaxIdle = 'none' | 'sway'

/**
 * When `focusBlur` shows:
 * - `always` (default): whenever blur is on; focus follows the pointer, tilt or sway
 * - `hover`: only while a pointer is over the image; sharp otherwise
 */
export type ParallaxFocusBlurOn = 'always' | 'hover'

/**
 * How the photo is scaled so shifted edges never show past the image:
 * - `auto` (default): zoom in with the motion, just enough for the current shift,
 *   so the resting frame matches the plain `<img>`
 * - `fixed`: a constant zoom with room for the largest shift, so the scale never
 *   changes while moving (the resting frame is slightly cropped)
 * - `none`: no zoom; the edges stretch the nearest edge pixel where the photo shifts away
 */
export type ParallaxZoom = 'auto' | 'fixed' | 'none'

/** What the canvas shows: the photo, or the estimated depth (near = bright). */
export type ParallaxView = 'image' | 'depth'

/**
 * What the element draws:
 * - `image` (default): the photo with depth parallax
 * - `foreground`: only what is nearer than `cutoff`, transparent elsewhere
 * - `flat`: the whole photo moving rigidly with a `foreground` copy, as the plate behind it
 * - `background`: only what is farther than `cutoff`, the foreground filled in from
 *   around it, moving at its own depth so a `foreground` copy slides over it
 */
export type ParallaxLayer = 'image' | 'foreground' | 'flat' | 'background'

/**
 * The parallax options of `<img-auto-parallax>`, as its camelCase properties.
 * Each is also an attribute in kebab-case (`focusDepth` → `focus-depth`).
 * Everything is optional; leaving one out uses the default (see `DEFAULTS`).
 */
export interface ParallaxOptions {
  /** Plain image when true: no model, no GPU work. */
  disabled?: boolean
  /** Which rendering backend to use: `auto` (default), `webgpu`, `webgl`, or `static`. */
  renderer?: ParallaxRendererOption
  /**
   * A precompiled depth map (grayscale, near = bright, any size), e.g. from
   * `img-auto-parallax-build precompute`. When set, no model or ONNX Runtime is loaded.
   */
  srcDepth?: string | null
  /** Model for this element: a preset or a `registerModel()` name. Defaults to `configure({ model })`. */
  model?: DepthModelPreset | (string & {}) | null
  /** Maximum displacement as a fraction of the image height (0–0.3, default 0.03). */
  strength?: number
  /** Nearness of the plane that stays still: 0 = background, 1 = foreground (default 0.5). */
  focusDepth?: number
  /** How the photo is scaled to hide its shifted edges: `auto` (default), `fixed`, or `none`. */
  zoom?: ParallaxZoom
  /** Easing time constant in ms; 0 follows the input immediately (default 150). */
  smoothing?: number
  /** Long side of the depth model input in px; higher is sharper and slower (default 518). */
  resolution?: number
  /** What drives the effect (default `auto`), e.g. `hover gyro scroll`. */
  trigger?: ParallaxTrigger
  /** What `hover` and `scroll` follow: `self` (default), `document`, or a selector. */
  triggerTarget?: ParallaxTriggerTarget | null
  /** What `hover` follows, overriding `triggerTarget`. */
  triggerHoverTarget?: ParallaxTriggerTarget | null
  /** What `scroll` follows, overriding `triggerTarget`. */
  triggerScrollTarget?: ParallaxTriggerTarget | null
  /**
   * Scale the motion per axis and per input source (default 1), e.g. `0.5`,
   * `{ x: 0 }` for vertical motion only, or `{ gyro: { x: -1 } }`.
   */
  multiplier?: ParallaxMultiplier
  /**
   * Reverse the direction of motion.
   * @deprecated Use `multiplier: -1` (or `{ x: -1 }` for one axis).
   */
  invert?: boolean
  /** Motion while nobody interacts (default `none`). */
  idle?: ParallaxIdle
  /** `depth` shows the estimated depth map instead of the photo (default `image`). */
  view?: ParallaxView
  /**
   * Depth of field: how strongly depths away from the focus blur (0–1, default 0 = off).
   * Focus follows the pointer; at rest it falls back to `focusDepth`.
   */
  focusBlur?: number
  /** When `focusBlur` shows: `always` (default), or only while a pointer is over the image (`hover`). */
  focusBlurOn?: ParallaxFocusBlurOn
  /** @deprecated Use `focusBlur`. */
  defocus?: number
  /** @deprecated Use `focusBlurOn: 'hover'`. */
  refocus?: boolean
  /** Which part of the photo to draw (default `image`); stack layers for a lock-screen depth effect. */
  layer?: ParallaxLayer
  /** Nearness threshold between `layer="foreground"` and `layer="background"` (0–1, default 0.6). */
  cutoff?: number
  /** Where the model this element downloads is kept across page loads. Defaults to `configure({ cacheModel })`. */
  cacheModel?: ModelCache | null
  /** Where this element's estimated depth map is kept across page loads. Defaults to `configure({ cacheDepthMap })`. */
  cacheDepthMap?: DepthMapCache | null
}

/**
 * How the current depth map was made:
 * - `model`: estimated in the browser
 * - `precompiled`: read from `src-depth`
 * - `stored`: read from `cache-depth-map`, saved on an earlier visit
 * - `shared`: already made for another element (or earlier) showing the same image
 */
export type ParallaxDepthSource = 'model' | 'precompiled' | 'stored' | 'shared'

/** Live numbers from `<img-auto-parallax>`, e.g. for a debug overlay. */
export interface ParallaxStats {
  /** Which rendering backend is currently active: `webgpu`, `webgl`, or `static`. */
  renderer: ParallaxActiveRenderer
  /** How the current depth map was made; null until there is one. */
  depthSource: ParallaxDepthSource | null
  /**
   * Milliseconds it took to make the current depth map, including the GPU work
   * (not the model download or setup); null until there is one, or when `shared`.
   */
  depthTime: number | null
  /** Frames drawn so far. It only grows while the image moves; sample it twice for a frame rate. */
  frames: number
}

/** `detail` of the `parallax-error` event. */
export interface ParallaxErrorDetail {
  /** The state the element fell back to. */
  state: 'unsupported' | 'error'
  error: unknown
}

/** Events `<img-auto-parallax>` dispatches, besides the standard ones. */
export interface ImgAutoParallaxEventMap extends HTMLElementEventMap {
  /** Depth is ready and the effect is live. */
  'parallax-ready': Event
  /** Fell back to a plain image. */
  'parallax-error': CustomEvent<ParallaxErrorDetail>
}

import type { Gpu } from 'vgpu'
import type { CachedDepth } from './depth-cache'
import type { FitTransform, ObjectFit, ObjectPosition } from './fit'
import type { DepthModelOption } from './models'
import type { ParallaxMotion, ParallaxMotionFrame } from './motion'
import type { ParallaxPipeline } from './pipeline'
import type { ModelSession } from './runtime'
import type { DepthMapCache, ModelCache, StoredDepthMap } from './storage'
import type { ImgAutoParallaxEventMap, ParallaxActiveRenderer, ParallaxDepthSource, ParallaxErrorDetail, ParallaxFocusBlurOn, ParallaxIdle, ParallaxLayer, ParallaxMultiplier, ParallaxOptions, ParallaxRendererOption, ParallaxState, ParallaxStats, ParallaxTrigger, ParallaxTriggerTarget, ParallaxView, ParallaxZoom } from './types'
import type { ParallaxViewport } from './viewport'
import type { WebGLRenderer } from './webgl'
import { estimateDepth, forgetDepth, getDepth, hasDepth, isDisposed, readModelDepth } from './depth-cache'
import { CENTRED, fitTransform, parseObjectPosition } from './fit'
import { createParallaxMotion } from './motion'
import { parseMultiplier, stringifyMultiplier } from './multiplier'
import { createParallaxPipeline } from './pipeline'
import { readPrecompiled, readStored } from './preprocess'
import { LAYER_INDEX } from './renderer'
import { configEvents, getDefaultModel, getDepthMapCache, getModelCache, getModelSession, getRenderGpu, hasWebGpu, warnWebGpuUnavailable } from './runtime'
import { DEPTH_MAP_CACHES, MODEL_CACHES, readDepthMap, writeDepthMap } from './storage'
import { DEPRECATED_TRIGGERS, parseTriggerTarget, triggerTokens } from './trigger'
import { dimensionToCss, parseEnum, parseNumber } from './utils'
import { createParallaxViewport } from './viewport'

const IDLES: readonly ParallaxIdle[] = ['none', 'sway']

const VIEWS: readonly ParallaxView[] = ['image', 'depth']

const ZOOMS: readonly ParallaxZoom[] = ['auto', 'fixed', 'none']

const FOCUS_BLUR_ON: readonly ParallaxFocusBlurOn[] = ['always', 'hover']

const RENDERERS: readonly ParallaxRendererOption[] = [
  'auto',
  'webgpu',
  'webgl',
  'static',
]

const LAYERS: readonly ParallaxLayer[] = [
  'image',
  'foreground',
  'flat',
  'background',
]

/** Attributes forwarded verbatim to the inner `<img>`. */
const IMG_ATTRIBUTES = [
  'src',
  'srcset',
  'sizes',
  'alt',
  'width',
  'height',
  'loading',
  'decoding',
  'crossorigin',
  'referrerpolicy',
  'fetchpriority',
] as const

export const DEFAULTS = {
  renderer: 'auto' as ParallaxRendererOption,
  strength: 0.03,
  focusDepth: 0.5,
  zoom: 'auto' as ParallaxZoom,
  smoothing: 150,
  resolution: 518,
  trigger: 'auto' as ParallaxTrigger,
  idle: 'none' as ParallaxIdle,
  view: 'image' as ParallaxView,
  focusBlur: 0,
  focusBlurOn: 'always' as ParallaxFocusBlurOn,
  /** @deprecated Use `focusBlur`. */
  defocus: 0,
  layer: 'image' as ParallaxLayer,
  cutoff: 0.6,
}

const STYLE = /* css */ `
  :host {
    display: inline-block;
    position: relative;
    width: var(--_iap-width, auto);
    height: var(--_iap-height, auto);
  }
  :host([hidden]) { display: none; }
  img, canvas {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: inherit;
  }
  /* object-fit / object-position on the element apply to the image, like on <img>. */
  img {
    object-fit: inherit;
    object-position: inherit;
    /* Near-instant transitions, so any change to the element's object-fit / object-position
       (class, inline style, media query, stylesheet) fires transitionrun to redraw with. */
    transition: object-fit 1ms allow-discrete, object-position 1ms allow-discrete;
  }
  canvas {
    position: absolute;
    inset: 0;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--img-auto-parallax-fade, 0.3s) ease;
  }
  :host([data-state="ready"]) canvas { opacity: 1; }
  /* While live, a press or drag steers the effect: no callout, selection or image drag.
     Scrolling stays (no touch-action change), and a plain-image fallback keeps <img> behaviour. */
  :host([data-state="ready"]) {
    -webkit-touch-callout: none;
    -webkit-user-select: none;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
  }
  :host([data-state="ready"]) img { -webkit-user-drag: none; }
  /* A foreground layer has no plain-image fallback: without depth it shows nothing. */
  :host([layer="foreground"]) img { visibility: hidden; }
`

const OBJECT_FITS: readonly ObjectFit[] = [
  'fill',
  'contain',
  'cover',
  'none',
  'scale-down',
]

/** How long an element may stay out of view before its GPU resources are released. */
const RELEASE_DELAY = 1000

interface GpuView {
  readonly gpu: Gpu
  readonly viewport: ParallaxViewport
  readonly pipeline: ParallaxPipeline
}

interface WebGLView {
  readonly webgl: WebGLRenderer
  readonly readLayout: () => void
  readonly fitTransform: (contentSize: readonly [number, number]) => FitTransform
  readonly dispose: () => void
}

type RenderView = GpuView | WebGLView

// Typed listeners for the element's own events (`parallax-ready`, `parallax-error`).
// eslint-disable-next-line ts/no-unsafe-declaration-merging
export interface ImgAutoParallaxElement {
  addEventListener: (<K extends keyof ImgAutoParallaxEventMap>(type: K, listener: (this: ImgAutoParallaxElement, event: ImgAutoParallaxEventMap[K]) => unknown, options?: boolean | AddEventListenerOptions) => void) & ((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => void)
  removeEventListener: (<K extends keyof ImgAutoParallaxEventMap>(type: K, listener: (this: ImgAutoParallaxElement, event: ImgAutoParallaxEventMap[K]) => unknown, options?: boolean | EventListenerOptions) => void) & ((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions) => void)
}

/**
 * `<img-auto-parallax>`: an `<img>` that estimates depth on the GPU and
 * shifts its layers with the pointer or device tilt. Falls back to the plain
 * image when disabled, without a supported renderer, or when the image cannot be read.
 */
// eslint-disable-next-line ts/no-unsafe-declaration-merging
export class ImgAutoParallaxElement extends HTMLElement implements Required<ParallaxOptions> {
  static readonly observedAttributes = [
    ...IMG_ATTRIBUTES,
    'disabled',
    'renderer',
    'model',
    'src-depth',
    'cache-model',
    'cache-depth-map',
    'strength',
    'focus-depth',
    'zoom',
    'smoothing',
    'resolution',
    'trigger',
    'trigger-target',
    'trigger-hover-target',
    'trigger-scroll-target',
    'multiplier',
    'invert',
    'idle',
    'view',
    'focus-blur',
    'focus-blur-on',
    'defocus',
    'refocus',
    'layer',
    'cutoff',
  ]

  readonly #img: HTMLImageElement
  #canvas: HTMLCanvasElement
  readonly #motion: ParallaxMotion
  #view: RenderView | undefined
  #starting: number | undefined
  #lifecycle = 0
  #estimateToken = 0
  /** Key (model + resolution + url) of the in-flight or finished estimate. */
  #estimatedKey: string | undefined
  /** Model that failed for this element, so it is not retried on every scroll. */
  #failedModel: string | undefined
  #hasDepth = false
  /** `refresh()` asked for a new estimate, not the shared result. */
  #forceFresh = false
  #visible = false
  #releaseTimer: ReturnType<typeof setTimeout> | undefined
  #intersectionObserver: IntersectionObserver | undefined
  #raf: number | undefined
  #dirty = false
  /** Whether the last press was a touch (or pen): long-press menus are suppressed only for those. */
  #lastPointerTouch = false
  readonly #stats: ParallaxStats = {
    renderer: 'static',
    depthSource: null,
    depthTime: null,
    frames: 0,
  }

  constructor() {
    super()
    const root = this.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = STYLE
    this.#img = document.createElement('img')
    this.#img.part.add('img')
    this.#canvas = document.createElement('canvas')
    this.#canvas.part.add('canvas')
    this.#canvas.setAttribute('aria-hidden', 'true')
    root.append(style, this.#img, this.#canvas)

    this.#motion = createParallaxMotion({
      element: this,
      visible: false,
      onChange: () => this.#requestRedraw(),
      onWarn: warnOnce,
    })

    this.#img.addEventListener('load', () => {
      this.#readLayout()
      this.dispatchEvent(new Event('load'))
      if (this.#view && this.#active)
        void this.#estimate()
    })
    this.#img.addEventListener('error', () => {
      this.dispatchEvent(new Event('error'))
      // `#estimate` waits for the image to settle; now it has, report the failure.
      if (this.#view && this.#active)
        void this.#estimate()
    })
    this.#img.addEventListener('transitionrun', (event) => {
      if (event.propertyName === 'object-fit' || event.propertyName === 'object-position') {
        this.#readLayout()
        this.#requestRedraw()
      }
    })
    this.addEventListener('pointerdown', this.#onPointerDown)
    this.addEventListener('dragstart', this.#onDragStart)
    this.addEventListener('contextmenu', this.#onContextMenu)
  }

  // ---- <img>-like API -------------------------------------------------------

  get src(): string { return this.#img.src }
  set src(value: string) { this.setAttribute('src', value) }
  get alt(): string { return this.getAttribute('alt') ?? '' }
  set alt(value: string) { this.setAttribute('alt', value) }
  get currentSrc(): string { return this.#img.currentSrc }
  get complete(): boolean { return this.#img.complete }
  get naturalWidth(): number { return this.#img.naturalWidth }
  get naturalHeight(): number { return this.#img.naturalHeight }
  decode(): Promise<void> { return this.#img.decode() }

  // ---- parallax options -----------------------------------------------------

  /** Plain image when true: no model, no GPU work. */
  get disabled(): boolean { return this.hasAttribute('disabled') }
  set disabled(value: boolean) { this.toggleAttribute('disabled', value) }

  /** Which rendering backend to use: `auto` (default), `webgpu`, `webgl`, or `static`. */
  get renderer(): ParallaxRendererOption { return parseEnum(this.getAttribute('renderer'), RENDERERS, DEFAULTS.renderer) }
  set renderer(value: ParallaxRendererOption) { this.setAttribute('renderer', value) }

  /**
   * A precompiled depth map (grayscale, near = bright, any size), e.g. from
   * `img-auto-parallax-build precompute`. When set, no model or ONNX Runtime is loaded.
   */
  get srcDepth(): string | null { return this.getAttribute('src-depth') }
  set srcDepth(value: string | null | undefined) {
    if (value)
      this.setAttribute('src-depth', value)
    else
      this.removeAttribute('src-depth')
  }

  get model(): string | null { return this.getAttribute('model') }
  set model(value: string | null) {
    if (value === null)
      this.removeAttribute('model')
    else
      this.setAttribute('model', value)
  }

  /**
   * Where this element keeps the model it downloads across page loads: `cache-api`
   * (Cache API), `indexeddb` or `none`. Defaults to `configure({ cacheModel })`.
   */
  get cacheModel(): ModelCache | null { return parseCache(this.getAttribute('cache-model'), MODEL_CACHES) }
  set cacheModel(value: ModelCache | null) {
    if (value === null)
      this.removeAttribute('cache-model')
    else
      this.setAttribute('cache-model', value)
  }

  /**
   * Where this element keeps its estimated depth map across page loads, so a later
   * visit needs no model: `session` (sessionStorage), `indexeddb` or `none`.
   * Defaults to `configure({ cacheDepthMap })`. Ignored with `src-depth`.
   */
  get cacheDepthMap(): DepthMapCache | null { return parseCache(this.getAttribute('cache-depth-map'), DEPTH_MAP_CACHES) }
  set cacheDepthMap(value: DepthMapCache | null) {
    if (value === null)
      this.removeAttribute('cache-depth-map')
    else
      this.setAttribute('cache-depth-map', value)
  }

  /** Maximum displacement as a fraction of the image height (0–0.3, default 0.03). */
  get strength(): number { return parseNumber(this.getAttribute('strength'), DEFAULTS.strength, 0, 0.3) }
  set strength(value: number) { this.setAttribute('strength', String(value)) }

  /** Nearness of the plane that stays still: 0 = background, 1 = foreground (default 0.5). */
  get focusDepth(): number { return parseNumber(this.getAttribute('focus-depth'), DEFAULTS.focusDepth, 0, 1) }
  set focusDepth(value: number) { this.setAttribute('focus-depth', String(value)) }

  /**
   * How the photo is scaled so shifted edges never show past the image: `auto` (default)
   * zooms in with the motion; `fixed` keeps one zoom with room for the largest shift, so
   * the scale never changes; `none` does not zoom and repeats the edge pixels instead.
   */
  get zoom(): ParallaxZoom { return parseEnum(this.getAttribute('zoom'), ZOOMS, DEFAULTS.zoom) }
  set zoom(value: ParallaxZoom) { this.setAttribute('zoom', value) }

  /** Easing time constant in ms; 0 follows the input immediately (default 150). */
  get smoothing(): number { return parseNumber(this.getAttribute('smoothing'), DEFAULTS.smoothing, 0, 5000) }
  set smoothing(value: number) { this.setAttribute('smoothing', String(value)) }

  /** Long side of the depth model input in px; higher is sharper and slower (default 518). */
  get resolution(): number { return parseNumber(this.getAttribute('resolution'), DEFAULTS.resolution, 56, 1540) }
  set resolution(value: number) { this.setAttribute('resolution', String(value)) }

  /** What drives the effect (default `auto`). */
  get trigger(): ParallaxTrigger {
    const tokens = triggerTokens(this.getAttribute('trigger'))
    return tokens.length
      ? tokens.join(' ')
      : DEFAULTS.trigger
  }

  set trigger(value: ParallaxTrigger) { this.setAttribute('trigger', value) }

  /**
   * What `hover` and `scroll` follow: `self` (default), `document`, or a CSS selector
   * such as `#hero`. `triggerHoverTarget` and `triggerScrollTarget` override it.
   */
  get triggerTarget(): ParallaxTriggerTarget | null { return parseTriggerTarget(this.getAttribute('trigger-target')) }
  set triggerTarget(value: ParallaxTriggerTarget | null | undefined) { this.#setOptional('trigger-target', value) }

  /** What `hover` follows, overriding `triggerTarget`: `self`, `document`, or a selector. */
  get triggerHoverTarget(): ParallaxTriggerTarget | null { return parseTriggerTarget(this.getAttribute('trigger-hover-target')) }
  set triggerHoverTarget(value: ParallaxTriggerTarget | null | undefined) { this.#setOptional('trigger-hover-target', value) }

  /** What `scroll` follows, overriding `triggerTarget`: `self`, `document`, or a selector. */
  get triggerScrollTarget(): ParallaxTriggerTarget | null { return parseTriggerTarget(this.getAttribute('trigger-scroll-target')) }
  set triggerScrollTarget(value: ParallaxTriggerTarget | null | undefined) { this.#setOptional('trigger-scroll-target', value) }

  #setOptional(name: string, value: string | null | undefined): void {
    if (value)
      this.setAttribute(name, value)
    else
      this.removeAttribute(name)
  }

  /**
   * Scale the motion: a number for both axes, or `{ x, y }` plus overrides per input
   * source (`hover`, `gyro`, `scroll`, `sway`, `manual`); `0` keeps an axis still.
   * As an attribute: `multiplier="0.5"`, `multiplier="0 1"` (x y), or JSON.
   */
  get multiplier(): ParallaxMultiplier { return parseMultiplier(this.getAttribute('multiplier')) }
  set multiplier(value: ParallaxMultiplier | string) { this.setAttribute('multiplier', stringifyMultiplier(value)) }

  /**
   * Reverse the direction of motion.
   * @deprecated Use `multiplier="-1"` (or `multiplier="-1 1"` for one axis).
   */
  get invert(): boolean { return this.hasAttribute('invert') }
  set invert(value: boolean) { this.toggleAttribute('invert', value) }

  /** Motion while nobody interacts (default `none`). */
  get idle(): ParallaxIdle { return parseEnum(this.getAttribute('idle'), IDLES, DEFAULTS.idle) }
  set idle(value: ParallaxIdle) { this.setAttribute('idle', value) }

  /** `depth` shows the estimated depth map instead of the photo (default `image`). */
  get view(): ParallaxView { return parseEnum(this.getAttribute('view'), VIEWS, DEFAULTS.view) }
  set view(value: ParallaxView) { this.setAttribute('view', value) }

  /**
   * Depth of field: how strongly depths away from the focus blur (0–1, default 0 = off).
   * Focus follows whatever is under the pointer (or tilt, or the idle sway); at rest
   * it falls back to `focus-depth`.
   */
  get focusBlur(): number {
    // The deprecated `defocus` attribute still counts when `focus-blur` is not set.
    return parseNumber(this.getAttribute('focus-blur') ?? this.getAttribute('defocus'), DEFAULTS.focusBlur, 0, 1)
  }

  set focusBlur(value: number) {
    this.removeAttribute('defocus')
    this.setAttribute('focus-blur', String(value))
  }

  /**
   * When `focus-blur` shows: `always` (default), or `hover`: only while a pointer is
   * over the image, sharp otherwise (gyro, sway and `setPointer` keep it sharp).
   */
  get focusBlurOn(): ParallaxFocusBlurOn {
    const value = this.getAttribute('focus-blur-on')
    if (value === null && this.hasAttribute('refocus'))
      return 'hover'
    return parseEnum(value, FOCUS_BLUR_ON, DEFAULTS.focusBlurOn)
  }

  set focusBlurOn(value: ParallaxFocusBlurOn) {
    this.removeAttribute('refocus')
    this.setAttribute('focus-blur-on', value)
  }

  /** @deprecated Use `focusBlur` (`focus-blur`). */
  get defocus(): number { return this.focusBlur }
  set defocus(value: number) {
    warnFocusRename('defocus')
    this.focusBlur = value
  }

  /** @deprecated Use `focusBlurOn = 'hover'` (`focus-blur-on="hover"`). */
  get refocus(): boolean { return this.focusBlurOn === 'hover' }
  set refocus(value: boolean) {
    warnFocusRename('refocus')
    this.removeAttribute('refocus')
    if (value)
      this.setAttribute('focus-blur-on', 'hover')
    else
      this.removeAttribute('focus-blur-on')
  }

  /**
   * `foreground` draws only what is nearer than `cutoff`; `flat` draws the whole photo
   * moving in lockstep with it; `background` draws the rest, with the foreground filled
   * in, moving less, so the subject separates from it. Stack `flat` or `background`, your
   * content, then `foreground` to tuck content behind the subject, like a lock-screen depth effect.
   */
  get layer(): ParallaxLayer { return parseEnum(this.getAttribute('layer'), LAYERS, DEFAULTS.layer) }
  set layer(value: ParallaxLayer) { this.setAttribute('layer', value) }

  /** Nearness threshold between `layer="foreground"` and `layer="background"` (0–1, default 0.6). */
  get cutoff(): number { return parseNumber(this.getAttribute('cutoff'), DEFAULTS.cutoff, 0, 1) }
  set cutoff(value: number) { this.setAttribute('cutoff', String(value)) }

  /**
   * How the current depth map was made and how long it took, and how many frames
   * have been drawn. A snapshot: read it again for fresh numbers.
   */
  get stats(): ParallaxStats {
    return { ...this.#stats }
  }

  /** Current lifecycle state; also reflected as the `data-state` attribute. */
  get state(): ParallaxState {
    return (this.dataset.state as ParallaxState | undefined) ?? 'static'
  }

  /**
   * Steer the effect yourself, with `x`/`y` in -1..1. Pass `null` to release
   * control. Works with any trigger; use `trigger="manual"` to ignore others.
   */
  setPointer(x: number | null, y = 0): void {
    this.#motion.setPointer(x, y)
  }

  /** Re-run depth estimation for the current image, bypassing the shared cache. */
  refresh(): void {
    this.#forceFresh = true
    this.#restart()
  }

  /** Start over with the current options (a new model or depth map). */
  #restart(): void {
    this.#lifecycle += 1
    this.#estimateToken += 1
    this.#estimatedKey = undefined
    this.#failedModel = undefined
    if (this.state === 'error' || this.state === 'unsupported')
      delete this.dataset.state
    this.#sync()
    if (this.#view && this.#active)
      void this.#estimate()
  }

  // ---- lifecycle -------------------------------------------------------------

  connectedCallback(): void {
    this.#lifecycle += 1
    this.#intersectionObserver = new IntersectionObserver((entries) => {
      this.#visible = entries.some(entry => entry.isIntersecting)
      this.#motion.setVisible(this.#visible)
      clearTimeout(this.#releaseTimer)
      if (this.#visible) {
        this.#sync()
        // Pick up the scroll position at once rather than on the next scroll.
        this.#motion.sampleScroll()
      }
      else {
        this.#releaseTimer = setTimeout(() => this.#hibernate(), RELEASE_DELAY)
      }
    }, { rootMargin: '200px' })
    this.#intersectionObserver.observe(this)
    configEvents.addEventListener('change', this.#onConfigChange)
    this.dataset.renderer = 'static'
    this.#syncMotionConfig()
    this.#motion.connect()
    this.#sync()
  }

  disconnectedCallback(): void {
    this.#lifecycle += 1
    this.#estimateToken += 1
    this.#estimatedKey = undefined
    this.#intersectionObserver?.disconnect()
    configEvents.removeEventListener('change', this.#onConfigChange)
    this.#motion.disconnect()
    this.#motion.setVisible(false)
    this.#visible = false
    clearTimeout(this.#releaseTimer)
    this.#stopLoop()
    this.#releaseView()
  }

  attributeChangedCallback(name: string, old: string | null, value: string | null): void {
    if ((IMG_ATTRIBUTES as readonly string[]).includes(name)) {
      if (value === null)
        this.#img.removeAttribute(name)
      else
        this.#img.setAttribute(name, value)
    }
    switch (name) {
      case 'width':
      case 'height':
        this.style.setProperty(`--_iap-${name}`, dimensionToCss(value))
        break
      case 'src':
      case 'srcset':
      case 'sizes':
        // Hide the previous result until the new image has its own depth.
        this.#estimateToken += 1
        this.#estimatedKey = undefined
        this.#hasDepth = false
        if (this.#active && this.#view) {
          this.#setState('loading')
        }
        else if (this.state === 'error') {
          // A new image deserves a new attempt.
          delete this.dataset.state
          this.#sync()
        }
        break
      case 'src-depth':
      case 'model':
        if (old !== value)
          this.#restart()
        break
      case 'resolution':
        if (this.#view && this.#active)
          void this.#estimate()
        break
      case 'cache-model':
      case 'cache-depth-map':
        // Only read on the next download or estimate.
        break
      case 'disabled':
        this.#sync()
        break
      case 'renderer':
        if (parseEnum(old, RENDERERS, DEFAULTS.renderer) !== this.renderer) {
          this.#stopLoop()
          this.#releaseView()
          this.#restart()
        }
        break
      case 'layer':
        if (this.#view && 'gpu' in this.#view)
          this.#requestRedraw()
        else if (old !== value)
          this.#restart()
        break
      case 'defocus':
        if (value !== null)
          warnFocusRename(name)
        this.#motion.configure({ focusBlur: this.#effectiveFocusBlur })
        break
      case 'focus-depth':
        this.#motion.configure({ focusDepth: this.focusDepth })
        break
      case 'focus-blur':
        this.#motion.configure({ focusBlur: this.#effectiveFocusBlur })
        break
      case 'refocus':
        if (value !== null)
          warnFocusRename(name)
        this.#onFocusBlurOnChange()
        break
      case 'focus-blur-on':
        this.#onFocusBlurOnChange()
        break
      case 'invert':
        if (value !== null)
          warnOnce('invert', '`invert` is deprecated: use `multiplier="-1"` (or `multiplier="-1 1"` to reverse one axis).')
        this.#motion.configure({ invert: this.invert })
        break
      case 'multiplier':
        this.#motion.configure({ multiplier: this.multiplier })
        break
      case 'idle':
        this.#motion.configure({ idle: this.idle })
        break
      case 'smoothing':
        this.#motion.configure({ smoothing: this.smoothing })
        break
      case 'trigger':
        for (const token of triggerTokens(value)) {
          if (token in DEPRECATED_TRIGGERS)
            warnOnce(`trigger ${token}`, `\`trigger="${token}"\` is deprecated: use ${DEPRECATED_TRIGGERS[token]}.`)
        }
        this.#motion.configure({ trigger: this.trigger })
        break
      case 'trigger-target':
        this.#motion.configure({ triggerTarget: this.triggerTarget })
        break
      case 'trigger-hover-target':
        this.#motion.configure({ triggerHoverTarget: this.triggerHoverTarget })
        break
      case 'trigger-scroll-target':
        this.#motion.configure({ triggerScrollTarget: this.triggerScrollTarget })
        break
      default:
        this.#requestRedraw()
    }
  }

  // ---- internals -------------------------------------------------------------

  get #effectiveFocusBlur(): number {
    return this.#view && 'webgl' in this.#view
      ? 0
      : this.focusBlur
  }

  #syncMotionConfig(): void {
    this.#motion.configure({
      trigger: this.trigger,
      triggerTarget: this.triggerTarget,
      triggerHoverTarget: this.triggerHoverTarget,
      triggerScrollTarget: this.triggerScrollTarget,
      multiplier: this.multiplier,
      invert: this.invert,
      idle: this.idle,
      smoothing: this.smoothing,
      focusDepth: this.focusDepth,
      focusBlur: this.#effectiveFocusBlur,
      focusBlurOn: this.focusBlurOn,
    })
  }

  #readLayout(): void {
    const view = this.#view
    if (!view)
      return
    if ('gpu' in view)
      view.viewport.readLayout()
    else
      view.readLayout()
  }

  /** Before there is depth, start in the right blur state rather than fading on the first frame. */
  #onFocusBlurOnChange(): void {
    const focusBlurOn = this.focusBlurOn
    if (!this.#hasDepth) {
      this.#motion.snapBlur(focusBlurOn === 'hover'
        ? 0
        : 1)
    }
    this.#motion.configure({ focusBlurOn })
  }

  get #isStatic(): boolean {
    return this.disabled || this.renderer === 'static'
  }

  get #active(): boolean {
    return this.isConnected && !this.#isStatic
  }

  get #allowWebGpu(): boolean {
    return this.renderer === 'auto' || this.renderer === 'webgpu'
  }

  get #canUseWebGL(): boolean {
    return window.isSecureContext && !!this.srcDepth && this.layer === 'image'
  }

  get #allowWebGL(): boolean {
    return (this.renderer === 'auto' || this.renderer === 'webgl') && this.#canUseWebGL
  }

  get #webglUnavailableReason(): string {
    if (!window.isSecureContext)
      return 'WebGL renderer requires a secure context.'
    if (!this.srcDepth)
      return 'WebGL renderer requires a precompiled depth map (src-depth).'
    return 'WebGL renderer only supports layer="image".'
  }

  get #modelOption(): DepthModelOption {
    return this.model ?? getDefaultModel()
  }

  get #modelCache(): ModelCache {
    return this.cacheModel ?? getModelCache()
  }

  get #depthMapCache(): DepthMapCache {
    return this.srcDepth
      ? 'none'
      : this.cacheDepthMap ?? getDepthMapCache()
  }

  /** Key of a model estimate for `url`, before the model is resolved (and the stored depth map's key). */
  #modelKey(url: string): string {
    return `${this.#modelName} ${this.resolution} ${url}`
  }

  /**
   * Whether a stored depth map (`cache-depth-map`) exists for the image, so the
   * element can start without loading the model. Waits for the image to load,
   * as its final URL decides the key.
   */
  async #hasStoredDepth(): Promise<boolean> {
    const cache = this.#depthMapCache
    if (cache === 'none' || this.#forceFresh)
      return false
    await imageSettled(this.#img)
    const url = this.#img.currentSrc || this.#img.src
    if (!url)
      return false
    return hasDepth(`stored ${this.#modelKey(url)}`) || !!await readDepthMap(cache, this.#modelKey(url))
  }

  /** Resolved URL of `src-depth`, or undefined to use a model. */
  get #depthUrl(): string | undefined {
    const value = this.srcDepth
    return value
      ? new URL(value, document.baseURI).href
      : undefined
  }

  get #modelName(): string {
    const option = this.#modelOption
    return typeof option === 'object'
      ? String(option.url)
      : option
  }

  #setState(state: ParallaxState, error?: unknown): void {
    const renderer: ParallaxActiveRenderer = state === 'ready' && this.#view
      ? ('webgl' in this.#view
          ? 'webgl'
          : 'webgpu')
      : 'static'
    this.#stats.renderer = renderer
    this.dataset.renderer = renderer
    if (this.dataset.state === state)
      return
    this.dataset.state = state
    if (state === 'ready') {
      this.dispatchEvent(new Event('parallax-ready'))
    }
    else if (state === 'error' || state === 'unsupported') {
      this.dispatchEvent(new CustomEvent<ParallaxErrorDetail>('parallax-error', {
        detail: { state, error },
      }))
    }
  }

  /** Reconcile with the current flags: start, resume, or fall back to a plain image. */
  #sync(): void {
    if (!this.isConnected)
      return
    if (this.#isStatic) {
      this.#stopLoop()
      this.#releaseView()
      this.#motion.reset()
      this.#writePointerVars()
      this.#setState('static')
      return
    }
    if (this.#view && 'webgl' in this.#view && !this.#allowWebGL) {
      this.#stopLoop()
      this.#releaseView()
    }
    if (this.#view && 'gpu' in this.#view && !this.#allowWebGpu) {
      this.#stopLoop()
      this.#releaseView()
    }
    if (this.renderer === 'webgl' && !this.#canUseWebGL) {
      this.#setState('unsupported', new Error(this.#webglUnavailableReason))
      return
    }
    if ((!this.#allowWebGpu || !hasWebGpu()) && !this.#allowWebGL) {
      warnWebGpuUnavailable()
      this.#setState('unsupported', new Error('WebGPU is not available.'))
      return
    }
    if (!this.#visible || (!this.srcDepth && this.#failedModel === this.#modelName))
      return
    if (this.#view) {
      if (this.#hasDepth) {
        this.#setState('ready')
        this.#requestRedraw()
      }
      else if (this.state !== 'error') {
        void this.#estimate()
      }
      return
    }
    // An image that failed stays plain until its source changes or `refresh()`.
    if (this.state === 'error')
      return
    const lifecycle = this.#lifecycle
    if (this.#starting !== lifecycle) {
      this.#starting = lifecycle
      void this.#start(lifecycle).finally(() => {
        if (this.#starting === lifecycle)
          this.#starting = undefined
      })
    }
  }

  /** A pending renderer may finish after its options or visibility changed. */
  #canStart(lifecycle: number): boolean {
    if (lifecycle !== this.#lifecycle || !this.isConnected)
      return false
    if (!this.#visible || this.#isStatic) {
      this.#setState('static')
      return false
    }
    return true
  }

  /** Start the renderer and load depth for the current image. */
  async #start(lifecycle: number): Promise<void> {
    const modelName = this.#modelName
    this.#setState('loading')
    // A stored depth map renders like a precompiled one: no model to load.
    const precompiled = !!this.srcDepth || await this.#hasStoredDepth()
    if (!this.#canStart(lifecycle))
      return
    if (this.#allowWebGpu) {
      try {
        if (!hasWebGpu())
          throw new Error('WebGPU is not available.')
        const gpu = precompiled
          ? await getRenderGpu()
          : (await getModelSession(this.#modelOption, this.#modelCache)).gpu
        if (!this.#canStart(lifecycle))
          return
        const viewport = createParallaxViewport(gpu, this.#canvas, {
          host: this,
          dpr: [1, 2],
          alphaMode: 'premultiplied',
          onResize: () => this.#requestRedraw(),
        })
        try {
          this.#view = {
            gpu,
            viewport,
            pipeline: createParallaxPipeline(gpu),
          }
        }
        catch (error) {
          viewport.dispose()
          throw error
        }
      }
      catch (error) {
        if (!this.#canStart(lifecycle))
          return
        if (!this.#allowWebGL) {
          if (!precompiled)
            this.#failedModel = modelName
          this.#setState('unsupported', error)
          return
        }
      }
    }
    if (!this.#view) {
      if (!this.#allowWebGL) {
        this.#setState('unsupported', new Error(this.#webglUnavailableReason))
        return
      }
      try {
        const { createWebGLRenderer } = await import('./webgl')
        if (!this.#canStart(lifecycle))
          return
        // A canvas that acquired a WebGPU context cannot switch to WebGL.
        const canvas = this.#freshCanvas()
        const webgl = createWebGLRenderer(canvas)
        this.#view = observeWebGLView(this, webgl, () => this.#requestRedraw())
        canvas.addEventListener('webglcontextlost', () => {
          if (this.#canvas !== canvas)
            return
          this.#stopLoop()
          this.#releaseView()
          this.#setState('unsupported', new Error('WebGL context lost.'))
        }, { once: true })
      }
      catch (error) {
        if (this.#canStart(lifecycle))
          this.#setState('unsupported', error)
        return
      }
    }
    this.#motion.configure({ focusBlur: this.#effectiveFocusBlur })
    void this.#estimate()
  }

  async #estimate(): Promise<void> {
    const view = this.#view
    if (!view || !this.#active)
      return
    // Still loading (e.g. `loading="lazy"` not yet in range, or a new `srcset` candidate):
    // wait for `load`, so the estimate uses the source the browser actually picked
    // and does not fetch ahead of the browser's own lazy loading.
    if (!this.#img.complete) {
      if (!this.#hasDepth)
        this.#setState('loading')
      return
    }
    const url = this.#img.currentSrc || this.#img.src
    if (!url) {
      this.#setState('static')
      return
    }
    let depthUrl: string | undefined
    try {
      depthUrl = this.#depthUrl
    }
    catch (error) {
      this.#hasDepth = false
      this.#setState('error', error)
      return
    }
    const modelName = this.#modelName
    const resolution = this.resolution
    const key = depthUrl
      ? `depth ${depthUrl} ${url}`
      : this.#modelKey(url)
    if (key === this.#estimatedKey)
      return
    this.#estimatedKey = key
    const token = ++this.#estimateToken
    const stale = (): boolean => token !== this.#estimateToken || this.#view !== view
    // Keep showing the previous depth while only the model or resolution changes.
    if (!this.#hasDepth)
      this.#setState('loading')

    // A depth map stored on an earlier visit (`cache-depth-map`) skips the model.
    const depthMapCache = this.#depthMapCache
    const storedKey = `stored ${key}`
    let stored: StoredDepthMap | undefined
    let useStored = false
    if (!depthUrl && depthMapCache !== 'none') {
      if (this.#forceFresh) {
        forgetDepth(storedKey)
      }
      else if (hasDepth(storedKey)) {
        useStored = true
      }
      else {
        stored = await readDepthMap(depthMapCache, key)
        if (stale())
          return
        useStored = !!stored
      }
    }

    let session: ModelSession | undefined
    if (!depthUrl && !useStored) {
      try {
        session = await getModelSession(this.#modelOption, this.#modelCache)
      }
      catch (error) {
        if (stale())
          return
        this.#estimatedKey = undefined
        this.#failedModel = modelName
        this.#hasDepth = false
        this.#setState('unsupported', error)
        return
      }
      if (stale())
        return
      // A view made for a precompiled map may live on a device the model cannot write to.
      if (!('gpu' in view) || session.gpu !== view.gpu) {
        this.#estimatedKey = undefined
        this.#releaseView()
        this.#sync()
        return
      }
    }

    // Shared by every element showing this image, so it is estimated once.
    const cacheKey = session
      ? `${session.key} ${resolution} ${url}`
      : useStored
        ? storedKey
        : key
    if (this.#forceFresh) {
      this.#forceFresh = false
      forgetDepth(cacheKey)
    }
    // Set when this element makes the depth map itself, rather than reusing one.
    let made: { source: ParallaxDepthSource, time: number } | undefined
    const timed = async (source: ParallaxDepthSource, work: () => Promise<CachedDepth>): Promise<CachedDepth> => {
      const start = performance.now()
      const result = await work()
      // Include the GPU work, not just submitting it.
      if ('gpu' in view)
        await view.gpu.device.gpu.queue.onSubmittedWorkDone().catch(() => {})
      made = { source, time: performance.now() - start }
      return result
    }
    try {
      const result = await getDepth(cacheKey, () => {
        if (session) {
          return this.#withSource(url, source => timed('model', async () => {
            const result = await estimateDepth(session, source, resolution)
            if (depthMapCache !== 'none') {
              readModelDepth(result)
                .then(map => writeDepthMap(depthMapCache, key, map))
                .catch(() => {})
            }
            return result
          }))
        }
        if (useStored) {
          return this.#withSource(url, source => timed('stored', async () => {
            const map = stored ?? await readDepthMap(depthMapCache, key)
            if (!map)
              throw new Error('[img-auto-parallax] the stored depth map is gone.')
            return {
              kind: 'precompiled',
              frame: readStored(source, map),
            }
          }))
        }
        // Fetch the map alongside the image.
        const depthMap = loadImage(depthUrl!)
        depthMap.catch(() => {})
        return this.#withSource(url, source => timed('precompiled', async () => ({
          kind: 'precompiled',
          frame: readPrecompiled(source, await depthMap),
        })))
      })
      if (stale())
        return
      if (isDisposed(result)) {
        // Evicted before this element got to it: ask again.
        this.#estimatedKey = undefined
        return this.#estimate()
      }
      applyDepth(view, result)
      this.#hasDepth = true
      this.#stats.depthSource = made?.source ?? 'shared'
      this.#stats.depthTime = made?.time ?? null
      this.#draw(view, this.#motion.peek())
    }
    catch (error) {
      if (stale())
        return
      this.#estimatedKey = undefined
      this.#hasDepth = false
      console.warn(depthUrl
        ? `[img-auto-parallax] showing a plain image; could not use depth map ${depthUrl}:`
        : `[img-auto-parallax] showing a plain image for ${url}:`, error)
      this.#setState('error', error)
      return
    }
    if (this.#isStatic) {
      this.#setState('static')
    }
    else {
      this.#setState('ready')
      this.#requestRedraw()
    }
  }

  /**
   * Run `use` on the pixels of `url`: a snapshot of the visible <img> when they are
   * readable (same origin, or a `crossorigin` the server allowed), so the image is not
   * downloaded twice; otherwise a CORS-enabled copy.
   */
  async #withSource<T>(url: string, use: (source: CanvasImageSource) => Promise<T>): Promise<T> {
    const img = this.#img
    let bitmap: ImageBitmap | undefined
    if (img.complete && img.naturalWidth > 0 && (img.currentSrc || img.src) === url) {
      try {
        // A snapshot, so a `src` change while the estimate is queued cannot swap the pixels.
        bitmap = await createImageBitmap(img)
        if (!isReadable(bitmap)) {
          bitmap.close()
          bitmap = undefined
        }
      }
      catch {
        bitmap = undefined
      }
    }
    try {
      return await use(bitmap ?? await loadImage(url))
    }
    finally {
      bitmap?.close()
    }
  }

  /** Out of view for a while: free the GPU resources; they are rebuilt on the way back. */
  #hibernate(): void {
    if (this.#visible || !this.#view)
      return
    this.#stopLoop()
    this.#estimateToken += 1
    this.#releaseView()
    if (this.state === 'loading' || this.state === 'ready')
      this.#setState('static')
  }

  #releaseView(): void {
    const view = this.#view
    this.#view = undefined
    this.#hasDepth = false
    this.#estimatedKey = undefined
    this.#stats.renderer = 'static'
    this.dataset.renderer = 'static'
    if (!view)
      return
    if ('webgl' in view) {
      this.#freshCanvas()
      view.dispose()
      return
    }
    try {
      view.pipeline.dispose()
    }
    catch {}
    try {
      view.viewport.dispose()
    }
    catch {}
  }

  #freshCanvas(): HTMLCanvasElement {
    const canvas = this.#canvas.cloneNode(false) as HTMLCanvasElement
    this.#canvas.replaceWith(canvas)
    this.#canvas = canvas
    return canvas
  }

  #draw(view: RenderView, motion: ParallaxMotionFrame): void {
    this.#stats.frames += 1
    const contentSize = [this.#img.naturalWidth, this.#img.naturalHeight] as const
    const params = {
      pointer: motion.pointer,
      strength: this.strength,
      focus: this.focusDepth,
      zoom: this.zoom,
      depthView: this.view === 'depth',
      fit: 'webgl' in view
        ? view.fitTransform(contentSize)
        : view.viewport.fitTransform(contentSize),
    }
    if ('webgl' in view) {
      view.webgl.draw(params)
      return
    }
    view.pipeline.draw(view.viewport.surface, {
      ...params,
      blur: this.focusBlur * motion.blur,
      focusPoint: motion.focusPoint,
      follow: motion.follow,
      dt: motion.dt,
      layer: LAYER_INDEX[this.layer],
      cutoff: this.cutoff,
    })
  }

  /** Expose the smoothed pointer to CSS, for your own effects. */
  #writePointerVars(): void {
    const [x, y] = this.#motion.pointer
    this.style.setProperty('--img-auto-parallax-x', x.toFixed(4))
    this.style.setProperty('--img-auto-parallax-y', y.toFixed(4))
    this.toggleAttribute('data-active', this.#motion.engaged)
  }

  #requestRedraw(): void {
    this.#dirty = true
    if (this.#raf !== undefined || !this.#view || !this.#hasDepth || this.#isStatic)
      return
    this.#raf = requestAnimationFrame(this.#tick)
  }

  #stopLoop(): void {
    if (this.#raf !== undefined)
      cancelAnimationFrame(this.#raf)
    this.#raf = undefined
    this.#motion.pauseClock()
  }

  #tick = (now: number): void => {
    this.#raf = undefined
    const view = this.#view
    if (!view || !this.#hasDepth || this.#isStatic) {
      this.#motion.pauseClock()
      return
    }
    const motion = this.#motion.step(now)
    if (!motion.active && !this.#dirty)
      return
    this.#dirty = false
    try {
      this.#draw(view, motion)
      this.#writePointerVars()
    }
    catch (error) {
      console.warn('[img-auto-parallax] draw failed, showing a plain image:', error)
      this.#releaseView()
      this.#setState('error', error)
      return
    }
    if (motion.active)
      this.#raf = requestAnimationFrame(this.#tick)
  }

  #onConfigChange = (): void => {
    if (this.model === null)
      this.#restart()
  }

  #onPointerDown = (event: PointerEvent): void => {
    this.#lastPointerTouch = event.pointerType !== 'mouse'
  }

  // Dragging the photo out of the page fights the parallax (Firefox ignores the CSS hint).
  #onDragStart = (event: DragEvent): void => {
    if (this.state === 'ready')
      event.preventDefault()
  }

  // Long-press opens the image menu on Android; keep right-click (Save image…) on desktop.
  #onContextMenu = (event: MouseEvent): void => {
    if (this.state === 'ready' && this.#lastPointerTouch)
      event.preventDefault()
  }
}

/** Pair a WebGL renderer with layout observation and `object-fit` / `object-position` mapping. */
function observeWebGLView(host: HTMLElement, webgl: WebGLRenderer, onResize: () => void): WebGLView {
  let box: [number, number] = [0, 0]
  let fit: ObjectFit = 'fill'
  let position: ObjectPosition = CENTRED

  const readLayout = (): void => {
    const style = getComputedStyle(host)
    const computedFit = style.objectFit as ObjectFit
    fit = OBJECT_FITS.includes(computedFit)
      ? computedFit
      : 'fill'
    position = parseObjectPosition(style.objectPosition)
  }

  const measure = (): void => {
    const width = host.offsetWidth
    const height = host.offsetHeight
    box = [width, height]
    if (width > 0 && height > 0)
      webgl.resize([width, height])
    readLayout()
    onResize()
  }

  const resizeObserver = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(() => measure())
    : undefined
  resizeObserver?.observe(host)
  measure()

  return {
    webgl,
    readLayout,
    fitTransform(contentSize) {
      return fitTransform(fit, box, contentSize, position)
    },
    dispose() {
      resizeObserver?.disconnect()
      webgl.dispose()
    },
  }
}

/** Hand a shared depth result to this element's pipeline. */
function applyDepth(view: RenderView, result: CachedDepth): void {
  if ('webgl' in view) {
    if (result.kind !== 'precompiled')
      throw new Error('WebGL requires a precompiled depth map.')
    view.webgl.setDepth(result.frame)
  }
  else if (result.kind === 'model') {
    view.pipeline.update(result.depth, result.model, result.frame)
  }
  else {
    view.pipeline.setNearness(result.frame)
  }
}

function parseCache<T extends string>(value: string | null, allowed: readonly T[]): T | null {
  return allowed.includes(value as T)
    ? value as T
    : null
}

/** Resolves once the image has loaded or failed (or has nothing to load). */
function imageSettled(img: HTMLImageElement): Promise<void> {
  if (img.complete)
    return Promise.resolve()
  return new Promise((resolve) => {
    img.addEventListener('load', () => resolve(), { once: true })
    img.addEventListener('error', () => resolve(), { once: true })
  })
}

/** Whether a canvas may read the pixels (drawing a cross-origin image without CORS taints it). */
function isReadable(source: CanvasImageSource): boolean {
  // A fresh canvas each time: once tainted, a canvas stays tainted.
  const canvas = new OffscreenCanvas(1, 1)
  const context = canvas.getContext('2d')
  if (!context)
    return false
  try {
    context.drawImage(source, 0, 0, 1, 1)
    context.getImageData(0, 0, 1, 1)
    return true
  }
  catch {
    return false
  }
}

/**
 * A CORS-enabled copy of an image, for when the visible <img> is not readable:
 * it keeps the page's own loading behaviour (no `crossorigin` forced on it).
 */
async function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.decoding = 'async'
  image.src = url
  await image.decode()
  return image
}

function warnFocusRename(name: string): void {
  warnOnce(name, name === 'defocus'
    ? '`defocus` is deprecated: use `focus-blur` (the `focusBlur` property).'
    : '`refocus` is deprecated: use `focus-blur-on="hover"` (the `focusBlurOn` property).')
}

const warned = new Set<string>()
/** Warn once per page about `key`. */
function warnOnce(key: string, message: string): void {
  if (warned.has(key))
    return
  warned.add(key)
  console.warn(`[img-auto-parallax] ${message}`)
}

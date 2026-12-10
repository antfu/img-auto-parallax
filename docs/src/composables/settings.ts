import type { DepthModelPreset, ParallaxFocusBlurOn, ParallaxIdle, ParallaxRendererOption, ParallaxTrigger, ParallaxZoom } from 'img-auto-parallax'
import { DEFAULT_MODEL, DEFAULTS, MODEL_PRESETS } from 'img-auto-parallax'
import { computed, reactive } from 'vue'

export interface Settings {
  renderer: ParallaxRendererOption
  model: DepthModelPreset
  depthView: boolean
  strength: number
  focusDepth: number
  zoom: ParallaxZoom
  smoothing: number
  resolution: number
  trigger: ParallaxTrigger
  /** What hover and scroll follow: this image, or the whole page. */
  triggerTarget: 'self' | 'document'
  idle: ParallaxIdle
  /** `multiplier` per axis; 0 keeps that axis still. */
  multiplierX: number
  multiplierY: number
  disabled: boolean
  focusBlur: number
  focusBlurOn: ParallaxFocusBlurOn
  /** Playground only: use its build-time depth map instead of running a model. */
  precompiled: boolean
  /** Playground only: reuse a depth map already made for this image instead of making it again. */
  reuseDepth: boolean
}

/** The library's own defaults: snippets only list what differs. */
const LIBRARY_DEFAULTS: Readonly<Settings> = {
  renderer: DEFAULTS.renderer,
  model: DEFAULT_MODEL,
  depthView: false,
  strength: DEFAULTS.strength,
  focusDepth: DEFAULTS.focusDepth,
  zoom: DEFAULTS.zoom,
  smoothing: DEFAULTS.smoothing,
  resolution: DEFAULTS.resolution,
  trigger: DEFAULTS.trigger,
  triggerTarget: 'self',
  idle: DEFAULTS.idle,
  multiplierX: 1,
  multiplierY: 1,
  disabled: false,
  focusBlur: DEFAULTS.focusBlur,
  focusBlurOn: DEFAULTS.focusBlurOn,
  precompiled: false,
  reuseDepth: true,
}

/** How every demo on the page looks: gentle drift, slower easing, light focus that clears when you look away. */
const DEMO = {
  idle: 'sway',
  smoothing: 300,
  focusBlur: 0.4,
  focusBlurOn: 'hover',
} as const

/** What the playground starts with, and resets to: the demo look. */
const PLAYGROUND_DEFAULTS: Readonly<Settings> = {
  ...LIBRARY_DEFAULTS,
  ...DEMO,
  // Make the depth map again on every change, so the timing shown is fresh.
  reuseDepth: false,
}

/** The playground's settings, bound to its own <img-auto-parallax> only. */
export const settings = reactive<Settings>({ ...PLAYGROUND_DEFAULTS })

export function usesTouchInput(): boolean {
  return window.matchMedia('(hover: none) and (pointer: coarse)').matches
}

export function resetSettings(): void {
  Object.assign(settings, PLAYGROUND_DEFAULTS, {
    precompiled: usesTouchInput(),
  })
}

/** Every other image on the page: the demo look. Spread and override per instance. */
// Kebab-case attribute names, so the prerendered page carries them before it hydrates.
export const pageProps = {
  'idle': DEMO.idle,
  'smoothing': DEMO.smoothing,
  'focus-blur': DEMO.focusBlur,
  'focus-blur-on': DEMO.focusBlurOn,
} as const

/**
 * The build-time depth map for a bundled image (`sheep.jpg` → `sheep.depth.png`).
 * Every image on the page uses one, except the playground, which follows its
 * toggle. Uploads have none, so they fall back to the model.
 */
export function depthFor(src: string): string | undefined {
  if (!src.startsWith('/images/'))
    return undefined
  return src.replace(/\.(?:jpe?g|png)$/i, '.depth.png')
}

/** The playground's properties, for `<img-auto-parallax v-bind="parallaxProps">`. */
export const parallaxProps = computed(() => ({
  renderer: settings.renderer,
  model: settings.model,
  view: settings.depthView ? 'depth' : 'image',
  strength: settings.strength,
  focusDepth: settings.focusDepth,
  zoom: settings.zoom,
  smoothing: settings.smoothing,
  resolution: settings.resolution,
  trigger: settings.trigger,
  triggerTarget: settings.triggerTarget,
  idle: settings.idle,
  // A string rather than an object, so the prerendered attribute is meaningful too.
  multiplier: `${settings.multiplierX} ${settings.multiplierY}`,
  disabled: settings.disabled,
  focusBlur: settings.focusBlur,
  focusBlurOn: settings.focusBlurOn,
}))

/** Attributes that differ from the library defaults, in HTML form. */
export const changedAttributes = computed(() => {
  const out: [name: string, value: string | true][] = []
  const add = (name: string, value: unknown, fallback: unknown): void => {
    if (value === fallback || value === false)
      return
    out.push([
      name,
      value === true
        ? true
        : String(value),
    ])
  }
  add('renderer', settings.renderer, LIBRARY_DEFAULTS.renderer)
  add('model', settings.model, LIBRARY_DEFAULTS.model)
  add('strength', settings.strength, LIBRARY_DEFAULTS.strength)
  add('focus-depth', settings.focusDepth, LIBRARY_DEFAULTS.focusDepth)
  add('zoom', settings.zoom, LIBRARY_DEFAULTS.zoom)
  add('focus-blur', settings.focusBlur, LIBRARY_DEFAULTS.focusBlur)
  add('focus-blur-on', settings.focusBlurOn, LIBRARY_DEFAULTS.focusBlurOn)
  add('smoothing', settings.smoothing, LIBRARY_DEFAULTS.smoothing)
  add('resolution', settings.resolution, LIBRARY_DEFAULTS.resolution)
  add('trigger', settings.trigger, LIBRARY_DEFAULTS.trigger)
  add('trigger-target', settings.triggerTarget, LIBRARY_DEFAULTS.triggerTarget)
  add('idle', settings.idle, LIBRARY_DEFAULTS.idle)
  add('view', settings.depthView ? 'depth' : 'image', 'image')
  add('multiplier', settings.multiplierX === settings.multiplierY
    ? String(settings.multiplierX)
    : `${settings.multiplierX} ${settings.multiplierY}`, '1')
  add('disabled', settings.disabled, false)
  return out
})

// ---- model downloads -----------------------------------------------------------

interface Download {
  label: string
  loaded: number
  total?: number
}

const downloads = reactive(new Map<string, Download>())

const labels = new Map(
  Object.values(MODEL_PRESETS)
    .flatMap(spec => [
      spec,
      ...(spec.fallback
        ? [spec.fallback]
        : []),
    ])
    .map(spec => [
      String(spec.url),
      spec.label ?? String(spec.url),
    ]),
)

export function trackProgress({ url, loaded, total }: { url: string, loaded: number, total?: number }): void {
  downloads.set(url, { label: labels.get(url) ?? url.split('/').pop() ?? url, loaded, total })
}

/** Download progress of the active model, while it is downloading. */
export const activeDownload = computed(() => {
  for (const download of downloads.values()) {
    if (!download.total || download.loaded < download.total)
      return download
  }
  return undefined
})

// Clear progress once a model is ready (the last chunk does not always land on `total`).

/** Forget finished downloads (the last chunk does not always land on `total`). */
export function clearDownloads(): void {
  downloads.clear()
}

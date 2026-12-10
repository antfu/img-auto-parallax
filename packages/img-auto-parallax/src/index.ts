import { ImgAutoParallaxElement } from './element'

export { DEFAULTS, ImgAutoParallaxElement } from './element'
export { getGyroPermission, onGyroPermissionChange, prefersGyro, requestGyroPermission } from './gyro'
export { DEFAULT_MODEL, listModels, MODEL_PRESETS, registerModel } from './models'
export { configure, hasWebGpu, isSupported, preload } from './runtime'
export { clearCache } from './storage'
export type { DepthMapCache, DepthModelOption, DepthModelPreset, DepthModelSpec, GyroPermission, ImgAutoParallaxConfig, ImgAutoParallaxEventMap, ModelCache, ModelProgress, ParallaxActiveRenderer, ParallaxAxes, ParallaxDepthSource, ParallaxErrorDetail, ParallaxFocusBlurOn, ParallaxIdle, ParallaxLayer, ParallaxMultiplier, ParallaxMultiplierOptions, ParallaxOptions, ParallaxRendererOption, ParallaxSource, ParallaxState, ParallaxStats, ParallaxTrigger, ParallaxTriggerTarget, ParallaxView, ParallaxZoom } from './types'

export const DEFAULT_TAG = 'img-auto-parallax'

/**
 * Register the custom element (idempotent). Pass a different tag to avoid
 * clashes; each tag gets its own subclass, as custom elements require.
 */
export function defineImgAutoParallax(tag: string = DEFAULT_TAG): CustomElementConstructor {
  const existing = customElements.get(tag)
  if (existing)
    return existing
  const ctor = tag === DEFAULT_TAG
    ? ImgAutoParallaxElement
    : class extends ImgAutoParallaxElement {}
  customElements.define(tag, ctor)
  return ctor
}

declare global {
  interface HTMLElementTagNameMap {
    'img-auto-parallax': ImgAutoParallaxElement
  }
}

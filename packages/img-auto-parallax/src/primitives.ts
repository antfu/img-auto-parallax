// Low-level, source-agnostic primitives for applying depth parallax to any
// visual source: <img>, <video>, WebGPU textures, or DOM-in-Canvas.

export { nearnessToRgba, normalizeDepth, rgbaToNearness } from './depth-map'
export { createDepthProcessor } from './depth-processor'
export { CENTRED, fitTransform, parseObjectPosition } from './fit'
export { getGyroPermission, onGyroPermissionChange, prefersGyro, requestGyroPermission } from './gyro'
export { DEFAULT_MODEL, listModels, MODEL_PRESETS, registerModel, resolveModel } from './models'
export { createParallaxMotion } from './motion'
export { parseMultiplier, resolveMultiplier, stringifyMultiplier } from './multiplier'
export { createParallaxPipeline } from './pipeline'
export { createModelPreprocessor, fitWithin, inferenceSize, MAX_COLOUR_SIDE, readNearnessImage, sourceSize } from './preprocess'
export { createParallaxRenderer, LAYER_INDEX } from './renderer'
export { configure, getModelSession, getRenderGpu, hasWebGpu, isSupported, preload } from './runtime'
export { resolveTrigger } from './trigger'
export type {
  ColourSource,
  ColourUploadOptions,
  DepthData,
  DepthModelOption,
  DepthModelPreset,
  DepthModelSpec,
  DepthProcessor,
  DepthRefineOptions,
  EstimateOptions,
  FitTransform,
  GyroPermission,
  ImgAutoParallaxConfig,
  ModelProgress,
  ModelSession,
  ObjectFit,
  ObjectPosition,
  ParallaxAxes,
  ParallaxDrawParams,
  ParallaxFocusBlurOn,
  ParallaxIdle,
  ParallaxLayer,
  ParallaxMotion,
  ParallaxMotionFrame,
  ParallaxMotionOptions,
  ParallaxMultiplier,
  ParallaxMultiplierOptions,
  ParallaxPipeline,
  ParallaxRenderer,
  ParallaxSource,
  ParallaxTrigger,
  ParallaxTriggerTarget,
  ParallaxView,
  ParallaxViewport,
  ParallaxViewportOptions,
  ParallaxZoom,
  PrecompiledFrame,
  PreparedFrame,
  PreparedModelInput,
  ResolvedTrigger,
  RgbaSource,
} from './types'
export { createParallaxViewport } from './viewport'

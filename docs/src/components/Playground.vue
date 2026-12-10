<script setup lang="ts">
import type { ImgAutoParallaxElement, ParallaxActiveRenderer, ParallaxRendererOption, ParallaxState } from 'img-auto-parallax'
import type { Code } from '../code'
import { Carousel, CarouselContent, CarouselIndicator, CarouselIndicatorGroup, CarouselItem, CarouselViewport } from '@ui-sdk/vue/carousel'
import { FileInput, FileInputDropzone, FileInputTrigger } from '@ui-sdk/vue/file-input'
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from '@ui-sdk/vue/tabs'
import { MODEL_PRESETS } from 'img-auto-parallax'
import { computed, onMounted, ref, watch } from 'vue'
import { code } from '../code'
import { activeDownload, changedAttributes, clearDownloads, depthFor, parallaxProps, resetSettings, settings, usesTouchInput } from '../composables/settings'
import { photos } from '../gallery'
import CodeBlock from './CodeBlock.vue'
import ChoiceControl from './controls/ChoiceControl.vue'
import RangeControl from './controls/RangeControl.vue'
import SwitchControl from './controls/SwitchControl.vue'
import ToggleControl from './controls/ToggleControl.vue'

interface PlaygroundImage {
  src: string
  alt: string
  name: string
  size?: readonly [number, number]
}

const images = ref<PlaygroundImage[]>([
  photos.blossoms,
  photos['lantern-alley'],
  photos.umbrellas,
  photos['train-window'],
  photos.sheep,
  photos['temple-path'],
  photos['stockholm-metro'],
])
const page = ref(1)
const current = computed(() => images.value[page.value - 1]!)

// ---- uploads --------------------------------------------------------------------

const files = ref<File[]>([])
function onFiles(next: File[]): void {
  files.value = next
  const file = next.at(-1)
  if (!file)
    return
  const src = URL.createObjectURL(file)
  const probe = new Image()
  probe.onload = () => {
    const image: PlaygroundImage = {
      src,
      alt: file.name,
      name: file.name,
      size: [probe.naturalWidth, probe.naturalHeight],
    }
    images.value = [image, ...images.value]
    page.value = 1
  }
  probe.src = src
}

// ---- element state ----------------------------------------------------------------

const subjects = ref<ImgAutoParallaxElement[]>([])
const subject = computed(() => subjects.value[0])
const state = ref<ParallaxState>('static')
const activeRenderer = ref<ParallaxActiveRenderer>('static')
const touchInput = ref(false)
onMounted(() => {
  touchInput.value = usesTouchInput()
  if (touchInput.value)
    settings.precompiled = true
})

const downloadPercent = computed(() => {
  const download = activeDownload.value
  return download?.total
    ? Math.round((download.loaded / download.total) * 100)
    : undefined
})

// ---- options ------------------------------------------------------------------------

const modelOptions = (Object.keys(MODEL_PRESETS) as (keyof typeof MODEL_PRESETS)[]).map(name => ({
  value: name,
  label: name,
  description: `${MODEL_PRESETS[name].label} · ${Math.round((MODEL_PRESETS[name].bytes ?? 0) / 1e6)} MB · ${typeof MODEL_PRESETS[name].url === 'string'
    ? 'downloaded on demand'
    : 'bundled'}`,
}))
/** Uploads have no precompiled map, so they always use the model. */
const precompiledAvailable = computed(() => !!depthFor(current.value.src))
const usingPrecompiled = computed(() => settings.precompiled && precompiledAvailable.value)
/** The switch reads off (and is locked) for uploads, keeping the choice for the bundled photos. */
const precompiledSwitch = computed({
  get: () => usingPrecompiled.value,
  set: (value: boolean) => (settings.precompiled = value),
})

// ---- stats --------------------------------------------------------------------------

const DEPTH_VERBS = {
  model: 'estimated in',
  precompiled: 'loaded in',
  stored: 'restored in',
} as const
const depthLabel = ref<string>()
const fps = ref<number>()
watch(subject, (element, _previous, onCleanup) => {
  depthLabel.value = fps.value = undefined
  if (!element)
    return
  const update = (): void => {
    state.value = element.state
    activeRenderer.value = element.stats.renderer
    if (element.state === 'ready')
      clearDownloads()
  }
  const observer = new MutationObserver(update)
  observer.observe(element, {
    attributes: true,
    attributeFilter: ['data-state', 'data-renderer'],
  })
  update()

  let last: { frames: number, at: number } | undefined
  /** A `refresh()` is under way: stats still describe the reused map until it lands. */
  let refreshing = false
  const statsTimer = setInterval(() => {
    if (element.state !== 'ready') {
      depthLabel.value = fps.value = last = undefined
      refreshing = false
      return
    }
    const { depthSource, depthTime, frames } = element.stats
    const reused = depthSource === 'shared' || depthSource === 'stored'
    if (!reused)
      refreshing = false
    // With reuse off, a reused map (from the shared cache or `cache-depth-map`) is made
    // again. Reusing is instant, so this never runs two estimates at once.
    if (reused && !settings.reuseDepth && !refreshing) {
      refreshing = true
      element.refresh()
    }
    depthLabel.value = refreshing
      ? 'estimating depth…'
      : depthSource === 'shared' || depthSource === null || depthTime === null
        ? 'depth reused'
        : `depth ${DEPTH_VERBS[depthSource]} ${Math.round(depthTime)} ms`
    const at = performance.now()
    // Frames drawn per second since the last sample; 0 while the image is still.
    fps.value = last
      ? Math.round((frames - last.frames) / ((at - last.at) / 1000))
      : undefined
    last = { frames, at }
  }, 500)
  onCleanup(() => {
    observer.disconnect()
    clearInterval(statsTimer)
  })
}, { flush: 'post' })

const statusLabel = computed(() => {
  const precompiled = usingPrecompiled.value
  switch (state.value) {
    case 'ready': return precompiled
      ? `precompiled depth · ${activeRenderer.value}`
      : `running · ${activeRenderer.value}`
    case 'loading': return precompiled ? 'loading depth map' : 'loading model'
    case 'unsupported':
      return settings.renderer === 'webgl' && !precompiled
        ? 'webgl needs precompiled map · static'
        : 'depth unavailable · static'
    case 'error': return 'depth unavailable · static'
    default: return settings.disabled || settings.renderer === 'static'
      ? 'static · plain <img>'
      : 'waiting · static'
  }
})

/** Selecting `webgl` turns on the precompiled map when available so it renders immediately. */
const rendererModel = computed<ParallaxRendererOption>({
  get: () => settings.renderer,
  set(value) {
    settings.renderer = value
    if (value === 'webgl' && precompiledAvailable.value)
      settings.precompiled = true
  },
})

const rendererOptions = [
  { value: 'auto' as const, label: 'auto', description: 'Uses WebGPU when available, falling back to WebGL for precompiled depth maps.' },
  { value: 'webgpu' as const, label: 'webgpu', description: 'WebGPU only; stays static if WebGPU is unavailable.' },
  { value: 'webgl' as const, label: 'webgl', description: 'WebGL only; requires a precompiled depth map (src-depth).' },
  { value: 'static' as const, label: 'static', description: 'Plain <img> with no GPU work.' },
]

/** Shown on the model and resolution hints while the precompiled map stands in for them. */
const PRECOMPILED_NOTE = ' Ignored while using the precompiled map, which was generated with depth-anything at 518 px.'
/** Shown on WebGPU-only controls while WebGL is rendering. */
const WEBGL_NOTE = ' Requires WebGPU.'
const usingWebGL = computed(() => activeRenderer.value === 'webgl')
// `manual` needs your own code, so it is left out; none pressed is `auto`.
const TRIGGER_WORDS = ['hover', 'gyro', 'scroll'] as const
type TriggerWord = (typeof TRIGGER_WORDS)[number]
const triggerOptions = [
  { value: 'hover' as const, label: 'hover', description: 'Tracks pointer movement over the image, or across the whole page when trigger-target is document.' },
  { value: 'gyro' as const, label: 'gyro', description: 'Tracks device tilt. Prompts for motion permission on iOS.' },
  { value: 'scroll' as const, label: 'scroll', description: 'Tracks the image position in the viewport, or overall page scroll when trigger-target is document.' },
]
/** The pressed trigger words, in a fixed order; none is `auto`. */
const triggerWords = computed<TriggerWord[]>({
  get: () => TRIGGER_WORDS.filter(word => settings.trigger.split(/\s+/).includes(word)),
  set: words => (settings.trigger = TRIGGER_WORDS.filter(word => words.includes(word)).join(' ') || 'auto'),
})
const targetOptions = [
  { value: 'self' as const, label: 'self', description: 'Tracks pointer position over this image and where it sits in the viewport.' },
  { value: 'document' as const, label: 'document', description: 'Tracks the pointer anywhere on the page and overall page scroll progress.' },
]
/** What to do to see it move, under the result. */
const steerHint = computed(() => {
  const words = triggerWords.value
  if (words.includes('scroll'))
    return 'scroll the page to steer'
  if (words.length && !words.includes('hover'))
    return 'tilt your device'
  if (!words.length && touchInput.value)
    return 'tilt your phone, or scroll if tilt is unavailable'
  return settings.triggerTarget === 'document'
    ? 'move anywhere on the page'
    : 'hover the image'
})
const focusBlurOnOptions = [
  { value: 'always' as const, label: 'always', description: 'Keeps depth-of-field blur active at all times while focus follows the pointer, tilt, or sway.' },
  { value: 'hover' as const, label: 'hover', description: 'Applies blur only while the pointer is over the image and keeps it sharp otherwise.' },
]
const idleOptions = [
  { value: 'none' as const, label: 'none', description: 'Stays centered when there is no input.' },
  { value: 'sway' as const, label: 'sway', description: 'Drifts gently when there is no input.' },
]
const RESOLUTION_NOTES: Record<number, string> = {
  182: 'Fastest, with the softest depth edges.',
  266: 'Very fast, with soft edges.',
  392: 'Faster, with slightly softer edges.',
  518: 'Default resolution that the model was trained at.',
  644: 'Sharper edges, slower inference.',
  770: 'Sharp edges, noticeably slower.',
  1022: 'Sharpest edges, much slower.',
}
const resolutionOptions = [182, 266, 392, 518, 644, 770, 1022].map(value => ({
  value,
  label: String(value),
  description: RESOLUTION_NOTES[value],
}))
/** What each control does, shown on hover or focus of its name. */
const DESCRIPTIONS = {
  renderer: 'Which rendering backend to use: auto (WebGPU with WebGL fallback), webgpu, webgl (requires src-depth), or static.',
  precompiled: 'Loads a build-time depth map via src-depth instead of running a model in the browser.',
  reuseDepth: 'Reuses an existing depth map for this image, model, and resolution. Turn off to re-run estimation on every change and measure fresh timing.',
  model: 'Depth model that runs on your GPU. Larger models give better detail; smaller models load faster.',
  resolution: 'Long side of the model input in pixels. Higher values give sharper edges but run slower.',
  depthView: 'Displays the depth map (brighter is closer) instead of the photo via view="depth".',
  strength: 'Maximum shift between foreground and background as a fraction of the image height.',
  smoothing: 'Easing duration in milliseconds. Set to 0 to follow input immediately.',
  trigger: 'Input sources that drive motion. Select multiple to combine them, or leave all off for auto (tilt or scroll on touch devices, hover elsewhere).',
  triggerTarget: 'What hover and scroll track, either this image or the whole page. Attributes also accept a CSS selector such as #hero.',
  idle: 'Motion behavior when there is no user input.',
  multiplierX: 'Horizontal motion scale. Negative values reverse direction and 0 locks the axis.',
  multiplierY: 'Vertical motion scale. Negative values reverse direction and 0 locks the axis.',
  focusDepth: 'Depth plane that stays still, from 0 for the background to 1 for the foreground.',
  focusBlur: 'Depth-of-field blur strength for areas closer or farther than the current focus point.',
  focusBlurOn: 'Whether blur stays on continuously or appears only while hovering the image.',
  disabled: 'Renders as a plain <img> with no model download and no GPU work.',
} as const
const plain = { maximumFractionDigits: 3 }

// ---- snippets -------------------------------------------------------------------------

const sourceFiles = [
  { value: 'html', filename: 'index.html' },
  { value: 'vue', filename: 'App.vue' },
  { value: 'react', filename: 'App.tsx' },
  { value: 'js', filename: 'main.ts' },
] as const
type Format = (typeof sourceFiles)[number]['value']

/** The element's attributes, in order: [name, value] (value `true` for boolean attributes). */
const attributes = computed(() => {
  const image = current.value
  const list: [string, string | true][] = [
    ['src', image.name],
    ['alt', image.alt],
  ]
  if (usingPrecompiled.value)
    list.push(['src-depth', `${image.name.replace(/\.[^.]+$/, '')}.depth.png`])
  return [
    ...list,
    ...changedAttributes.value,
  ]
})

/** Every snippet is highlighted at build time; here we only pick lines and fill values. */
const snippets = computed<Record<Format, Code>>(() => {
  const size = current.value.size
  const attrLines = (format: Exclude<Format, 'js'>): Code[] => {
    const lines = attributes.value.map(([name, value]) => code(`attr.${format}.${name}`, {
      value: value === true
        ? ''
        : value,
    }))
    if (size)
      lines.splice(2, 0, code(`attr.${format}.size`, { width: size[0], height: size[1] }))
    return lines
  }
  // JS strings are single-quoted: escape quotes in values like alt text.
  const props = attributes.value.map(([name, value]) => code(`prop.${name}`, {
    value: value === true
      ? ''
      : value.replace(/'/g, '\\\''),
  }))
  return {
    html: code('playground.html', {}, {
      attrs: attrLines('html'),
    }),
    vue: code('playground.vue', {}, {
      attrs: attrLines('vue'),
    }),
    react: code('playground.react', {}, {
      attrs: attrLines('react'),
    }),
    js: code('playground.js', {}, { props }),
  }
})

const columns = [
  { id: 'model', title: 'model', hint: 'pick a network' },
  { id: 'motion', title: 'motion', hint: 'how it moves' },
  { id: 'look', title: 'look', hint: 'what it shows' },
] as const

function columnBorders(index: number): string[] {
  return [
    index > 0
      ? 'border-t md:border-t-0 md:border-l'
      : '',
  ]
}
</script>

<template>
  <!-- code + result -->
  <div class="panel grid lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
    <Tabs default-value="html" class="border-b border-[var(--line)] flex flex-col min-w-0 lg:border-r lg:border-b-0">
      <TabsList aria-label="Snippet" class="border-b border-[var(--line)] h-10">
        <TabsTab
          v-for="file in sourceFiles"
          :key="file.value"
          :value="file.value"
          class="px-3.5 border-r border-[var(--line)] h-full data-[selected]:bg-[var(--fill)]"
        >
          {{ file.filename }}
        </TabsTab>
        <TabsIndicator />
      </TabsList>
      <TabsPanel v-for="file in sourceFiles" :key="file.value" :value="file.value" class="flex-1">
        <CodeBlock bare line-numbers :code="snippets[file.value]" />
      </TabsPanel>
      <div class="mt-auto px-3 py-2.5 border-t border-[var(--line)] flex flex-wrap gap-x-3 gap-y-1 items-center">
        <span class="label">decode</span><span class="label">→</span>
        <span class="label">estimate depth</span><span class="label">→</span>
        <span class="label">march layers</span>
      </div>
    </Tabs>

    <Carousel v-model:page="page" loop aria-label="Playground photos" class="flex flex-col min-w-0">
      <div class="panel-head">
        <span class="flex gap-2 min-w-0 items-baseline">
          <span class="text-[var(--text)]">result</span>
          <span v-if="depthLabel" class="truncate tabular-nums">{{ depthLabel }}<template v-if="fps !== undefined"> · {{ fps }} fps</template></span>
        </span>
        <span class="flex gap-2 items-center">
          <span class="rounded-full h-1.5 w-1.5" :class="state === 'ready' ? 'bg-[#00ca52]' : state === 'loading' ? 'bg-[#f5a524] animate-pulse' : 'bg-[var(--faint)]'" />
          {{ statusLabel }}
        </span>
      </div>
      <div class="p-4 bg-[var(--bg-raised)] flex flex-1 items-center">
        <CarouselViewport class="min-w-0 w-full [scrollbar-width:none]">
          <CarouselContent>
            <CarouselItem v-for="(image, index) in images" :key="image.src" class="basis-full min-w-0">
              <img-auto-parallax
                v-if="page === index + 1"
                ref="subjects"
                v-bind="parallaxProps"
                :src="image.src"
                :src-depth="settings.precompiled ? depthFor(image.src) : undefined"
                :alt="image.alt"
                :width="image.size?.[0]"
                :height="image.size?.[1]"
                class="bg-transparent h-[clamp(280px,42vw,440px)] w-full block object-contain"
              />
              <img
                v-else
                :src="image.src"
                :alt="image.alt"
                :width="image.size?.[0]"
                :height="image.size?.[1]"
                loading="lazy"
                draggable="false"
                class="h-[clamp(280px,42vw,440px)] w-full block object-contain"
              >
            </CarouselItem>
          </CarouselContent>
        </CarouselViewport>
      </div>
      <div class="panel-head py-2.5 border-t border-[var(--line)] border-b-0 gap-3 min-h-0">
        <template v-if="activeDownload">
          <span class="truncate">{{ activeDownload.label }}</span>
          <span class="ml-auto flex shrink-0 gap-2 items-center">
            <span class="bg-[var(--line)] h-px w-24 relative">
              <span class="bg-[var(--strong)] transition-all inset-y-0 left-0 absolute" :style="{ width: `${downloadPercent ?? 30}%` }" />
            </span>
            <span class="tabular-nums">{{ downloadPercent ?? '…' }}%</span>
          </span>
        </template>
        <template v-else>
          <span>{{ steerHint }}</span>
          <span class="ml-auto">{{ current.name }}</span>
        </template>
      </div>
      <!-- images: under the result, so the controls get the full width -->
      <div class="px-3 py-3 border-t border-[var(--line)] flex gap-1.5 items-center overflow-x-auto">
        <FileInput :value="files" accept="image/*" @value-change="onFiles">
          <FileInputTrigger
            class="muted border border-[var(--line)] rounded-md border-dashed bg-transparent shrink-0 grid h-12 w-12 cursor-pointer transition place-items-center hover:text-[var(--text)]"
            aria-label="Upload an image"
            title="Upload an image (or drop one anywhere)"
          >
            <span class="i-ph-plus" />
          </FileInputTrigger>
          <FileInputDropzone
            target="document"
            class="bg-[color-mix(in_oklab,var(--bg)_75%,transparent)] hidden inset-0 place-items-center fixed z-50 backdrop-blur-sm data-[dragging]:grid"
          >
            <div class="text-sm font-mono px-14 py-10 border border-[var(--strong)] rounded-[var(--radius)] border-dashed bg-[var(--bg)] gap-2 grid place-items-center">
              <span class="i-ph-image-square text-3xl" />
              drop to try your image
            </div>
          </FileInputDropzone>
        </FileInput>
        <CarouselIndicatorGroup aria-label="Choose a photo" class="flex gap-1.5">
          <CarouselIndicator
            v-for="(image, index) in images"
            :key="image.src"
            :page="index + 1"
            class="p-0 border border-[var(--line)] rounded-md opacity-60 shrink-0 h-12 w-12 cursor-pointer transition overflow-hidden data-[selected]:border-[var(--strong)] data-[selected]:opacity-100 hover:opacity-100"
            :aria-label="`Use ${image.name}`"
            :title="image.name"
          >
            <img :src="image.src" alt="" class="h-full w-full object-cover">
          </CarouselIndicator>
        </CarouselIndicatorGroup>
      </div>
    </Carousel>
  </div>

  <!-- controls -->
  <form class="panel mt-4 grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,1fr)]" @submit.prevent>
    <section
      v-for="(column, index) in columns"
      :key="column.id"
      class="border-[var(--line)] flex flex-col min-w-0"
      :class="columnBorders(index)"
    >
      <div class="font-mono px-3 py-2.5 border-b border-[var(--line)]">
        <div class="text-[11px] text-[var(--text)]">
          {{ column.title }}
        </div>
        <div class="muted text-[10px]">
          {{ column.hint }}
        </div>
      </div>

      <div class="p-3.5 gap-4 grid content-start">
        <template v-if="column.id === 'model'">
          <ChoiceControl v-model="rendererModel" label="renderer" :description="DESCRIPTIONS.renderer" :options="rendererOptions" />
          <SwitchControl v-model="precompiledSwitch" label="use precompiled depth map" :description="precompiledAvailable ? DESCRIPTIONS.precompiled : 'Uploads have no precompiled depth map, so the model runs in your browser.'" :disabled="!precompiledAvailable" />
          <SwitchControl v-model="settings.reuseDepth" label="reuse cached depth map" :description="DESCRIPTIONS.reuseDepth" />
          <div class="gap-4 grid transition-opacity" :class="usingPrecompiled ? 'opacity-40' : ''">
            <ChoiceControl v-model="settings.model" label="model" :description="DESCRIPTIONS.model + (usingPrecompiled ? PRECOMPILED_NOTE : '')" :options="modelOptions" />
            <ChoiceControl v-model="settings.resolution" label="resolution" :description="DESCRIPTIONS.resolution + (usingPrecompiled ? PRECOMPILED_NOTE : '')" :options="resolutionOptions" />
          </div>
          <SwitchControl v-model="settings.depthView" label="show depth map" :description="DESCRIPTIONS.depthView" />
        </template>

        <template v-else-if="column.id === 'motion'">
          <RangeControl v-model="settings.strength" label="strength" :description="DESCRIPTIONS.strength" :min="0" :max="0.15" :step="0.005" :format="plain" />
          <RangeControl v-model="settings.smoothing" label="smoothing" :description="DESCRIPTIONS.smoothing" :min="0" :max="800" :step="10" :format="{ style: 'unit', unit: 'millisecond', unitDisplay: 'narrow' }" />
          <ToggleControl v-model="triggerWords" label="trigger" empty="auto" :description="DESCRIPTIONS.trigger" :options="triggerOptions" />
          <ChoiceControl v-model="settings.triggerTarget" label="trigger-target" :description="DESCRIPTIONS.triggerTarget" :options="targetOptions" />
          <ChoiceControl v-model="settings.idle" label="idle" :description="DESCRIPTIONS.idle" :options="idleOptions" />
          <RangeControl v-model="settings.multiplierX" label="multiplier x" :description="DESCRIPTIONS.multiplierX" :min="-2" :max="2" :step="0.25" :format="plain" />
          <RangeControl v-model="settings.multiplierY" label="multiplier y" :description="DESCRIPTIONS.multiplierY" :min="-2" :max="2" :step="0.25" :format="plain" />
        </template>

        <template v-else-if="column.id === 'look'">
          <RangeControl v-model="settings.focusDepth" label="focus-depth" :description="DESCRIPTIONS.focusDepth" :min="0" :max="1" :step="0.01" :format="plain" />
          <div class="gap-4 grid transition-opacity" :class="usingWebGL ? 'opacity-40' : ''">
            <RangeControl v-model="settings.focusBlur" label="focus-blur" :description="DESCRIPTIONS.focusBlur + (usingWebGL ? WEBGL_NOTE : '')" :min="0" :max="1" :step="0.05" :format="(v: number) => v ? v.toFixed(2) : 'off'" />
            <ChoiceControl v-model="settings.focusBlurOn" label="focus-blur-on" :description="DESCRIPTIONS.focusBlurOn + (usingWebGL ? WEBGL_NOTE : '')" :options="focusBlurOnOptions" />
          </div>
          <SwitchControl v-model="settings.disabled" label="disabled" :description="DESCRIPTIONS.disabled" />
          <button type="button" class="button text-[11px] font-mono px-2.5 h-7 w-fit" @click="resetSettings">
            <span class="i-ph-arrow-counter-clockwise" /> reset
          </button>
        </template>
      </div>
    </section>
  </form>
</template>

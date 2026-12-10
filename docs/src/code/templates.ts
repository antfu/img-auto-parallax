/**
 * Every code snippet on the page, highlighted at build time by plugins/code.ts.
 * The client only receives HTML: Shiki is never shipped.
 *
 * - `SLOT_name` marks a value filled in at runtime (it must tokenise as one piece,
 *   so keep it inside a string, a number position via `markers`, or text).
 * - A line that is only `SLOT_name` is replaced by a list of whole lines at runtime.
 * - `line` keeps a single line of the highlighted context: a fragment for composing.
 *
 * Plain data and erasable TypeScript only: Node loads this file directly.
 */

export interface CodeTemplate {
  lang: 'html' | 'vue' | 'tsx' | 'ts' | 'bash' | 'css'
  code: string
  /** Keep only this line (0-based) of the highlighted code. */
  line?: number
  /** Extra slot markers, for positions where `SLOT_x` would tokenise differently (numbers). */
  markers?: Record<string, string>
}

const templates: Record<string, CodeTemplate> = {}
export default templates

templates['step.install'] = { lang: 'bash', code: `# the models ship inside the package
pnpm add img-auto-parallax` }

templates['step.register'] = { lang: 'ts', code: `// registers <img-auto-parallax>
import 'img-auto-parallax/define'

// or configure first, under any tag name
import {
  configure,
  defineImgAutoParallax,
} from 'img-auto-parallax'

configure({ model: 'fastdepth' })
defineImgAutoParallax('depth-img')` }

templates['step.use'] = { lang: 'html', code: `<!-- sizes like a normal <img> and respects your CSS -->
<img-auto-parallax
  src="/photo.jpg"
  alt="A mountain lake"
  width="1280" height="960"
  focus-blur="0.6"
></img-auto-parallax>` }

templates['step.bundle'] = { lang: 'ts', code: `// keep the models and wasm resolvable
export default defineConfig({
  optimizeDeps: {
    exclude: ['img-auto-parallax', 'onnxruntime-web'],
  },
})` }

templates['step.precompile'] = {
  lang: 'html',
  code: `<!-- optional: pass a build-time depth map to skip loading a model -->
<img-auto-parallax src="/sheep.jpg" src-depth="/sheep.depth.png"></img-auto-parallax>`,
}

templates.cdn = {
  lang: 'html',
  code: `<!-- single prebundled script, no bundler required -->
<script type="module" src="https://cdn.jsdelivr.net/npm/img-auto-parallax-cdn@0.1/dist/define.mjs"></script>

<img-auto-parallax src="/photo.jpg" alt="A mountain lake"></img-auto-parallax>

<!-- or configure options first using dist/index.mjs -->
<script type="module">
  import { configure, defineImgAutoParallax } from 'https://cdn.jsdelivr.net/npm/img-auto-parallax-cdn@0.1/dist/index.mjs'

  configure({ model: 'fastdepth' })
  defineImgAutoParallax()
</script>`,
}

// ---- precompiled depth maps ---------------------------------------------------------

templates['precompile.vite'] = {
  lang: 'ts',
  code: `import { depthMaps } from 'img-auto-parallax-build/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    // runs at dev and build start, before public/ is copied
    depthMaps({
      include: 'public/images/*.{jpg,png}',
      model: 'depth-anything', // optional
      resolution: 518, // optional
    }),
  ],
})`,
}

templates['precompile.cli'] = {
  lang: 'bash',
  code: `# generate photo.depth.png next to photo.jpg, skipping unchanged files
npx img-auto-parallax-build precompute "public/images/*.jpg"

# with options
npx img-auto-parallax-build precompute "src/**/*.png" \\
  --model fastdepth --resolution 392 --suffix .depth.png --force`,
}

templates['precompile.node'] = {
  lang: 'ts',
  code: `import { readFile, writeFile } from 'node:fs/promises'
import { generateDepthMap, precompute } from 'img-auto-parallax-build'

// single image: convert JPEG or PNG bytes to a grayscale PNG
const map = await generateDepthMap(await readFile('photo.jpg'), { resolution: 518 })
await writeFile('photo.depth.png', map.png) // map.width x map.height

// batch process images, cached by content, model, and resolution
const { generated, cached } = await precompute('public/images/*.jpg', {
  onProgress: ({ output, status }) => console.log(status, output),
})`,
}

templates['precompile.html'] = {
  lang: 'html',
  code: `<img-auto-parallax
  src="/images/sheep.jpg"
  src-depth="/images/sheep.depth.png"
  alt="Sheep on a hillside"
></img-auto-parallax>`,
}

templates['perf.headers'] = {
  lang: 'bash',
  code: `# _headers for Netlify or Cloudflare Pages (the same header works on any host).
# Bundlers emit hashed filenames for models and wasm, so immutable caching is safe.
/assets/*.onnx
  Cache-Control: public, max-age=31536000, immutable
/assets/*.wasm
  Cache-Control: public, max-age=31536000, immutable

# precompiled maps change with their photo, so revalidate them
/images/*.depth.png
  Cache-Control: public, max-age=86400, must-revalidate`,
}

templates['perf.cache'] = { lang: 'ts', code: `import { clearCache, configure } from 'img-auto-parallax'

configure({
  // keep downloaded models across visits
  // 'cache-api' | 'indexeddb' | 'none'
  cacheModel: 'cache-api',
  // keep estimated depth maps so repeat visits skip the model
  // 'session' (sessionStorage) | 'indexeddb' | 'none'
  cacheDepthMap: 'indexeddb',
})

// clear all cached models and depth maps
await clearCache()` }

templates['perf.attributes'] = {
  lang: 'html',
  code: `<!-- override configure() for a single image -->
<img-auto-parallax
  src="/uploads/avatar.jpg"
  cache-model="indexeddb"
  cache-depth-map="session"
></img-auto-parallax>

<!-- disable caching for a single image -->
<img-auto-parallax
  src="/live/frame.jpg"
  cache-depth-map="none"
></img-auto-parallax>`,
}

templates.configure = { lang: 'ts', code: `import { configure, isSupported, preload } from 'img-auto-parallax'

configure({
  // default for elements without a model attribute:
  // 'depth-anything' | 'midas' | 'fastdepth' | name | spec
  model: 'depth-anything',
  onProgress: ({ loaded, total }) => console.log(loaded / total),
  // keep models and depth maps across visits (default 'none')
  cacheModel: 'cache-api',
  cacheDepthMap: 'indexeddb',
})

// start loading before any image is visible
preload()
// resolves to true when WebGPU depth works on this device
await isSupported()` }

templates.multiplier = { lang: 'html', code: `<!-- pass a single number or an "x y" pair -->
<img-auto-parallax multiplier="0 1">
</img-auto-parallax>

<!-- or strict JSON inside single quotes -->
<img-auto-parallax
  id="photo"
  multiplier='{"x": -1, "gyro": {"y": 2}}'
></img-auto-parallax>

<script type="module">
  // or assign a plain object to the JS property
  const image = document.getElementById('photo')
  image.multiplier = { x: -1, gyro: { y: 2 } }
</script>` }

templates.styling = { lang: 'css', code: `img-auto-parallax {
  width: 100%;
  aspect-ratio: 4 / 3;
  /* fill, contain, or cover, like <img> */
  object-fit: cover;
  border-radius: 12px;
}

/* fallback <img> and parallax canvas */
img-auto-parallax::part(img) {}
img-auto-parallax::part(canvas) {}

/* smoothed pointer values from -1 to 1 */
img-auto-parallax[data-active] {
  rotate: y calc(var(--img-auto-parallax-x) * 4deg);
}` }

templates.gyro = {
  lang: 'ts',
  code: `import { getGyroPermission, requestGyroPermission } from 'img-auto-parallax'

// iOS Safari returns 'prompt' and requires calling this from a user gesture
if (getGyroPermission() === 'prompt') {
  button.onclick = async () => {
    const result = await requestGyroPermission() // 'granted' | 'denied'
    if (result === 'granted')
      button.remove() // images now respond to device tilt
  }
}`,
}

// `suffix` types "img" into "img-auto-parallax", as in the intro video. A marker, not
// `SLOT_suffix`, so the tag keeps the custom element's colour while it types.
templates.hero = {
  lang: 'html',
  code: '<img-auto-parallax src="SLOT_src" />',
  markers: { suffix: '-auto-parallax' },
}

templates['lock-screen'] = {
  lang: 'html',
  code: `<div class="lock-screen">
  <img-auto-parallax src="/fern.jpg"
    layer="background" cutoff="SLOT_cutoff" strength="0.05"
    trigger="hover gyro" trigger-hover-target="document" />
  <time class="clock">SLOT_time</time>
  <img-auto-parallax src="/fern.jpg"
    layer="foreground" cutoff="SLOT_cutoff" strength="0.05"
    trigger="hover gyro" trigger-hover-target="document" />
</div>

<script type="module">
  import 'img-auto-parallax/define'
  // Both layers share the same box and trigger, so they follow pointer
  // movement or device tilt together at their own depths.
</script>`,
}

// ---- playground: one element, four ways ----------------------------------------------

templates['playground.html'] = {
  lang: 'html',
  code: `<script type="module">
  import 'img-auto-parallax/define'
</script>

<img-auto-parallax
  SLOT_attrs
></img-auto-parallax>`,
}

templates['playground.vue'] = {
  lang: 'vue',
  code: `<script setup lang="ts">
import 'img-auto-parallax/define'
</script>

<template>
  <img-auto-parallax
    SLOT_attrs
  />
</template>`,
}

templates['playground.react'] = {
  lang: 'tsx',
  code: `import 'img-auto-parallax/define'

export function Photo() {
  return (
    <img-auto-parallax
      SLOT_attrs
    />
  )
}`,
}

templates['playground.js'] = {
  lang: 'ts',
  code: `import { defineImgAutoParallax } from 'img-auto-parallax'

defineImgAutoParallax()

const image = document.createElement('img-auto-parallax')
SLOT_props
document.body.append(image)`,
}

/** Attributes the playground can emit, and how their JS property is typed. */
const ATTRIBUTES = {
  'src': 'string',
  'alt': 'string',
  'src-depth': 'string',
  'renderer': 'string',
  'model': 'string',
  'strength': 'number',
  'focus-depth': 'number',
  'zoom': 'string',
  'focus-blur': 'number',
  'smoothing': 'number',
  'resolution': 'number',
  'trigger': 'string',
  'trigger-target': 'string',
  'idle': 'string',
  'view': 'string',
  'multiplier': 'string',
  'disabled': 'boolean',
  'focus-blur-on': 'string',
} as const

/** Each attribute as one line, highlighted in the context of its framework. */
const contexts = {
  html: {
    lang: 'html',
    before: '<img-auto-parallax\n',
    indent: '  ',
    after: '\n/>',
  },
  vue: {
    lang: 'vue',
    before: '<template>\n  <img-auto-parallax\n',
    indent: '    ',
    after: '\n  />\n</template>',
  },
  react: {
    lang: 'tsx',
    before: 'export function Photo() {\n  return (\n    <img-auto-parallax\n',
    indent: '      ',
    after: '\n    />\n  )\n}',
  },
} as const

for (const [format, context] of Object.entries(contexts)) {
  const line = context.before.split('\n').length - 1
  const add = (key: string, attr: string): void => {
    templates[`attr.${format}.${key}`] = { lang: context.lang, code: `${context.before}${context.indent}${attr}${context.after}`, line }
  }
  for (const [name, type] of Object.entries(ATTRIBUTES)) {
    add(name, type === 'boolean'
      ? name
      : `${name}="SLOT_value"`)
  }
  add('size', 'width="SLOT_width" height="SLOT_height"')
}

for (const [name, type] of Object.entries(ATTRIBUTES)) {
  const prop = name.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())
  const value = type === 'string'
    ? `'SLOT_value'`
    : type === 'number'
      ? '9876543210'
      : 'true'
  templates[`prop.${name}`] = {
    lang: 'ts',
    code: `const image = document.createElement('img-auto-parallax')\nimage.${prop} = ${value}`,
    line: 1,
    markers: type === 'number'
      ? { value: '9876543210' }
      : undefined,
  }
}

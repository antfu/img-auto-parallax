import type { FitTransform } from './fit'
import type { PrecompiledFrame } from './preprocess'
import type { ParallaxZoom } from './types'
import { quantizeNearness } from './storage'
import { parallaxZoom } from './utils'

interface DrawOptions {
  pointer: readonly [number, number]
  strength: number
  focus: number
  depthView: boolean
  fit: FitTransform
  zoom?: ParallaxZoom
}

export interface WebGLRenderer {
  setDepth: (frame: PrecompiledFrame) => void
  resize: (size: readonly [number, number]) => void
  draw: (options: DrawOptions) => void
  dispose: () => void
}

const vertexSource = `
attribute vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}`

// March the supplied depth map front to back so a close feature can cover a distant one.
// A short, fixed loop also runs on WebGL 1 without floating-point textures or extensions.
const fragmentSource = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D colour;
uniform sampler2D nearness;
uniform vec2 resolution, fitScale, fitOffset, shift;
uniform float zoom, focus;
uniform bool depthView;
void main() {
  vec2 uv = gl_FragCoord.xy / resolution;
  uv.y = 1.0 - uv.y;
  vec2 image = uv * fitScale + fitOffset;
  if (any(lessThan(image, vec2(0.0))) || any(greaterThan(image, vec2(1.0)))) {
    gl_FragColor = vec4(0.0);
    return;
  }
  vec2 centre = (image - 0.5) * zoom + 0.5;
  vec2 source = centre;
  if (any(notEqual(shift, vec2(0.0)))) {
    vec2 previous = centre - shift * (1.0 - focus);
    float previousGap = texture2D(nearness, previous).r - 1.0;
    for (int i = 1; i <= 12; i++) {
      float layer = 1.0 - float(i) / 12.0;
      vec2 candidate = centre - shift * (layer - focus);
      float gap = texture2D(nearness, candidate).r - layer;
      if (gap >= 0.0) {
        float fraction = -previousGap / max(gap - previousGap, 0.00001);
        source = mix(previous, candidate, fraction);
        break;
      }
      previous = candidate;
      previousGap = gap;
    }
  }
  gl_FragColor = depthView ? vec4(vec3(texture2D(nearness, source).r), 1.0) : texture2D(colour, source);
}`

/** Lightweight renderer for a photo with a precomputed depth map. The canvas belongs to this context. */
export function createWebGLRenderer(canvas: HTMLCanvasElement): WebGLRenderer {
  const gl = canvas.getContext('webgl', {
    alpha: true,
    antialias: false,
    depth: false,
    premultipliedAlpha: false,
  })
  if (!gl)
    throw new Error('No WebGL context is available.')

  const program = gl.createProgram()
  const vertices = gl.createBuffer()
  const colour = gl.createTexture()
  const depth = gl.createTexture()
  const dispose = (): void => {
    if (gl.isContextLost())
      return
    gl.useProgram(null)
    gl.deleteProgram(program)
    gl.deleteBuffer(vertices)
    gl.deleteTexture(colour)
    gl.deleteTexture(depth)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }

  try {
    if (!program || !vertices || !colour || !depth)
      throw new Error('Could not allocate WebGL resources.')
    for (const [kind, source] of [
      [gl.VERTEX_SHADER, vertexSource],
      [gl.FRAGMENT_SHADER, fragmentSource],
    ] as const) {
      const shader = gl.createShader(kind)
      if (!shader)
        throw new Error('Could not allocate a WebGL shader.')
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program) || 'Could not link the WebGL parallax program.')
    gl.useProgram(program)
    // A single triangle covers the canvas, including its top and right edges.
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const position = gl.getAttribLocation(program, 'position')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    for (const [unit, name, texture] of [
      [0, 'colour', colour],
      [1, 'nearness', depth],
    ] as const) {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.uniform1i(gl.getUniformLocation(program, name), unit)
    }
    const location = (name: string): WebGLUniformLocation | null => gl.getUniformLocation(program, name)
    const resolution = location('resolution')
    const scale = location('fitScale')
    const offset = location('fitOffset')
    const shift = location('shift')
    const zoom = location('zoom')
    const focus = location('focus')
    const depthView = location('depthView')
    let aspect = 1

    return {
      setDepth(frame) {
        const [width, height] = frame.colourSize
        const map = quantizeNearness(frame.nearness, ...frame.depthSize)
        gl.activeTexture(gl.TEXTURE0)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, frame.rgba)
        gl.activeTexture(gl.TEXTURE1)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, map.width, map.height, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, map.data)
        if (gl.getError() !== gl.NO_ERROR || gl.isContextLost())
          throw new Error('Could not upload the photo and depth map to WebGL.')
        aspect = width / height
      },
      resize([width, height]) {
        const dpr = Math.min(2, Math.max(1, window.devicePixelRatio))
        const w = Math.max(1, Math.round(width * dpr))
        const h = Math.max(1, Math.round(height * dpr))
        if (canvas.width !== w)
          canvas.width = w
        if (canvas.height !== h)
          canvas.height = h
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
        gl.uniform2f(resolution, gl.drawingBufferWidth, gl.drawingBufferHeight)
      },
      draw(options) {
        if (gl.isContextLost())
          throw new Error('The WebGL context was lost.')
        const { fit, pointer: [x, y], strength } = options
        // Match the WebGPU renderer's displacement in image heights and crop at the moving edges.
        gl.uniform2f(scale, ...fit.scale)
        gl.uniform2f(offset, ...fit.offset)
        gl.uniform2f(shift, -x * strength / aspect, -y * strength)
        gl.uniform1f(zoom, parallaxZoom(options.zoom ?? 'auto', options.pointer, strength, options.focus, aspect))
        gl.uniform1f(focus, options.focus)
        gl.uniform1i(depthView, Number(options.depthView))
        gl.drawArrays(gl.TRIANGLES, 0, 3)
      },
      dispose,
    }
  }
  catch (error) {
    dispose()
    throw error
  }
}

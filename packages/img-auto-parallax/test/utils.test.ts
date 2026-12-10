import { describe, expect, it } from 'vitest'
import { CENTRED, fitTransform, parseObjectPosition } from '../src/fit'
import { resolveModel } from '../src/models'
import { parseMultiplier, resolveMultiplier, stringifyMultiplier } from '../src/multiplier'
import { fitWithin, inferenceSize, rgbaToNchw } from '../src/preprocess'
import { scrollProgress } from '../src/scroll'
import { dimensionToCss, easeFactor, parallaxZoom, parseEnum, parseNumber } from '../src/utils'

describe('inferenceSize', () => {
  it('follows the aspect ratio and snaps to the patch size', () => {
    expect(inferenceSize({ multiple: 14 }, 1280, 960, 518)).toEqual([518, 392])
    expect(inferenceSize({ multiple: 14 }, 960, 1280, 518)).toEqual([392, 518])
    for (const size of inferenceSize({ multiple: 14 }, 1999, 333, 518))
      expect(size % 14).toBe(0)
  })

  it('never goes below one patch', () => {
    expect(inferenceSize({ multiple: 14 }, 5000, 10, 518)).toEqual([518, 14])
  })

  it('uses a fixed size when the model needs one', () => {
    expect(inferenceSize({
      fixedSize: [320, 256],
    }, 1280, 960, 518)).toEqual([320, 256])
  })

  it('rejects empty sources', () => {
    expect(() => inferenceSize({ multiple: 14 }, 0, 10, 518)).toThrow()
  })
})

describe('rgbaToNchw', () => {
  it('writes planar channels', () => {
    const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255])
    expect([
      ...rgbaToNchw(rgba, 2, 1, 'unit'),
    ]).toEqual([1, 0, 0, 1, 0, 0])
  })

  it('applies ImageNet normalisation', () => {
    const [r] = rgbaToNchw(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1, 'imagenet')
    expect(r).toBeCloseTo((1 - 0.485) / 0.229)
  })
})

describe('helpers', () => {
  it('fitWithin never upscales', () => {
    expect(fitWithin(4000, 3000, 2048)).toEqual([2048, 1536])
    expect(fitWithin(640, 480, 2048)).toEqual([640, 480])
  })

  it('parses attributes like <img>', () => {
    expect(parseNumber(null, 1, 0, 2)).toBe(1)
    expect(parseNumber('5', 1, 0, 2)).toBe(2)
    expect(parseNumber('abc', 1, 0, 2)).toBe(1)
    expect(parseEnum('HOVER', ['hover', 'gyro'], 'gyro')).toBe('hover')
    expect(parseEnum('nope', ['hover', 'gyro'], 'gyro')).toBe('gyro')
    expect(dimensionToCss('300')).toBe('300px')
    expect(dimensionToCss('50%')).toBe(null)
  })

  it('eases toward the target', () => {
    expect(easeFactor(1 / 60, 0)).toBe(1)
    expect(easeFactor(1 / 60, 150)).toBeGreaterThan(0)
    expect(easeFactor(1 / 60, 150)).toBeLessThan(1)
  })

  it('picks the bundled Depth Anything build only with shader-f16', () => {
    expect(String(resolveModel('depth-anything', true).url)).toContain('depth-anything-v2-small-q4f16.onnx')
    expect(String(resolveModel('depth-anything', false).url)).toContain('model_q4.onnx')
    expect(String(resolveModel('fastdepth', false).url)).toContain('fastdepth-320x256.onnx')
    expect(resolveModel('midas', false).fixedSize).toEqual([256, 256])
  })
})

describe('model registry', () => {
  it('resolves registered names and rejects unknown ones', async () => {
    const { listModels, registerModel } = await import('../src/models')
    registerModel('custom', {
      url: '/custom.onnx',
      inputName: 'x',
      outputName: 'y',
      normalization: 'unit',
      output: { kind: 'relative' },
    })
    expect(listModels()).toContain('custom')
    expect(String(resolveModel('custom', false).url)).toBe('/custom.onnx')
    expect(() => resolveModel('nope', false)).toThrow(/unknown model/)
  })
})

describe('fitTransform (object-fit)', () => {
  it('fill maps one to one', () => {
    expect(fitTransform('fill', [800, 400], [400, 400])).toEqual({
      scale: [1, 1],
      offset: [0, 0],
    })
  })

  it('cover crops the overflowing axis, centred', () => {
    // 2:1 box, square image: only the middle half of the image height shows.
    expect(fitTransform('cover', [800, 400], [400, 400])).toEqual({
      scale: [1, 0.5],
      offset: [0, 0.25],
    })
    // 1:2 box, square image: the middle half of the width.
    expect(fitTransform('cover', [400, 800], [400, 400])).toEqual({
      scale: [0.5, 1],
      offset: [0.25, 0],
    })
  })

  it('contain letterboxes (uv leaves 0..1)', () => {
    expect(fitTransform('contain', [800, 400], [400, 400])).toEqual({
      scale: [2, 1],
      offset: [-0.5, 0],
    })
    expect(fitTransform('contain', [400, 800], [400, 400])).toEqual({
      scale: [1, 2],
      offset: [0, -0.5],
    })
  })
})

describe('fitTransform (object-fit sizes, object-position)', () => {
  it('none keeps the natural size, scale-down never upscales', () => {
    // 200×100 image centred in a 400×400 box: it spans the middle half and quarter.
    expect(fitTransform('none', [400, 400], [200, 100])).toEqual({
      scale: [2, 4],
      offset: [-0.5, -1.5],
    })
    expect(fitTransform('scale-down', [400, 400], [200, 100])).toEqual(fitTransform('none', [400, 400], [200, 100]))
    expect(fitTransform('scale-down', [100, 100], [400, 400])).toEqual(fitTransform('contain', [100, 100], [400, 400]))
  })

  it('object-position moves the crop', () => {
    const position = parseObjectPosition('0% 100%')
    // Cover, 2:1 box over a square image: the bottom half shows.
    expect(fitTransform('cover', [800, 400], [400, 400], position)).toEqual({
      scale: [1, 0.5],
      offset: [0, 0.5],
    })
    // 10px from the left inside a 400px box, 200px image at natural size.
    expect(fitTransform('none', [400, 400], [200, 200], parseObjectPosition('10px 0%')).offset[0]).toBeCloseTo(-10 / 200)
  })
})

describe('parseObjectPosition', () => {
  it('reads computed values', () => {
    expect(parseObjectPosition('50% 50%')).toEqual(CENTRED)
    expect(parseObjectPosition('10px 32px')).toEqual([
      { fraction: 0, px: 10 },
      { fraction: 0, px: 32 },
    ])
    expect(parseObjectPosition('calc(100% - 10px) 80%')).toEqual([
      { fraction: 1, px: -10 },
      { fraction: 0.8, px: 0 },
    ])
    expect(parseObjectPosition('calc(10% + 5px) 0px')).toEqual([
      { fraction: 0.1, px: 5 },
      { fraction: 0, px: 0 },
    ])
  })

  it('reads keywords, in either order', () => {
    expect(parseObjectPosition('right top')).toEqual([
      { fraction: 1, px: 0 },
      { fraction: 0, px: 0 },
    ])
    expect(parseObjectPosition('top right')).toEqual([
      { fraction: 1, px: 0 },
      { fraction: 0, px: 0 },
    ])
    expect(parseObjectPosition('bottom')).toEqual([
      { fraction: 0.5, px: 0 },
      { fraction: 1, px: 0 },
    ])
  })

  it('falls back to centred', () => {
    expect(parseObjectPosition('')).toEqual(CENTRED)
    expect(parseObjectPosition('1em 2em')).toEqual(CENTRED)
  })
})

describe('scrollProgress', () => {
  it('runs from 1 just below the viewport to -1 just above it', () => {
    expect(scrollProgress(1000, 200, 1000)).toBe(1)
    expect(scrollProgress(400, 200, 1000)).toBe(0)
    expect(scrollProgress(-200, 200, 1000)).toBe(-1)
    expect(scrollProgress(150, 200, 1000)).toBeCloseTo(-250 / 600)
  })

  it('clamps beyond the edges and handles an empty viewport', () => {
    expect(scrollProgress(5000, 200, 1000)).toBe(1)
    expect(scrollProgress(-5000, 200, 1000)).toBe(-1)
    expect(scrollProgress(0, 0, 0)).toBe(0)
  })
})

describe('multiplier', () => {
  it('parses numbers, x y pairs and JSON', () => {
    expect(parseMultiplier(null)).toBe(1)
    expect(parseMultiplier(' ')).toBe(1)
    expect(parseMultiplier('0.5')).toBe(0.5)
    expect(parseMultiplier('-1 1')).toEqual({ x: -1, y: 1 })
    expect(parseMultiplier('0, 2')).toEqual({ x: 0, y: 2 })
    expect(parseMultiplier('{"x":0,"gyro":{"y":2},"scroll":-1,"nope":3}')).toEqual({
      x: 0,
      gyro: { y: 2 },
      scroll: -1,
    })
  })

  it('falls back to 1 for anything else', () => {
    expect(parseMultiplier('fast')).toBe(1)
    expect(parseMultiplier('1 2 3')).toBe(1)
    expect(parseMultiplier('1 x')).toBe(1)
    expect(parseMultiplier('[1, 2]')).toBe(1)
    expect(parseMultiplier('{"x":"0"}')).toEqual({})
  })

  it('round-trips through the attribute', () => {
    for (const value of [
      0.5,
      { x: 0, y: 1 },
      { x: -1 },
      {
        y: 2,
        hover: { x: 0 },
      },
    ])
      expect(parseMultiplier(stringifyMultiplier(value))).toEqual(value)
    expect(stringifyMultiplier({ x: -1, y: 1 })).toBe('-1 1')
    expect(stringifyMultiplier('0 1')).toBe('0 1')
  })

  it('resolves per source, axis by axis', () => {
    expect(resolveMultiplier(1, 'gyro')).toEqual([1, 1])
    expect(resolveMultiplier(-0.5, 'hover')).toEqual([-0.5, -0.5])
    expect(resolveMultiplier({ x: 0 }, 'scroll')).toEqual([0, 1])
    const value = {
      x: -1,
      y: 2,
      gyro: { x: 1 },
      sway: 0,
    }
    expect(resolveMultiplier(value, 'gyro')).toEqual([1, 2])
    expect(resolveMultiplier(value, 'sway')).toEqual([0, 0])
    expect(resolveMultiplier(value, 'manual')).toEqual([-1, 2])
  })
})

describe('parallaxZoom', () => {
  it('auto zooms with the pointer and rests at the plain image', () => {
    expect(parallaxZoom('auto', [0, 0], 0.03, 0.5, 1)).toBe(1)
    expect(parallaxZoom('auto', [0.5, 0], 0.03, 0.5, 1)).toBeCloseTo(0.985)
    expect(parallaxZoom('auto', [1, -1], 0.03, 0.5, 1)).toBeCloseTo(0.97)
  })

  it('fixed keeps one scale with room for the largest shift', () => {
    const full = parallaxZoom('auto', [1, 0], 0.03, 0.2, 1.5)
    for (const pointer of [
      [0, 0],
      [0.3, -0.2],
      [1, 1],
    ] as const)
      expect(parallaxZoom('fixed', pointer, 0.03, 0.2, 1.5)).toBeCloseTo(full)
    // A multiplier can push the pointer past 1: still no edges.
    expect(parallaxZoom('fixed', [2, 0], 0.03, 0.2, 1.5)).toBeCloseTo(parallaxZoom('auto', [2, 0], 0.03, 0.2, 1.5))
  })

  it('none never zooms', () => {
    expect(parallaxZoom('none', [1, 1], 0.3, 0, 0.5)).toBe(1)
  })
})

import { describe, expect, it } from 'vitest'
import { documentScrollProgress, parseTriggerTarget, resolveTrigger, triggerTokens } from '../src/trigger'

const none = { target: null, hover: null, scroll: null }
function inputs(trigger: string | null, prefersGyro = false): string[] {
  return [
    ...resolveTrigger(trigger, none, prefersGyro).inputs,
  ].sort()
}

describe('resolveTrigger', () => {
  it('combines words freely', () => {
    expect(inputs('hover gyro scroll')).toEqual(['gyro', 'hover', 'scroll'])
    expect(inputs('scroll')).toEqual(['scroll'])
    expect(inputs('manual')).toEqual([])
  })

  it('picks by device for auto, or no words at all', () => {
    expect(inputs(null)).toEqual(['hover'])
    expect(resolveTrigger(null, none, false).scrollFallback).toBe(false)
    expect(inputs('', true)).toEqual(['gyro', 'scroll'])
    expect(resolveTrigger('', none, true).scrollFallback).toBe(true)
    expect(inputs('auto scroll', true)).toEqual(['gyro', 'scroll'])
    expect(resolveTrigger('auto scroll', none, true).scrollFallback).toBe(false)
    expect(resolveTrigger('gyro', none, true).scrollFallback).toBe(false)
    expect(resolveTrigger('scroll', none, true).scrollFallback).toBe(false)
    expect(inputs('nonsense')).toEqual(['hover'])
  })

  it('maps the deprecated words', () => {
    expect(inputs('both')).toEqual(['gyro', 'hover'])
    expect(inputs('self-hover')).toEqual(['hover'])
    const page = resolveTrigger('page-hover gyro', none, false)
    expect([...page.inputs].sort()).toEqual(['gyro', 'hover'])
    expect(page.hoverTarget).toBe('document')
    expect(page.deprecated).toEqual(['page-hover'])
    expect(resolveTrigger('page-hover', { ...none, target: '#card' }, false).hoverTarget).toBe('#card')
    expect(resolveTrigger('hover', none, false).deprecated).toEqual([])
  })

  it('lets each source override the shared target', () => {
    expect(resolveTrigger('hover scroll', none, false)).toMatchObject({ hoverTarget: 'self', scrollTarget: 'self' })
    expect(resolveTrigger('hover scroll', { ...none, target: 'Document' }, false)).toMatchObject({ hoverTarget: 'document', scrollTarget: 'document' })
    expect(resolveTrigger('hover scroll', { target: 'document', hover: '#card', scroll: ' ' }, false)).toMatchObject({ hoverTarget: '#card', scrollTarget: 'document' })
  })
})

describe('trigger words and targets', () => {
  it('keeps known words, lowercased', () => {
    expect(triggerTokens(' Hover  GYRO wat ')).toEqual(['hover', 'gyro'])
  })

  it('reads self, document, or a selector', () => {
    expect(parseTriggerTarget(null)).toBeNull()
    expect(parseTriggerTarget('  ')).toBeNull()
    expect(parseTriggerTarget('SELF')).toBe('self')
    expect(parseTriggerTarget(' #Hero ')).toBe('#Hero')
  })
})

describe('documentScrollProgress', () => {
  it('runs from 1 at the top to -1 at the bottom', () => {
    expect(documentScrollProgress(0, 3000, 1000)).toBe(1)
    expect(documentScrollProgress(1000, 3000, 1000)).toBe(0)
    expect(documentScrollProgress(2000, 3000, 1000)).toBe(-1)
    expect(documentScrollProgress(500, 1000, 1000)).toBe(0)
  })

  it('handles negative scrollLeft values on RTL documents', () => {
    expect(documentScrollProgress(-1000, 3000, 1000)).toBe(0)
    expect(documentScrollProgress(-2000, 3000, 1000)).toBe(-1)
  })
})

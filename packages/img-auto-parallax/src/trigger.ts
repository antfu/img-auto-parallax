import type { ParallaxTrigger, ParallaxTriggerTarget } from './types'

/** An input source a trigger can enable. */
type ParallaxInput = 'hover' | 'gyro' | 'scroll'

const TRIGGERS: readonly ParallaxTrigger[] = [
  'auto',
  'hover',
  'gyro',
  'scroll',
  'manual',
  'self-hover',
  'page-hover',
  'both',
]

/** Old trigger words, still understood, and what to write instead. */
export const DEPRECATED_TRIGGERS: Readonly<Record<string, string>> = {
  'self-hover': '`hover`',
  'page-hover': '`hover` with `trigger-hover-target="document"`',
  'both': '`hover gyro`',
}

const TRIGGER_TOKENS = new Set<string>(TRIGGERS)

/** Known trigger words from the attribute, lowercased; unknown ones are dropped. */
export function triggerTokens(value: string | null): string[] {
  return (value ?? '').trim().toLowerCase().split(/\s+/).filter(token => TRIGGER_TOKENS.has(token))
}

/** `self`, `document`, or a selector; null when unset or blank. */
export function parseTriggerTarget(value: string | null): ParallaxTriggerTarget | null {
  const trimmed = value?.trim()
  if (!trimmed)
    return null
  const lower = trimmed.toLowerCase()
  return lower === 'self' || lower === 'document'
    ? lower
    : trimmed
}

export interface ResolvedTrigger {
  inputs: Set<ParallaxInput>
  /** True when scroll is only a touch fallback for `auto`, not explicitly requested. */
  scrollFallback: boolean
  /** What the pointer is measured against: this image, the page, or a selector. */
  hoverTarget: ParallaxTriggerTarget
  /** Whose position in the viewport steers: this image, the page's scroll, or a selector. */
  scrollTarget: ParallaxTriggerTarget
  /** Deprecated words in the attribute. */
  deprecated: string[]
}

/**
 * What a `trigger` (plus `trigger-target`, `trigger-hover-target` and
 * `trigger-scroll-target`) enables. `auto`, or no words at all, is gyro (with
 * a scroll fallback until tilt readings arrive) on touch devices and hover
 * elsewhere; `manual` alone enables nothing.
 */
export function resolveTrigger(
  trigger: string | null,
  targets: { target: string | null, hover: string | null, scroll: string | null },
  touch: boolean,
): ResolvedTrigger {
  const tokens = triggerTokens(trigger)
  const inputs = new Set<ParallaxInput>()
  for (const token of tokens.length
    ? tokens
    : ['auto']) {
    switch (token) {
      case 'hover':
      case 'self-hover':
      case 'page-hover':
        inputs.add('hover')
        break
      case 'gyro':
      case 'scroll':
        inputs.add(token)
        break
      case 'both':
        inputs.add('hover').add('gyro')
        break
      case 'auto':
        if (touch)
          inputs.add('gyro').add('scroll')
        else
          inputs.add('hover')
        break
    }
  }
  const target = parseTriggerTarget(targets.target)
  // `page-hover` meant the whole page, unless a target says otherwise.
  const legacyHover = tokens.includes('page-hover') && !tokens.includes('self-hover')
    ? 'document'
    : 'self'
  return {
    inputs,
    scrollFallback: inputs.has('scroll') && !tokens.includes('scroll'),
    hoverTarget: parseTriggerTarget(targets.hover) ?? target ?? legacyHover,
    scrollTarget: parseTriggerTarget(targets.scroll) ?? target ?? 'self',
    deprecated: tokens.filter(token => token in DEPRECATED_TRIGGERS),
  }
}

/**
 * The page's scroll position along one axis, on the same scale as an image
 * scrolling past: 1 at the start (top / inline-start), -1 at the end; 0 when it cannot scroll.
 * Handles negative `scrollLeft` values emitted by RTL (`dir="rtl"`) scroll containers.
 */
export function documentScrollProgress(scroll: number, scrollSize: number, viewport: number): number {
  const range = scrollSize - viewport
  if (range <= 0)
    return 0
  return Math.max(-1, Math.min(1, 1 - 2 * (Math.abs(scroll) / range)))
}

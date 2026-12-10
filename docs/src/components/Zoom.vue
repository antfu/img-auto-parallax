<script setup lang="ts">
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, CarouselViewport } from '@ui-sdk/vue/carousel'
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from '@ui-sdk/vue/dialog'
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'

// One full-screen viewer for the whole page: clicking any <img-auto-parallax>
// (outside `[data-no-zoom]`) opens a large copy with the same image and settings.

/** Copied from the clicked image (not its size: the copy fits the viewport, nor its trigger: see below). */
const COPIED = [
  'src',
  'src-depth',
  'alt',
  'model',
  'strength',
  'focus-depth',
  'zoom',
  'focus-blur',
  'focus-blur-on',
  'smoothing',
  'resolution',
  'view',
  'multiplier',
  'idle',
] as const

const open = ref(false)
const photos = shallowRef<Record<string, string>[]>([])
const page = ref(1)
const opener = shallowRef<HTMLButtonElement>()

function photoAttrs(image: Element): Record<string, string> {
  const attrs: Record<string, string> = {}
  for (const name of COPIED) {
    const value = image.getAttribute(name)
    if (value !== null)
      attrs[name] = value
  }
  return attrs
}

function onClick(event: MouseEvent): void {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey)
    return
  const element = event.target as Element | null
  const button = element?.closest<HTMLButtonElement>('[data-zoom-gallery] button')
  const target = button?.querySelector('img-auto-parallax') ?? element?.closest('img-auto-parallax')
  if (!target || target.closest('[data-no-zoom], [data-slot="dialog-content"]') || target.hasAttribute('disabled'))
    return
  const gallery = button?.closest('[data-zoom-gallery]')
  const images = gallery
    ? Array.from(gallery.querySelectorAll('img-auto-parallax'))
    : [target]
  photos.value = images.map(photoAttrs)
  page.value = images.indexOf(target) + 1
  opener.value = button ?? undefined
  open.value = true
}

onMounted(() => document.addEventListener('click', onClick))
onBeforeUnmount(() => document.removeEventListener('click', onClick))
</script>

<template>
  <Dialog v-model:open="open">
    <DialogBackdrop class="zoom-backdrop" />
    <DialogContent class="zoom-content" :initial-focus="opener ? '.zoom-viewport' : undefined" :final-focus="opener">
      <DialogTitle class="sr-only">
        {{ photos[page - 1]?.alt || 'Image' }}
      </DialogTitle>
      <Carousel v-if="open && photos.length > 1" v-model:page="page" class="h-full" aria-label="Example photos">
        <CarouselViewport class="zoom-viewport h-full" tabindex="0">
          <CarouselContent class="h-full">
            <CarouselItem v-for="(photo, index) in photos" :key="photo.src" class="zoom-slide basis-full min-w-0">
              <img-auto-parallax
                v-if="index + 1 === page"
                v-bind="photo"
                trigger="hover gyro"
                trigger-hover-target="document"
                class="zoom-image"
              />
              <img v-else :src="photo.src" :alt="photo.alt" loading="lazy">
            </CarouselItem>
          </CarouselContent>
        </CarouselViewport>
        <CarouselPrevious class="zoom-control zoom-previous" aria-label="Previous photo">
          <span class="i-ph-caret-left" />
        </CarouselPrevious>
        <CarouselNext class="zoom-control zoom-next" aria-label="Next photo">
          <span class="i-ph-caret-right" />
        </CarouselNext>
      </Carousel>
      <!-- The pointer anywhere in the viewer steers it, including the margin around the photo. -->
      <img-auto-parallax
        v-else-if="open"
        v-bind="photos[0]"
        trigger="hover gyro"
        trigger-hover-target="document"
        class="zoom-image"
      />
      <DialogClose class="zoom-control zoom-close" aria-label="Close">
        <span class="i-ph-x" />
      </DialogClose>
    </DialogContent>
  </Dialog>
</template>

<style>
.zoom-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: rgb(0 0 0 / 0.86);
  backdrop-filter: blur(8px);
  transition: opacity 0.2s ease;
}

.zoom-content {
  position: fixed;
  inset: 0;
  z-index: 61;
  width: 100vw;
  height: 100dvh;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  outline: none;
  transition:
    opacity 0.2s ease,
    scale 0.2s ease;
}

.zoom-backdrop[data-starting-style],
.zoom-backdrop[data-ending-style],
.zoom-content[data-starting-style],
.zoom-content[data-ending-style] {
  opacity: 0;
}

.zoom-content[data-starting-style],
.zoom-content[data-ending-style] {
  scale: 0.97;
}

/* Fill the viewport minus a margin; object-fit keeps the whole photo, at its own ratio. */
.zoom-image {
  position: absolute;
  inset: clamp(16px, 5vmin, 56px);
  width: auto;
  height: auto;
  object-fit: contain;
  background: transparent;
  border-radius: 8px;
}

.zoom-viewport {
  scrollbar-width: none;
}

.zoom-slide {
  padding: clamp(16px, 5vmin, 56px);
}

.zoom-slide > .zoom-image,
.zoom-slide > img {
  position: static;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.zoom-control {
  position: fixed;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border: 1px solid rgb(255 255 255 / 0.2);
  border-radius: 999px;
  background: rgb(0 0 0 / 0.5);
  color: #fff;
  cursor: pointer;
}

.zoom-close {
  top: 16px;
  right: 16px;
}

.zoom-previous,
.zoom-next {
  top: 50%;
  transform: translateY(-50%);
}

.zoom-previous { left: 16px; }
.zoom-next { right: 16px; }

.zoom-control[aria-disabled="true"] {
  opacity: 0.4;
}

.zoom-control:hover {
  background: rgb(255 255 255 / 0.15);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>

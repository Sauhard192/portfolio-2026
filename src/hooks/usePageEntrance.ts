import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { gsap } from 'gsap'
import { CASE_CONTENT_READY_EVENT, isInitialCaseStudyElement } from '../components/case-study/revealOwnership'
import { isStartupPending, STARTUP_READY_EVENT } from '../components/layout/startupTransition'
import {
  CASE_CAPTION_REVEAL_DELAY,
  CASE_CAPTION_REVEAL_DURATION,
  CASE_CAPTION_START_Y,
  CASE_IMAGE_STAGGER,
  CASE_IMAGE_START_SCALE,
  CASE_REVEAL_DELAY,
  CASE_REVEAL_DURATION,
  CASE_SCROLL_REVEAL_START_OPACITY,
  CASE_SCROLL_REVEAL_START_Y,
  CASE_SCROLL_SIDE_REVEAL_START,
  CASE_SCROLL_VERTICAL_REVEAL_START,
  CASE_SIDE_REVEAL_START,
} from '../components/case-study/revealTiming'

// Module memory lasts until refresh; each collection gets its own first Grid visit.
const visitedGridGalleries = new Set<string>()

const VIEWPORT_EDGE_BUFFER = 64
const CASE_META_STAGGER = 0.12
// Seconds: how quickly the case-study entrance finishes once the reader starts scrolling.
const CASE_ENTRANCE_RUSH = 0.3
const SCROLL_INTENT_EVENTS = ['wheel', 'touchmove', 'keydown'] as const
const SCROLL_KEYS = new Set(['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'End', 'Home', ' '])

const isVisibleInViewport = (element: HTMLElement) => {
  const bounds = element.getBoundingClientRect()
  return bounds.bottom > -VIEWPORT_EDGE_BUFFER
    && bounds.top < window.innerHeight + VIEWPORT_EDGE_BUFFER
}

const isCaseImage = (element: HTMLElement) => (
  element.classList.contains('case-study__hero')
  || element.classList.contains('case-study__image')
  || element.classList.contains('case-study__video')
)

const caseImageStart = (element: HTMLElement) => (
  element.classList.contains('case-study__video')
  || (element.classList.contains('case-study__image') && element.parentElement?.dataset.columns === '1')
    ? CASE_SIDE_REVEAL_START
    : 'inset(100% 0% 0% 0%)'
)

const caseScrollImageStart = (element: HTMLElement) => (
  element.classList.contains('case-study__video')
  || (element.classList.contains('case-study__image') && element.parentElement?.dataset.columns === '1')
    ? CASE_SCROLL_SIDE_REVEAL_START
    : CASE_SCROLL_VERTICAL_REVEAL_START
)

const caseImageRevealTarget = (element: HTMLElement) => (
  element.querySelector<HTMLElement>('.case-study__media-frame') ?? element
)

export function usePageEntrance(scopeRef: RefObject<HTMLElement | null>, view?: string) {
  const previousView = useRef(view)
  // Keep the decision stable across startup readiness and StrictMode effect replays.
  const gridVisit = useRef<{ key: string; view?: string; skip: boolean } | null>(null)
  const [startupReady, setStartupReady] = useState(() => !isStartupPending())

  useEffect(() => {
    if (startupReady) return

    const handleStartupReady = () => setStartupReady(true)
    window.addEventListener(STARTUP_READY_EVENT, handleStartupReady, { once: true })
    if (!isStartupPending()) setStartupReady(true)

    return () => window.removeEventListener(STARTUP_READY_EVENT, handleStartupReady)
  }, [startupReady])

  useLayoutEffect(() => {
    const scope = scopeRef.current
    if (!scope) return

    const galleryKey = scope.classList.contains('home-page') ? 'home' : scope.dataset.collection
    if (galleryKey && (!gridVisit.current || gridVisit.current.key !== galleryKey || gridVisit.current.view !== view)) {
      gridVisit.current = { key: galleryKey, view, skip: view === 'grid' && visitedGridGalleries.has(galleryKey) }
    }
    const skipGridImages = view === 'grid' && gridVisit.current?.skip === true
    scope.dataset.skipGridImageMotion = String(skipGridImages)
    const entranceImages = () => Array.from(scope.querySelectorAll<HTMLElement>('[data-enter-image]'))

    const switchingView = previousView.current !== view
    previousView.current = view
    // Other view switches keep their existing whole-surface fade.
    if (switchingView && view !== 'grid') return

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const headerElements = Array.from(
      switchingView ? [] : scope.querySelectorAll<HTMLElement>('[data-page-header]'),
    )
    const allTextLines = Array.from(scope.querySelectorAll<HTMLElement>('[data-enter-text]'))
    let allImages = entranceImages()
    const allMetadata = Array.from(scope.querySelectorAll<HTMLElement>('[data-enter-meta]'))
    const hero = scope.querySelector<HTMLElement>('.case-study__hero')
    const gallery = scope.querySelector<HTMLElement>('.project-gallery')
    let timeline: gsap.core.Timeline | null = null
    let entranceFrame = 0

    if (headerElements.length > 0) gsap.set(headerElements, { opacity: 0 })
    if (allTextLines.length > 0) gsap.set(allTextLines, { opacity: 0, y: 24 })
    if (allImages.length > 0) gsap.set(allImages, { opacity: 0 })
    if (allMetadata.length > 0) gsap.set(allMetadata, { opacity: 0, y: 14 })

    // The startup curtain hands off before the page's own entrance begins.
    if (!startupReady) return

    const markCaseContentReady = () => {
      scope.dataset.caseContentReady = 'true'
      scope.dispatchEvent(new Event(CASE_CONTENT_READY_EVENT))
    }

    // Case studies use one ordered entrance for what is visible at arrival.
    if (hero) {
      delete scope.dataset.caseContentReady
      const caseElements = Array.from(scope.querySelectorAll<HTMLElement>('[data-case-reveal]'))
      const initialCaseElements = caseElements.filter(isInitialCaseStudyElement)
      const title = scope.querySelector<HTMLElement>('.case-study__intro h1')
      const roles = scope.querySelector<HTMLElement>('.case-study__roles')
      const introLink = scope.querySelector<HTMLElement>('.case-study__intro .contact-link-button')

      initialCaseElements.forEach((element) => {
        element.dataset.caseRevealOwner = 'entrance'
      })

      if (!reducedMotion) {
        caseElements.forEach((element) => {
          const initial = element.dataset.caseRevealOwner === 'entrance'
          if (isCaseImage(element)) {
            if (initial) {
              gsap.set(caseImageRevealTarget(element), { opacity: 0, clipPath: caseImageStart(element) })
            } else {
              gsap.set(caseImageRevealTarget(element), {
                opacity: 1,
                clipPath: caseScrollImageStart(element),
              })
            }
            const image = element.querySelector('.progressive-image, .case-study__video-element')
            if (image) gsap.set(image, { scale: CASE_IMAGE_START_SCALE })
            const caption = element.querySelector('[data-case-caption]')
            if (caption) gsap.set(caption, initial
              ? { opacity: 0, y: 10 }
              : { opacity: CASE_SCROLL_REVEAL_START_OPACITY, y: CASE_CAPTION_START_Y })
          } else {
            gsap.set(element, initial
              ? { opacity: 0, y: 20 }
              : { opacity: CASE_SCROLL_REVEAL_START_OPACITY, y: CASE_SCROLL_REVEAL_START_Y })
          }
        })
      }

      const revealCaseElement = (
        sequence: gsap.core.Timeline,
        element: HTMLElement,
        position?: gsap.Position,
      ) => {
        if (isCaseImage(element)) {
          sequence.to(caseImageRevealTarget(element), {
            opacity: 1,
            clipPath: 'inset(0% 0% 0% 0%)',
            duration: CASE_REVEAL_DURATION,
            ease: 'power2.out',
            clearProps: 'clipPath',
          }, position)
          const image = element.querySelector('.progressive-image, .case-study__video-element')
          if (image) sequence.to(image, {
            scale: 1,
            duration: CASE_REVEAL_DURATION,
            ease: 'power2.out',
            clearProps: 'transform',
          }, '<')
          const caption = element.querySelector('[data-case-caption]')
          if (caption) sequence.to(caption, {
            opacity: 1,
            y: 0,
            duration: CASE_CAPTION_REVEAL_DURATION,
            ease: 'power2.out',
            clearProps: 'opacity,transform',
          }, `<+=${CASE_CAPTION_REVEAL_DELAY}`)
        } else {
          sequence.to(element, {
            opacity: 1,
            y: 0,
            duration: 0.62,
            ease: 'power3.out',
            clearProps: 'opacity,transform',
          }, position)
        }
      }

      // Scrolling during the entrance fast-forwards it instead of being blocked.
      let rushRequested = false
      const rushEntrance = () => {
        if (!timeline) return
        const remaining = timeline.duration() - timeline.time()
        if (remaining > CASE_ENTRANCE_RUSH) timeline.timeScale(remaining / CASE_ENTRANCE_RUSH)
      }
      const handleScrollIntent = (event: Event) => {
        if (event instanceof KeyboardEvent && !SCROLL_KEYS.has(event.key)) return
        removeScrollIntentListeners()
        rushRequested = true
        rushEntrance()
      }
      const removeScrollIntentListeners = () => {
        SCROLL_INTENT_EVENTS.forEach(type => window.removeEventListener(type, handleScrollIntent, true))
      }
      SCROLL_INTENT_EVENTS.forEach(type => (
        window.addEventListener(type, handleScrollIntent, { capture: true, passive: true })
      ))
      const markCaseEntranceDone = () => {
        removeScrollIntentListeners()
        markCaseContentReady()
      }

      entranceFrame = requestAnimationFrame(() => {
        entranceFrame = requestAnimationFrame(() => {
          if (reducedMotion) {
            timeline = gsap.timeline({ onComplete: markCaseEntranceDone }).to(
              [...headerElements, ...allTextLines, ...allMetadata, ...initialCaseElements],
              { opacity: 1, y: 0, duration: 0.22, stagger: 0.025, ease: 'power2.out' },
            )
            if (rushRequested) rushEntrance()
            return
          }

          timeline = gsap.timeline({ defaults: { ease: 'power3.out' } })

          if (headerElements.length > 0) {
            timeline.to(headerElements, { opacity: 1, duration: 0.38 })
          }
          timeline.addLabel('caseIntro')

          if (title) {
            timeline.to(title, { opacity: 1, y: 0, duration: 0.62 }, 'caseIntro')
          }
          if (hero.dataset.caseRevealOwner === 'entrance') {
            revealCaseElement(timeline, hero, 'caseIntro')
          }

          const introDetails = [roles, introLink].filter((element): element is HTMLElement => Boolean(element))
          if (introDetails.length > 0) {
            timeline.to(introDetails, {
              opacity: 1,
              y: 0,
              duration: 0.62,
              stagger: 0.08,
            }, 'caseIntro+=0.15')
          }

          const initialMetadata = initialCaseElements.filter(element => element.hasAttribute('data-case-meta'))
          if (initialMetadata.length > 0) {
            timeline.to(initialMetadata, {
              opacity: 1,
              y: 0,
              duration: 0.62,
              stagger: CASE_META_STAGGER,
              ease: 'power3.out',
              clearProps: 'opacity,transform',
            }, `+=${CASE_REVEAL_DELAY}`)
          }

          const initialSections = initialCaseElements.filter(element => (
            element !== hero && !element.hasAttribute('data-case-meta')
          ))
          initialSections.forEach((element, index) => {
            revealCaseElement(
              timeline!,
              element,
              index === 0 ? `+=${CASE_REVEAL_DELAY}` : `-=${CASE_REVEAL_DURATION - CASE_IMAGE_STAGGER}`,
            )
          })

          timeline.call(markCaseEntranceDone)
          if (rushRequested) rushEntrance()
        })
      })

      return () => {
        removeScrollIntentListeners()
        cancelAnimationFrame(entranceFrame)
        timeline?.kill()
        delete scope.dataset.caseContentReady
        initialCaseElements.forEach((element) => { delete element.dataset.caseRevealOwner })
        const allElements = [
          ...headerElements,
          ...allTextLines,
          ...allImages,
          ...allMetadata,
          ...caseElements,
        ]
        gsap.set(allElements, { clearProps: 'opacity,transform,clipPath' })
        caseElements.forEach((element) => {
          const revealTarget = caseImageRevealTarget(element)
          if (revealTarget !== element) gsap.set(revealTarget, { clearProps: 'opacity,transform,clipPath' })
          const image = element.querySelector('.progressive-image, .case-study__video-element')
          if (image) gsap.set(image, { clearProps: 'transform' })
          const caption = element.querySelector('[data-case-caption]')
          if (caption) gsap.set(caption, { clearProps: 'opacity,transform' })
        })
      }
    }

    const startEntrance = () => {
      cancelAnimationFrame(entranceFrame)
      entranceFrame = requestAnimationFrame(() => {
        entranceFrame = requestAnimationFrame(() => {
          // Responsive cycle sizing may have added cards since the first render.
          allImages = entranceImages()
          if (galleryKey && view === 'grid' && allImages.length > 0) visitedGridGalleries.add(galleryKey)
          if (allImages.length) gsap.set(allImages, { opacity: 0 })
          const textLines = allTextLines.filter(isVisibleInViewport)
          const visibleImages = allImages.filter(isVisibleInViewport)
          const images = skipGridImages ? allImages : gsap.utils.shuffle([...visibleImages])
          const metadata = allMetadata.filter(isVisibleInViewport)
          const hiddenTextLines = allTextLines.filter(element => !textLines.includes(element))
          const hiddenImages = skipGridImages ? [] : allImages.filter(element => !visibleImages.includes(element))
          const hiddenMetadata = allMetadata.filter(element => !metadata.includes(element))

          if (hiddenTextLines.length > 0) gsap.set(hiddenTextLines, { clearProps: 'opacity,transform' })
          if (hiddenImages.length > 0) gsap.set(hiddenImages, { clearProps: 'opacity,clipPath' })
          if (hiddenMetadata.length > 0) gsap.set(hiddenMetadata, { clearProps: 'opacity,transform' })

          timeline = gsap.timeline({ defaults: { ease: 'power3.out' } })
          if (headerElements.length > 0) timeline.to(headerElements, { opacity: 1, duration: reducedMotion ? 0.22 : 0.38 })
          if (textLines.length > 0) timeline.to(textLines, {
            opacity: 1,
            y: 0,
            duration: reducedMotion ? 0.22 : 0.62,
            stagger: reducedMotion ? 0.025 : 0.09,
          }, '-=0.08')
          if (images.length > 0) timeline.to(images, {
            opacity: 1,
            duration: skipGridImages ? (reducedMotion ? 0 : 0.15) : reducedMotion ? 0.22 : 0.62,
            stagger: skipGridImages ? 0 : reducedMotion ? 0.025 : 0.075,
            ease: 'power2.out',
            clearProps: 'opacity',
          }, skipGridImages ? 0 : '-=0.18')
          if (metadata.length > 0) timeline.to(metadata, {
            opacity: 1,
            y: 0,
            duration: reducedMotion ? 0.22 : 0.46,
            stagger: reducedMotion ? 0.025 : 0.07,
          }, '+=0.15')
        })
      })
    }

    if (gallery && gallery.dataset.entranceReady !== 'true') {
      gallery.addEventListener('portfolio:gallery-ready', startEntrance, { once: true })
    } else {
      startEntrance()
    }

    return () => {
      gallery?.removeEventListener('portfolio:gallery-ready', startEntrance)
      cancelAnimationFrame(entranceFrame)
      timeline?.kill()
      const allElements = [...headerElements, ...allTextLines, ...allImages, ...allMetadata]
      if (allElements.length > 0) gsap.set(allElements, { clearProps: 'opacity,transform,clipPath' })
    }
  }, [scopeRef, startupReady, view])
}

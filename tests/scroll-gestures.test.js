import assert from 'node:assert/strict'
import { createFrameScrollMotion, createScrollGestures, isScrollGesture } from '../app/lib/scroll-gestures.js'

function harness () {
    const progress = [], triggers = [], pans = [], scales = []
    let pending
    const gestures = createScrollGestures({
        onProgress: value => progress.push(value), onTrigger: value => triggers.push(value),
        onPan: value => pans.push(value), onScale: value => scales.push(value),
        schedule: callback => { pending = callback; return 1 }, cancel: () => { pending = null }
    })
    return { ...gestures, progress, triggers, pans, scales, idle: () => pending?.() }
}

function motionHarness ({ scrollWidth = 3000, clientWidth = 1000, reducedMotion = false } = {}) {
    const props = new Map()
    const node = {
        scrollLeft: 0,
        scrollWidth,
        clientWidth,
        style: {
            setProperty: (name, value) => props.set(name, value),
            removeProperty: name => props.delete(name),
            getPropertyValue: name => props.get(name) ?? ''
        }
    }
    const activeStates = []
    const queue = new Map()
    let nextId = 1
    let time = 0
    const motion = createFrameScrollMotion({
        getContainer: () => node,
        onActiveChange: value => activeStates.push(value),
        requestFrame: callback => {
            const id = nextId++
            queue.set(id, callback)
            return id
        },
        cancelFrame: id => { queue.delete(id) },
        now: () => time,
        prefersReducedMotion: () => reducedMotion
    })
    function step (ms = 16) {
        time += ms
        const entries = [...queue.entries()]
        queue.clear()
        for (const [, callback] of entries) {
            callback(time)
        }
    }
    function flush (maxSteps = 120) {
        let count = 0
        while (queue.size > 0 && count < maxSteps) {
            step(16)
            count++
        }
        return count
    }
    return { motion, node, activeStates, step, flush, pendingFrames: () => queue.size }
}

const wheel = (deltaY, extra = {}) => ({ deltaX: 0, deltaY, deltaMode: 0, shiftKey: false, ...extra })

Deno.test('overview thresholds normalize wheel units, cancel on reversal and trigger once per burst', () => {
    const h = harness()
    h.wheel(wheel(-10000))
    assert.equal(h.progress.at(-1).progress, 1 / 3)
    assert.deepEqual(h.triggers, [])
    h.wheel(wheel(5, { deltaMode: 1 }))
    assert.equal(h.progress.at(-1).progress, 1 / 3)
    h.wheel(wheel(80))
    h.wheel(wheel(80))
    assert.deepEqual(h.triggers, [1])
    h.wheel(wheel(-800))
    assert.deepEqual(h.triggers, [1])
    h.idle()
    assert.equal(h.progress.at(-1), null)
    for (let index = 0; index < 3; index++) {
        h.wheel(wheel(-1, { deltaMode: 2 }))
    }
    assert.deepEqual(h.triggers, [1, -1])
    h.reset()
})

Deno.test('trackpad overview gestures reach trigger well within one trackpad swipe', () => {
    const h = harness()
    for (let index = 0; index < 10; index++) {
        h.wheel(wheel(-8))
    }
    assert.deepEqual(h.triggers, [-1])
    assert.equal(h.progress.at(-1).progress, 1)
    h.reset()
})

Deno.test('frame scrolling locks axes per burst, starts ten percent smaller and restores on release', () => {
    const h = harness()
    h.setFrameMode(true)
    assert.deepEqual(h.scales, [0.9])
    h.wheel(wheel(2, { deltaX: 40, shiftKey: true }))
    h.wheel(wheel(-100, { deltaX: 3, shiftKey: true }))
    assert.deepEqual(h.pans, [40, 3])
    assert.deepEqual(h.scales, [0.9])
    h.idle()
    h.wheel(wheel(-100, { deltaX: 2, shiftKey: true }))
    assert.ok(Math.abs(h.scales.at(-1) - 0.68) < 1e-9)
    h.wheel(wheel(-10000, { deltaX: 200, shiftKey: true }))
    assert.equal(h.scales.at(-1), 0.45)
    assert.deepEqual(h.pans, [40, 3])
    h.wheel(wheel(10000, { shiftKey: true }))
    assert.equal(h.scales.at(-1), 0.9)
    h.setFrameMode(false)
    assert.equal(h.scales.at(-1), 1)
    assert.deepEqual(h.triggers, [])
    h.reset()
})

Deno.test('axis lock ignores tiny touchdown cross-axis jitter and preserves buffered deltas', () => {
    const h = harness()
    h.setFrameMode(true)
    h.wheel(wheel(1, { deltaX: 0, shiftKey: true }))
    h.wheel(wheel(1, { deltaX: 3, shiftKey: true }))
    h.wheel(wheel(0, { deltaX: 6, shiftKey: true }))
    assert.deepEqual(h.pans, [9])
    assert.deepEqual(h.scales, [0.9])
    h.idle()
    h.wheel(wheel(0, { deltaX: 2, shiftKey: true }))
    h.wheel(wheel(-10, { deltaX: 1, shiftKey: true }))
    assert.ok(h.scales.at(-1) < 0.9)
    assert.deepEqual(h.pans, [9])
    h.reset()
})

Deno.test('frame scroll motion transitions scale smoothly without jumping and pans smoothly with edge clamping', () => {
    const m = motionHarness()
    m.motion.setScale(0.9)
    assert.equal(m.activeStates.at(-1), true)
    assert.equal(m.node.style.getPropertyValue('--frame-scroll-scale'), '1.0000')
    m.step(16)
    const firstFrameScale = Number(m.node.style.getPropertyValue('--frame-scroll-scale'))
    assert.ok(firstFrameScale < 1 && firstFrameScale > 0.9, `expected intermediate zoom scale, got ${firstFrameScale}`)
    m.flush()
    assert.equal(m.node.style.getPropertyValue('--frame-scroll-scale'), '0.9000')

    m.motion.pan(100)
    m.step(16)
    const firstPanLeft = m.node.scrollLeft
    assert.ok(firstPanLeft > 0 && firstPanLeft < 240)
    m.flush()
    assert.ok(m.node.scrollLeft > 240, 'pan gain should move faster than 1:1 across wide frames')

    const beforeEdge = m.node.scrollLeft
    m.motion.pan(-10000)
    m.flush()
    assert.equal(m.node.scrollLeft, 0)
    m.motion.pan(40)
    m.step(16)
    assert.ok(m.node.scrollLeft > 0 && beforeEdge > 0, 'edge clamp prevents invisible scroll debt on reversal')
    m.flush()

    m.motion.setScale(1)
    m.step(16)
    const returningScale = Number(m.node.style.getPropertyValue('--frame-scroll-scale'))
    assert.ok(returningScale > 0.9 && returningScale < 1, `expected smooth exit scale, got ${returningScale}`)
    m.flush()
    assert.equal(m.node.style.getPropertyValue('--frame-scroll-scale'), '')
    assert.equal(m.activeStates.at(-1), false)
    assert.equal(m.pendingFrames(), 0)
})

Deno.test('frame scroll motion respects prefers-reduced-motion and cancelPan', () => {
    const m = motionHarness({ reducedMotion: true })
    m.motion.setScale(0.9)
    assert.equal(m.node.style.getPropertyValue('--frame-scroll-scale'), '0.9000')
    assert.equal(m.pendingFrames(), 0)
    m.motion.pan(50)
    assert.ok(m.node.scrollLeft > 100)
    m.motion.setScale(1)
    assert.equal(m.node.style.getPropertyValue('--frame-scroll-scale'), '')
    assert.equal(m.activeStates.at(-1), false)

    const smooth = motionHarness()
    smooth.motion.pan(120)
    smooth.step(16)
    const mid = smooth.node.scrollLeft
    smooth.motion.cancelPan()
    smooth.flush()
    assert.equal(smooth.node.scrollLeft, mid)
    assert.equal(smooth.activeStates.at(-1), false)
})

Deno.test('horizontal gestures never open overviews and modifier selection leaves ordinary zoom alone', () => {
    const h = harness()
    for (let index = 0; index < 10; index++) {
        h.wheel(wheel(-40, { deltaX: 100 }))
    }
    assert.deepEqual(h.triggers, [])
    assert.equal(isScrollGesture({ altKey: true }, 'option'), true)
    assert.equal(isScrollGesture({ ctrlKey: true }, 'option'), false)
    assert.equal(isScrollGesture({ ctrlKey: true }, 'control'), true)
    assert.equal(isScrollGesture({ altKey: true, ctrlKey: true }, 'control'), false)
    assert.equal(isScrollGesture({ altKey: true, metaKey: true }, 'option'), false)
    h.reset()
})

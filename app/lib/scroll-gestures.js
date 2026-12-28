const BURST_IDLE_MS = 240
const OVERVIEW_THRESHOLD = 75
const OVERVIEW_MAX_STEP = 25
const FRAME_BASE_SCALE = 0.9
const FRAME_MIN_SCALE = 0.45
const SCALE_SCROLL_GAIN = 0.0022
const AXIS_LOCK_THRESHOLD = 8
const PAN_GAIN = 2.2
const PAN_SMOOTHING = 22
const SCALE_SMOOTHING = 15
const SCALE_EPSILON = 0.0005
const PAN_EPSILON = 0.25
const MAX_FRAME_DT = 0.032

let startupModifier

export function getScrollGestureModifier () {
    if (!startupModifier) {
        startupModifier = localStorage.getItem('scrollGestureModifier') === 'control' ? 'control' : 'option'
    }
    return startupModifier
}

export function isScrollGesture (event, modifier) {
    return !!(!event.metaKey && (modifier === 'control' ? event.ctrlKey && !event.altKey : event.altKey && !event.ctrlKey))
}

export function createFrameScrollMotion ({
    getContainer,
    onActiveChange = () => {},
    requestFrame = callback => requestAnimationFrame(callback),
    cancelFrame = id => cancelAnimationFrame(id),
    now = () => performance.now(),
    prefersReducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}) {
    let targetScale = 1
    let currentScale = 1
    let targetScrollLeft = 0
    let currentScrollLeft = 0
    let panActive = false
    let animating = false
    let frameId = null
    let lastTime = 0

    function setAnimating (next) {
        if (animating === next) {
            return
        }
        animating = next
        onActiveChange(next)
    }

    function applyScale (node, value) {
        if (!node) {
            return
        }
        if (Math.abs(value - 1) < SCALE_EPSILON && targetScale === 1) {
            node.style.removeProperty('--frame-scroll-scale')
        } else {
            node.style.setProperty('--frame-scroll-scale', value.toFixed(4))
        }
    }

    function stopLoop () {
        if (frameId !== null) {
            cancelFrame(frameId)
            frameId = null
        }
        lastTime = 0
    }

    function tick (timestamp) {
        frameId = null
        const node = getContainer()
        if (!node) {
            stopLoop()
            currentScale = targetScale
            panActive = false
            setAnimating(targetScale !== 1)
            return
        }

        const currentTime = typeof timestamp === 'number' ? timestamp : now()
        const dt = lastTime ? Math.min(Math.max((currentTime - lastTime) / 1000, 0.001), MAX_FRAME_DT) : 1 / 60
        lastTime = currentTime

        const reduced = prefersReducedMotion()
        let needsMore = false

        if (Math.abs(targetScale - currentScale) >= SCALE_EPSILON) {
            if (reduced) {
                currentScale = targetScale
            } else {
                const alpha = 1 - Math.exp(-SCALE_SMOOTHING * dt)
                currentScale += (targetScale - currentScale) * alpha
                if (Math.abs(targetScale - currentScale) < SCALE_EPSILON) {
                    currentScale = targetScale
                } else {
                    needsMore = true
                }
            }
            applyScale(node, currentScale)
        } else if (currentScale !== targetScale) {
            currentScale = targetScale
            applyScale(node, currentScale)
        }

        if (panActive) {
            const maxScrollLeft = Math.max(0, node.scrollWidth - node.clientWidth)
            targetScrollLeft = Math.max(0, Math.min(maxScrollLeft, targetScrollLeft))
            const remaining = targetScrollLeft - currentScrollLeft
            if (Math.abs(remaining) < PAN_EPSILON || reduced) {
                currentScrollLeft = targetScrollLeft
                node.scrollLeft = currentScrollLeft
                panActive = false
            } else {
                const alpha = 1 - Math.exp(-PAN_SMOOTHING * dt)
                currentScrollLeft += remaining * alpha
                node.scrollLeft = currentScrollLeft
                needsMore = true
            }
        }

        if (needsMore) {
            frameId = requestFrame(tick)
        } else {
            lastTime = 0
            if (targetScale === 1 && !panActive) {
                applyScale(node, 1)
                setAnimating(false)
            }
        }
    }

    function scheduleTick () {
        if (frameId === null) {
            lastTime = 0
            frameId = requestFrame(tick)
        }
    }

    function setScale (scale) {
        targetScale = scale
        const node = getContainer()
        if (scale !== 1) {
            setAnimating(true)
            if (prefersReducedMotion()) {
                currentScale = scale
                applyScale(node, currentScale)
                return
            }
            applyScale(node, currentScale)
            scheduleTick()
            return
        }
        if (prefersReducedMotion()) {
            currentScale = 1
            applyScale(node, 1)
            if (!panActive) {
                stopLoop()
                setAnimating(false)
            }
            return
        }
        if (Math.abs(currentScale - 1) >= SCALE_EPSILON || panActive) {
            setAnimating(true)
            scheduleTick()
        } else {
            currentScale = 1
            applyScale(node, 1)
            setAnimating(false)
        }
    }

    function pan (delta) {
        const node = getContainer()
        if (!node || !delta) {
            return
        }
        const maxScrollLeft = Math.max(0, node.scrollWidth - node.clientWidth)
        if (!panActive) {
            currentScrollLeft = node.scrollLeft
            targetScrollLeft = currentScrollLeft
            panActive = true
        }
        const effectiveScale = Math.max(FRAME_MIN_SCALE, targetScale)
        targetScrollLeft = Math.max(0, Math.min(maxScrollLeft, targetScrollLeft + (delta * PAN_GAIN) / effectiveScale))
        setAnimating(true)
        if (prefersReducedMotion()) {
            currentScrollLeft = targetScrollLeft
            if (typeof node.scrollTo === 'function') {
                node.scrollTo({ left: currentScrollLeft, behavior: 'instant' })
            } else {
                node.scrollLeft = currentScrollLeft
            }
            panActive = false
            if (targetScale === 1) {
                setAnimating(false)
            }
            return
        }
        scheduleTick()
    }

    function cancelPan () {
        panActive = false
        if (targetScale === 1 && Math.abs(currentScale - 1) < SCALE_EPSILON) {
            stopLoop()
            const node = getContainer()
            currentScale = 1
            applyScale(node, 1)
            setAnimating(false)
        }
    }

    function reset () {
        stopLoop()
        targetScale = 1
        currentScale = 1
        panActive = false
        const node = getContainer()
        applyScale(node, 1)
        setAnimating(false)
    }

    return { setScale, pan, cancelPan, reset }
}

export function createScrollGestures ({ onProgress, onTrigger, onPan, onScale, onCancelPan = () => {}, isOverviewOpen = () => false, schedule = setTimeout, cancel = clearTimeout }) {
    let direction = 0
    let distance = 0
    let triggered = false
    let axis = null
    let axisX = 0
    let axisY = 0
    let pendingX = 0
    let pendingY = 0
    let scale = 1
    let timer = null

    function clearAxis () {
        axis = null
        axisX = 0
        axisY = 0
        pendingX = 0
        pendingY = 0
    }

    function resetBurst () {
        direction = 0
        distance = 0
        triggered = false
        clearAxis()
        onProgress(null)
    }

    function setFrameMode (active) {
        if (active === (scale !== 1)) {
            return
        }
        scale = active ? FRAME_BASE_SCALE : 1
        clearAxis()
        onScale(scale)
    }

    function wheel (event, frameMode = event.shiftKey) {
        cancel(timer)
        timer = schedule(resetBurst, BURST_IDLE_MS)
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 800 : 1
        const x = event.deltaX * unit
        const y = event.deltaY * unit
        setFrameMode(frameMode)
        if (frameMode) {
            onProgress(null)
            let dx = x
            let dy = y
            if (!axis && (x || y)) {
                axisX += Math.abs(x)
                axisY += Math.abs(y)
                pendingX += x
                pendingY += y
                if (Math.max(axisX, axisY) < AXIS_LOCK_THRESHOLD) {
                    return
                }
                axis = axisX >= axisY ? 'x' : 'y'
                dx = pendingX
                dy = pendingY
                pendingX = 0
                pendingY = 0
            }
            if (axis === 'x') {
                if (dx) {
                    onPan(dx)
                }
            } else if (axis === 'y') {
                if (dy) {
                    const nextScale = Math.max(FRAME_MIN_SCALE, Math.min(FRAME_BASE_SCALE, scale + dy * SCALE_SCROLL_GAIN))
                    if (nextScale !== scale) {
                        scale = nextScale
                        onScale(scale)
                    }
                }
            }
            return
        }
        if (triggered || !y || Math.abs(x) > Math.abs(y)) {
            return
        }
        const nextDirection = Math.sign(y)
        if (direction !== nextDirection) {
            direction = nextDirection
            distance = 0
        }
        distance += Math.min(OVERVIEW_MAX_STEP, Math.abs(y))
        const progress = Math.min(1, distance / OVERVIEW_THRESHOLD)
        onProgress({ direction, progress })
        if (progress === 1) {
            triggered = true
            onTrigger(direction)
        }
    }

    function reset () {
        cancel(timer)
        timer = null
        resetBurst()
        setFrameMode(false)
    }

    function listen (target) {
        const modifier = getScrollGestureModifier()
        const updateFrameMode = event => {
            setFrameMode(isScrollGesture(event, modifier) && event.shiftKey && !isOverviewOpen())
        }
        const shellWheel = event => {
            if (!isScrollGesture(event, modifier)) {
                setFrameMode(false)
                onCancelPan()
                return
            }
            event.preventDefault()
            event.stopImmediatePropagation()
            if (!event.shiftKey || !isOverviewOpen()) {
                wheel(event)
            }
        }
        const release = () => {
            if (!target.document.hasFocus()) {
                reset()
            }
        }
        const frameInput = ({ detail }) => {
            if (detail.type === 'wheel') {
                if (isScrollGesture(detail, modifier) && (!detail.shiftKey || !isOverviewOpen())) {
                    wheel(detail)
                }
            } else if (detail.type === 'keydown' || detail.type === 'keyup') {
                updateFrameMode(detail)
            } else if (detail.type === 'blur') {
                release()
            }
        }
        target.addEventListener('wheel', shellWheel, { capture: true, passive: false })
        target.addEventListener('keydown', updateFrameMode, true)
        target.addEventListener('keyup', updateFrameMode, true)
        target.addEventListener('blur', release)
        target.addEventListener('darc-controlled-frame-input', frameInput)
        return () => {
            target.removeEventListener('wheel', shellWheel, true)
            target.removeEventListener('keydown', updateFrameMode, true)
            target.removeEventListener('keyup', updateFrameMode, true)
            target.removeEventListener('blur', release)
            target.removeEventListener('darc-controlled-frame-input', frameInput)
            reset()
            onCancelPan()
        }
    }

    return { wheel, setFrameMode, reset, listen }
}

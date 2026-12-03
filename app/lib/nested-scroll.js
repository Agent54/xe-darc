const DEFAULT_IDLE_MS = 180
const EDGE_EPSILON = 0.5

function pixelDelta (delta, deltaMode, pageSize) {
    if (deltaMode === 1) {
        return delta * 16
    }
    if (deltaMode === 2) {
        return delta * pageSize
    }
    return delta
}

function isScrollable (element, axis) {
    const style = getComputedStyle(element)
    const overflow = axis === 'y' ? style.overflowY : style.overflowX
    if (overflow !== 'auto' && overflow !== 'scroll') {
        return false
    }
    if (axis === 'y') {
        return element.scrollHeight - element.clientHeight > 1
    }
    return element.scrollWidth - element.clientWidth > 1
}

function applyScroll (element, axis, delta) {
    if (!delta) {
        return 0
    }
    if (axis === 'y') {
        const before = element.scrollTop
        let next = before + delta
        // Keep upward handoff from crossing a pinned-section tension boundary.
        if (delta < 0 && element.dataset.pinnedBoundary !== undefined) {
            const boundary = Number(element.dataset.pinnedBoundary)
            if (Number.isFinite(boundary) && before >= boundary - 1 && next < boundary) {
                next = boundary
            }
        }
        element.scrollTop = next
        return element.scrollTop - before
    }
    const before = element.scrollLeft
    element.scrollLeft = before + delta
    return element.scrollLeft - before
}

// Route wheel input through nested scroll panes without child overscroll,
// handing off directly to the parent at edges while keeping children locked out during parent scrolls.
export function nestedScroll (node, options = {}) {
    let selector = typeof options === 'string' ? options : options.selector || ''
    let parentOption = typeof options === 'string' ? null : options.parent || null
    let idleMs = typeof options === 'string' ? DEFAULT_IDLE_MS : (options.idleMs ?? DEFAULT_IDLE_MS)

    const listenerTarget = (typeof parentOption === 'string' ? node.closest(parentOption) : null) || node

    let owner = null
    let ownerAxis = null
    let lockedParent = null
    let scrollListenerTarget = null
    let idleTimer = null

    function resolveParent () {
        if (typeof parentOption === 'function') {
            return parentOption(node) || node
        }
        if (typeof parentOption === 'string') {
            return node.closest(parentOption) || node
        }
        return node
    }

    function bindScroll (target) {
        if (scrollListenerTarget === target) {
            return
        }
        scrollListenerTarget?.removeEventListener('scroll', onScroll)
        scrollListenerTarget = target
        scrollListenerTarget?.addEventListener('scroll', onScroll, { passive: true })
    }

    function clearLock () {
        clearTimeout(idleTimer)
        idleTimer = null
        if (lockedParent) {
            delete lockedParent.dataset.nestedScrollLock
            lockedParent = null
        }
        bindScroll(null)
        owner = null
        ownerAxis = null
    }

    function refreshIdle () {
        clearTimeout(idleTimer)
        idleTimer = setTimeout(clearLock, idleMs)
    }

    function lockToParent (parent) {
        if (lockedParent && lockedParent !== parent) {
            delete lockedParent.dataset.nestedScrollLock
        }
        owner = 'parent'
        ownerAxis = 'y'
        lockedParent = parent
        parent.dataset.nestedScrollLock = 'parent'
        bindScroll(parent)
        refreshIdle()
    }

    function lockToChild (child, axis) {
        if (lockedParent) {
            delete lockedParent.dataset.nestedScrollLock
            lockedParent = null
        }
        bindScroll(null)
        owner = child
        ownerAxis = axis
        refreshIdle()
    }

    function collectChildren (targetElement, parent, axis) {
        const result = []
        if (!selector || !targetElement) {
            return result
        }
        for (
            let current = targetElement.closest(selector);
            current && current !== parent && current !== listenerTarget && parent.contains(current);
            current = current.parentElement?.closest(selector)
        ) {
            if (isScrollable(current, axis)) {
                result.push(current)
            }
        }
        return result
    }

    function hasUnmanagedScroller (targetElement, parent, axis) {
        for (
            let current = targetElement;
            current && current !== parent && current !== listenerTarget;
            current = current.parentElement
        ) {
            if (selector && current.matches(selector)) {
                continue
            }
            if (isScrollable(current, axis)) {
                return true
            }
        }
        return false
    }

    function onScroll (event) {
        if (owner === 'parent' && event.target === lockedParent) {
            refreshIdle()
        }
    }

    function onWheel (event) {
        if (event.ctrlKey || event.metaKey || (!event.deltaX && !event.deltaY)) {
            return
        }
        const parent = resolveParent()
        if (!parent) {
            return
        }
        if (event.defaultPrevented) {
            if (Math.abs(event.deltaY) >= Math.abs(event.deltaX)) {
                lockToParent(parent)
            }
            return
        }

        const dx = pixelDelta(event.deltaX, event.deltaMode, parent.clientWidth)
        const dy = pixelDelta(event.deltaY, event.deltaMode, parent.clientHeight)
        const keepVertical = owner instanceof Element && ownerAxis === 'y' && dy !== 0 && Math.abs(dx) <= Math.abs(dy) * 2
        const axis = keepVertical || Math.abs(dy) >= Math.abs(dx) ? 'y' : 'x'
        const delta = axis === 'y' ? dy : dx
        if (!delta) {
            return
        }

        const targetElement = event.target instanceof Element ? event.target : event.target?.parentElement
        const children = collectChildren(targetElement, parent, axis)

        if (owner === 'parent') {
            if (axis === 'y') {
                if (children.length === 0 && hasUnmanagedScroller(targetElement, parent, axis)) {
                    return
                }
                lockToParent(parent)
                if (children.length > 0) {
                    event.preventDefault()
                    applyScroll(parent, 'y', delta)
                }
                return
            }
            if (children.length > 0 && !isScrollable(parent, 'x')) {
                event.preventDefault()
                refreshIdle()
            }
            return
        }

        if (children.length === 0) {
            if (hasUnmanagedScroller(targetElement, parent, axis)) {
                return
            }
            if (axis === 'y') {
                lockToParent(parent)
            }
            return
        }

        event.preventDefault()

        let remaining = delta
        for (const child of children) {
            const moved = applyScroll(child, axis, remaining)
            remaining -= moved
            if (Math.abs(remaining) <= EDGE_EPSILON) {
                lockToChild(child, axis)
                return
            }
        }

        if (axis === 'y') {
            applyScroll(parent, 'y', remaining)
            lockToParent(parent)
        } else {
            if (isScrollable(parent, 'x')) {
                applyScroll(parent, 'x', remaining)
            }
            refreshIdle()
        }
    }

    listenerTarget.addEventListener('wheel', onWheel, { passive: false })
    listenerTarget.addEventListener('pointerdown', clearLock, true)
    listenerTarget.addEventListener('mousedown', clearLock, true)

    return {
        update (nextOptions = {}) {
            selector = typeof nextOptions === 'string' ? nextOptions : nextOptions.selector || ''
            parentOption = typeof nextOptions === 'string' ? null : nextOptions.parent || null
            idleMs = typeof nextOptions === 'string' ? DEFAULT_IDLE_MS : (nextOptions.idleMs ?? DEFAULT_IDLE_MS)
        },
        destroy () {
            clearLock()
            listenerTarget.removeEventListener('wheel', onWheel)
            listenerTarget.removeEventListener('pointerdown', clearLock, true)
            listenerTarget.removeEventListener('mousedown', clearLock, true)
        }
    }
}

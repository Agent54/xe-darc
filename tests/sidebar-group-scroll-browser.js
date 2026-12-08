import assert from 'node:assert/strict'
import { withSidebarFixture } from './sidebar-browser-fixture.js'

await withSidebarFixture('sidebar-group-scroll', async ({ page }) => {
    await page.evaluate(() => window.flushSync(() => {
        const data = window.data
        const tabs = Array.from({ length: 24 }, (_, group) =>
            Array.from({ length: 8 }, (_, member) => ({
                ...data.docs.outside, id: `group-${group}-${member}`, title: `Tab ${group}-${member}`,
                tabGroupId: `group-${group}`, tabGroupOrder: member, order: group
            }))
        ).flat()
        tabs.push({ ...data.docs.outside, id: 'standalone', title: 'Standalone', order: 12.5 })
        data.spaces.space.tabs = tabs
        for (const tab of tabs) data.docs[tab.id] = tab
    }))

    const toggleAll = async () => {
        await page.click('.space-group-toggle')
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    }
    const activePosition = () => page.evaluate(() => {
        const list = document.querySelector('.space-tabs-sections')
        const tab = list.querySelector(`.tab-item-container[data-tab-id="${window.data.spaceMeta.activeTabId}"]`)
        const row = tab && !tab.closest('[hidden]') ? tab : list.querySelector('.tab-group.active')
        const bounds = list.getBoundingClientRect()
        return (row.getBoundingClientRect().top - bounds.top) / bounds.height
    })
    const positionActive = async relativeTop => {
        await page.evaluate(relativeTop => {
            const list = document.querySelector('.space-tabs-sections')
            const tab = list.querySelector(`.tab-item-container[data-tab-id="${window.data.spaceMeta.activeTabId}"]`)
            const row = tab && !tab.closest('[hidden]') ? tab : list.querySelector('.tab-group.active')
            const previousPosition = row.style.position
            row.style.position = 'relative'
            const inner = row.closest('.tab-group-content')
            if (inner) inner.scrollTop += row.getBoundingClientRect().top - inner.getBoundingClientRect().top - 20
            const bounds = list.getBoundingClientRect()
            list.scrollTop += row.getBoundingClientRect().top - bounds.top - relativeTop * bounds.height
            row.style.position = previousPosition
        }, relativeTop)
        const actual = await activePosition()
        assert.ok(Math.abs(actual - relativeTop) < 0.005,
            `the fixture must place ${await page.evaluate(() => window.data.spaceMeta.activeTabId)} at ${relativeTop}, got ${actual}`)
    }

    for (const height of [600, 360]) {
        await page.setViewport({ width: 800, height })
        for (const tabId of ['standalone', 'group-12-0', 'group-12-7']) {
            await page.evaluate(tabId => window.flushSync(() => { window.data.spaceMeta.activeTabId = tabId }), tabId)
            // Let the existing activation reveal finish before manually positioning the row.
            await new Promise(resolve => setTimeout(resolve, 100))
            for (const relativeTop of [0.25, 0.75]) {
                await positionActive(relativeTop)
                for (let count = 0; count < 4; count++) {
                    await toggleAll()
                    const actual = await activePosition()
                    assert.ok(Math.abs(actual - relativeTop) < 0.005,
                        `${tabId} must stay at ${relativeTop} of the visible ${height}px sidebar after toggle ${count}, got ${actual}`)
                    assert.equal(await page.evaluate(() => window.data.spaceMeta.activeTabId), tabId)
                }
            }
        }
    }

    // Clearing an individual override must preserve the active row, too.
    await page.$eval('[data-tab-group-id="group-12"] .tab-group-toggle', button =>
        button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })))
    await positionActive(0.75)
    await toggleAll()
    assert.ok(Math.abs(await activePosition() - 0.75) < 0.005, 'expand-all must preserve the active member of an already expanded group')
    await page.$eval('[data-tab-group-id="group-12"] .tab-group-toggle', button =>
        button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })))
    await positionActive(0.75)
    await toggleAll()
    assert.ok(Math.abs(await activePosition() - 0.75) < 0.005, 'collapse-all must preserve the active header of an already collapsed group')

    await page.$eval('.space-tabs-sections', list => { list.scrollTop = 0 })
    await toggleAll()
    assert.equal(await page.$eval('.space-tabs-sections', list => list.scrollTop), 0, 'an offscreen active group must not pull the sidebar away from the current view')

    // Nested scroll behavior for expanded tab groups inside .space-tabs-sections.
    await page.setViewport({ width: 800, height: 600 })
    const groupSelector = '[data-tab-group-id="group-12"]'
    const contentSelector = `${groupSelector} .tab-group-content`
    const isExpanded = await page.$eval(groupSelector, el => el.classList.contains('expanded'))
    if (!isExpanded) {
        await page.$eval(`${groupSelector} .tab-group-toggle`, button =>
            button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })))
    }
    await page.waitForFunction(sel => {
        const el = document.querySelector(sel)
        return el && el.scrollHeight > el.clientHeight + 20
    }, {}, contentSelector)

    const groupCss = await page.$eval(contentSelector, el => {
        const style = getComputedStyle(el)
        return { overscrollY: style.overscrollBehaviorY, overflowX: style.overflowX }
    })
    assert.equal(groupCss.overscrollY, 'none', 'expanded tab group must disable overscroll')
    assert.equal(groupCss.overflowX, 'hidden', 'expanded tab group must not create horizontal scroll area')

    const centerGroup = async (groupScrollTop) => {
        await page.evaluate(async ({ sel, top }) => {
            const list = document.querySelector('.space-tabs-sections')
            const group = document.querySelector(sel)
            const listRect = list.getBoundingClientRect()
            const groupRect = group.getBoundingClientRect()
            list.scrollTop += groupRect.top - listRect.top - 140
            group.scrollTop = top
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        }, { sel: contentSelector, top: groupScrollTop })
    }

    // Center the expanded group in .space-tabs-sections so both parent and group can scroll in both directions.
    await centerGroup(30)
    await page.evaluate(() => {
        const list = document.querySelector('.space-tabs-sections')
        window.__parentScrollEvents = 0
        list.addEventListener('scroll', () => { window.__parentScrollEvents++ })
    })

    const getScrolls = () => page.evaluate(sel => {
        const list = document.querySelector('.space-tabs-sections')
        const group = document.querySelector(sel)
        return {
            parent: list.scrollTop,
            group: group.scrollTop,
            groupMax: group.scrollHeight - group.clientHeight,
            parentEvents: window.__parentScrollEvents,
            horizontalScrolling: document.querySelector('.tab-content-container').classList.contains('horizontal-scrolling')
        }
    }, contentSelector)

    const wheelAt = async (selector, deltaY, deltaX = 0, waitMs = 30) => {
        const pt = await page.$eval(selector, el => {
            const r = el.getBoundingClientRect()
            return { x: r.left + r.width / 2, y: r.top + Math.min(40, r.height / 2) }
        })
        await page.mouse.move(pt.x, pt.y)
        await page.mouse.wheel({ deltaY, deltaX })
        await new Promise(resolve => setTimeout(resolve, waitMs))
    }

    // Wait for any previous scroll state to settle, then scroll inside the expanded group with slight diagonal jitter.
    await new Promise(resolve => setTimeout(resolve, 220))
    const beforeInside = await getScrolls()
    await wheelAt(contentSelector, 30, 15)
    const afterInside = await getScrolls()
    assert.equal(afterInside.group, beforeInside.group + 30, 'vertical scroll inside group moves only the group')
    assert.equal(afterInside.parent, beforeInside.parent, 'parent must not scroll while group consumes scroll')
    assert.equal(afterInside.parentEvents, beforeInside.parentEvents, 'parent must not fire scroll events while scrolling inside group')
    assert.equal(afterInside.horizontalScrolling, false, 'diagonal vertical scroll inside group must not toggle horizontal-scrolling')

    // Reaching bottom of group hands off remaining delta directly to parent.
    await new Promise(resolve => setTimeout(resolve, 220))
    await page.evaluate(sel => {
        const group = document.querySelector(sel)
        group.scrollTop = group.scrollHeight - group.clientHeight - 15
    }, contentSelector)
    const beforeBottomHandoff = await getScrolls()
    await wheelAt(contentSelector, 55, 0)
    const afterBottomHandoff = await getScrolls()
    assert.ok(afterBottomHandoff.group >= afterBottomHandoff.groupMax - 1, 'group reaches bottom')
    assert.ok(afterBottomHandoff.parent >= beforeBottomHandoff.parent + 35, 'remaining downward delta immediately scrolls parent')

    // Reaching top of group hands off remaining delta directly to parent.
    await new Promise(resolve => setTimeout(resolve, 220))
    await centerGroup(15)
    const beforeTopHandoff = await getScrolls()
    await wheelAt(contentSelector, -55, 0)
    const afterTopHandoff = await getScrolls()
    assert.equal(afterTopHandoff.group, 0, 'group reaches top')
    assert.ok(afterTopHandoff.parent <= beforeTopHandoff.parent - 35, 'remaining upward delta immediately scrolls parent')

    // While scrolling parent, passing over an expanded group (header or content) must never start scrolling the group.
    await new Promise(resolve => setTimeout(resolve, 220))
    await centerGroup(40)
    await wheelAt('[data-tab-id="standalone"]', 35, 0, 80)
    const duringParent = await getScrolls()
    await wheelAt(`${groupSelector} .tab-group`, 20, 0, 20)
    await wheelAt(contentSelector, 45, 0, 30)
    const afterOverGroup = await getScrolls()
    assert.equal(afterOverGroup.group, 40, 'expanded group must not capture scroll while parent is scrolling')
    assert.ok(afterOverGroup.parent >= duringParent.parent + 45, 'parent keeps scrolling directly over expanded group')

    // After idle, scrolling over the group directly scrolls the group again without clicking.
    await new Promise(resolve => setTimeout(resolve, 220))
    await wheelAt(contentSelector, 25, 0, 20)
    const afterIdleGroup = await getScrolls()
    assert.equal(afterIdleGroup.group, 65, 'after idle, group scrolls directly without clicking')
    assert.equal(afterIdleGroup.parent, afterOverGroup.parent)

    console.log('Chromium: expand/collapse all and expanded tab group nested scrolling pass')
})

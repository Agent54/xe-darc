import assert from 'node:assert/strict'
import { withSidebarFixture } from './sidebar-browser-fixture.js'

const initialHistory = ['outside', 'group-two']

await withSidebarFixture('sidebar-activation', async ({ page }) => {
    await page.evaluate(() => {
        const history = () => window.data.spaces.space.activeTabsOrder
        window.data.activate = id => {
            window.activations.push(id)
            window.data.spaceMeta.activeTabId = id
            window.data.spaces.space.activeTabsOrder = [id, ...history()]
        }
        window.data.previous = () => {
            window.activations.push('previous')
            const previous = history().find(id => id !== window.data.spaceMeta.activeTabId)
            window.data.spaceMeta.activeTabId = previous
            window.data.spaces.space.activeTabsOrder = [previous, ...history()]
        }
    })
    const reset = activeTabId => page.evaluate((activeTabId, history) => window.flushSync(() => {
        window.data.spaceMeta.activeTabId = activeTabId
        window.data.spaces.space.activeTabsOrder = [...history]
        window.activations = []
    }), activeTabId, activeTabId ? [activeTabId, ...initialHistory] : initialHistory)
    const state = () => page.evaluate(() => ({
        activeTabId: window.data.spaceMeta.activeTabId,
        history: [...window.data.spaces.space.activeTabsOrder],
        activations: [...window.activations]
    }))
    const press = (selector, steps) => page.$eval(selector, (button, steps) => {
        const rect = button.getBoundingClientRect()
        const options = { bubbles: true, button: 0, detail: 1, clientX: rect.left + 10, clientY: rect.top + 10 }
        const seen = {}
        for (const step of steps) {
            if (step === 'down') button.dispatchEvent(new MouseEvent('mousedown', options))
            if (step === 'drag') window.dispatchEvent(new MouseEvent('mousemove', { ...options, clientX: rect.left + 30 }))
            if (step === 'escape') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
            if (step === 'up') button.dispatchEvent(new MouseEvent('mouseup', options))
            if (step === 'click') button.dispatchEvent(new MouseEvent('click', options))
            seen[step] = window.data.spaceMeta.activeTabId
        }
        return seen
    }, steps)

    for (const [selector, tabId, backgroundTab] of [
        ['.tab-group-main', 'group-two', 'outside'],
        ['.tab-item-container[data-tab-id="outside"] .tab-item-main', 'outside', 'group-two']
    ]) {
        await reset(backgroundTab)
        assert.deepEqual(await press(selector, ['down', 'up', 'click']), { down: tabId, up: tabId, click: tabId },
            'an inactive tab/group activates synchronously on mousedown')
        assert.deepEqual(await state(), { activeTabId: tabId, history: [tabId, backgroundTab, ...initialHistory], activations: [tabId] },
            'mouseup and click do not activate again')
        await new Promise(resolve => setTimeout(resolve, 200))
        assert.deepEqual((await state()).activations, [tabId], 'no delayed activation follows the press')

        await reset(tabId)
        const activePress = await press(selector, ['down', 'up', 'click'])
        assert.notEqual(activePress.down, tabId, 'pressing the active tab/group switches to the previous tab on mousedown')
        assert.deepEqual((await state()).activations, ['previous'], 'the active press toggles only once')

        for (const [start, expected] of [[backgroundTab, tabId], [tabId, 'previous']]) {
            for (const cancel of ['drag', 'escape']) {
                await reset(start)
                const before = await state()
                const seen = await press(selector, ['down', cancel, 'up', 'click'])
                assert.notEqual(seen.down, start, `the ${cancel} test press first activates instantly`)
                assert.equal(seen[cancel], start, `${cancel} restores the previously active tab immediately`)
                assert.deepEqual(await state(), { ...before, activations: [expected] },
                    `${cancel} restores the activation history and the trailing mouseup/click do nothing`)
            }
        }

        await reset(backgroundTab)
        await page.hover(selector)
        await page.mouse.down()
        assert.equal((await state()).activeTabId, tabId, 'a real held press activates before release')
        await page.mouse.up()
        assert.deepEqual((await state()).activations, [tabId], 'a real held press activates once')

        await reset(backgroundTab)
        const dropsBefore = await page.evaluate(() => window.pinDrops.length)
        await page.$eval(selector, (button, backgroundTab) => {
            const rect = button.getBoundingClientRect()
            const target = document.querySelector(backgroundTab === 'outside'
                ? '.tab-item-container[data-tab-id="outside"]' : '.tab-group-main').getBoundingClientRect()
            button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, detail: 1, clientX: rect.left + 10, clientY: rect.top + 10 }))
            window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: target.left + 10, clientY: target.bottom - 1 }))
        }, backgroundTab)
        assert.equal(await page.evaluate(() => window.tabDrag.active), true, 'moving starts a real tab/group drag')
        assert.equal((await state()).activeTabId, backgroundTab, 'the original tab is active again while dragging')
        await page.$eval(selector, button => {
            window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }))
            button.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, detail: 1 }))
        })
        assert.equal(await page.evaluate(() => window.pinDrops.length), dropsBefore + 1, 'the background drag still completes its drop')
        assert.deepEqual(await state(), { activeTabId: backgroundTab, history: [backgroundTab, ...initialHistory], activations: [tabId] },
            'dropping keeps the original tab active and its history intact')

        await reset(backgroundTab)
        await page.focus(selector)
        await page.keyboard.press('Enter')
        assert.deepEqual((await state()).activations, [tabId], 'keyboard activation remains available')
    }

    await reset('outside')
    await page.$eval('.tab-group-main', button => {
        const rect = button.getBoundingClientRect()
        const options = { bubbles: true, button: 0, clientX: rect.left + 10, clientY: rect.top + 10 }
        for (const detail of [1, 2]) {
            button.dispatchEvent(new MouseEvent('mousedown', { ...options, detail }))
            button.dispatchEvent(new MouseEvent('mouseup', { ...options, detail }))
            button.dispatchEvent(new MouseEvent('click', { ...options, detail }))
        }
        button.dispatchEvent(new MouseEvent('dblclick', { ...options, detail: 2 }))
    })
    assert.deepEqual((await state()).activations, ['group-two', 'group-two'], 'the second press of a group double-click leaves activation to dblclick')
    console.log('Chromium: tabs and groups activate on mousedown, active presses go back, drag/Escape restore the previous tab and history, and keyboard activation works')
})

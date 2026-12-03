import assert from 'node:assert/strict'
import puppeteer from 'puppeteer'
import { compile } from 'svelte/compiler'
import { nestedScroll } from '../app/lib/nested-scroll.js'

const root = new URL('../', import.meta.url).pathname
const profile = `${root}.cache/agent-scroll-${crypto.randomUUID()}`
// Compile both sidebar components as well as exercising the shared action in Chromium.
for (const file of ['app/components/AgentSidebar.svelte', 'app/components/TabSidebar.svelte']) {
    compile(Deno.readTextFileSync(`${root}${file}`), {
        filename: file, generate: 'client'
    })
}
const actionBundle = Deno.readTextFileSync(`${root}app/lib/nested-scroll.js`).replace('export function nestedScroll', 'function nestedScroll')

let browser
try {
    browser = await puppeteer.launch({ headless: true, userDataDir: profile })
    const page = await browser.newPage()
    await page.setContent(`
        <style>
            body { margin: 0; }
            #list { height: 500px; width: 400px; overflow-y: auto; }
            #panel > .spacer { height: 300px; }
            .pane { height: 100px; overflow-y: auto; overflow-x: hidden; overscroll-behavior: none; }
            .pane > div { height: 500px; }
            #code { width: 200px; height: 40px; overflow-x: auto; overflow-y: hidden; overscroll-behavior: none; }
            #code > span { display: block; width: 600px; }
            #popup { height: 80px; overflow-y: auto; }
            #popup > div { height: 300px; }
        </style>
        <div id="list"><div id="panel">
            <div class="spacer" id="top-spacer"></div>
            <div id="first" class="pane"><div><button id="control" style="margin-top: 140px">Tool result</button> <span id="text">Selectable</span></div></div>
            <div id="second" class="pane"><div><pre id="code"><span>Long code line</span></pre></div></div>
            <div id="popup"><div>Popup menu content</div></div>
            <div class="spacer"></div><div class="spacer"></div>
        </div></div>
    `)
    await page.addScriptTag({ content: `
        ${actionBundle}
        window.action = nestedScroll(document.querySelector('#panel'), { selector: '.pane, #code', parent: '#list', idleMs: 120 })
        window.controlClicks = 0
        window.listScrollEvents = 0
        document.querySelector('#control').onclick = () => window.controlClicks++
        document.querySelector('#list').addEventListener('scroll', () => window.listScrollEvents++)
    ` })
    const state = () => page.evaluate(() => Object.fromEntries(
        ['list', 'first', 'second', 'code', 'popup'].map(id => {
            const element = document.getElementById(id)
            return [id, [element.scrollLeft, element.scrollTop]]
        })
    ))
    const position = async (list = 250, first = 100, second = 100, code = 0) => page.evaluate(async values => {
        document.getElementById('list').scrollTop = values.list
        document.getElementById('first').scrollTop = values.first
        document.getElementById('second').scrollTop = values.second
        document.getElementById('code').scrollLeft = values.code
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        window.listScrollEvents = 0
    }, { list, first, second, code })
    const idle = () => new Promise(resolve => setTimeout(resolve, 180))
    const wheel = async (selector, deltaY, deltaX = 0, waitMs = 30) => {
        const pt = await page.$eval(selector, el => {
            const r = el.getBoundingClientRect()
            const list = document.getElementById('list').getBoundingClientRect()
            const top = Math.max(r.top, list.top)
            const bottom = Math.min(r.bottom, list.bottom)
            return { x: r.left + r.width / 2, y: (top + bottom) / 2 }
        })
        await page.mouse.move(pt.x, pt.y)
        await page.mouse.wheel({ deltaY, deltaX })
        await new Promise(resolve => setTimeout(resolve, waitMs))
    }

    // 1. Direct child scrolling works without clicking, and never touches the parent scroller.
    await position()
    await wheel('#first', 40)
    assert.equal((await state()).first[1], 140, 'hovering a child pane scrolls it directly without clicking')
    assert.equal((await state()).list[1], 250, 'parent must not move while child consumes the scroll')
    assert.equal(await page.evaluate(() => window.listScrollEvents), 0, 'parent must not fire scroll events while scrolling inside a child')

    // 2. Reaching the bottom edge mid-gesture hands off remaining delta directly to the parent.
    await idle()
    await position(250, 380)
    await wheel('#first', 60)
    assert.equal((await state()).first[1], 400, 'child reaches its exact bottom edge')
    assert.equal((await state()).list[1], 290, 'overflow delta immediately scrolls parent at bottom edge')
    // Reversing immediately during the active parent scroll keeps moving the parent.
    await wheel('#first', -20)
    assert.equal((await state()).first[1], 400, 'child stays locked out during active parent scroll')
    assert.equal((await state()).list[1], 270)

    // 3. After idle, child can scroll back up directly without clicking, and chains at the top edge.
    await idle()
    await wheel('#first', -20)
    assert.equal((await state()).first[1], 380, 'after idle, scrolling up moves the child directly')
    assert.equal((await state()).list[1], 270)
    await idle()
    await position(250, 15)
    await wheel('#first', -55)
    assert.equal((await state()).first[1], 0, 'child reaches its exact top edge')
    assert.equal((await state()).list[1], 210, 'overflow delta immediately scrolls parent at top edge')

    // 4. Landing exactly at the edge leaves parent stationary; the next outward tick chains directly.
    await idle()
    await position(250, 360)
    await wheel('#first', 40)
    assert.equal((await state()).first[1], 400)
    assert.equal((await state()).list[1], 250)
    await wheel('#first', 30)
    assert.equal((await state()).list[1], 280, 'next tick at edge directly scrolls parent')

    // 5. Starting a wheel gesture at an edge chains immediately to the parent.
    await idle()
    await position(250, 400)
    await wheel('#first', 25)
    assert.equal((await state()).first[1], 400)
    assert.equal((await state()).list[1], 275)

    // 6. While scrolling the parent, children passing under the pointer never start scrolling.
    await idle()
    await position(100, 100, 100)
    await wheel('#top-spacer', 40, 0, 80)
    assert.ok((await state()).list[1] > 100, 'parent scrolls natively outside children')
    const parentAfterStart = (await state()).list[1]
    await wheel('#first', 40, 0, 30)
    assert.equal((await state()).first[1], 100, 'child must not capture scroll while parent is scrolling')
    assert.equal((await state()).list[1], parentAfterStart + 40, 'parent continues receiving scroll over child')
    await wheel('#second', 30, 0, 30)
    assert.equal((await state()).second[1], 100, 'sibling child must not capture scroll while parent is scrolling')
    assert.equal((await state()).list[1], parentAfterStart + 70)

    // 7. Nested horizontal code blocks scroll horizontally and pass vertical gestures to enclosing vertical panes.
    await idle()
    await position(350, 100, 0, 0)
    await wheel('#code', 0, 30)
    assert.equal((await state()).code[0], 30, 'nested code blocks scroll horizontally directly')
    assert.equal((await state()).second[1], 0)
    await wheel('#code', 25, 0)
    assert.equal((await state()).second[1], 25, 'vertical wheel over horizontal code block scrolls enclosing vertical pane')
    assert.equal((await state()).list[1], 350)

    // 8. Child overscroll is prevented even when both child and parent are at their limits.
    await idle()
    await position(0, 0, 0)
    const canceledAtLimit = await page.$eval('#first', element => !element.dispatchEvent(
        new WheelEvent('wheel', { deltaY: -40, bubbles: true, cancelable: true })
    ))
    assert.equal(canceledAtLimit, true, 'outward wheel at child edge is canceled to prevent overscroll bounce')

    // 9. Unmanaged popup scrollers scroll independently without locking the parent.
    await idle()
    await position(450, 100, 100)
    await wheel('#popup', 30, 0, 80)
    assert.ok((await state()).popup[1] > 0, 'unmanaged popup scroller scrolls natively')
    assert.equal(await page.$eval('#list', el => el.hasAttribute('data-nested-scroll-lock')), false)

    // 10. Zoom gestures retain browser defaults, and clicks/selection inside panes stay native.
    await idle()
    await position()
    const zoomCanceled = await page.$eval('#first', element => !element.dispatchEvent(
        new WheelEvent('wheel', { deltaY: 50, ctrlKey: true, bubbles: true, cancelable: true })
    ))
    assert.equal(zoomCanceled, false, 'zoom gestures retain browser defaults')
    assert.equal((await state()).first[1], 100)

    await page.click('#control')
    assert.equal(await page.evaluate(() => window.controlClicks), 1, 'buttons inside nested panes work normally')
    await page.click('#text', { clickCount: 2 })
    assert.equal(await page.evaluate(() => getSelection().toString()), 'Selectable', 'text selection inside nested panes works normally')

    await page.evaluate(() => window.action.destroy())
    const canceledAfterDestroy = await page.$eval('#first', element => !element.dispatchEvent(
        new WheelEvent('wheel', { deltaY: 50, bubbles: true, cancelable: true })
    ))
    assert.equal(canceledAfterDestroy, false, 'unmount removes wheel interception')
    console.log('Chromium: direct nested scrolling, edge handoff, parent scroll lock, horizontal code blocks, popup isolation, zoom and cleanup pass')
} finally {
    await browser?.close()
    await Deno.remove(profile, { recursive: true }).catch(() => {})
}

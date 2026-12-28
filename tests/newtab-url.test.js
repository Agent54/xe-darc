import assert from 'node:assert/strict'
import { parse } from 'svelte/compiler'
import { detectUrl } from '../app/lib/utils.js'
import { getNewTabAction, resolveNewTabInput, resolveNewTabInputForAction } from '../app/lib/new-tab-input.js'

Deno.test('URL detection adds HTTP to domains, www hosts and localhost', () => {
    const cases = [
        ['google.com', 'http://google.com/'],
        ['  www.google.com  ', 'http://www.google.com/'],
        ['WWW.google.com:8080/path?q=hello#section', 'http://www.google.com:8080/path?q=hello#section'],
        ['sub.example.co.uk/path', 'http://sub.example.co.uk/path'],
        ['example.com.', 'http://example.com./'],
        ['bücher.de', 'http://xn--bcher-kva.de/'],
        ['localhost:3000/path', 'http://localhost:3000/path'],
    ]
    for (const [input, expected] of cases) assert.equal(detectUrl(input), expected, input)
})

Deno.test('URL detection handles IPv4 addresses with ports and paths', () => {
    for (const host of ['0.0.0.0', '127.0.0.1', '192.168.1.1', '255.255.255.255']) {
        assert.equal(detectUrl(host), `http://${host}/`)
        assert.equal(detectUrl(`${host}:8080/path?q=1#top`), `http://${host}:8080/path?q=1#top`)
    }
})

Deno.test('URL detection brackets bare IPv6 and preserves bracketed ports', () => {
    const cases = [
        ['::1', 'http://[::1]/'],
        ['2001:db8::1/path?q=1#top', 'http://[2001:db8::1]/path?q=1#top'],
        ['fe80::1', 'http://[fe80::1]/'],
        ['2001:db8:0:0:0:0:0:1', 'http://[2001:db8::1]/'],
        ['::ffff:192.168.1.1', 'http://[::ffff:c0a8:101]/'],
        ['[::1]:8080/path', 'http://[::1]:8080/path'],
    ]
    for (const [input, expected] of cases) assert.equal(detectUrl(input), expected, input)
})

Deno.test('URL detection preserves explicit URLs and schemes', () => {
    for (const input of ['https://google.com/path?q=1#top', 'http://127.0.0.1:8080/', 'http://[::1]:8080/', 'about:blank', 'file:///path/file.html', 'mailto:jan@example.com']) {
        assert.equal(detectUrl(input), new URL(input).href, input)
    }
})

Deno.test('URL detection leaves queries and malformed addresses for search', () => {
    for (const input of ['', '  ', 'google', 'google com', 'find google.com', 'k google.com', 'user@example.com', 'example..com', '-example.com', 'example-.com', 'example.c', 'example.com:99999', '256.1.1.1', '192.168.1.999', '127.1', '1.2.3', 'fe80::gggg', '2001:db8:::1', '[::1', '[::1]:99999', 'https://', 'google.com\\path']) {
        assert.equal(detectUrl(input), null, input)
    }
})

const source = Deno.readTextFileSync(new URL('../app/components/NewTab.svelte', import.meta.url))
const parsedBody = parse(source).instance.content.body
const submit = parsedBody.find(node => node.type === 'FunctionDeclaration' && node.id.name === 'handleSubmit')
const scheduleDetection = parsedBody.find(node => node.type === 'FunctionDeclaration' && node.id.name === 'scheduleDetection')

function createNewTabHarness (settings = {}) {
    const navigations = []
    const timers = new Map()
    let nextTimerId = 1
    const storage = { getItem: key => settings[key] }

    const harness = new Function(
        'getNewTabAction',
        'resolveNewTabInput',
        'resolveNewTabInputForAction',
        'data',
        'tab',
        'setTimeout',
        'clearTimeout',
        `
        let inputValue = ''
        let detectedAction = null
        let detectionTimeout = null
        ${source.slice(scheduleDetection.start, scheduleDetection.end)}
        ${source.slice(submit.start, submit.end)}
        return {
            type (value) {
                inputValue = value
                scheduleDetection(value)
            },
            submit () {
                let prevented = false
                handleSubmit({ preventDefault () { prevented = true } })
                return prevented
            },
            get detectedAction () { return detectedAction },
        }
        `,
    )(
        getNewTabAction,
        input => resolveNewTabInput(input, storage),
        (input, action) => resolveNewTabInputForAction(input, action, storage),
        { navigate: (...args) => navigations.push(args) },
        { id: 'new-tab' },
        (fn, delay) => {
            const id = nextTimerId++
            timers.set(id, { fn, delay })
            return id
        },
        id => timers.delete(id),
    )

    return {
        navigations,
        timers,
        type: value => harness.type(value),
        submit () {
            const prevented = harness.submit()
            assert.equal(prevented, true)
            return navigations
        },
        flush () {
            const pending = [...timers.entries()]
            timers.clear()
            for (const [, { fn }] of pending) {
                fn()
            }
        },
        get detectedAction () { return harness.detectedAction },
    }
}

function submitInput (inputValue, settings = {}) {
    const harness = createNewTabHarness(settings)
    harness.type(inputValue)
    return harness.submit()
}

Deno.test('new tab submission navigates detected addresses and keeps search settings', () => {
    for (const input of ['google.com', 'www.google.com', '192.168.1.1', '2001:db8::1', '[::1]:8080', 'https://example.com']) {
        assert.deepEqual(submitInput(input), [['new-tab', detectUrl(input)]])
    }
    assert.deepEqual(submitInput('  '), [])
    const search = (input, settings) => new URL(submitInput(input, settings)[0][1])
    assert.equal(search('hello world').origin, 'https://www.google.com')
    assert.equal(search('hello world').searchParams.get('q'), 'hello world')
    assert.equal(search('k google.com').origin, 'https://kagi.com')
    assert.equal(search('k google.com').searchParams.get('q'), 'google.com')
    assert.equal(search('hello world', { defaultSearchEngine: 'kagi' }).origin, 'https://kagi.com')
    assert.equal(search('hello world', { defaultSearchEngine: 'custom', customSearchUrl: 'https://search.example/?q=' }).searchParams.get('q'), 'hello world')
    assert.equal(search('hello world', { defaultSearchEngine: 'custom', customSearchUrl: 'invalid' }).origin, 'https://www.google.com')
})

Deno.test('clipboard input uses the same URL and search classification as the new-tab page', () => {
    const settings = { getItem: () => null }
    assert.equal(resolveNewTabInput(' \n ', settings), null)
    for (const text of ['google.com', 'localhost:3000', '::1', 'about:blank']) {
        assert.deepEqual(resolveNewTabInput(`  ${text}  `, settings), { text, url: detectUrl(text), isSearch: false })
    }
    for (const text of ['hello world', 'google', 'example..com', 'k google.com']) {
        const input = resolveNewTabInput(text, settings)
        assert.equal(input.isSearch, true)
        assert.equal(input.url, submitInput(text)[0][1])
    }
})

Deno.test('new tab keeps the last detected action highlighted while typing and executes it on enter', () => {
    const harness = createNewTabHarness()
    assert.equal(harness.detectedAction, null)

    harness.type('hello')
    assert.equal(harness.detectedAction, null)
    harness.flush()
    assert.equal(harness.detectedAction, 'search')

    // Subsequent typing must not clear the highlight while the debounce timer is pending.
    harness.type('hello.com')
    assert.equal(harness.detectedAction, 'search')
    assert.equal(harness.timers.size, 1)

    // Submitting while search is still highlighted executes search instead of falling back to go.
    harness.submit()
    assert.deepEqual(harness.navigations.at(-1), ['new-tab', 'https://www.google.com/search?q=hello.com'])

    // Once evaluation finishes, the highlight switches directly to go without an empty gap.
    harness.flush()
    assert.equal(harness.detectedAction, 'go')

    harness.type('hello.com/docs')
    assert.equal(harness.detectedAction, 'go')
    harness.submit()
    assert.deepEqual(harness.navigations.at(-1), ['new-tab', 'http://hello.com/docs'])

    // If go is still highlighted while editing to non-URL text, enter still navigates via search fallback.
    harness.type('hello.com news')
    assert.equal(harness.detectedAction, 'go')
    harness.submit()
    assert.deepEqual(harness.navigations.at(-1), ['new-tab', 'https://www.google.com/search?q=hello.com+news'])

    // Clearing the input removes the highlight and cancels pending evaluation.
    harness.type('   ')
    assert.equal(harness.detectedAction, null)
    assert.equal(harness.timers.size, 0)
})

Deno.test('resolveNewTabInputForAction respects search settings and kagi prefix when search is locked', () => {
    const kagiSettings = { getItem: key => key === 'defaultSearchEngine' ? 'kagi' : null }
    assert.equal(
        resolveNewTabInputForAction('example.com', 'search', kagiSettings).url,
        'https://kagi.com/search?q=example.com',
    )
    assert.equal(
        resolveNewTabInputForAction('k example.com', 'search', { getItem: () => null }).url,
        'https://kagi.com/search?q=example.com',
    )
    const customSettings = {
        getItem: key => key === 'defaultSearchEngine' ? 'custom' : key === 'customSearchUrl' ? 'https://search.example/?q=' : null,
    }
    assert.equal(
        resolveNewTabInputForAction('example.com', 'search', customSettings).url,
        'https://search.example/?q=example.com',
    )
})

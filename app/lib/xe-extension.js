// POC bridge to the xe connect Chrome extension (xe-chrome-extension), following
// https://developer.chrome.com/docs/iwa/connect-to-extensions. The extension lists
// darc's origin in externally_connectable and only answers methods it explicitly exposes.

const DEFAULT_EXTENSION_ID = 'ffejnlfpoonpmcdgdoihiogaonpkfdjd'

const resolvedFavicons = new Map()

export function extensionId () {
  return localStorage.getItem('xeExtensionId') || DEFAULT_EXTENSION_ID
}

export function callExtension (method, params) {
  return new Promise((resolve, reject) => {
    // chrome.runtime only exists on pages some installed extension accepts via externally_connectable
    const runtime = globalThis.chrome?.runtime
    if (!runtime?.sendMessage) {
      reject(new Error('xe extension not reachable: not installed or this origin is not in its externally_connectable'))
      return
    }

    runtime.sendMessage(extensionId(), { method, params }, (response) => {
      if (runtime.lastError) {
        reject(new Error(runtime.lastError.message))
        return
      }
      if (!response?.ok) {
        reject(new Error(response?.error || 'no response from xe extension'))
        return
      }
      resolve(response.result)
    })
  })
}

export function extensionHello () {
  return callExtension('extension.hello')
}

// { found, dataUrl } from the browser's local favicon cache; found is false for its default globe icon
export function extensionFavicon (pageUrl, size = 32) {
  return callExtension('favicon.get', { pageUrl, size })
}

function gstaticFaviconTarget (src) {
  try {
    const url = new URL(src)
    if (url.hostname.endsWith('.gstatic.com') && url.pathname === '/faviconV2' && url.searchParams.get('url')) {
      return { pageUrl: url.searchParams.get('url'), size: Math.min(Number(url.searchParams.get('size')) || 32, 64) }
    }
  } catch {}
  return null
}

// Resolves gstatic faviconV2 URLs to the browser's cached favicon via the extension so gstatic
// is only asked when the extension is unavailable or has no icon; other srcs resolve unchanged
export function resolveFavicon (src) {
  const target = gstaticFaviconTarget(src)
  if (!target) {
    return Promise.resolve(src)
  }
  if (!resolvedFavicons.has(src)) {
    const resolved = extensionFavicon(target.pageUrl, target.size)
      .then((result) => result.found ? result.dataUrl : src)
      .catch(() => src)
    resolvedFavicons.set(src, resolved)
  }
  return resolvedFavicons.get(src)
}

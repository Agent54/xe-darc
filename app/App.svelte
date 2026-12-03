<script>
    import { getTabDisplayLabel, getTabTitle } from './lib/tab-title.js'
    // import { flip } from 'svelte/animate'
 
    import Frame from './components/Frame.svelte'
    import Resources from './components/ResourcesPanel.svelte'
    import PermissionToasts from './components/PermissionToasts.svelte'
    import Settings from './components/Settings.svelte'
    import { openTabDevTools } from './lib/tab-devtools.js'
    import { closeButtonHistory } from './lib/close-button-history.js'
    import { afterPaintIdle } from './lib/after-paint-idle.js'
    import { getPendingPermissionRequests, groupPermissionCards } from './lib/permissions.js'
    import resourceTypes from './lib/resourceTypes.js'
    import UserMods from './components/UserMods.svelte'
    import Activity from './components/Activity.svelte'
    import AgentSidebar from './components/AgentSidebar.svelte'
    import Agent from './components/Agent.svelte'
    import { startMcpConnections } from './lib/mcp-service.js'
    import { flashAgentActivity } from './lib/agent-activity.js'
    import Excalidraw from './components/Excalidraw.svelte'
    import GridView from './components/GridView.svelte'
    import TabSidebar from './components/TabSidebar.svelte'
    import TabDragIndicator from './components/TabDragIndicator.svelte'
    import TabGroupPreview from './components/TabGroupPreview.svelte'
    import TabHoverCard from './components/TabHoverCard.svelte'
    import LightboxTabTitle from './components/LightboxTabTitle.svelte'
    import TabContextMenu from './components/TabContextMenu.svelte'
    import NewTabMenu from './components/NewTabMenu.svelte'
    import PinMenu from './components/PinMenu.svelte'
    import AppearanceContextMenu from './components/AppearanceContextMenu.svelte'
    import AppToolbarMenu from './components/AppToolbarMenu.svelte'
    import HeaderOptionsMenu from './components/HeaderOptionsMenu.svelte'
    import Tooltip from './components/Tooltip.svelte'
    import DevToolsSidebar from './components/DevToolsSidebar.svelte'
    import CertificateMonitor from './components/CertificateMonitor.svelte'
    import ShortcutOverlay from './components/ShortcutOverlay.svelte'
    import GestureOverlay from './components/GestureOverlay.svelte'
    import Favicon from './components/Favicon.svelte'
    import UrlRenderer from './components/UrlRenderer.svelte'
    // import AttachmentImage from './components/AttachmentImage.svelte'
    import Apps from './components/Apps.svelte'
    import { onMount, untrack, tick } from 'svelte'
    import data from './data.svelte.js'
    import { origin } from './lib/utils.js'
    import { colors } from './lib/utils.js'
    import { getComposeAppPorts } from './lib/compose-api.js'
    import { resolveSidepinVisibility } from './lib/sidepin-visibility.js'
    import { shortcuts, shortcutActionIds, createShortcutMatcher, createShortcutHandler, listenForShortcutHelpCancellation, isMacPlatform as detectMacPlatform } from './lib/shortcuts.js'
    import { createShortcutActions } from './lib/shortcut-actions.js'
    import { createTabHistorySwitcher } from './lib/tab-activation-history.js'
    import { createScrollGestures, createFrameScrollMotion } from './lib/scroll-gestures.js'
    import { closeWindow, minimizeWindow, maximizeWindow, maximizeLeft, maximizeRight, maximizeTop, maximizeBottom, centerGoldenRatio, bottomRightPane, isWindowMaximized } from './lib/window-controls.js'
    import { tabDrag, startTabDrag, setActivateRafId, didDragOccurred, cancelDrag, onDrop } from './lib/tab-drag.svelte.js'
    const iwaVersion = __IWA_VERSION__
    window.darc = { data }

    // Proper detection of ControlledFrame API support
    function isControlledFrameSupported() {
        // Method 1: Check if the custom element is defined
        if (typeof window.HTMLControlledFrameElement !== 'undefined' || (typeof customElements !== 'undefined' && customElements.get('controlledframe'))) {
            // console.log('✅ ControlledFrame API detected via customElements.get()')
            return true
        }
        
        console.log('❌ ControlledFrame API not available - falling back to iframe')
        console.log('💡 To enable ControlledFrame API:')
        console.log('   1. Ensure you\'re running in an Isolated Web App (IWA)')
        console.log('   2. Add "controlled-frame" permission to your manifest.json')
        console.log('   3. Run Chrome with --enable-features=IsolatedWebApps,IsolatedWebAppControlledFrame')
        console.log('   4. Or enable chrome://flags/#isolated-web-app-controlled-frame')
        
        return false
    }

    let controlledFrameSupported = $state(isControlledFrameSupported())
    let fallbackColor = $state(null)
    let fallbackColorName = $state(null)

    const requestedResources = $state([])

   window.getScreenDetails().then(screen => {
       // console.log('screen control success', screen)
   }).catch(err => {
        console.log('screen control error. FIXME: needs to be triggered on user action for the first time, needs to be integrated into welcome screen/setup modal', err)
   })

    // handle permission change
    // navigator.permissions.query({name:'window-management'})
    // .then((status) => {
    //     // Do what you need with the permission state.
    //     console.log(status.state)
    // })

    chrome.runtime?.sendMessage(
        'fgeflhglmchkilcegppfkgmmabpppcia',
        {
            openUrlInEditor: 'url'
        },
        (...args) => {
            console.log(args)
        }
    )

    const partitions = [
        'persist:1',
        'persist:2',
        'persist:3',
        'ephemeral:1',
        'ephemeral:2',
        'ephemeral:3'
    ]

    const closed = $state({})

    // Get all tabs from the current active space
    let tabs = $derived(((data.spaceMeta.activeSpace && data.spaces[data.spaceMeta.activeSpace]?.tabs?.filter(tab => tab.type !== 'shape' && tab._rev && !closed[tab._rev])) || []))
    let visibilityTimers = new Map()
    let hoveredTab = $state(null)
    let hovercardPreviewVisible = $state(true)
    let hoverTimeout = null
    let hovercardPosition = $state({ x: 0, y: 0 })
    let isTrashItemHover = $state(false)
    let contextMenu = $state({ visible: false, x: 0, y: 0, tab: null, index: null })
    let menuPin = $state(null)
    let menuPinAnchor = $state.raw(null)
    $effect(() => {
        data.spaceMeta.activeSpace
        menuPin = null
    })
    let contextMenuOpenTime = 0
    let hovercardCheckInterval = null
    let isDragEnabled = $state(true)
    let hovercardRecentlyActive = $state(false)
    let hovercardResetTimer = null
    let closeButtonHoveredDelayed = $state(false)
    let instantHovercardsMode = $state(false)
    let hovercardUrlBarExpanded = $state(false)
    let hovercardComponent = $state(null)
    let shortcutOverlayVisible = $state(false)
    let shortcutOverviewVisible = $state(false)
    let gestureOverviewVisible = $state(false)
    let instantModeResetTimer = null
    let headerPartOfMain = $state(false)
    let isScrolling = $state(false)
    let scrollTimeout = null
    let hovercardShowTime = null
    let navigationHovercardTabId = $state(null)
    let navigationHovercardTimeout = null
    
    // Nav button hovercard state
    let navButtonHovered = $state(false)
    let navButtonHoverTimeout = null
    let navButtonHovercardPosition = $state({ x: 0, y: 0 })
    
    function handleNavButtonMouseEnter(e) {
        if (navButtonHoverTimeout) clearTimeout(navButtonHoverTimeout)
        navButtonHoverTimeout = setTimeout(() => {
            const rect = e.target.closest('.nav-toolbar-btn').getBoundingClientRect()
            navButtonHovercardPosition = { x: 0, y: rect.bottom }
            navButtonHovered = true
        }, 500)
    }
    
    let navButtonLeaveTimeout = null
    
    function handleNavButtonMouseLeave() {
        if (navButtonHoverTimeout) {
            clearTimeout(navButtonHoverTimeout)
            navButtonHoverTimeout = null
        }
        if (navButtonLeaveTimeout) clearTimeout(navButtonLeaveTimeout)
        navButtonLeaveTimeout = setTimeout(() => {
            const mouseX = window.mouseX || 0
            const mouseY = window.mouseY || 0
            const elementUnderCursor = document.elementFromPoint(mouseX, mouseY)
            if (!elementUnderCursor?.closest('.nav-button-hovercard') && !elementUnderCursor?.closest('.nav-toolbar-btn')) {
                navButtonHovered = false
            }
        }, 100)
    }
    
    function handleNavHovercardMouseEnter() {
        if (navButtonLeaveTimeout) {
            clearTimeout(navButtonLeaveTimeout)
            navButtonLeaveTimeout = null
        }
    }
    
    function handleNavHovercardMouseLeave() {
        navButtonHovered = false
    }
    
    // Centralized function to close hovercard - prevents closing when URL bar is expanded
    function closeHovercard() {
        // return // DEBUG: uncomment to disable hovercard hiding for testing
        if (navigationHovercardTabId && navigationHovercardTabId === hoveredTab?.id) return
        if (hovercardUrlBarExpanded) return
        hoveredTab = null
        isTrashItemHover = false
        hovercardShowTime = null
    }

    function dismissHovercards() {
        if (navigationHovercardTimeout) clearTimeout(navigationHovercardTimeout)
        if (hoverTimeout) clearTimeout(hoverTimeout)
        if (navButtonHoverTimeout) clearTimeout(navButtonHoverTimeout)
        navigationHovercardTimeout = null
        navigationHovercardTabId = null
        hoverTimeout = null
        navButtonHoverTimeout = null
        hoveredTab = null
        navButtonHovered = false
        hovercardPreviewVisible = true
        hovercardUrlBarExpanded = false
        isTrashItemHover = false
        hovercardShowTime = null
        stopHovercardPositionCheck()
    }

    function dismissViewOverlays() {
        window.dispatchEvent(new CustomEvent('darc-dismiss-hovercards'))
        window.dispatchEvent(new CustomEvent('darc-dismiss-overlays'))
        hideContextMenu()
        appearanceMenu = null
        menuForceClose = true
        newTabMenuVisible = false
        clearTimeout(newTabMenuHoverTimeout)
        clearTimeout(newTabMenuLeaveTimeout)
        newTabMenuHoverTimeout = null
        newTabMenuLeaveTimeout = null
        shortcutOverviewVisible = false
        gestureOverviewVisible = false
        for (const popover of document.querySelectorAll(':popover-open')) {
            popover.hidePopover()
        }
    }

    function handleHovercardPointerDown(event) {
        if (event.target?.closest?.('.tab-hovercard, .tab-hovercard-sidebar')) return
        window.dispatchEvent(new CustomEvent('darc-dismiss-hovercards'))
    }
    
    let isTabListOverflowing = $state(false)
    let isTabListAtEnd = $state(false)
    let isTabListAtStart = $state(true)
    
    // Placeholder state for closed tabs
    let closedTabPlaceholderCount = $state(0)
    let tabBarHovered = $state(false)
    let collapsingPlaceholders = $state(false)

    let lastUsedViewMode = $state('tile')
    let showFixedNewTabButton = $state(false)
    let openSidebars = $state(new Set())
    const mainSidebar = $derived(openSidebars.values().next().value)
    let sidebarStateLoaded = $state(false)
    let tabHistoryTabId = $state(null)
    
    let newTabMenuVisible = $state(false)
    let newTabMenuInline = $state(false)
    let newTabMenuRefreshCounter = $state(0)
    let newTabMenuHoverTimeout = null
    let newTabMenuLeaveTimeout = null
    let inlineNewTabMenuElement = $state(null)
    let fixedNewTabMenuElement = $state(null)
    let inlineNewTabButtonElement = $state(null)
    let newTabMenuPosition = $state({ left: 0 })
    

    
    let invisiblePins = $state({})
    let customLeftPinnedWidth = $state(null)
    let customRightPinnedWidth = $state(null)
    let customRightSidebarWidth = $state(null)
    let customTabSidebarWidth = $state(null)
    let tabSidebarVisible = $state(false)
    let rightToolbarAutohide = $state(false)
    let isResizingLeft = $state(false)
    let isResizingRight = $state(false)
    let isResizingSidebar = $state(false)
    let isResizingTabSidebar = $state(false)
    let isResizingPinnedFrames = $derived(isResizingLeft || isResizingRight || isResizingSidebar || isResizingTabSidebar)
    let isResizingAnySidebar = $derived(isResizingLeft || isResizingRight || isResizingSidebar || isResizingTabSidebar)
    let isTogglingPins = $state(false)
    let isChangingTabs = $state(false)
    let resizeStartX = $state(0)
    let resizeStartWidth = $state(0)
    let resizeAnimationFrame = null
    let visibleFrameDuringResize = $state(null)


    let focusModeEnabled = $state(false)
    let focusModeHovered = $state(false)
    let focusModeHideTimeout = null
    let showAppsOverlay = $state(false)
    let appsOverlayHasOpened = $state(false)
    let appsView = $state(null)
    let contentAreaScrimActive = $state(false)
    let hasLeftToggle = $state(false)
    let darkMode = $state(true)
    let dataSaver = $state(false)
    let batterySaver = $state(false)
    let secondScreenActive = $state(false)
    let isFullscreen = $state(!!document.fullscreenElement)
    let statusLightsEnabled = $state(true)
    let certificateMonitorForTab = $state(null)
    let devModeEnabled = $state(false)
    let isMaximized = $state(false)
    let isMacPlatform = $state(false)
    
    // Update maximize state reactively
    $effect(() => {
        const updateMaximizeState = () => {
            isMaximized = isWindowMaximized()
        }
        
        // Check initial state
        updateMaximizeState()
        
        // Update on window resize (which might indicate maximize/restore)
        const interval = setInterval(updateMaximizeState, 100)
        
        return () => clearInterval(interval)
    })
    
    // Detect Mac platform
    onMount(() => {
        let stopMcp = null
        let destroyed = false
        startMcpConnections().then(stop => { if (destroyed) { stop() } else { stopMcp = stop } })
        return () => { destroyed = true; stopMcp?.() }
    })

    onMount(() => {
        isMacPlatform = /Mac|iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform.includes('Mac')
        
        window.addEventListener('darc-dismiss-hovercards', dismissHovercards)
        return () => window.removeEventListener('darc-dismiss-hovercards', dismissHovercards)
    })

    // LED indicator reactive states
    let networkAccessActive = $state(false)
    let blockedRequestActive = $state(false)
    let mockedActivationActive = $state(false)
    let permissionRequestActive = $state(false)
    let networkAccessTooltip = $state('Network access')
    let blockedRequestTooltip = $state('Blocked requests')
    let permissionRequestTooltip = $state('Permission requests')
    const pendingPermissionCards = $derived(groupPermissionCards(getPendingPermissionRequests(data.permissions, window.darcWindowId)))
    const permissionRequestSummary = $derived(['Permission requests', ...pendingPermissionCards
        .map(request => `${getTabTitle(data.docs[request.tabId]) || request.origin || request.url}: ${resourceTypes[request.type]?.name || request.type}`)]
        .join('\n'))

    function refreshStatusLightTooltips() {
        const allowed = ['Network access']
        const blocked = ['Blocked requests']
        for (const [id, frame] of Object.entries(data.frames)) {
            const activity = frame.requestActivity
            if (!frame.frame || !activity || (!activity.allowed && !activity.blocked)) {
                continue
            }

            const tab = data.docs[id]
            if (!tab || tab.archive || tab._deleted) {
                continue
            }

            const title = getTabTitle(tab)
            if (activity.allowed > 0) {
                allowed.push(`${title}: ${activity.allowed} allowed ${activity.allowed === 1 ? 'request' : 'requests'}`)
            }
            if (activity.blocked > 0) {
                blocked.push(`${title}: ${activity.blocked} blocked`)
            }
        }

        networkAccessTooltip = allowed.join('\n')
        blockedRequestTooltip = blocked.join('\n')
        permissionRequestTooltip = permissionRequestSummary
    }

    $effect(() => {
        if (!statusLightsEnabled) {
            return
        }

        // Keep hover and request handling independent of summary formatting.
        let refreshTimer
        let cancelRefresh = afterPaintIdle(refresh)

        function refresh() {
            refreshStatusLightTooltips()
            refreshTimer = setTimeout(() => {
                cancelRefresh = afterPaintIdle(refresh)
            }, 250)
        }

        return () => {
            clearTimeout(refreshTimer)
            cancelRefresh()
        }
    })

    let globalTabComplete = $state(true)
    let lightboxModeEnabled = $state(true)
    let tabsOpenRight = $state(true)
    let showNavigationToolbar = $state(false)
    let showSidebarUrl = $state(false)
    let appearanceMenu = $state(null)
    
    let menuForceClose = $state(false)

    async function closeMenuImmediately() {
        menuForceClose = true
        window.dispatchEvent(new Event('darc-dismiss-header-options'))
    }

    function showShortcutOverview() {
        dismissHovercards()
        closeMenuImmediately()
        gestureOverviewVisible = false
        shortcutOverviewVisible = true
    }

    function showGestureOverview() {
        dismissHovercards()
        closeMenuImmediately()
        shortcutOverviewVisible = false
        gestureOverviewVisible = true
    }
    
    let isWindowResizing = $state(false)
    let resizeTimeout = null

    let prevOpenSidebars = $state(new Set())
    let isSwitchingSidebars = $state(false)
    let sidebarStateUpdateTimer = null
    
    // Disable horizontal scrolling during layout transitions to prevent glitches
    let isLayoutChanging = $derived(isWindowResizing || isResizingAnySidebar || isTogglingPins || isChangingTabs || isSwitchingSidebars)

    let agentEnabled = $state(false)

    let userMods = $state([])
    
    
    // let isEditingUrl = $state(false)
    // let editingUrlValue = $state('')
    // let urlInput = $state(null)

    function getEnabledUserMods(tab) {
        if (!tab?.url) return { css: [], js: [] }
        
        const applicableMods = userMods.filter(mod => 
            mod.enabled
        )
        
        return {
            css: applicableMods.filter(mod => mod.type.includes('css')),
            js: applicableMods.filter(mod => mod.type.includes('js'))
        }
    }

    let userModsHash = $state(null)

    // Helper function to create SHA-256 hash using Web Crypto API
    async function createSHA256Hash(data) {
        const encoder = new TextEncoder()
        const dataBuffer = encoder.encode(data)
        const hashBuffer = await crypto.subtle.digest('SHA-256', dataBuffer)
        const hashArray = Array.from(new Uint8Array(hashBuffer))
        return hashArray.map(b => b.toString(16).padStart(2, '0')).join('')
    }

    async function updateUserMods(newUserMods) {
        userMods = newUserMods
        const json = JSON.stringify(newUserMods)
        userModsHash = await createSHA256Hash(json)
        // Save to localStorage
        localStorage.setItem('userMods', json)
    }

    // Load user mods from localStorage
    async function loadPreferences() {
        try {
            const savedMods = localStorage.getItem('userMods')
            if (savedMods) {
                // dont slow done app start 
                userModsHash = 'initial' // await createSHA256Hash(savedMods)
                userMods = JSON.parse(savedMods)
            }
            
            // Load status lights setting
            const savedStatusLights = localStorage.getItem('statusLightsEnabled')
            if (savedStatusLights !== null) {
                statusLightsEnabled = savedStatusLights === 'true'
                data.settings.statusLightsEnabled = statusLightsEnabled
            }

            // Load dev mode setting
            const savedDevMode = localStorage.getItem('devModeEnabled')
            if (savedDevMode !== null) {
                devModeEnabled = savedDevMode === 'true'
                data.settings.devModeEnabled = devModeEnabled
            }

            // Load global tab complete setting
            const savedGlobalTabComplete = localStorage.getItem('globalTabComplete')
            if (savedGlobalTabComplete !== null) {
                globalTabComplete = savedGlobalTabComplete === 'true'
                data.settings.globalTabComplete = globalTabComplete
            }

            // Load lightbox mode setting
            const savedLightboxMode = localStorage.getItem('lightboxModeEnabled')
            if (savedLightboxMode !== null) {
                lightboxModeEnabled = savedLightboxMode === 'true'
                data.settings.lightboxModeEnabled = lightboxModeEnabled
            }

            // Load tabs open right setting
            const savedTabsOpenRight = localStorage.getItem('tabsOpenRight')
            if (savedTabsOpenRight !== null) {
                tabsOpenRight = savedTabsOpenRight === 'true'
                data.settings.tabsOpenRight = tabsOpenRight
            }

            // Load navigation toolbar setting
            const savedShowNavigationToolbar = localStorage.getItem('showNavigationToolbar')
            if (savedShowNavigationToolbar !== null) {
                showNavigationToolbar = savedShowNavigationToolbar === 'true'
                data.settings.showNavigationToolbar = showNavigationToolbar
            }

            // Load sidebar URL setting
            const savedShowSidebarUrl = localStorage.getItem('showSidebarUrl')
            if (savedShowSidebarUrl !== null) {
                showSidebarUrl = savedShowSidebarUrl === 'true'
                data.settings.showSidebarUrl = showSidebarUrl
            }

            // Load view mode settings
            const savedViewMode = localStorage.getItem('viewMode')
            if (savedViewMode !== null) {
                data.ui.viewMode = savedViewMode
                data.settings.viewMode = savedViewMode
            }

            const savedLastUsedViewMode = localStorage.getItem('lastUsedViewMode')
            if (savedLastUsedViewMode !== null) {
                lastUsedViewMode = savedLastUsedViewMode
                data.settings.lastUsedViewMode = lastUsedViewMode
            }

            // Load settings from Settings.svelte
            const savedSearchEngine = localStorage.getItem('defaultSearchEngine')
            if (savedSearchEngine) data.settings.defaultSearchEngine = savedSearchEngine

            const savedNewTabUrl = localStorage.getItem('defaultNewTabUrl')
            if (savedNewTabUrl) data.settings.defaultNewTabUrl = savedNewTabUrl

            const savedCustomSearchUrl = localStorage.getItem('customSearchUrl')
            if (savedCustomSearchUrl) data.settings.customSearchUrl = savedCustomSearchUrl

            const savedCustomNewTabUrl = localStorage.getItem('customNewTabUrl')
            if (savedCustomNewTabUrl) data.settings.customNewTabUrl = savedCustomNewTabUrl

            const savedSyncServerUrl = localStorage.getItem('syncServerUrl')
            if (savedSyncServerUrl) data.settings.syncServerUrl = savedSyncServerUrl

            const savedSyncServerToken = localStorage.getItem('syncServerToken')
            if (savedSyncServerToken) data.settings.syncServerToken = savedSyncServerToken

            // Load other App.svelte settings that don't use localStorage yet
            data.settings.darkMode = darkMode
            data.settings.dataSaver = dataSaver
            data.settings.batterySaver = batterySaver

            await loadSidebarPreferences()
        } catch (error) {
            console.error('Error loading user mods:', error)
            userMods = []
        }
    }

    function getSidebarPreference(key) {
        return localStorage.getItem(`${key}:${window.darcWindowId}`)
    }

    function persistSidebarPreference(key, value) {
        if (!sidebarStateLoaded || !window.darcWindowId) return
        localStorage.setItem(`${key}:${window.darcWindowId}`, value)
    }

    async function loadSidebarPreferences() {
        // The SharedWorker assigns the persistent virtual window ID asynchronously.
        await window.darcWindowIdPromise
        try {
            const savedOpenSidebars = getSidebarPreference('openSidebars')
            if (savedOpenSidebars !== null) {
                try {
                    const sidebarArray = JSON.parse(savedOpenSidebars)
                    openSidebars = new Set(sidebarArray)
                    console.log('Restored sidebar state:', sidebarArray)
                } catch (e) {
                    console.warn('Failed to parse saved sidebar state:', e)
                    openSidebars = new Set()
                }
            }
            
            // Load invisible pinned frames
            const savedInvisiblePins = getSidebarPreference('invisiblePins')
            if (savedInvisiblePins !== null) {
                try {
                    const parsed = JSON.parse(savedInvisiblePins)
                    // Migrate old per-side format ({ left: true, right: true }) to per-tab format
                    delete parsed.left
                    delete parsed.right
                    invisiblePins = parsed
                } catch (e) {
                    console.warn('Failed to parse saved invisible pins state:', e)
                    invisiblePins = {}
                }
            }
            
            // Load custom pinned widths
            const savedLeftWidth = getSidebarPreference('customLeftPinnedWidth')
            if (savedLeftWidth !== null) {
                customLeftPinnedWidth = parseInt(savedLeftWidth, 10)
            }
            const savedRightWidth = getSidebarPreference('customRightPinnedWidth')
            if (savedRightWidth !== null) {
                customRightPinnedWidth = parseInt(savedRightWidth, 10)
            }
            
            const savedSidebarWidth = getSidebarPreference('customRightSidebarWidth')
            if (savedSidebarWidth !== null) {
                customRightSidebarWidth = parseInt(savedSidebarWidth, 10)
            }
            
            const savedTabSidebarWidth = getSidebarPreference('customTabSidebarWidth')
            if (savedTabSidebarWidth !== null) {
                customTabSidebarWidth = parseInt(savedTabSidebarWidth, 10)
            }

            const savedTabSidebarVisible = getSidebarPreference('tabSidebarVisible')
            if (savedTabSidebarVisible !== null) {
                tabSidebarVisible = savedTabSidebarVisible === 'true'
            }
            rightToolbarAutohide = getSidebarPreference('rightToolbarAutohide') === 'true'
            
        } catch (error) {
            console.warn('Failed to load sidebar preferences:', error)
        } finally {
            sidebarStateLoaded = true
        }
    }

    function persistOpenSidebars() {
        try {
            const sidebarArray = Array.from(openSidebars)
            persistSidebarPreference('openSidebars', JSON.stringify(sidebarArray))
            console.log('Saved sidebar state:', sidebarArray)
        } catch (error) {
            console.warn('Failed to save sidebar state:', error)
        }
    }

    function toggleTabSidebar() {
        tabSidebarVisible = !tabSidebarVisible
        persistSidebarPreference('tabSidebarVisible', tabSidebarVisible.toString())
    }

    function toggleRightToolbarAutohide() {
        rightToolbarAutohide = !rightToolbarAutohide
        persistSidebarPreference('rightToolbarAutohide', rightToolbarAutohide.toString())
    }

    function toggleSidebarAutohide() {
        const autohide = tabSidebarVisible || !rightToolbarAutohide
        tabSidebarVisible = !autohide
        rightToolbarAutohide = autohide
        persistSidebarPreference('tabSidebarVisible', tabSidebarVisible.toString())
        persistSidebarPreference('rightToolbarAutohide', rightToolbarAutohide.toString())
    }

    // Determine if sidebars are newly opened (but not when switching)
    // This effect is now handled by updateSidebarState() function to prevent timing conflicts
    $effect(() => {
        // Only trigger state update during window resize completion
        if (isWindowResizing) {
            return
        }
        
        // Update previous state after window resize ends (longer delay for resize completion)
        setTimeout(() => {
            // Double-check that we're still not resizing when the timeout fires
            if (!isWindowResizing && !sidebarStateUpdateTimer) {
                prevOpenSidebars = new Set(openSidebars)
                isSwitchingSidebars = false
            }
        }, 200) // Longer delay only for window resize completion
    })


    const borderlessQuery = { matches: true }// window.matchMedia('(display-mode: borderless)')
    const controlsOverlayQuery = window.matchMedia('(display-mode: window-controls-overlay)')

    headerPartOfMain = controlsOverlayQuery.matches || borderlessQuery.matches
    let lastWindowHeight = window.innerHeight
    let lastWindowWidth = window.innerWidth
    function handleWindowResize() {
        const currentHeight = window.innerHeight
        const currentWidth = window.innerWidth
        
        // Detect any window size change (width or height)
        if (currentHeight !== lastWindowHeight || currentWidth !== lastWindowWidth) {
            lastWindowHeight = currentHeight
            lastWindowWidth = currentWidth
            headerPartOfMain = controlsOverlayQuery.matches || borderlessQuery.matches
            
            // Set resizing state immediately for fast response
            isWindowResizing = true
            
            // Clear previous timeout and set new one
            if (resizeTimeout) {
                clearTimeout(resizeTimeout)
            }
            
                    // Clear resizing state after resize stops (debounced)
        resizeTimeout = setTimeout(() => {
            isWindowResizing = false
            resizeTimeout = null
            // Immediately sync previous state to prevent false "new panel" detection
            prevOpenSidebars = new Set(openSidebars)
        }, 150) // Shorter delay to reduce flash time while still ensuring smooth transitions
        }
    }
    controlsOverlayQuery.addEventListener('change', e => {
        headerPartOfMain = e.matches
    })

    borderlessQuery.addEventListener?.('change', e => {
        headerPartOfMain = e.matches
    })

    // if running in iframe set headerPartOfMain to true to show tabs
    if (window.self !== window.top) {
        headerPartOfMain = true
    }

    window.addEventListener('resize', handleWindowResize)

    function handleFrameShortcut(event) {
        const { id, tabId } = event.detail
        if (id === 'escape' && shortcutHelpEscapeTabId === tabId) {
            shortcutHelpEscapeTabId = null
            return
        }
        if (data.docs[tabId] && shortcutActionIds.has(id)) runShortcut(id, event, tabId)
    }

    // Track mouse state and focus for controlled frames (declared early to avoid TDZ issues)
    let isMouseDown = null // null or button number (0, 1, 2, etc.)
    let lastMouseActivityTime = 0
    let pendingBlurTimeout = null
    let controlledFrameHasFocus = false

    function handleFrameMouseDown(event) {
        // console.log('Mouse button pressed:', event.detail.button)
        window.dispatchEvent(new CustomEvent('darc-dismiss-hovercards'))
        isMouseDown = event.detail.button
        
        // Track mouse activity for focus management
        lastMouseActivityTime = Date.now()
        // Mouse activity in controlled frame means it should be considered focused
        if (pendingBlurTimeout) {
            clearTimeout(pendingBlurTimeout)
            pendingBlurTimeout = null
        }
        controlledFrameHasFocus = true
        // updateWindowFocusState is defined later but hoisted
        if (typeof updateWindowFocusState === 'function') {
            updateWindowFocusState()
        }
    }

    function handleFrameMouseUp(event) {
        isMouseDown = null
        // Also track mouseup as activity
        lastMouseActivityTime = Date.now()
    }

    function handleFrameClick() {
        window.dispatchEvent(new CustomEvent('darc-dismiss-hovercards'))
    }

    // Zoom threshold tracking
    let zoomOutCounter = $state(0)
    let zoomInCounter = $state(0)
    const ZOOM_THRESHOLD = 20
    let zoomCounterTimeout = null
    
    // Handle zoom-out-at-max with threshold logic
    function handleZoomOutAtMaxInternal(event) {
        // console.log('📱 [TAB-OVERVIEW] Zoom out at max detected, checking threshold [v2.0]')
        
        // Only process if we're not already in grid view
        if (data.ui.viewMode !== 'default') {
            // console.log('🔍 [ZOOM-THRESHOLD] Already in non-default view mode, ignoring')
            return
        }
        
        // Reset zoom in counter and increment zoom out counter
        zoomInCounter = 0
        zoomOutCounter++
        
        // console.log(`🔍 [ZOOM-THRESHOLD] Zoom out counter: ${zoomOutCounter}/${ZOOM_THRESHOLD} (viewMode: ${data.ui.viewMode})`)
        
        // Clear existing timeout
        if (zoomCounterTimeout) {
            clearTimeout(zoomCounterTimeout)
        }
        
        // Reset counter after 2 seconds of no zoom events
        zoomCounterTimeout = setTimeout(() => {
            zoomOutCounter = 0
            zoomInCounter = 0
        }, 2000)
        
        // Only open grid view if threshold is reached
        if (zoomOutCounter >= ZOOM_THRESHOLD) {
            // console.log('📱 [TAB-OVERVIEW] Opening grid view - threshold reached')
            selectViewMode('tile', {fromZoomOrKey: true})
            // Reset both counters after action to prevent immediate bounce back
            zoomOutCounter = 0
            zoomInCounter = 0
            // Clear timeout since we're resetting manually
            if (zoomCounterTimeout) {
                clearTimeout(zoomCounterTimeout)
                zoomCounterTimeout = null
            }
        }
    }
    
    // Handle zoom-in events to close grid view
    function handleZoomIn(event) {
        // console.log('🔍 [ZOOM-IN] Zoom in detected, checking threshold [v2.0]')
        
        // Only process if we're currently in tile view
        if (data.ui.viewMode !== 'tile') {
            // console.log('🔍 [ZOOM-THRESHOLD] Not in tile view mode, ignoring')
            return
        }
        
        // Reset zoom out counter and increment zoom in counter
        zoomOutCounter = 0
        zoomInCounter++
        
        // console.log(`🔍 [ZOOM-THRESHOLD] Zoom in counter: ${zoomInCounter}/${ZOOM_THRESHOLD} (viewMode: ${data.ui.viewMode})`)
        
        // Clear existing timeout
        if (zoomCounterTimeout) {
            clearTimeout(zoomCounterTimeout)
        }
        
        // Reset counter after 2 seconds of no zoom events
        zoomCounterTimeout = setTimeout(() => {
            zoomOutCounter = 0
            zoomInCounter = 0
        }, 2000)
        
        // Only close grid view if threshold is reached
        if (zoomInCounter >= ZOOM_THRESHOLD) {
            // console.log('🔍 [ZOOM-IN] Closing grid view - threshold reached')
            selectViewMode('default')
            // Reset both counters after action to prevent immediate bounce back
            zoomOutCounter = 0
            zoomInCounter = 0
            // Clear timeout since we're resetting manually
            if (zoomCounterTimeout) {
                clearTimeout(zoomCounterTimeout)
                zoomCounterTimeout = null
            }
        }
    }

    window.addEventListener('darc-shortcut', handleFrameShortcut)
    window.addEventListener('darc-controlled-frame-mousedown', handleFrameMouseDown)
    window.addEventListener('darc-controlled-frame-mouseup', handleFrameMouseUp)
    window.addEventListener('darc-controlled-frame-click', handleFrameClick)
    window.addEventListener('close-apps-overlay', () => { closeAppsOverlay() })
    // Disabled: zoom-out gestures should not toggle the overview grid view.
    // window.addEventListener('darc-zoom-out-at-max-internal', handleZoomOutAtMaxInternal)
    window.addEventListener('darc-zoom-in', handleZoomIn)

    function openNewTab(newGroup = false) {
        isChangingTabs = true
        setTimeout(() => { isChangingTabs = false }, 350)
        
        newTabMenuVisible = false
        if (newTabMenuHoverTimeout) {
            clearTimeout(newTabMenuHoverTimeout)
            newTabMenuHoverTimeout = null
        }
        
        collapseAndRemovePlaceholders()      
        const newTab = newGroup
            ? data.newTab(data.spaceMeta.activeSpace, { shouldFocus: true })
            : data.newGroupTab(data.spaceMeta.activeSpace, { shouldFocus: true })
        if (newTab) {
            setTimeout(checkTabListOverflow, 50) // Check overflow after DOM update
        }
    }

    function showNewTabMenu(isInline = false) {
        if (tabDrag.active || tabDrag.pending) return
        if (isInline && inlineNewTabButtonElement) {
            const rect = inlineNewTabButtonElement.getBoundingClientRect()
            newTabMenuPosition = { left: Math.min(rect.left, Math.max(8, window.innerWidth - 368)) }
        }
        newTabMenuVisible = true
        newTabMenuInline = isInline
        newTabMenuRefreshCounter++
    }

    function handleNewTabButtonMouseEnter(isInline = false) {
        if (tabDrag.active || tabDrag.pending) return
        // Cancel any pending close when mouse enters button
        if (newTabMenuLeaveTimeout) {
            clearTimeout(newTabMenuLeaveTimeout)
            newTabMenuLeaveTimeout = null
        }
        if (newTabMenuHoverTimeout) {
            clearTimeout(newTabMenuHoverTimeout)
        }
        const delay = 800
        newTabMenuHoverTimeout = setTimeout(() => {
            showNewTabMenu(isInline)
        }, delay)
    }
    
    function handleNewTabButtonMouseLeave() {
        if (newTabMenuHoverTimeout) {
            clearTimeout(newTabMenuHoverTimeout)
            newTabMenuHoverTimeout = null
        }
        scheduleNewTabMenuClose()
    }
    
    function handleNewTabMenuMouseEnter() {
        // Cancel any pending close when mouse enters menu or button
        if (newTabMenuLeaveTimeout) {
            clearTimeout(newTabMenuLeaveTimeout)
            newTabMenuLeaveTimeout = null
        }
    }
    
    function handleNewTabMenuMouseLeave() {
        scheduleNewTabMenuClose()
    }
    
    function scheduleNewTabMenuClose() {
        // Small delay to allow correcting mouse overshoot (same pattern as toolbar hover menus)
        if (newTabMenuLeaveTimeout) {
            clearTimeout(newTabMenuLeaveTimeout)
        }
        newTabMenuLeaveTimeout = setTimeout(() => {
            const inlineButtonHovered = inlineNewTabButtonElement?.matches(':hover')
            const fixedButtonHovered = document.querySelector('.new-tab-button-wrapper')?.matches(':hover')
            const inlineMenuHovered = inlineNewTabMenuElement?.matches(':hover')
            const fixedMenuHovered = fixedNewTabMenuElement?.matches(':hover')
            if (!inlineButtonHovered && !fixedButtonHovered && !inlineMenuHovered && !fixedMenuHovered) {
                newTabMenuVisible = false
            }
            newTabMenuLeaveTimeout = null
        }, 150)
    }
    
    function handleNewTabButtonContextMenu(e, isInline = false) {
        e.preventDefault()
        e.stopPropagation()
        if (newTabMenuHoverTimeout) {
            clearTimeout(newTabMenuHoverTimeout)
            newTabMenuHoverTimeout = null
        }
        showNewTabMenu(isInline)
    }

    async function handleNewFromClipboard(url) {
        newTabMenuVisible = false
        collapseAndRemovePlaceholders()
        const tab = await data.newGroupTab(data.spaceMeta.activeSpace, { url, shouldFocus: true })
        if (tab) {
            setTimeout(checkTabListOverflow, 50)
        }
    }

    async function handleNewTabInPartition(partition) {
        newTabMenuVisible = false
        collapseAndRemovePlaceholders()
        const tab = await data.newGroupTab(data.spaceMeta.activeSpace, { shouldFocus: true })
        if (tab) {
            data.docs[tab.id].partition = partition
            const space = data.spaces[data.spaceMeta.activeSpace]
            const idx = space.tabs.findIndex(t => t.id === tab.id)
            if (idx !== -1) {
                space.tabs[idx].partition = partition
            }
            setTimeout(checkTabListOverflow, 50)
        }
    }

    let tabHistorySwitch = $state(null)
    let scrollGestureProgress = $state(null)
    let frameScrollScale = $state(1)
    let frameScrollAnimating = $state(false)
    const frameScrollMotion = createFrameScrollMotion({
        getContainer: () => scrollContainer,
        onActiveChange: active => { frameScrollAnimating = active }
    })
    const scrollGestures = createScrollGestures({
        onProgress: progress => { scrollGestureProgress = progress },
        onTrigger: direction => {
            if (direction < 0) {
                tabHistorySwitcher.finish()
                selectViewMode('tile', { fromZoomOrKey: true })
            } else {
                tabHistorySwitcher.show()
            }
        },
        onPan: delta => { frameScrollMotion.pan(delta) },
        onScale: scale => {
            frameScrollScale = scale
            frameScrollMotion.setScale(scale)
        },
        onCancelPan: () => { frameScrollMotion.cancelPan() },
        isOverviewOpen: () => data.ui.viewMode === 'tile' || !!tabHistorySwitch?.visible
    })

    onMount(() => {
        const stop = scrollGestures.listen(window)
        return () => {
            stop()
            frameScrollMotion.reset()
        }
    })

    function enterGridView () {
        scrollGestures.setFrameMode(false)
        frameScrollMotion.reset()
        const layout = { focusModeEnabled, tabSidebarVisible, rightToolbarAutohide, openSidebars }
        if (!focusModeEnabled) {
            toggleFocusMode()
        }
        tabSidebarVisible = false
        rightToolbarAutohide = true
        openSidebars = new Set()
        return () => {
            tabSidebarVisible = layout.tabSidebarVisible
            rightToolbarAutohide = layout.rightToolbarAutohide
            openSidebars = layout.openSidebars
            if (focusModeEnabled !== layout.focusModeEnabled) {
                toggleFocusMode()
            }
        }
    }

    const tabHistorySwitcher = createTabHistorySwitcher(data, state => {
        if (state?.visible && !tabHistorySwitch?.visible) dismissViewOverlays()
        tabHistorySwitch = state
    })
    const shortcutActions = createShortcutActions(data, {
        openNewTab,
        openNewTabGroup: () => openNewTab(true),
        showShortcuts: (visible) => { shortcutOverlayVisible = visible },
        previousActiveTab: () => tabHistorySwitcher.previous(),
        finishTabSwitch: () => { if (tabHistorySwitch?.source !== 'scroll') { tabHistorySwitcher.finish() } },
        openLocation: openTabLocation,
        closeTab,
        dismissHovercards: () => window.dispatchEvent(new CustomEvent('darc-dismiss-hovercards')),
        activateTab: (tab) => {
            if (tab.id !== data.spaceMeta.activeTabId) activateTab(tab)
        },
        getTabs: () => [...leftPinnedTabs, ...unpinnedTabs, ...rightPinnedTabs],
        escape: handleShortcutEscape,
        showOverview: () => selectViewMode('tile', { fromZoomOrKey: true })
    })
    function runShortcut(id, event, sourceTabId) {
        if (id === 'escape' && tabHistorySwitch) {
            tabHistorySwitcher.finish()
            return true
        }
        if (id !== 'previous-active-tab' && id !== 'finish-tab-switch' && id !== 'hide-shortcuts') tabHistorySwitcher.finish()
        return shortcutActions(id, event, sourceTabId)
    }
    const handleKeyDown = createShortcutHandler(createShortcutMatcher(shortcuts, detectMacPlatform()), runShortcut, {
        canStartHelp: () => !Object.values(data.frames).some(entry => entry?.frame?.activeScrolls > 0)
    })
    let shortcutHelpEscapeTabId = null

    function handleFrameInput(event) {
        const detail = event.detail
        if ((detail.type === 'keydown' || detail.type === 'keyup') && typeof detail.key !== 'string') {
            return
        }
        if (detail.type === 'keydown') {
            const wasVisible = handleKeyDown.helpKeydown(detail)
            shortcutHelpEscapeTabId = wasVisible && detail.key === 'Escape' ? detail.tabId : null
        } else if (detail.type === 'keyup') {
            handleKeyDown.helpKeyup(detail)
        } else if (detail.type !== 'scrollend') {
            handleKeyDown.cancelHelp()
        }
    }

    onMount(() => {
        const cleanup = listenForShortcutHelpCancellation(window, handleKeyDown.cancelHelp)
        window.addEventListener('darc-controlled-frame-input', handleFrameInput)
        return () => {
            cleanup()
            window.removeEventListener('darc-controlled-frame-input', handleFrameInput)
        }
    })

    function handleShortcutKeyUp(event) {
        handleKeyDown.keyup(event)
        if (tabHistorySwitch?.source !== 'scroll' && (event.key === 'Control' || !event.ctrlKey)) tabHistorySwitcher.finish()
    }

    function closeGridView() {
        if (tabHistorySwitch) tabHistorySwitcher.finish()
        else selectViewMode('default')
    }

    function handleShortcutEscape(event) {
        if (document.querySelector('.header-options-menu:hover > .header-options-panel:not(.menu-force-close), .header-options-panel.keyboard-open:not(.menu-force-close)')) {
            return false
        }
        if (document.querySelector('.app-toolbar-menu-panel:popover-open')) {
            return false
        }
        if (gestureOverviewVisible) {
            gestureOverviewVisible = false
            return true
        }
        if (newTabMenuVisible) {
            newTabMenuVisible = false
            return true
        }
        if (shortcutOverviewVisible) {
            shortcutOverviewVisible = false
            return true
        }
        if (tabDrag.active) {
            cancelDrag()
            return true
        }
        if (showAppsOverlay) {
            if (event.target?.closest?.('.app-context-menu, .apps-view-menu, .apps-view-trigger[aria-expanded="true"]')) return false
            closeAppsOverlay()
            return true
        }
        if (hovercardUrlBarExpanded || hoveredTab) {
            window.dispatchEvent(new CustomEvent('darc-dismiss-hovercards'))
            return true
        }
        return false
    }

    async function openTabLocation(tab) {
        const previousPosition = hoveredTab?.id === tab.id ? hovercardPosition : null
        window.dispatchEvent(new CustomEvent('darc-dismiss-hovercards'))
        const anchor = tabButtons[tab.id] || document.querySelector('.sidebar [data-tab-id="' + tab.id + '"]') || document.querySelector('header')
        const rect = anchor?.getBoundingClientRect()
        hovercardPosition = previousPosition || {
            x: Math.max(170, Math.min((rect?.left || 0) + (rect?.width || 0) / 2, window.innerWidth - 170)),
            y: Math.max(20, Math.min(rect?.bottom || 20, window.innerHeight - 200))
        }
        hoveredTab = tab
        hovercardShowTime = Date.now()
        hovercardUrlBarExpanded = true
        await tick()
        hovercardComponent?.focusLocation()
    }

    async function activateTab (tab, index) {
        console.log('[DEBUG:ActivateTab]', tab.id, '| idx:', index, '| current:', data.spaceMeta?.activeTabId)
        // Mark window as active to prevent background styling glitches
        activateWindowFocus()
        
        // Disable scrolling during tab change to prevent glitches
        isChangingTabs = true
        
        // console.log('activateTab called for tab:', tab.id, 'tabChangeFromScroll:', tabChangeFromScroll)
        // Clear the tabChangeFromScroll flag when user explicitly clicks a tab
        if (tabChangeFromScroll) {
            tabChangeFromScroll = false
            if (tabChangeFromScrollTimer) {
                clearTimeout(tabChangeFromScrollTimer)
                tabChangeFromScrollTimer = null
            }
        }
        
        // If activating a collapsed pinned tab, expand it first
        if (tab.pinned && isPinHidden(tab.id)) {
            togglePinHidden(tab.id)
        }
        
        // For unpinned tabs, use the original behavior
        if (tab.id === data.spaceMeta.activeTabId) {
            console.log('[DEBUG:PreviousTabSwitch]')
            data.previous({ withinGroup: true })
        } else {
            // Set this tab as active using the data store function
            data.spaceMeta.activeTabId = tab.id  
            await tick()
            data.activate(tab.id)
        }
        
        setTimeout(() => {
            isChangingTabs = false
        }, 350)
        
        // // Immediate scroll for user interaction
        // tab frame?.scrollIntoView({ 
        //     behavior: isWindowResizing ? 'auto' : 'smooth' 
        // })
    }

    let tabButtons = $state({})
    let centerFrameWrappers = $state({})

    // Track if initial scroll to active tab has been performed
    let initialScrollPerformed = $state(false)
    let previousTabLayout = null
    let pinScrollTimer = null
    
    // Keep the center pane aligned when activation or visible sidepins change its layout.
    $effect(() => {
        // Watch for changes to active tab and sidebar state
        const sidebarCount = openSidebars.size // just for triggering effect
        const tabLayout = `${visibleLeftPinnedTabs.length}:${visibleRightPinnedTabs.length}:${unpinnedTabCount}`
        const tabLayoutChanged = previousTabLayout !== null && tabLayout !== previousTabLayout
        const activeTabId = data.spaceMeta.activeTabId
        const activeFrameWrapper = centerFrameWrappers[activeTabId]
        const activeTab = data.docs[activeTabId]
        // Subscribe to last non-pinned tab's wrapper so effect re-runs when it mounts
        const _lastNonPinnedId = activeTab?.pinned ? data.getLastActiveNonPinnedTabId() : null
        const _lastNonPinnedWrapper = centerFrameWrappers[_lastNonPinnedId]

        if (!activeFrameWrapper && !activeTab?.pinned) {
            return
        }
        previousTabLayout = tabLayout
        
        console.log('%c[TAB-DEBUG] scroll effect triggered for tab: ' + activeTabId + ' tabChangeFromScroll=' + tabChangeFromScroll + ' initialScrollPerformed=' + initialScrollPerformed, 'color: #d946ef; font-weight: bold; font-size: 13px')

        // An older scroll's observer guard must not suppress a later sidebar/header activation.
        const activation = data.ui.tabActivation
        const activatedFromScroll = activation?.tabId === activeTabId && activation.source === 'scroll'
        const shouldScroll = !activatedFromScroll || !initialScrollPerformed || tabLayoutChanged
        // Skip pinned tabs — they are in fixed containers outside the scroll root
        if (shouldScroll && !activeTab?.pinned && activeFrameWrapper) {
            // Temporarily set tabChangeFromScroll to prevent IntersectionObserver from changing active tab
            if (!initialScrollPerformed) {
                tabChangeFromScroll = true
            }
            
            console.log('%c[TAB-DEBUG] scrollIntoView called for tab: ' + activeTabId + ' (initialScrollPerformed=' + initialScrollPerformed + ')', 'color: #d946ef; font-weight: bold; font-size: 13px')
            
            // On initial load, use direct scrollLeft after layout to avoid scrollIntoView firing before dimensions are ready
            // Temporarily disable smooth scrolling and snap so the position is set instantly and exactly
            // Retry a few times since frame wrappers may not have final layout yet
            if (!initialScrollPerformed && scrollContainer) {
                scrollContainer.style.scrollBehavior = 'auto'
                scrollContainer.style.scrollSnapType = 'none'
                const scrollToActive = () => {
                    if (!activeFrameWrapper?.isConnected || !scrollContainer || data.spaceMeta.activeTabId !== activeTabId) return
                    scrollContainer.scrollLeft = activeFrameWrapper.offsetLeft - 9
                }
                scrollToActive()
                requestAnimationFrame(scrollToActive)
                setTimeout(scrollToActive, 100)
                setTimeout(scrollToActive, 500)
                setTimeout(() => {
                    scrollToActive()
                    scrollContainer.style.scrollBehavior = ''
                    scrollContainer.style.scrollSnapType = ''
                }, 2000)
                initialScrollPerformed = true
                setTimeout(() => {
                    tabChangeFromScroll = false
                }, 2100)
            } else {
                activeFrameWrapper.scrollIntoView({ 
                    behavior: 'instant'
                })
            }

        }

        if (!initialScrollPerformed && activeTab?.pinned) {
            // When active tab is a sidepin, scroll the last active non-pinned tab into view
            const lastNonPinnedId = data.getLastActiveNonPinnedTabId()
            const lastNonPinnedWrapper = centerFrameWrappers[lastNonPinnedId]
            if (lastNonPinnedWrapper && scrollContainer) {
                initialScrollPerformed = true
                tabChangeFromScroll = true
                const scrollToLastActive = () => {
                    if (!lastNonPinnedWrapper?.isConnected || !scrollContainer || data.spaceMeta.activeTabId !== activeTabId) return
                    scrollContainer.style.scrollBehavior = 'auto'
                    scrollContainer.style.scrollSnapType = 'none'
                    const wrapperRect = lastNonPinnedWrapper.getBoundingClientRect()
                    const containerRect = scrollContainer.getBoundingClientRect()
                    const offset = wrapperRect.left - containerRect.left
                    if (Math.abs(offset) > 2) {
                        scrollContainer.scrollLeft += offset - 9
                    }
                    scrollContainer.style.scrollBehavior = ''
                    scrollContainer.style.scrollSnapType = ''
                }
                scrollToLastActive()
                requestAnimationFrame(scrollToLastActive)
                setTimeout(scrollToLastActive, 100)
                setTimeout(scrollToLastActive, 1000)
                setTimeout(() => { tabChangeFromScroll = false }, 500)
            } else if (!lastNonPinnedId) {
                initialScrollPerformed = true
            }
            // If lastNonPinnedWrapper not yet mounted, don't set initialScrollPerformed
            // so this effect re-runs when the wrapper becomes available
        } else if (activeTab?.pinned && _lastNonPinnedWrapper) {
            // Selecting a group pin can replace the entire center group after startup, too.
            // Keep the visibility observer from activating that center tab over the selected pin.
            clearTimeout(pinScrollTimer)
            _lastNonPinnedWrapper.scrollIntoView({ behavior: 'instant' })
            pinScrollTimer = setTimeout(() => { pinScrollTimer = null }, 500)
        }
        
        if (tabButtons[activeTabId]) {
            tabButtons[activeTabId].scrollIntoView({
                behavior: isWindowResizing ? 'auto' : 'smooth',
                inline: 'nearest',
                block: 'nearest'
            })
        }
    })

    function closeTab(tab, event, createPlaceholder = false) {
        if (event) event.stopPropagation()
        
        isChangingTabs = true
        setTimeout(() => { isChangingTabs = false }, 350)

        // Clean up visibility state for closing pinned tab
        if (tab.pinned && isPinHidden(tab.id)) {
            delete invisiblePins[tab.id]
            persistSidebarPreference('invisiblePins', JSON.stringify(invisiblePins))
        }

        data.closeTab(data.spaceMeta.activeSpace, tab.id)
        closed[tab._rev] = Date.now()

        // TODO: find better approahc If closing the last tab, open a new tab
        // if (result.wasLastTab) {
        //     openNewTab()
        // }
        
        // Create placeholder for closed tab to maintain spacing (only from tab bar close button)
        // Don't create placeholder when closing the last tab since we immediately create a new one
        if (createPlaceholder) {
            closedTabPlaceholderCount++
        }
        
        setTimeout(checkTabListOverflow, 100) // Check overflow after DOM update
    }

    // function restoreTab(tab) {
    //     // tabs.push(tab)
    //     // closed = closed.filter(t => t !== tab)
        
    //     // Remove corresponding placeholder if it exists
    //     if (closedTabPlaceholderCount > 0) {
    //         closedTabPlaceholderCount--
    //     }
        
    //     setTimeout(checkTabListOverflow, 50) // Check overflow after DOM update
    // }

    // function clearAllClosedTabs() {
    //     // closed = []
    //     collapseAndRemovePlaceholders()
    // }

    function collapseAndRemovePlaceholders() {
        if (closedTabPlaceholderCount === 0) return
        
        // Trigger CSS width transition to 0
        collapsingPlaceholders = true
        
        // Remove from DOM after transition completes
        setTimeout(() => {
            closedTabPlaceholderCount = 0
            collapsingPlaceholders = false
        }, 300) // Match CSS transition duration
    }

    function handleTabBarMouseEnter() {
        tabBarHovered = true
    }

    function handleTabBarMouseLeave() {
        tabBarHovered = false
        // Clear placeholders when leaving tab bar area
        setTimeout(() => {
            if (!tabBarHovered) {
                collapseAndRemovePlaceholders()
            }
        }, 100) // Small delay to prevent flicker
    }

    function handleTabContextMenu(event, tab, index) {
        event.preventDefault()
        event.stopPropagation()
        appearanceMenu = null
        
        // Prevent opening a second context menu if one is already visible
        if (contextMenu.visible) {
            return
        }
        
        // Disable drag while context menu is open
        isDragEnabled = false
        
        contextMenu = {
            visible: true,
            x: event.clientX,
            y: event.clientY,
            tab: tab,
            index: index
        }
        contextMenuOpenTime = Date.now()
    }

    function hideContextMenu() {
        contextMenu = { visible: false, x: 0, y: 0, tab: null, index: null }
        // Re-enable drag when context menu closes
        isDragEnabled = true
    }

    // Handle right-clicks anywhere to close context menu
    function handleGlobalContextMenu(event) {
        if (!event.target?.closest?.('.new-tab-header-menu')) newTabMenuVisible = false
        appearanceMenu = null
        if (contextMenu.visible) {
            event.preventDefault()
            hideContextMenu()
        }
    }

    function reloadTab (tab) {
        data.reloadTab(data.getDisplayedTab(tab.id)?.id ?? tab.id)
        hideContextMenu()
    }

    function navigateTabHistory(tabId, direction) {
        if (!data.navigateTabHistory(tabId, direction)) return

        const tab = data.docs[tabId]
        if (tab && !tabDrag.active && !focusModeEnabled) {
            const previousPosition = hoveredTab?.id === tabId ? hovercardPosition : null
            window.dispatchEvent(new CustomEvent('darc-dismiss-hovercards'))
            if (navButtonHoverTimeout) clearTimeout(navButtonHoverTimeout)
            navButtonHoverTimeout = null
            navButtonHovered = false

            const rect = tabButtons[tabId]?.getBoundingClientRect() || document.querySelector('header')?.getBoundingClientRect()
            const halfWidth = 160
            hovercardPosition = previousPosition || {
                x: Math.max(halfWidth + 10, Math.min((rect?.left || 0) + (rect?.width || 0) / 2, window.innerWidth - halfWidth - 10)),
                y: Math.max(20, rect?.bottom || 20)
            }
            hovercardUrlBarExpanded = false
            isTrashItemHover = false
            hoveredTab = tab
            hovercardPreviewVisible = false
            hovercardShowTime = Date.now()
            navigationHovercardTabId = tabId
            navigationHovercardTimeout = setTimeout(() => {
                navigationHovercardTimeout = null
                navigationHovercardTabId = null
                if (hoveredTab?.id === tabId && !document.querySelector('.tab-hovercard:hover')) closeHovercard()
            }, 800)
            startHovercardPositionCheck()
        }
    }

    function goBack() {
        navigateTabHistory(data.spaceMeta.activeTabId, 'back')
    }

    function goForward() {
        navigateTabHistory(data.spaceMeta.activeTabId, 'forward')
    }

    function reloadActiveTab() {
        if (data.spaceMeta.activeTabId) {
            const activeTab = data.getDisplayedTab(data.spaceMeta.activeTabId)
            if (activeTab) {
                reloadTab(activeTab)
            }
        }
    }

    function pinTabLeft(tab) {
        if (!data.spaceMeta.activeSpace || !tab) return

        data.pin({ tabId: tab.id, pinned: 'left' })
        hideContextMenu()
    }

    function pinTabRight(tab) {
        data.pin({ tabId: tab.id, pinned: 'right' })
        hideContextMenu()
    }

    function unpinTab(tab) {
        // Clean up visibility state when unpinning
        if (tab.pinned && isPinHidden(tab.id)) {
            delete invisiblePins[tab.id]
            persistSidebarPreference('invisiblePins', JSON.stringify(invisiblePins))
        }
        
        data.pin({ tabId: tab.id, pinned: null })
        hideContextMenu()
    }

    function toggleMuteTab(tab) {
        if (!data.spaceMeta.activeSpace || !tab) return
        
        // Find the tab in the current space and toggle its muted state
        const space = data.spaces[data.spaceMeta.activeSpace]
        if (space && space.tabs) {
            const tabIndex = space.tabs.findIndex(t => t.id === tab.id)
            if (tabIndex !== -1) {
                space.tabs[tabIndex].muted = !space.tabs[tabIndex].muted
                const frame = data.frames[tab.id]?.frame
                if (frame && typeof frame.setAudioMuted === 'function') {
                    frame.setAudioMuted(space.tabs[tabIndex].muted)
                }
            }
        }
        hideContextMenu()
    }

    function closeTabFromMenu(tab) {
        if (tab) {
            closeTab(tab)
        }
        hideContextMenu()
    }

    onDrop(async (event) => {
        if (event.type === 'create') {
            const spaceId = event.targetSpaceId || event.sourceSpaceId
            if (!data.spaces[spaceId]) {
                return
            }
            const item = event.itemType === 'divider'
                ? data.addDivider(spaceId, { beforeTabId: event.beforeTabId, afterTabId: event.afterTabId })
                : await data.newTab(spaceId, { groupTabId: event.targetGroupTabId })
            if (!item) {
                return
            }
            if (event.dropType === 'pin') {
                if (event.pinScope === 'sidebar' || event.pinScope === 'sidebar-fixed') {
                    await data.pinSidebarTab({ ...event, tabId: item.id, fixed: event.pinScope === 'sidebar-fixed' })
                } else {
                    await data.pin({ tabId: item.id, pinned: 'normal', scope: event.pinScope, targetSpaceId: spaceId, beforeTabId: event.beforeTabId, afterTabId: event.afterTabId })
                }
            } else {
                await data.moveTab(item.id, {
                    activityMode: event.targetZone === 'sidebar',
                    targetGroupTabId: event.targetGroupTabId,
                    beforeTabId: event.beforeTabId,
                    afterTabId: event.afterTabId,
                    targetSpaceId: spaceId
                })
            }
            if (event.itemType === 'tab') {
                data.activateSpace(spaceId)
                data.activate(item.id)
            }
        } else if (event.type === 'remove-divider') {
            data.removeDivider(event.dividerId)
        } else if (event.type === 'pin') {
            const tab = data.docs[event.tabId]
            if (!tab) return
            if (event.pinScope === 'sidebar' || event.pinScope === 'sidebar-fixed') {
                data.pinSidebarTab({ ...event, fixed: event.pinScope === 'sidebar-fixed' })
                return
            }
            data.pin({
                tabId: tab.id, pinned: data.getPinScope(tab) === event.pinScope ? tab.pinned || 'normal' : 'normal', scope: event.pinScope,
                targetSpaceId: event.targetSpaceId,
                beforeTabId: event.beforeTabId, afterTabId: event.afterTabId
            })
        } else if (event.type === 'sidepin') {
            const tab = data.docs[event.tabId]
            if (!tab) return
            const side = event.side

            data.pin({
                tabId: tab.id, pinned: side,
                scope: tab.pinned ? data.getPinScope(tab) : 'group',
                groupTabId: data.getCurrentGroupTabId(),
                targetSpaceId: tab.pinned && data.getPinScope(tab) === 'global' ? undefined : data.spaceMeta.activeSpace,
                beforeTabId: event.beforeTabId, afterTabId: event.afterTabId
            })
        } else if (event.type === 'reorder') {
            const tab = data.docs[event.tabId]
            const targetGroup = event.targetGroupTabId ? data.getTabGroup(event.targetGroupTabId, event.targetSpaceId || data.spaceMeta.activeSpace) : null
            const targetPin = targetGroup?.tabs[0]?.sidebarPinned
            if (targetPin && targetGroup.tabs.every(member => member.sidebarPinned === targetPin)) {
                return data.pinSidebarTab({ ...event, fixed: targetPin === 'fixed' })
            }
            if (tab?.sidebarPinned) await data.pinSidebarTab({ tabId: tab.id, pinned: false, scope: event.scope })
            if (tab?.pinned && event.scope !== 'group') {
                if (isPinHidden(tab.id)) {
                    delete invisiblePins[tab.id]
                    persistSidebarPreference('invisiblePins', JSON.stringify(invisiblePins))
                }
            }
            data.moveTab(event.tabId, {
                activityMode: event.targetZone === 'sidebar',
                scope: event.scope,
                targetGroupTabId: event.targetGroupTabId,
                beforeTabId: event.beforeTabId,
                afterTabId: event.afterTabId,
                targetSpaceId: event.targetSpaceId
            })
        }
    })

    let observer = $state(null)
    let _observer = null
    let scrollContainer = null
    onMount(() => {
        // console.log('scrollContainer', scrollContainer)
        _observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                const tabId = entry.target.id.replace('tab_', '')
                clearTimeout(visibilityTimers.get(tabId))
                visibilityTimers.delete(tabId)

                const tab = data.docs[tabId]
                const frame = data.frames[tabId]
                if (entry.isIntersecting && entry.target.isConnected && centerFrameWrappers[tabId] === entry.target &&
                    tab?.spaceId === data.spaceMeta.activeSpace && !tab.archive && !tab.pinned && !data.isInternalPage(tab.url) &&
                    !frame?.frame && !frame?.pendingLoad && !data.isTabHibernated(tabId)) {
                    data.unhibernate(tabId)
                }

                if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
                    const activation = data.ui.tabActivation
                    const timer = setTimeout(() => {
                        if (visibilityTimers.get(tabId) !== timer) return
                        visibilityTimers.delete(tabId)
                        const tab = data.docs[tabId]
                        // Unobserving/removing a frame doesn't cancel already queued callbacks.
                        if (data.ui.tabActivation !== activation || !entry.target.isConnected ||
                            centerFrameWrappers[tabId] !== entry.target || !scrollContainer?.contains(entry.target) ||
                            tab?.spaceId !== data.spaceMeta.activeSpace || tab?.pinned || tab?.archive) return
                        if (tabChangeFromScroll || pinScrollTimer !== null) {
                            console.log('%c[TAB-DEBUG] IntersectionObserver SKIPPED tab: ' + tabId + ' (tabChangeFromScroll=' + tabChangeFromScroll + ')', 'color: #d946ef; font-weight: bold; font-size: 13px')
                            return
                        }
            
                        const isForceHibernated = data.frames[tabId]?.forceHibernated === true

                        if (entry.isIntersecting && tab && !isForceHibernated) {
                            console.log('%c[TAB-DEBUG] IntersectionObserver activating tab: ' + tab.id + ' "' + (tab.titleOverride || tab.title || tab.url || '') + '" (ratio=' + entry.intersectionRatio.toFixed(2) + ')', 'color: #d946ef; font-weight: bold; font-size: 13px')
                            tabChangeFromScroll = true
                            if (tabChangeFromScrollTimer) {
                                clearTimeout(tabChangeFromScrollTimer)
                            }
                            // Keep activeTabsOrder in sync with observer-driven activation so
                            // previous-active-tab styling and pinned-tab fallback remain correct.
                            data.activate(tab.id, { source: 'scroll' })
                            tabChangeFromScrollTimer = setTimeout(() => {
                                tabChangeFromScroll = false
                                tabChangeFromScrollTimer = null
                            }, 400)
                        }
                    }, 450)
                    visibilityTimers.set(tabId, timer)
                }
            })
        }, {
            threshold: [0, 0.6],
            root: scrollContainer
        })
    })

    // Only expose the observer to Frame components after initial scroll is done
    // This prevents any intersection callbacks from firing during startup
    $effect(() => {
        if (initialScrollPerformed && _observer && !observer) {
            observer = _observer
        }
    })

    let tabChangeFromScroll = false
    let tabChangeFromScrollTimer = null
    let tabChangeFromScrollFailsafe = null

    // Failsafe effect to reset tabChangeFromScroll if it gets stuck
    $effect(() => {
        if (tabChangeFromScroll) {
            console.log('tabChangeFromScroll failsafe triggered')
            // Clear any existing failsafe
            if (tabChangeFromScrollFailsafe) {
                clearTimeout(tabChangeFromScrollFailsafe)
            }
            // Set a failsafe to reset the flag after 2 seconds
            tabChangeFromScrollFailsafe = setTimeout(() => {
                console.log('tabChangeFromScroll failsafe reset')
                tabChangeFromScroll = false
                tabChangeFromScrollFailsafe = null
                if (tabChangeFromScrollTimer) {
                    clearTimeout(tabChangeFromScrollTimer)
                    tabChangeFromScrollTimer = null
                }
            }, 2000)
        } else {
            // Clear failsafe when flag is properly reset
            if (tabChangeFromScrollFailsafe) {
                clearTimeout(tabChangeFromScrollFailsafe)
                tabChangeFromScrollFailsafe = null
            }
        }
    })

    // Cleanup on component destroy
    $effect(() => {
        return () => {
            handleKeyDown.reset()
            tabHistorySwitcher.finish()
            stopHovercardPositionCheck()
            if (_observer) {
                _observer.disconnect()
            }
            for (const timer of visibilityTimers.values()) clearTimeout(timer)
            visibilityTimers.clear()
            clearTimeout(pinScrollTimer)
            if (hovercardResetTimer) {
                clearTimeout(hovercardResetTimer)
            }
            if (navigationHovercardTimeout) {
                clearTimeout(navigationHovercardTimeout)
            }
            if (resizeTimeout) {
                clearTimeout(resizeTimeout)
            }
            if (tabChangeFromScrollTimer) {
                clearTimeout(tabChangeFromScrollTimer)
            }
            if (tabChangeFromScrollFailsafe) {
                clearTimeout(tabChangeFromScrollFailsafe)
            }
            if (sidebarStateUpdateTimer) {
                clearTimeout(sidebarStateUpdateTimer)
            }

            window.removeEventListener('darc-shortcut', handleFrameShortcut)
            window.removeEventListener('darc-controlled-frame-mousedown', handleFrameMouseDown)
            window.removeEventListener('darc-controlled-frame-mouseup', handleFrameMouseUp)
            window.removeEventListener('darc-controlled-frame-click', handleFrameClick)
        }
    })

    function handleTabMouseEnter(tab, event, positionHint = null) {
        if (tabDrag.active) return
        // Reset close button hover state when entering a new tab
        closeButtonHoveredDelayed = false
        
        if (hoverTimeout) {
            clearTimeout(hoverTimeout)
        }
        
        const delay = instantHovercardsMode || navigationHovercardTabId === tab.id ? 0 : 800
        
        hoverTimeout = setTimeout(() => {
            instantHovercardsMode = true
            
            if (instantModeResetTimer) {
                clearTimeout(instantModeResetTimer)
            }
            
            // For pinned tabs, look for .pinned-tab-container, otherwise .tab-container
            const tabElement = event.target.closest('.pinned-tab-container') || event.target.closest('.tab-container')
            const rect = tabElement.getBoundingClientRect()
            
            // Calculate hovercard dimensions
            const hovercardWidth = 320 // From CSS
            const halfWidth = hovercardWidth / 2
            
            // Start with tab-centered position
            let x = rect.left + rect.width / 2
            
            // Check left boundary (account for hovercard width)
            if (x - halfWidth < 10) {
                x = halfWidth + 10
            }
            
            // Check right boundary
            if (x + halfWidth > window.innerWidth - 10) {
                x = window.innerWidth - halfWidth - 10
            }
            
            // Check bottom boundary (base card height only, history list scrolls if needed)
            let y = rect.bottom
            const hovercardHeight = tab.screenshot ? 180 + 80 : 80
            if (y + hovercardHeight > window.innerHeight - 20) {
                y = window.innerHeight - hovercardHeight - 20
            }
            
            hovercardPosition = {
                x: x,
                y: y
            }
            
            isTrashItemHover = false
            if (navigationHovercardTimeout) clearTimeout(navigationHovercardTimeout)
            navigationHovercardTimeout = null
            navigationHovercardTabId = null
            hovercardPreviewVisible = true
            hoveredTab = tab
            hovercardShowTime = Date.now()
            // if (!tab.screenshot) {
            //     captureTabScreenshot(tab)
            // }
            
            // Mark hovercards as recently active
            hovercardRecentlyActive = true
            
            // Reset the "recently active" state after 3 seconds of no hover activity
            if (hovercardResetTimer) {
                clearTimeout(hovercardResetTimer)
            }
            hovercardResetTimer = setTimeout(() => {
                hovercardRecentlyActive = false
            }, 3000)
            
            // Start checking cursor position
            startHovercardPositionCheck()
        }, delay)
    }

    function handleTabMouseLeave() {
        if (hoverTimeout) {
            clearTimeout(hoverTimeout)
            hoverTimeout = null
        }
        
        setTimeout(() => {
            // Don't hide if hovercard was just shown (prevent flicker during animation)
            if (hovercardShowTime && Date.now() - hovercardShowTime < 300) {
                return
            }
            
            // Only close if not hovering over hovercard
            const mouseX = window.mouseX || 0
            const mouseY = window.mouseY || 0
            const elementUnderCursor = document.elementFromPoint(mouseX, mouseY)
            
            if (!elementUnderCursor?.closest('.tab-hovercard')) {
                closeHovercard()
                if (!hovercardUrlBarExpanded) {
                    stopHovercardPositionCheck()
                }
            }
        }, 250)
    }

    // function handleTrashItemMouseEnter(tab, event) {
    //     if (hoverTimeout) {
    //         clearTimeout(hoverTimeout)
    //         hoverTimeout = null
    //     }
        
    //     // Use longer delay initially, shorter delay if recently active
    //     const delay = hovercardRecentlyActive ? 200 : 800
        
    //     hoverTimeout = setTimeout(() => {
    //         const trashItem = event.target.closest('.trash-menu-item')
    //         const rect = trashItem.getBoundingClientRect()
            
    //         // Calculate better positioning
    //         const hovercardWidth = 320 // hovercard width from CSS
    //         const hovercardHeight = 180 + 60 // screenshot height + info padding
            
    //         // Position to the left of the trash menu with some margin
    //         let x = rect.left - hovercardWidth - 20
    //         let y = rect.top + rect.height / 2
            
    //         // Ensure hovercard doesn't go off screen on the left
    //         if (x < 10) {
    //             x = rect.right + 20 // Position to the right if needed
    //         }
            
    //         // Ensure hovercard doesn't go off screen at the top
    //         if (y - hovercardHeight / 2 < 10) {
    //             y = hovercardHeight / 2 + 10
    //         }
            
    //         // Ensure hovercard doesn't go off screen at the bottom
    //         const maxY = window.innerHeight - hovercardHeight / 2 - 10
    //         if (y > maxY) {
    //             y = maxY
    //         }
            
    //         hovercardPosition = { x, y }
            
    //         isTrashItemHover = true
    //         hoveredTab = tab
    //         hovercardShowTime = Date.now()
    //         if (!tab.screenshot) {
    //             captureTabScreenshot(tab)
    //         }
            
    //         // Mark hovercards as recently active
    //         hovercardRecentlyActive = true
            
    //         // Reset the "recently active" state after 3 seconds of no hover activity
    //         if (hovercardResetTimer) {
    //             clearTimeout(hovercardResetTimer)
    //         }
    //         hovercardResetTimer = setTimeout(() => {
    //             hovercardRecentlyActive = false
    //         }, 3000)
            
    //         // Start checking cursor position
    //         startHovercardPositionCheck()
    //     }, delay)
    // }

    // function handleTrashItemMouseLeave() {
    //     if (hoverTimeout) {
    //         clearTimeout(hoverTimeout)
    //         hoverTimeout = null
    //     }
        
    //     setTimeout(() => {
    //         // Don't hide if hovercard was just shown (prevent flicker during animation)
    //         if (hovercardShowTime && Date.now() - hovercardShowTime < 300) {
    //             return
    //         }
            
    //         // Only close if not hovering over hovercard
    //         const mouseX = window.mouseX || 0
    //         const mouseY = window.mouseY || 0
    //         const elementUnderCursor = document.elementFromPoint(mouseX, mouseY)
            
    //         if (!elementUnderCursor?.closest('.tab-hovercard')) {
    //             hoveredTab = null
    //             isTrashItemHover = false
    //             hovercardShowTime = null
    //             stopHovercardPositionCheck()
    //         }
    //     }, 250)
    // }

    function startHovercardPositionCheck() {
        stopHovercardPositionCheck() // Clear any existing interval
        
        hovercardCheckInterval = setInterval(() => {
            if (!hoveredTab) {
                stopHovercardPositionCheck()
                return
            }
            if (navigationHovercardTabId === hoveredTab.id) return
            
            // Get current mouse position
            const mouseX = window.mouseX || 0
            const mouseY = window.mouseY || 0
            
            // Get element under cursor
            const elementUnderCursor = document.elementFromPoint(mouseX, mouseY)
            
            if (!elementUnderCursor) {
                // Cursor might be outside window
                closeHovercard()
                if (!hovercardUrlBarExpanded) {
                    stopHovercardPositionCheck()
                }
                return
            }
            
            // Check if cursor is still over the triggering element or the hovercard
            let isStillHovering = false
            
            // Check if hovering over the entire hovercard (including padding)
            if (elementUnderCursor.closest('.tab-hovercard')) {
                isStillHovering = true
            } else if (isTrashItemHover) {
                // Check if still over trash menu or trash icon
                isStillHovering = elementUnderCursor.closest('.trash-menu-item') || 
                                elementUnderCursor.closest('.trash-menu') ||
                                elementUnderCursor.closest('.trash-icon')
            } else {
                // Check if still over the tab
                const hoveredTabElement = elementUnderCursor.closest('.tab-container')
                if (hoveredTabElement) {
                    // Find the tab by checking all tab arrays (leftPinned, regular, rightPinned)
                    const allTabs = [...leftPinnedTabs, ...unpinnedTabs, ...rightPinnedTabs]
                    const matchingTab = allTabs.find(tab => tabButtons[tab.id] === hoveredTabElement)
                    isStillHovering = matchingTab?.id === hoveredTab.id
                }
            }
            
            if (!isStillHovering) {
                closeHovercard()
                if (!hovercardUrlBarExpanded) {
                    stopHovercardPositionCheck()
                    
                    instantModeResetTimer = setTimeout(() => {
                        instantHovercardsMode = false
                        instantModeResetTimer = null
                    }, 1000)
                }
            }
        }, 50) // Reduced from 100ms to 50ms for more responsive checking
    }

    function stopHovercardPositionCheck() {
        if (hovercardCheckInterval) {
            clearInterval(hovercardCheckInterval)
            hovercardCheckInterval = null
        }
    }

    // Track mouse position and state globally
    // (isMouseDown is declared earlier near handleFrameMouseDown)
    
    function handleGlobalMouseMove(event) {
        window.mouseX = event.clientX
        window.mouseY = event.clientY
    }

    function handleGlobalMouseDown(event) {
        if (!event.target?.closest?.('.new-tab-header-menu, .new-tab-button-wrapper, .inline-new-tab-button-wrapper')) newTabMenuVisible = false
        isMouseDown = event.button
    }

    function handleGlobalMouseUp(event) {
        isMouseDown = null
    }

    function handleScroll() {
        if (frameScrollAnimating) {
            return
        }
        isScrolling = true
        
        if (scrollTimeout) {
            clearTimeout(scrollTimeout)
        }
        
        scrollTimeout = setTimeout(() => {
            isScrolling = false
        }, 150)
    }

    let backToDefault = false
    function selectViewMode(mode, {fromZoomOrKey} = {}) {
        dismissViewOverlays()
        // if (lastUsedViewMode !== mode) {
        //     window.instances.forEach(instance => {
        //         const wrapper = document.getElementById('backgroundFrames')
        //         const anchorFrame = document.getElementById('anchorFrame')
        //         wrapper.moveBefore(instance, anchorFrame)
        //     })
        // }

        if (data.ui.viewMode !== 'default') {
            lastUsedViewMode = data.ui.viewMode
            localStorage.setItem('lastUsedViewMode', lastUsedViewMode)
            data.settings.lastUsedViewMode = lastUsedViewMode
        } else if (fromZoomOrKey){
            backToDefault = true
        }
        data.ui.viewMode = mode
        !fromZoomOrKey && localStorage.setItem('viewMode', data.ui.viewMode)
        data.settings.viewMode = data.ui.viewMode
    }
    
    function toggleViewMode({fromTileMode} = {}) {
        dismissViewOverlays()
        // window.instances.forEach(instance => {
        //         const wrapper = document.getElementById('backgroundFrames')
        //         const anchorFrame = document.getElementById('anchorFrame')
        //         wrapper.moveBefore(instance, anchorFrame)
        //     })
        if (backToDefault === true && fromTileMode) {
            data.ui.viewMode = 'default'
            backToDefault = false
        } else if (data.ui.viewMode === 'default' || fromTileMode) {
            data.ui.viewMode = lastUsedViewMode
        } else {
            lastUsedViewMode = data.ui.viewMode
            localStorage.setItem('lastUsedViewMode', lastUsedViewMode)
            data.settings.lastUsedViewMode = lastUsedViewMode
            data.ui.viewMode = 'default'
        }
        localStorage.setItem('viewMode', data.ui.viewMode)
        data.settings.viewMode = data.ui.viewMode
    }
    
    function getViewModeIcon(mode) {
        switch (mode) {
            case 'default': return `<svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M12 4.5v15m-7.875 0h15.75c.621 0 1.125-.504 1.125-1.125V5.625c0-.621-.504-1.125-1.125-1.125H4.125C3.504 4.5 3 5.004 3 5.625v12.75c0 .621.504 1.125 1.125 1.125Z" /></svg>`
            case 'stage': return `<svg  class="w-4 h-4"  xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="1 0 24 24" stroke-width="2" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" d="M21 12a2.25 2.25 0 0 0-2.25-2.25H15a3 3 0 1 1-6 0H5.25A2.25 2.25 0 0 0 3 12m18 0v6a2.25 2.25 0 0 1-2.25 2.25H5.25A2.25 2.25 0 0 1 3 18v-6m18 0V9M3 12V9m18 0a2.25 2.25 0 0 0-2.25-2.25H5.25A2.25 2.25 0 0 0 3 9m18 0V6a2.25 2.25 0 0 0-2.25-2.25H5.25A2.25 2.25 0 0 0 3 6v3" />
            </svg>`
            case 'tile': return `<svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M3.75 6A2.25 2.25 0 0 1 6 3.75h2.25A2.25 2.25 0 0 1 10.5 6v2.25a2.25 2.25 0 0 1-2.25 2.25H6a2.25 2.25 0 0 1-2.25-2.25V6ZM3.75 15.75A2.25 2.25 0 0 1 6 13.5h2.25a2.25 2.25 0 0 1 2.25 2.25V18a2.25 2.25 0 0 1-2.25 2.25H6A2.25 2.25 0 0 1 3.75 18v-2.25ZM13.5 6a2.25 2.25 0 0 1 2.25-2.25H18A2.25 2.25 0 0 1 20.25 6v2.25A2.25 2.25 0 0 1 18 10.5h-2.25a2.25 2.25 0 0 1-2.25-2.25V6ZM13.5 15.75a2.25 2.25 0 0 1 2.25-2.25H18a2.25 2.25 0 0 1 2.25 2.25V18A2.25 2.25 0 0 1 18 20.25h-2.25A2.25 2.25 0 0 1 13.5 18v-2.25Z" /></svg>`
            case 'squat': return `<svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M20.25 8.511c.884.284 1.5 1.128 1.5 2.097v4.286c0 1.136-.847 2.1-1.98 2.193-.34.027-.68.052-1.02.072v3.091l-3-3c-1.354 0-2.694-.055-4.02-.163a2.115 2.115 0 0 1-.825-.242m9.345-8.334a2.126 2.126 0 0 0-.476-.095 48.64 48.64 0 0 0-8.048 0c-1.131.094-1.976 1.057-1.976 2.192v4.286c0 .837.46 1.58 1.155 1.951m9.345-8.334V6.637c0-1.621-1.152-3.026-2.76-3.235A48.455 48.455 0 0 0 11.25 3c-2.115 0-4.198.137-6.24.402-1.608.209-2.76 1.614-2.76 3.235v6.226c0 1.621 1.152 3.026 2.76 3.235.577.075 1.157.14 1.74.194V21l4.155-4.155" /></svg>`
            case 'canvas': return `<svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M2.25 7.125C2.25 6.504 2.754 6 3.375 6h6c.621 0 1.125.504 1.125 1.125v3.75c0 .621-.504 1.125-1.125 1.125h-6a1.125 1.125 0 0 1-1.125-1.125v-3.75ZM14.25 8.625c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125v8.25c0 .621-.504 1.125-1.125 1.125h-5.25a1.125 1.125 0 0 1-1.125-1.125v-8.25ZM3.75 16.125c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125v2.25c0 .621-.504 1.125-1.125 1.125h-5.25a1.125 1.125 0 0 1-1.125-1.125v-2.25Z" /></svg>`
            case 'reading': return `<svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25" /></svg>`
            case 'leaflet': return `<svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M9 4.5v15m6-15v15m-10.875 0h15.75c.621 0 1.125-.504 1.125-1.125V5.625c0-.621-.504-1.125-1.125-1.125H4.125C3.504 4.5 3 5.004 3 5.625v12.75c0 .621.504 1.125 1.125 1.125Z" /></svg>`
            default: return `<svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M8.25 6.75h12M8.25 12h12m-12 5.25h12M3.75 6.75h.007v.008H3.75V6.75Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0ZM3.75 12h.007v.008H3.75V12Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm-.375 5.25h.007v.008H3.75v-.008Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" /></svg>`
        }
    }

    function checkTabListOverflow() {
        console.log('checkTabListOverflow')
        const tabList = document.querySelector('.tab-list')
        if (tabList) {
            isTabListOverflowing = tabList.scrollWidth > tabList.clientWidth
            checkTabListScrollPosition(tabList)
            
            // Check if inline new tab button is visible
            const inlineNewTabButton = document.querySelector('.inline-new-tab-button')
            if (inlineNewTabButton) {
                const buttonRect = inlineNewTabButton.getBoundingClientRect()
                const tabListRect = tabList.getBoundingClientRect()
                const isInlineButtonVisible = buttonRect.right <= tabListRect.right && buttonRect.left >= tabListRect.left
                showFixedNewTabButton = !isInlineButtonVisible
            } else {
                showFixedNewTabButton = isTabListOverflowing
            }
        }
    }

    function checkTabListScrollPosition(tabList = null) {
        if (!tabList) {
            tabList = document.querySelector('.tab-list')
        }
        if (tabList) {
            // Check if scrolled to the end (with 1px tolerance for rounding)
            isTabListAtEnd = tabList.scrollLeft + tabList.clientWidth >= tabList.scrollWidth - 1
            // Check if at the start (with 1px tolerance for rounding)
            isTabListAtStart = tabList.scrollLeft <= 1
            
            // Update fixed new tab button visibility
            const inlineNewTabButton = document.querySelector('.inline-new-tab-button')
            if (inlineNewTabButton) {
                const buttonRect = inlineNewTabButton.getBoundingClientRect()
                const tabListRect = tabList.getBoundingClientRect()
                const isInlineButtonVisible = buttonRect.right <= tabListRect.right && buttonRect.left >= tabListRect.left
                showFixedNewTabButton = !isInlineButtonVisible
            }
        }
    }

    function handleTabListScroll(event) {
        checkTabListScrollPosition(event.target)
    }

    // Check overflow when tabs change
    $effect(() => {
        // FIXME: fix all effects
        if (tabs) {
            // Use longer timeout to ensure DOM is fully updated
            setTimeout(checkTabListOverflow, 100)
        }
    })

    // Check overflow on window resize
    function handleResize() {
        checkTabListOverflow()
    }

  
    let isWindowBackground = $state(false)
    // controlledFrameHasFocus, lastMouseActivityTime, pendingBlurTimeout declared earlier near handleFrameMouseDown
    let lastFocusEventTime = 0
    let lastTabActivationTime = 0
    let lastActivatedTabId = null
    
    function updateWindowFocusState() {
        // Consider the window active if either the main window has focus 
        // or any controlled frame has focus
        const documentHasFocus = document.hasFocus()
        const shouldBeActive = documentHasFocus || controlledFrameHasFocus
        
        const newIsWindowBackground = !shouldBeActive
        if (newIsWindowBackground !== isWindowBackground) {
            // console.log('####### 🪟 [WINDOW-STATE] isWindowBackground:', isWindowBackground, '->', newIsWindowBackground, '| doc:', documentHasFocus, '| frame:', controlledFrameHasFocus)
        }
        isWindowBackground = newIsWindowBackground
    }
    
    function activateWindowFocus() {
        // Mark window as active to prevent background styling glitches
        // This is called on user interactions like tab activation and link hovers
        // console.log('[DEBUG:WindowFocus] activateWindowFocus')
        if (pendingBlurTimeout) {
            clearTimeout(pendingBlurTimeout)
            pendingBlurTimeout = null
        }
        controlledFrameHasFocus = true
        updateWindowFocusState()
    }
    
    function handleFrameFocus(focusedTabId) {
        if (focusedTabId) {
            const owner = data.getTabOwner(focusedTabId)
            if (!owner) return
            focusedTabId = owner.id
        }
        const timeSinceLastActivation = Date.now() - lastTabActivationTime
        // console.log('####### 📍 [TAB-FOCUS] handleFrameFocus called | focusedTabId:', focusedTabId, '| currentActive:', data.spaceMeta?.activeTabId, '| timeSinceLastActivation:', timeSinceLastActivation, 'ms')
        
        // Cancel any pending blur - focus came back
        if (pendingBlurTimeout) {
            clearTimeout(pendingBlurTimeout)
            pendingBlurTimeout = null
            // console.log('####### 📍 [TAB-FOCUS] Cancelled pending blur timeout')
        }
        
        lastFocusEventTime = Date.now()
        controlledFrameHasFocus = true
        updateWindowFocusState()
        
        // Make the focused tab active
        if (focusedTabId) {
            // Set the active tab using the data store function
            if (focusedTabId !== data.spaceMeta.activeTabId) {
                // Debounce rapid tab switches - if we just activated a DIFFERENT tab, 
                // ignore this focus event to prevent racing focus events from flipping tabs
                if (timeSinceLastActivation < 200 && lastActivatedTabId && lastActivatedTabId !== focusedTabId) {
                    // console.log('####### 📍 [TAB-FOCUS] Skipped - debouncing rapid tab switch (recently activated:', lastActivatedTabId, ')')
                    return
                }
                
                // console.log('####### 📍 [TAB-FOCUS] Activating tab:', focusedTabId)
                
                // Blur the old tab's iframe to ensure it fires focus again when clicked
                const oldTabId = data.spaceMeta.activeTabId
                if (oldTabId) {
                    blurControlledFrame(oldTabId)
                }
                
                lastTabActivationTime = Date.now()
                lastActivatedTabId = focusedTabId
                data.activate(focusedTabId)
            }
        }
    }
    
    // Force blur on a controlled frame's document to reset focus state
    function blurControlledFrame(tabId) {
        const frameData = data.frames[tabId]
        if (frameData?.frame) {
            try {
                // Execute script to blur the active element inside the frame
                frameData.frame.executeScript({
                    code: `
                        if (document.activeElement && document.activeElement !== document.body) {
                            document.activeElement.blur();
                        }
                        window.blur();
                    `
                }).catch(err => {
                    // Ignore errors - frame might not be ready
                })
            } catch (e) {
                // Ignore errors
            }
        }
    }
    
    function handleFrameBlur(blurredTabId) {
        const timeSinceLastFocus = Date.now() - lastFocusEventTime
        const timeSinceMouseActivity = Date.now() - lastMouseActivityTime
        // console.log('####### 📍 [TAB-BLUR] handleFrameBlur called | blurredTabId:', blurredTabId, '| activeTabId:', data.spaceMeta?.activeTabId, '| timeSinceLastFocus:', timeSinceLastFocus, 'ms | timeSinceMouseActivity:', timeSinceMouseActivity, 'ms')
        
        // Skip blur if a focus event was fired in the last 100ms to prevent race conditions
        if (timeSinceLastFocus < 100) {
            // console.log('####### 📍 [TAB-BLUR] Skipped due to recent focus event')
            return
        }
        
        // Only process blur from the currently active tab
        // Ignore blur events from non-active tabs (e.g., when switching between tabs)
        if (blurredTabId && blurredTabId !== data.spaceMeta?.activeTabId) {
            // console.log('####### 📍 [TAB-BLUR] Skipped - blur from non-active tab')
            return
        }
        
        // Debounce blur: wait a short time to see if focus comes back
        // This handles internal iframe focus changes (sub-iframes, element focus, etc.)
        if (pendingBlurTimeout) {
            clearTimeout(pendingBlurTimeout)
        }
        
        // console.log('####### 📍 [TAB-BLUR] Scheduling blur with 150ms debounce')
        pendingBlurTimeout = setTimeout(() => {
            // Double-check mouse activity hasn't happened during the debounce
            const currentTimeSinceMouseActivity = Date.now() - lastMouseActivityTime
            if (currentTimeSinceMouseActivity < 600) {
                // console.log('####### 📍 [TAB-BLUR] Cancelled - mouse activity during debounce')
                pendingBlurTimeout = null
                return
            }
            
            // console.log('####### 📍 [TAB-BLUR] Executing debounced blur')
            pendingBlurTimeout = null
            controlledFrameHasFocus = false
            updateWindowFocusState()
        }, 150)
    }

    function selectPartition(partition, tab) {
        // Update tab partition logic would go here
        console.log('Selected partition:', partition, 'for tab:', tab.id)
        tab.partition = partition
        hideContextMenu()
    }

    async function copyTabUrl(tab) {
        try {
            await navigator.clipboard.writeText(tab.url)
            console.log('URL copied to clipboard:', tab.url)
        } catch (error) {
            console.error('Failed to copy URL:', error)
            // Fallback for browsers that don't support clipboard API
            const textArea = document.createElement('textarea')
            textArea.value = tab.url
            document.body.appendChild(textArea)
            textArea.select()
            document.execCommand('copy')
            document.body.removeChild(textArea)
        }
        hideContextMenu()
    }



    function switchToSidebar(targetSidebar, sourceSidebar = mainSidebar) {
        if (targetSidebar !== sourceSidebar) {
            if (sourceSidebar === 'resources' && !openSidebars.has(targetSidebar)) {
                void data.clearUnseenResourceFlags()
            }
            if (openSidebars.size > 0) {
                isSwitchingSidebars = true
            }
            openSidebars = new Set(openSidebars.size === 0 ? [targetSidebar] :
                [...openSidebars].map(sidebar => sidebar === sourceSidebar ? targetSidebar :
                    sidebar === targetSidebar ? sourceSidebar : sidebar))
            persistOpenSidebars()
            updateSidebarState()
            
        }
    }

    // Convenience functions for backward compatibility
    const switchToResources = () => switchToSidebar('resources')
    const switchToSettings = () => switchToSidebar('settings')
    const switchToUserMods = () => switchToSidebar('userMods')
    const switchToActivity = () => switchToSidebar('activity')
    const switchToAIAgent = () => switchToSidebar('aiAgent')
    const switchToDevTools = () => switchToSidebar('devTools')

    function activateVoiceAgent() {
        agentEnabled = !agentEnabled
    }

    function updateSidebarState() {
        // Clear any pending state update
        if (sidebarStateUpdateTimer) {
            clearTimeout(sidebarStateUpdateTimer)
        }
        
        // Schedule state update with debouncing
        sidebarStateUpdateTimer = setTimeout(() => {
            if (!isWindowResizing) {
                prevOpenSidebars = new Set(openSidebars)
                isSwitchingSidebars = false
            }
            sidebarStateUpdateTimer = null
        }, 50)
    }

    function toggleSidebar(sidebarName) {
        if (mainSidebar === sidebarName) {
            closeSidebar(sidebarName)
        } else {
            switchToSidebar(sidebarName)
        }
    }

    function openAdditionalSidebar(sidebarName) {
        openSidebars = new Set([...openSidebars, sidebarName])
        persistOpenSidebars()
        updateSidebarState()
    }

    function closeSidebar(sidebarName) {
        if (sidebarName === 'resources') {
            void data.clearUnseenResourceFlags()
        }
        isSwitchingSidebars = true
        setTimeout(() => { isSwitchingSidebars = false }, 350)
        
        console.log(openSidebars)

        openSidebars.delete(sidebarName)
        openSidebars = new Set(openSidebars)
        persistOpenSidebars()
        updateSidebarState()
        
    }
    
    function togglePinnedFrames(tabId) {
        isTogglingPins = true
        togglePinHidden(tabId)
        
        setTimeout(() => {
            isTogglingPins = false
        }, 350)
    }
    
    function findCurrentlyVisibleFrame() {
        if (!scrollContainer) return null
        
        const containerRect = scrollContainer.getBoundingClientRect()
        const containerCenterX = containerRect.left + containerRect.width / 2
        
        // Find the frame that's currently visible in the center
        for (const tab of unpinnedTabs) {
            const frameWrapper = centerFrameWrappers[tab.id]
            if (frameWrapper) {
                const frameRect = frameWrapper.getBoundingClientRect()
                if (frameRect.left <= containerCenterX && frameRect.right >= containerCenterX) {
                    return tab.id
                }
            }
        }
        
        return null
    }
    
    function scrollVisibleFrameIntoView() {
        if (!visibleFrameDuringResize || !scrollContainer) return
        
        const frameWrapper = centerFrameWrappers[visibleFrameDuringResize]
        if (frameWrapper) {
            // Use a small timeout to ensure the layout has updated
            setTimeout(() => {
                frameWrapper.scrollIntoView({ 
                    behavior: 'auto', // Use auto during resize for immediate response
                    block: 'nearest',
                    inline: 'center'
                })
            }, 0)
        }
    }
    


    $inspect(invisiblePins)
    
    function startResizeLeft(event) {
        event.preventDefault()
        isResizingLeft = true
        resizeStartX = event.clientX
        resizeStartWidth = leftPinnedWidth
        visibleFrameDuringResize = findCurrentlyVisibleFrame()
        document.addEventListener('mousemove', handleResizeLeft)
        document.addEventListener('mouseup', stopResizeLeft)
    }
    
    function handleResizeLeft(event) {
        if (!isResizingLeft) return
        
        // Cancel any pending animation frame
        if (resizeAnimationFrame) {
            cancelAnimationFrame(resizeAnimationFrame)
        }
        
        // Use requestAnimationFrame for smooth updates
        resizeAnimationFrame = requestAnimationFrame(() => {
            const deltaX = event.clientX - resizeStartX
            const newWidth = Math.max(25, Math.min(window.innerWidth - 25, resizeStartWidth + deltaX))
            customLeftPinnedWidth = newWidth
            
            // Keep the visible frame in view
            scrollVisibleFrameIntoView()
        })
    }
    
    function stopResizeLeft() {
        isResizingLeft = false
        document.removeEventListener('mousemove', handleResizeLeft)
        document.removeEventListener('mouseup', stopResizeLeft)
        
        // Cancel any pending animation frame
        if (resizeAnimationFrame) {
            cancelAnimationFrame(resizeAnimationFrame)
            resizeAnimationFrame = null
        }
        
        if (customLeftPinnedWidth !== null && customLeftPinnedWidth !== resizeStartWidth) {
            persistSidebarPreference('customLeftPinnedWidth', customLeftPinnedWidth.toString())
        }
        
        // Clear the visible frame tracking
        visibleFrameDuringResize = null
    }
    
    function startResizeRight(event) {
        event.preventDefault()
        isResizingRight = true
        resizeStartX = event.clientX
        resizeStartWidth = rightPinnedWidth
        visibleFrameDuringResize = findCurrentlyVisibleFrame()
        document.addEventListener('mousemove', handleResizeRight)
        document.addEventListener('mouseup', stopResizeRight)
    }
    
    function handleResizeRight(event) {
        if (!isResizingRight) return
        
        // Cancel any pending animation frame
        if (resizeAnimationFrame) {
            cancelAnimationFrame(resizeAnimationFrame)
        }
        
        // Use requestAnimationFrame for smooth updates
        resizeAnimationFrame = requestAnimationFrame(() => {
            const deltaX = resizeStartX - event.clientX // Inverted for right side
            const newWidth = Math.max(25, Math.min(window.innerWidth - 25, resizeStartWidth + deltaX))
            customRightPinnedWidth = newWidth
            
            // Keep the visible frame in view
            scrollVisibleFrameIntoView()
        })
    }
    
    function stopResizeRight() {
        isResizingRight = false
        document.removeEventListener('mousemove', handleResizeRight)
        document.removeEventListener('mouseup', stopResizeRight)
        
        // Cancel any pending animation frame
        if (resizeAnimationFrame) {
            cancelAnimationFrame(resizeAnimationFrame)
            resizeAnimationFrame = null
        }
        
        if (customRightPinnedWidth !== null && customRightPinnedWidth !== resizeStartWidth) {
            persistSidebarPreference('customRightPinnedWidth', customRightPinnedWidth.toString())
        }
        
        // Clear the visible frame tracking
        visibleFrameDuringResize = null
    }
    
    function startResizeSidebar(event) {
        event.preventDefault()
        isResizingSidebar = true
        resizeStartX = event.clientX
        resizeStartWidth = customRightSidebarWidth || data.spaceMeta.config.rightSidebarWidth
        visibleFrameDuringResize = findCurrentlyVisibleFrame()
        document.addEventListener('mousemove', handleResizeSidebar)
        document.addEventListener('mouseup', stopResizeSidebar)
    }
    
    function handleResizeSidebar(event) {
        if (!isResizingSidebar) return
        
        // Cancel any pending animation frame
        if (resizeAnimationFrame) {
            cancelAnimationFrame(resizeAnimationFrame)
        }
        
        // Use requestAnimationFrame for smooth updates
        resizeAnimationFrame = requestAnimationFrame(() => {
            const deltaX = resizeStartX - event.clientX // Inverted for right side
            const newWidth = Math.max(345, Math.min(window.innerWidth * 0.5, resizeStartWidth + deltaX)) // Min 345px, max 50% viewport
            customRightSidebarWidth = newWidth
            
            // Keep the visible frame in view
            scrollVisibleFrameIntoView()
        })
    }
    
    function stopResizeSidebar() {
        isResizingSidebar = false
        document.removeEventListener('mousemove', handleResizeSidebar)
        document.removeEventListener('mouseup', stopResizeSidebar)
        
        // Cancel any pending animation frame
        if (resizeAnimationFrame) {
            cancelAnimationFrame(resizeAnimationFrame)
            resizeAnimationFrame = null
        }
        
        if (customRightSidebarWidth !== null && customRightSidebarWidth !== resizeStartWidth) {
            persistSidebarPreference('customRightSidebarWidth', customRightSidebarWidth.toString())
        }
        
        // Clear the visible frame tracking
        visibleFrameDuringResize = null
    }
    
    let tabSidebarResizeStartTime = 0
    let tabSidebarHasDragged = false
    
    function startResizeTabSidebar(event) {
        event.preventDefault()
        tabSidebarResizeStartTime = Date.now()
        tabSidebarHasDragged = false
        isResizingTabSidebar = true
        resizeStartX = event.clientX
        resizeStartWidth = customTabSidebarWidth || 263
        document.addEventListener('mousemove', handleResizeTabSidebar)
        document.addEventListener('mouseup', stopResizeTabSidebar)
    }
    
    function handleResizeTabSidebar(event) {
        if (!isResizingTabSidebar) return
        
        // Mark that we've dragged (for distinguishing click vs drag)
        const deltaX = Math.abs(event.clientX - resizeStartX)
        if (deltaX > 3) {
            tabSidebarHasDragged = true
        }
        
        if (!tabSidebarHasDragged) return

        // Cancel any pending animation frame
        if (resizeAnimationFrame) {
            cancelAnimationFrame(resizeAnimationFrame)
        }
        
        // Use requestAnimationFrame for smooth updates
        resizeAnimationFrame = requestAnimationFrame(() => {
            const deltaX = event.clientX - resizeStartX
            const newWidth = Math.max(200, Math.min(Math.min(600, window.innerWidth * 0.5), resizeStartWidth + deltaX)) // Min 200px, max min(600px, 50vw)
            customTabSidebarWidth = newWidth
        })
    }
    
    function stopResizeTabSidebar() {
        const wasClick = !tabSidebarHasDragged && (Date.now() - tabSidebarResizeStartTime) < 200
        
        isResizingTabSidebar = false
        document.removeEventListener('mousemove', handleResizeTabSidebar)
        document.removeEventListener('mouseup', stopResizeTabSidebar)
        
        // Cancel any pending animation frame
        if (resizeAnimationFrame) {
            cancelAnimationFrame(resizeAnimationFrame)
            resizeAnimationFrame = null
        }
        
        // If it was a click (not drag), toggle sidebar visibility
        if (wasClick) {
            toggleTabSidebar()
        }
        
        if (tabSidebarHasDragged && customTabSidebarWidth !== null && customTabSidebarWidth !== resizeStartWidth) {
            persistSidebarPreference('customTabSidebarWidth', customTabSidebarWidth.toString())
        }
    }

    let appsOverlayZenModeWasActive = false

    function openAppsOverlay() {
        dismissViewOverlays()
        appsOverlayZenModeWasActive = focusModeEnabled
        appsOverlayHasOpened = true
        showAppsOverlay = true
        appsView?.refresh()
        appsView?.checkForUpdates()
        if (!focusModeEnabled) {
            toggleFocusMode()
        }
    }

    function closeAppsOverlay() {
        dismissViewOverlays()
        showAppsOverlay = false
        appsView?.close()
        if (!appsOverlayZenModeWasActive && focusModeEnabled) {
            toggleFocusMode()
        }
    }

    function toggleAppsOverlay() {
        if (showAppsOverlay) {
            closeAppsOverlay()
        } else {
            openAppsOverlay()
        }
    }

    function toggleFocusMode() {
        dismissViewOverlays()
        focusModeEnabled = !focusModeEnabled
        if (focusModeEnabled) {
            focusModeHovered = false
            contentAreaScrimActive = false
            hasLeftToggle = false
            // Enable hover reveal after a short delay to allow user to move mouse away
            setTimeout(() => {
                if (focusModeEnabled) hasLeftToggle = true
            }, 300)
        } else {
            focusModeHovered = false
            contentAreaScrimActive = false
            hasLeftToggle = false
        }
    }
    
    function hideContentAreaScrim() {
        focusModeHovered = false
        contentAreaScrimActive = false
        // Don't reset hasLeftToggle - keep it true so hover reveal can work again
    }
    
    function scheduleHideContentAreaScrim() {
        cancelFocusModeHide()
        focusModeHideTimeout = setTimeout(() => {
            hideContentAreaScrim()
            focusModeHideTimeout = null
        }, 300)
    }
    
    function cancelFocusModeHide() {
        if (focusModeHideTimeout) {
            clearTimeout(focusModeHideTimeout)
            focusModeHideTimeout = null
        }
    }
    
    function scheduleFocusModeHide() {
        cancelFocusModeHide()
        focusModeHideTimeout = setTimeout(() => {
            if (!contentAreaScrimActive) {
                focusModeHovered = false
            }
            focusModeHideTimeout = null
        }, 300)
    }
    
    function toggleDarkMode() {
        darkMode = !darkMode
        document.documentElement.classList.toggle('dark-mode', darkMode)
        data.settings.darkMode = darkMode
    }
    
    function toggleDataSaver() {
        dataSaver = !dataSaver
        data.settings.dataSaver = dataSaver
    }
    
    function toggleBatterySaver() {
        batterySaver = !batterySaver
        data.settings.batterySaver = batterySaver
    }
    
    function toggleFullscreen() {
        if (document.fullscreenElement) {
            document.exitFullscreen()
        } else {
            document.documentElement.requestFullscreen()
        }
    }

    document.addEventListener('fullscreenchange', () => {
        isFullscreen = !!document.fullscreenElement
    })

    function toggleSecondScreen() {
        // TODO: xr detection + presentation api 
        if (secondScreenActive) {
            // Close existing second screen
            const secondScreenWindow = window.secondScreenWindow
            if (secondScreenWindow && !secondScreenWindow.closed) {
                secondScreenWindow.close()
            }
            secondScreenActive = false
        } else {
            // Open second screen
            const width = 800
            const height = 600
            const left = screen.width - width - 50
            const top = 50
            
            const secondScreenWindow = window.open(
                window.location.href + '?companion=true',
                'secondScreen',
                `width=${width},height=${height},left=${left},top=${top},scrollbars=yes,resizable=yes,status=no,toolbar=no,menubar=no,location=no`
            )
            
            if (secondScreenWindow) {
                window.secondScreenWindow = secondScreenWindow
                secondScreenActive = true
                
                // Listen for window close
                const checkClosed = setInterval(() => {
                    if (secondScreenWindow.closed) {
                        secondScreenActive = false
                        clearInterval(checkClosed)
                        delete window.secondScreenWindow
                    }
                }, 1000)
            }
        }
    }

    function toggleStatusLights() {
        statusLightsEnabled = !statusLightsEnabled
        localStorage.setItem('statusLightsEnabled', statusLightsEnabled.toString())
        data.settings.statusLightsEnabled = statusLightsEnabled
    }

    function toggleDevMode() {
        devModeEnabled = !devModeEnabled
        localStorage.setItem('devModeEnabled', devModeEnabled.toString())
        data.settings.devModeEnabled = devModeEnabled
    }

    function toggleLightboxMode() {
        lightboxModeEnabled = !lightboxModeEnabled
        localStorage.setItem('lightboxModeEnabled', lightboxModeEnabled.toString())
        data.settings.lightboxModeEnabled = lightboxModeEnabled
    }

    function toggleTabsOpenRight() {
        tabsOpenRight = !tabsOpenRight
        localStorage.setItem('tabsOpenRight', tabsOpenRight.toString())
        data.settings.tabsOpenRight = tabsOpenRight
    }

    function toggleShowNavigationToolbar() {
        showNavigationToolbar = !showNavigationToolbar
        localStorage.setItem('showNavigationToolbar', showNavigationToolbar.toString())
        data.settings.showNavigationToolbar = showNavigationToolbar
    }

    function toggleShowSidebarUrl() {
        showSidebarUrl = !showSidebarUrl
        localStorage.setItem('showSidebarUrl', showSidebarUrl.toString())
        data.settings.showSidebarUrl = showSidebarUrl
    }

    function openAppearanceMenu(event, area) {
        event.preventDefault()
        event.stopPropagation()
        hideContextMenu()
        window.dispatchEvent(new CustomEvent('darc-dismiss-hovercards'))
        appearanceMenu = { x: event.clientX, y: event.clientY, area, target: event.currentTarget }
    }

    function handleSidebarMenuKey(event) {
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
            openSidebarMenu(event, event.currentTarget.dataset.sidebar)
        }
    }

    function openSidebarMenu(event, sidebarName) {
        if (event.type === 'mousedown' && event.button !== 2) {
            return
        }
        event.preventDefault()
        event.stopPropagation()
        if (event.type === 'contextmenu') {
            if (event.button === 2) {
                return
            }
        }
        hideContextMenu()
        window.dispatchEvent(new CustomEvent('darc-dismiss-hovercards'))
        const target = event.currentTarget
        const rect = target.getBoundingClientRect()
        appearanceMenu = {
            x: rect.left, y: rect.bottom + 4, area: 'right-toolbar', target, sidebarName,
            gesture: event.type === 'mousedown' ? { startedAt: performance.now(), x: event.clientX, y: event.clientY } : null
        }
    }

    function toggleGlobalTabComplete() {
        globalTabComplete = !globalTabComplete
        localStorage.setItem('globalTabComplete', globalTabComplete.toString())
        data.settings.globalTabComplete = globalTabComplete
    }

    async function openTestSuite() {
        try {
            console.log('🧪 Opening test suite...')
            const { testFramework } = await import('../tests/main.js')
            await testFramework.setupTestPanel()
            testFramework.showTestPanel()
            console.log('✅ Test suite panel opened')
        } catch (error) {
            console.error('❌ Error opening test suite:', error)
        }
    }

    async function openComposeUI() {
        closeMenuImmediately()
        const url = new URL('https://compose-ui.localhost/')
        try {
            const { https } = await getComposeAppPorts({ signal: AbortSignal.timeout(5000) })
            url.port = String(https)
        } catch (error) {
            console.warn('Could not discover the Compose UI port:', error)
        }
        await data.newTab(data.spaceMeta.activeSpace, { url: url.href, shouldFocus: true })
    }

    function openVSCodeWorkspace() {
        const url = 'http://localhost:8086/?workspace=/workspace/.vscode/orchestrator.code-workspace'
        data.newTab(data.spaceMeta.activeSpace, { url, shouldFocus: true, shouldFocus: true })
    }

    // Check for encrypted sync token on app startup
    async function checkSyncTokenAuth() {
        const encryptedTokenData = localStorage.getItem('darc-encrypted-token')
        const storedCredentialId = localStorage.getItem('darc-credential-id')
        
        if (encryptedTokenData && storedCredentialId) {
            // Show biometric prompt for sync authentication
            try {
                console.log('🔐 Encrypted sync token found - requesting biometric authentication...')
                
                // Check WebAuthn support
                if (!('credentials' in navigator && 'get' in navigator.credentials)) {
                    console.warn('WebAuthn not supported - cannot decrypt sync token')
                    return
                }

                const credentialId = new Uint8Array(JSON.parse(storedCredentialId))
                
                // Generate random challenge
                const challenge = new Uint8Array(32)
                window.crypto.getRandomValues(challenge)

                const credential = await navigator.credentials.get({
                    publicKey: {
                        challenge: challenge,
                        allowCredentials: [{
                            type: "public-key",
                            id: credentialId
                        }],
                        userVerification: "required",
                        timeout: 60000
                    }
                })

                if (credential) {
                    console.log('✅ Biometric authentication successful - sync token available')
                    // Token is now available for sync operations
                } else {
                    console.log('❌ Biometric authentication failed')
                }
            } catch (error) {
                console.log('🔐 Biometric authentication cancelled or failed:', error.message)
                // Don't show error to user - they can authenticate later in settings
            }
        }
    }

    // Load settings when component mounts
    $effect(() => {
        loadPreferences().catch(error => {
            console.error('Failed to load user mods:', error)
        })
        
        // Setup fallback color for non-ControlledFrame environments
        setupFallbackColor()
        
        // Check for encrypted sync token authentication
        setTimeout(() => {
            checkSyncTokenAuth().catch(error => {
                console.error('Failed to check sync token auth:', error)
            })
        }, 1000) // Delay to allow app to fully load
    })

    // LED indicator effects - handle show/hide logic based on timestamps
    $effect(() => {
        const now = Date.now()
        networkAccessActive = data.ledIndicators.networkAccess > 0 && (now - data.ledIndicators.networkAccess) < 400
    })

    $effect(() => {
        const now = Date.now()
        blockedRequestActive = data.ledIndicators.blockedRequest > 0 && (now - data.ledIndicators.blockedRequest) < 400
    })

    $effect(() => {
        mockedActivationActive = data.ledIndicators.mockedActivation > 0
    })

    $effect(() => {
        permissionRequestActive = data.ledIndicators.permissionRequest > 0
    })

    let oldViewMode = null
    // Control zoom state for all frames based on viewMode
    $effect(() => {
        
        if (data.ui.viewMode === 'tile') {
            console.log('viewMode changed to:', { mode : data.ui.viewMode })
            oldViewMode = data.ui.viewMode
            data.disableZoomForAllFrames()
        } else if (oldViewMode === 'tile') {
            oldViewMode = null
            data.enableZoomForAllFrames()
        }
    })

    // Auto-fade network and blocked request indicators after their duration
    $effect(() => {
        if (data.ledIndicators.networkAccess > 0) {
            const timeout = setTimeout(() => {
                // This will trigger the reactive effect above to set networkAccessActive to false
                if (Date.now() - data.ledIndicators.networkAccess >= 400) {
                    networkAccessActive = false
                }
            }, 400)
            return () => clearTimeout(timeout)
        }
    })

    $effect(() => {
        if (data.ledIndicators.blockedRequest > 0) {
            const timeout = setTimeout(() => {
                // This will trigger the reactive effect above to set blockedRequestActive to false
                if (Date.now() - data.ledIndicators.blockedRequest >= 400) {
                    blockedRequestActive = false
                }
            }, 400)
            return () => clearTimeout(timeout)
        }
    })

    // let sidebarRightHovered = $state(false)
    // function handleSidebarRightMouseEnter() {
    //     sidebarRightHovered = true
    // }
    // function handleSidebarRightMouseLeave() {
    //     sidebarRightHovered = false
    // }



    // Global drag and drop event listeners for debugging and logging
    function setupGlobalDragDropListeners() {
        // Log detailed information about drag and drop events
        function logDragDropEvent(eventType, event) {
            const eventData = {
                type: eventType,
                timestamp: new Date().toISOString(),
                target: {
                    tagName: event.target?.tagName,
                    id: event.target?.id,
                    className: event.target?.className,
                    textContent: event.target?.textContent?.slice(0, 50),
                },
                relatedTarget: {
                    tagName: event.relatedTarget?.tagName,
                    id: event.relatedTarget?.id,
                    className: event.relatedTarget?.className,
                },
                coordinates: {
                    clientX: event.clientX,
                    clientY: event.clientY,
                    screenX: event.screenX,
                    screenY: event.screenY,
                },
                dataTransfer: {
                    dropEffect: event.dataTransfer?.dropEffect,
                    effectAllowed: event.dataTransfer?.effectAllowed,
                    types: event.dataTransfer?.types ? Array.from(event.dataTransfer.types) : [],
                    files: event.dataTransfer?.files ? Array.from(event.dataTransfer.files).map(f => ({
                        name: f.name,
                        size: f.size,
                        type: f.type,
                        lastModified: f.lastModified
                    })) : [],
                },
                modifierKeys: {
                    altKey: event.altKey,
                    ctrlKey: event.ctrlKey,
                    metaKey: event.metaKey,
                    shiftKey: event.shiftKey,
                },
                bubbles: event.bubbles,
                cancelable: event.cancelable,
                defaultPrevented: event.defaultPrevented,
            }

            // Try to get additional data from dataTransfer
            if (event.dataTransfer) {
                eventData.dataTransfer.items = []
                try {
                    for (let i = 0; i < event.dataTransfer.items.length; i++) {
                        const item = event.dataTransfer.items[i]
                        eventData.dataTransfer.items.push({
                            kind: item.kind,
                            type: item.type,
                        })
                        
                        // Try to get string data for text items
                        if (item.kind === 'string' && eventType === 'drop') {
                            item.getAsString((data) => {
                                console.log(`📋 [${eventType}] String data for type "${item.type}":`, data.slice(0, 100))
                            })
                        }
                    }
                } catch (error) {
                    console.warn(`⚠️ [${eventType}] Error reading dataTransfer items:`, error)
                }
            }

            console.group(`🎯 [DRAG&DROP] ${eventType.toUpperCase()}`)
            console.log('📍 Event Details:', eventData)
            console.log('🎯 Target Element:', event.target)
            if (event.relatedTarget) {
                console.log('🔗 Related Target:', event.relatedTarget)
            }
            console.groupEnd()
        }

        // Dragenter - when dragged item enters a valid drop target
        window.addEventListener('dragenter', (event) => {
            logDragDropEvent('dragenter', event)
        }, { capture: true })

        // Dragover - when dragged item is over a valid drop target (fires repeatedly)
        window.addEventListener('dragover', (event) => {
            logDragDropEvent('dragover', event)
            
            // Prevent default to allow dropping on the app shell
            // Check if we're over the app shell (not inside a controlled frame)
            const isOverControlledFrame = event.target.closest('controlledframe, iframe')
            const isOverAppShell = !isOverControlledFrame
            
            if (isOverAppShell) {
                event.preventDefault() // This allows dropping
                event.dataTransfer.dropEffect = 'copy' // Show copy cursor
                console.log('🎯 [DRAGOVER] Prevented default for app shell - drop allowed')
            }
        }, { capture: true })

        // Dragleave - when dragged item leaves a valid drop target
        window.addEventListener('dragleave', (event) => {
            logDragDropEvent('dragleave', event)
        }, { capture: true })

        // Drop - when dragged item is dropped on a valid drop target
        window.addEventListener('drop', (event) => {
            logDragDropEvent('drop', event)
            
            // Handle drops on the app shell
            const isOverControlledFrame = event.target.closest('controlledframe, iframe')
            const isOverAppShell = !isOverControlledFrame
            
            if (isOverAppShell) {
                event.preventDefault() // Prevent browser default handling
                console.log('🎯 [DROP] Handling drop on app shell')
                
                // Process dropped files or content
                if (event.dataTransfer.files.length > 0) {
                    console.log('📁 [DROP] Files dropped on app shell:', Array.from(event.dataTransfer.files))
                    // Here you could handle file drops (e.g., open URLs, create new tabs, etc.)
                }
                
                // Process dropped text/URLs
                const text = event.dataTransfer.getData('text/plain')
                const url = event.dataTransfer.getData('text/uri-list')
                if (text || url) {
                    console.log('📝 [DROP] Text/URL dropped on app shell:', { text, url })
                    // Here you could handle text/URL drops (e.g., create new tab with URL)
                }
            }
        }, { capture: true })

        // Dragstart - when user starts dragging an element
        window.addEventListener('dragstart', (event) => {
            logDragDropEvent('dragstart', event)
        }, { capture: true })

        // Drag - during the drag operation (fires repeatedly)
        window.addEventListener('drag', (event) => {
            // Only log every 10th drag event to avoid spam
            if (!window.dragEventCounter) window.dragEventCounter = 0
            window.dragEventCounter++
            if (window.dragEventCounter % 10 === 0) {
                logDragDropEvent('drag', event)
            }
        }, { capture: true })

        // Dragend - when drag operation ends
        window.addEventListener('dragend', (event) => {
            logDragDropEvent('dragend', event)
            window.dragEventCounter = 0 // Reset counter
        }, { capture: true })
    }

    // Initialize drag and drop listeners
    setupGlobalDragDropListeners()


    let block = true
    function handleShellNavigation (event) {
        if (block) {
            block = false
            return
        }
        
        block = true
        if (event.state.direction === 1) {
            history.forward()
            // Holding a mouse button while using browser history switches spaces.
            if (isMouseDown === 0 || isMouseDown === 1) data.previousSpace()
            else goBack()
        } else if (event.state.direction === 3) {
            history.back()
            if (isMouseDown === 0 || isMouseDown === 1) data.nextSpace()
            else goForward()
        } 
    }

    onMount(() => {
        // console.log('setting up app shell navigation')
        history.replaceState({ direction: 1 }, 'a', "#1")
        history.pushState({ direction: 2 }, 'b', "#2" )
        history.pushState({ direction: 3 }, 'c', "#3" )
        history.back()

        window.onpopstate = handleShellNavigation    
    })

    function toggleCertificateMonitor(tab) {
        if (!certificateMonitorForTab) {
            certificateMonitorForTab = tab
        } else {
            certificateMonitorForTab = null
        }
        hideContextMenu()
    }

    function getDisplayUrl(url) {
        if (!url) {
            return 'unknown'
        }
        if (url === 'about:blank#blocked') {
            return 'about:newtab'
        }
        return url
    }

    // URL editing functions
    // function startEditingUrl() {
    //     if (!data.spaceMeta.activeTabId) return
    //     isEditingUrl = true
    //     const activeTab = data.docs[data.spaceMeta.activeTabId]
    //     editingUrlValue = activeTab.url || ''
    //     // Focus the input after it's rendered
    //     setTimeout(() => {
    //         if (urlInput) {
    //             urlInput.focus()
    //             urlInput.select()
    //         }
    //     }, 10)
    // }

    // function stopEditingUrl() {
    //     isEditingUrl = false
    //     editingUrlValue = ''
    // }

    // function handleUrlSubmit(event) {
    //     event.preventDefault()
    //     if (!editingUrlValue.trim() || !data.spaceMeta.activeTabId) {
    //         stopEditingUrl()
    //         return
    //     }
        
    //     try {
    //         let url = new URL(editingUrlValue)
    //         data.navigate(data.spaceMeta.activeTabId, url.href)
    //     } catch {
    //         // Not a valid URL, treat as search
    //         const defaultSearchEngine = localStorage.getItem('defaultSearchEngine') || 'google'
    //         let searchUrl
            
    //         switch (defaultSearchEngine) {
    //             case 'kagi':
    //                 searchUrl = new URL('https://kagi.com/search')
    //                 break
    //             case 'custom':
    //                 const customUrl = localStorage.getItem('customSearchUrl')
    //                 if (customUrl) {
    //                     try {
    //                         searchUrl = new URL(customUrl + encodeURIComponent(editingUrlValue))
    //                         data.navigate(data.spaceMeta.activeTabId, searchUrl.href)
    //                         stopEditingUrl()
    //                         return
    //                     } catch {
    //                         // Fallback to Google if custom URL is invalid
    //                         searchUrl = new URL('https://www.google.com/search')
    //                     }
    //                 } else {
    //                     searchUrl = new URL('https://www.google.com/search')
    //                 }
    //                 break
    //             default: // google
    //                 searchUrl = new URL('https://www.google.com/search')
    //                 break
    //         }
            
    //         searchUrl.searchParams.set('q', editingUrlValue)
    //         data.navigate(data.spaceMeta.activeTabId, searchUrl.href)
    //     }
        
    //     stopEditingUrl()
    // }

    // function handleUrlKeydown(event) {
    //     if (event.key === 'Escape') {
    //         stopEditingUrl()
    //     }
    // }

    function setupFallbackColor() {
        if (!controlledFrameSupported) {
            const storedColorData = localStorage.getItem('darc-dev-color')
            if (storedColorData) {
                try {
                    const colorData = JSON.parse(storedColorData)
                    fallbackColor = colorData.color
                    fallbackColorName = colorData.name
                } catch (error) {
                    // Handle old format or corrupted data
                    const randomIndex = Math.floor(Math.random() * colors.length)
                    const selectedColorData = colors[randomIndex]
                    fallbackColor = selectedColorData.color
                    fallbackColorName = selectedColorData.name
                    localStorage.setItem('darc-dev-color', JSON.stringify(selectedColorData))
                }
            } else {
                // Pick a random color from the colors array
                const randomIndex = Math.floor(Math.random() * colors.length)
                const selectedColorData = colors[randomIndex]
                fallbackColor = selectedColorData.color
                fallbackColorName = selectedColorData.name
                localStorage.setItem('darc-dev-color', JSON.stringify(selectedColorData))
            }
        }
    }

    // reserved for possibly handling only closed tabs from current tab group in future do not remove or switch to data.closedTabs
    const closedTabs = []

    let currentGroupTabId = $derived(data.getCurrentGroupTabId())
    let currentTabGroup = $derived(data.getTabGroup(currentGroupTabId))
    let unpinnedTabs = $derived((currentTabGroup?.tabs || []).filter(tab => (!tab.pinned || tab.pinned === 'normal') && !closed[tab._rev]))
    let unpinnedTabCount = $derived(unpinnedTabs.filter(tab => tab.type === 'tab').length)
    let spaceSidepins = $derived([...tabs.filter(tab => tab.type === 'tab' && (tab.pinned === true || tab.pinned === 'left' || tab.pinned === 'right') && data.getPinScope(tab) !== 'global' && !tab.archive && !tab.preview && !tab.lightbox), ...data.spaceMeta.globalPins.filter(tab => tab.pinned === true || tab.pinned === 'left' || tab.pinned === 'right')])
    let scopedPins = $derived(data.getSidepins().filter(tab => !closed[tab._rev]))
    let leftPinnedTabs = $derived(scopedPins.filter(tab => tab.pinned === true || tab.pinned === 'left'))
    let rightPinnedTabs = $derived(scopedPins.filter(tab => tab.pinned === 'right'))
    let pinVisibility = $derived(resolveSidepinVisibility(spaceSidepins, invisiblePins))
    let visibleLeftPinnedTabs = $derived(leftPinnedTabs.filter(t => !pinVisibility[t.id]))
    let visibleRightPinnedTabs = $derived(rightPinnedTabs.filter(t => !pinVisibility[t.id]))
    
    const isPinHidden = (tabId) => !!pinVisibility[tabId]
    
    function togglePinHidden(tabId) {
        invisiblePins = isPinHidden(tabId)
            ? resolveSidepinVisibility(spaceSidepins, pinVisibility, tabId)
            : { ...pinVisibility, [tabId]: true }
    }

    $effect(() => {
        if (!sidebarStateLoaded) return
        // Normalize restored pins and changes to their side, scope, or group membership.
        if (invisiblePins !== pinVisibility) invisiblePins = pinVisibility
        try {
            persistSidebarPreference('invisiblePins', JSON.stringify(invisiblePins))
        } catch (error) {
            console.warn('Failed to save invisible pins state:', error)
        }
    })
    
    // Calculate space taken by different UI elements
    let leftPinnedWidth = $derived.by(() => {
        if (customLeftPinnedWidth !== null) {
            return visibleLeftPinnedTabs.length > 0 ? customLeftPinnedWidth : 0
        }
        return visibleLeftPinnedTabs.length * data.spaceMeta.config.leftPinnedTabWidth
    })
    
    let rightPinnedWidth = $derived.by(() => {
        if (customRightPinnedWidth !== null) {
            return visibleRightPinnedTabs.length > 0 ? customRightPinnedWidth : 0
        }
        return visibleRightPinnedTabs.length * data.spaceMeta.config.rightPinnedTabWidth
    })
    
    let rightSidebarWidth = $derived.by(() => {
        if (customRightSidebarWidth !== null) {
            return openSidebars.size * customRightSidebarWidth
        }
        return openSidebars.size * data.spaceMeta.config.rightSidebarWidth
    })
    
    // Reserve the rendered pin strip, including its gaps, plus separation from normal tabs.
    let leftPinnedTabsContentWidth = $state(0)
    let leftPinnedTabsWidth = $derived(leftPinnedTabs.length > 0 ? leftPinnedTabsContentWidth + 8 : 0)
    
    // Width of right pinned tabs section in header (30px per tab + 4px gap)
    let rightPinnedTabsWidth = $derived.by(() => {
        const count = rightPinnedTabs.length
        if (count === 0) return 0
        return count * 30 + 8 // 26px button + 4px gap per tab, plus padding
    })
    
    // Total space taken by all UI elements (affects available width)
    let spaceTaken = $derived.by(() => {
        if (!sidebarStateLoaded) return 0
        const visibleTabSidebarWidth = tabSidebarVisible ? (customTabSidebarWidth || 263) : 0
        const baseSpace = leftPinnedWidth + rightPinnedWidth + rightSidebarWidth + visibleTabSidebarWidth
        
        // Reduce space taken to allow content to scroll behind pinned tabs
        let reduction = 0
        if (visibleLeftPinnedTabs.length > 0) reduction += 9
        if (visibleRightPinnedTabs.length > 0) reduction += 9
        
        return baseSpace - reduction
    })
</script>

<svelte:head>
    <title>{(data.spaces[data.spaceMeta.activeSpace]?.name || 'Xe Computer') + (import.meta.env.DEV ? ' (dev)' : '')}</title>
</svelte:head>

<!-- {#snippet trashIcon()}
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" class="w-4 h-4">
        <path stroke-linecap="round" stroke-linejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
    </svg>
{/snippet} -->

{#snippet hideSidepinButton(tab)}
    <button
        type="button"
        class="sidepin-hide-button"
        title="Hide"
        aria-label="Hide sidepin"
        onmousedown={(event) => { if (event.button === 0) togglePinHidden(tab.id) }}
        onclick={(event) => { if (event.detail === 0) togglePinHidden(tab.id) }}>
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M3 8L8 8L13 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
    </button>
{/snippet}

{#snippet rightPinnedTabItem(rightPinned, i)}
    {@const tab = data.docs[rightPinned.id]}
    {@const displayed = data.getDisplayedTab(tab.id) || tab}
    {@const label = getTabDisplayLabel(tab, displayed)}
    {#if tab.type !== 'divider'}
        <li 
            bind:this={tabButtons[tab.id]}
            class="tab-container pinned-tab-container" 
            class:pin-scope-start={i > 0 && data.getPinScope(rightPinned) !== data.getPinScope(rightPinnedTabs[i - 1])}
            data-tab-id={tab.id}
            class:active={tab.id === data.spaceMeta.activeTabId} 
            class:hibernated={data.isTabHibernated(tab.id)}
            class:hovered={tab.id === hoveredTab?.id}
            class:menu-open={contextMenu.visible && contextMenu.tab?.id === tab.id}
            class:collapsed={isPinHidden(tab.id)}
            class:tab-dragging={tabDrag.active && tabDrag.dragType === 'tab' && tabDrag.tabId === tab.id}
            role="tab"
            tabindex="0"
            title={label}
            aria-label={label}
            onmousedown={(e) => { if (e.button === 0) { startTabDrag(tab.id, e.currentTarget, 'topbar', data.spaceMeta.activeSpace, e, tab.id === data.spaceMeta.activeTabId, 'right') } }}
            onclick={(e) => { if (e.button === 0 && !didDragOccurred()) activateTab(tab, i) }}
            onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activateTab(tab, i) } }}
            oncontextmenu={(e) => handleTabContextMenu(e, tab, i)}
            onmouseenter={(e) => handleTabMouseEnter(tab, e, 'right-pin')}
            onmouseleave={handleTabMouseLeave}
            >
            <div class="tab">
                <div class="favicon-wrapper">    
                    <Favicon tab={displayed} />
                </div>
            </div>
            <button class="pinned-toggle-btn" 
                    aria-label={isPinHidden(tab.id) ? "Expand pinned tab" : "Collapse pinned tab"}
                    onclick={(e) => { if (!didDragOccurred()) { e.stopPropagation(); togglePinnedFrames(tab.id) } }} 
                    onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); togglePinnedFrames(tab.id) } }}>
                {#if isPinHidden(tab.id)}
                    <!-- Closed: point right (toward where panel would appear) -->
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor">
                        <path fill-rule="evenodd" d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z" clip-rule="evenodd" />
                    </svg>
                {:else}
                    <!-- Open: point down -->
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor">
                        <path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clip-rule="evenodd" />
                    </svg>
                {/if}
            </button>
        </li>
    {/if}
{/snippet}

<svelte:window
    onpointerdowncapture={handleHovercardPointerDown}
    onkeydowncapture={handleKeyDown}
    onkeyupcapture={handleShortcutKeyUp}
    onclick={hideContextMenu}
    oncontextmenu={handleGlobalContextMenu}
    onmousemove={handleGlobalMouseMove}
    onmousedown={handleGlobalMouseDown}
    onmouseup={handleGlobalMouseUp}
    onresize={handleResize}
    onfocus={updateWindowFocusState}
    onblur={() => { handleKeyDown.reset(); if (!document.hasFocus()) tabHistorySwitcher.finish(); updateWindowFocusState() }}
    onvisibilitychange={() => { 
        // console.log('visibilitychange', document.visibilityState) 
    }}
/>

{#if !gestureOverviewVisible && (shortcutOverlayVisible || shortcutOverviewVisible)}
    <ShortcutOverlay isMac={detectMacPlatform()} dismissible={shortcutOverviewVisible} onClose={() => { shortcutOverviewVisible = false }} />
{/if}
{#if gestureOverviewVisible}
    <GestureOverlay onClose={() => { gestureOverviewVisible = false }} />
{/if}

<header role="toolbar" tabindex="0" class:window-controls-overlay={headerPartOfMain} class:window-background={isWindowBackground} class:focus-mode={focusModeEnabled} class:has-navigation-toolbar={showNavigationToolbar} class:has-tab-sidebar={tabSidebarVisible} style="--tab-sidebar-width: {tabSidebarVisible ? (customTabSidebarWidth || 263) : 0}px;" onmouseenter={() => { if (focusModeEnabled && contentAreaScrimActive) { cancelFocusModeHide(); focusModeHovered = true } }} onmouseleave={() => { if (focusModeEnabled && !contentAreaScrimActive) scheduleFocusModeHide() }}>
    <!-- Main background drag handle -->
    <div class="header-drag-handle" class:drag-enabled={isDragEnabled} style="right: 137px;"></div>
    
    <!-- Navigation toolbar -->
    {#if showNavigationToolbar}
        <div class="navigation-toolbar" class:hidden={focusModeEnabled && !focusModeHovered}>
            <button class="nav-toolbar-btn" title="Back" aria-label="Go back" onmousedown={goBack} onmouseenter={handleNavButtonMouseEnter} onmouseleave={handleNavButtonMouseLeave}>
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
                </svg>
            </button>
            <button class="nav-toolbar-btn" title="Forward" aria-label="Go forward" onmousedown={goForward} onmouseenter={handleNavButtonMouseEnter} onmouseleave={handleNavButtonMouseLeave}>
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                    <path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
                </svg>
            </button>
            <button class="nav-toolbar-btn" 
                    title={tabSidebarVisible ? "Hide sidebar" : "Show sidebar"} 
                    aria-label={tabSidebarVisible ? "Hide sidebar" : "Show sidebar"}
                    class:active={tabSidebarVisible}
                    onmousedown={toggleTabSidebar}>
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                    <rect x="3" y="3" width="18" height="18" rx="2" stroke-linecap="round" stroke-linejoin="round" />
                    <path stroke-linecap="round" stroke-linejoin="round" d="M9 3v18" />
                    {#if tabSidebarVisible}
                        <rect x="3" y="3" width="6" height="18" rx="2" fill="currentColor" opacity="0.4" />
                    {/if}
                </svg>
            </button>
        </div>
    {/if}
    
    <!-- Left pinned tabs section (favicon only, fixed left of scrolling tabs) -->
    {#if leftPinnedTabs.length > 0}
        <div class="fixed-pinned-tabs fixed-pinned-tabs-left" 
             bind:clientWidth={leftPinnedTabsContentWidth}
             class:hidden={focusModeEnabled && !focusModeHovered}>
            {#each leftPinnedTabs as tabPinned, i (tabPinned.id)}
                {@const tab = data.docs[tabPinned.id]}
                {@const displayed = data.getDisplayedTab(tab.id) || tab}
                {@const label = getTabDisplayLabel(tab, displayed)}
                {#if tab.type !== 'divider'}
                    <li 
                        bind:this={tabButtons[tab.id]}
                        class="tab-container pinned-tab-container" 
                        class:pin-scope-start={i > 0 && data.getPinScope(tabPinned) !== data.getPinScope(leftPinnedTabs[i - 1])}
                        data-tab-id={tab.id}
                        class:active={tab.id === data.spaceMeta.activeTabId} 
                        class:hibernated={data.isTabHibernated(tab.id)}
                        class:hovered={tab.id === hoveredTab?.id}
                        class:menu-open={contextMenu.visible && contextMenu.tab?.id === tab.id}
                        class:collapsed={isPinHidden(tab.id)}
                        class:tab-dragging={tabDrag.active && tabDrag.dragType === 'tab' && tabDrag.tabId === tab.id}
                        role="tab"
                        tabindex="0"
                        title={label}
                        aria-label={label}
                        onmousedown={(e) => { if (e.button === 0) { startTabDrag(tab.id, e.currentTarget, 'topbar', data.spaceMeta.activeSpace, e, tab.id === data.spaceMeta.activeTabId, 'left') } }}
                        onclick={(e) => { if (e.button === 0 && !didDragOccurred()) activateTab(tab, i) }}
                        onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activateTab(tab, i) } }}
                        oncontextmenu={(e) => handleTabContextMenu(e, tab, i)}
                        onmouseenter={(e) => handleTabMouseEnter(tab, e, 'left-pin')}
                        onmouseleave={handleTabMouseLeave}
                        >
                        <div class="tab">
                            <div class="favicon-wrapper">    
                                <Favicon tab={displayed} />
                            </div>
                        </div>
                        <button class="pinned-toggle-btn" 
                                aria-label={isPinHidden(tab.id) ? "Expand pinned tab" : "Collapse pinned tab"}
                                onclick={(e) => { if (!didDragOccurred()) { e.stopPropagation(); togglePinnedFrames(tab.id) } }} 
                                onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); togglePinnedFrames(tab.id) } }}>
                            {#if isPinHidden(tab.id)}
                                <!-- Closed: point left (toward where panel would appear) -->
                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor">
                                    <path fill-rule="evenodd" d="M12.79 5.23a.75.75 0 01-.02 1.06L8.832 10l3.938 3.71a.75.75 0 11-1.04 1.08l-4.5-4.25a.75.75 0 010-1.08l4.5-4.25a.75.75 0 011.06.02z" clip-rule="evenodd" />
                                </svg>
                            {:else}
                                <!-- Open: point down -->
                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor">
                                    <path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clip-rule="evenodd" />
                                </svg>
                            {/if}
                        </button>
                    </li>
                {/if}
            {/each}
        </div>
    {/if}
     
        <div class="tab-wrapper" role="tablist" tabindex="0" class:overflowing-right={isTabListOverflowing && !isTabListAtEnd} class:overflowing-left={isTabListOverflowing && !isTabListAtStart} style="left: calc(var(--header-tabs-left) + {leftPinnedTabsWidth}px); width: calc(100% - var(--header-tabs-left) - {273 + leftPinnedTabsWidth + rightPinnedTabsWidth}px);" class:hidden={focusModeEnabled && !focusModeHovered} onmouseenter={handleTabBarMouseEnter} onmouseleave={handleTabBarMouseLeave}>
       <!-- transition:flip={{duration: 100}} -->
        <ul class="tab-list tabs" data-group-tab-id={currentGroupTabId} data-single-pin={data.docs[currentGroupTabId]?.pinned === 'normal'} data-space-id={data.spaceMeta.activeSpace} style="padding: 0; margin: 0;" onscroll={handleTabListScroll} >
            {#each unpinnedTabs as unpinned, i (unpinned.id)}
                {@const tab = data.docs[unpinned.id]}
                {@const displayed = data.getDisplayedTab(tab.id)}
                {#if tab.type === 'divider'}
                    <li class="tab-divider-container" data-tab-id={tab.id}>
                        <div class="tab-divider-vertical"></div>
                    </li>
                {:else}
                    <li 
                        bind:this={tabButtons[tab.id]}
                        class="tab-container" 
                        data-tab-id={tab.id}
                        class:active={tab.id === data.spaceMeta.activeTabId} 
                        class:previous-active-tab={data.docs[data.spaceMeta.activeTabId]?.pinned && tab.id === data.getLastActiveNonPinnedTabId()}
                        class:hibernated={data.isTabHibernated(tab.id)}
                        class:hovered={tab.id === hoveredTab?.id}
                        class:menu-open={contextMenu.visible && contextMenu.tab?.id === tab.id}
                        class:tab-dragging={tabDrag.active && tabDrag.dragType === 'tab' && tabDrag.tabId === tab.id}
                        role="tab"
                        tabindex="0"
                        aria-label={getTabDisplayLabel(tab, displayed)}
                        onmousedown={(e) => { if (e.button === 0) { const wasActive = tab.id === data.spaceMeta.activeTabId; startTabDrag(tab.id, e.currentTarget, 'topbar', data.spaceMeta.activeSpace, e, wasActive); if (!wasActive) { setActivateRafId(requestAnimationFrame(() => activateTab(tab, i))) } } }}
                        onclick={(e) => { if (e.button === 0 && !didDragOccurred() && tabDrag.wasAlreadyActive) activateTab(tab, i) }}
                        onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activateTab(tab, i) } }}
                        oncontextmenu={(e) => handleTabContextMenu(e, tab, i)}
                        onmouseenter={(e) => handleTabMouseEnter(tab, e)}
                        onmouseleave={handleTabMouseLeave}
                        >
                        <div class="tab">

                            <div class="favicon-wrapper">    
                                <Favicon {tab} />
                            </div>
                            {#if displayed && displayed.id !== tab.id}
                                <LightboxTabTitle parent={tab} lightbox={displayed} />
                            {:else}
                                <span class="tab-title">{getTabTitle(tab)}</span>
                            {/if}
                            <button class="close-btn" 
                                    aria-label="Close tab"
                                    onmousedown={() => closeTab(tab, event, true)} 
                                    onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); closeTab(tab, e, true) } }}
                                    use:closeButtonHistory={{ cardVisible: hoveredTab?.id === tab.id, onChange: (visible) => { closeButtonHoveredDelayed = visible } }}>
                                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor">
                                        <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z"/>
                                    </svg>
                                </button>
                        </div>
                    </li>
                {/if}
            {/each}

            <div class="inline-new-tab-button-wrapper"
                class:hidden={showFixedNewTabButton}
                onmouseenter={() => handleNewTabButtonMouseEnter(true)}
                onmouseleave={handleNewTabButtonMouseLeave}
                role="group"
                bind:this={inlineNewTabButtonElement}>
                <button class="inline-new-tab-button" 
                    onmousedown={(e) => { if (e.button === 0) openNewTab() }}
                    oncontextmenu={(e) => handleNewTabButtonContextMenu(e, true)}
                    title="New Tab (⌘T)"
                    aria-label="New Tab">
                    <svg class="new-tab-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor">
                        <path d="M10.75 4.75a.75.75 0 00-1.5 0v4.5h-4.5a.75.75 0 000 1.5h4.5v4.5a.75.75 0 001.5 0v-4.5h4.5a.75.75 0 000-1.5h-4.5v-4.5z"/>
                    </svg>
                </button>
                <div class="new-tab-header-menu menu-surface"
                     class:visible={newTabMenuVisible && newTabMenuInline}
                     style="left: {newTabMenuPosition.left}px;"
                     bind:this={inlineNewTabMenuElement}
                     onmouseenter={handleNewTabMenuMouseEnter}
                     onmouseleave={handleNewTabMenuMouseLeave}
                     role="menu"
                     tabindex="-1"
                     aria-label="New tab options">
                    <NewTabMenu active={newTabMenuVisible && newTabMenuInline} refreshCounter={newTabMenuRefreshCounter} {partitions}
                        onCreate={handleNewFromClipboard} onPartition={handleNewTabInPartition} />
                </div>
            </div>

            <!-- Right pinned tabs inline (shown next to new tab button when it's visible) -->
            {#if rightPinnedTabs.length > 0 && !showFixedNewTabButton}
                {#each rightPinnedTabs as rightPinned, i (rightPinned.id)}
                    {@render rightPinnedTabItem(rightPinned, i)}
                {/each}
            {/if}
            
            {#each Array.from({length: closedTabPlaceholderCount}, (_, i) => i) as placeholder (placeholder)}
                <li class="tab-container tab-placeholder" class:collapsing={collapsingPlaceholders}>
                    <div class="tab">
                        <!-- Completely empty for transparent placeholder -->
                    </div>
                </li>
            {/each}
            
            <div class="tab-spacer"></div>
        </ul>
        
        <!-- Right pinned tabs section (fixed position, shown when new tab button is hidden/fixed) -->
        {#if rightPinnedTabs.length > 0 && showFixedNewTabButton}
            <div class="fixed-pinned-tabs fixed-pinned-tabs-right" style="right: {-18 - (rightPinnedTabs.length * 30)}px;">
                {#each rightPinnedTabs as rightPinned, i (rightPinned.id)}
                    {@render rightPinnedTabItem(rightPinned, i)}
                {/each}
            </div>
        {/if}
    </div>

    <!-- Left drag handle -->
    <div class="header-drag-handle header-drag-handle-left" class:drag-enabled={isDragEnabled}></div>

    <!-- Right drag handle (width adjusts for right pinned tabs) -->
    <div class="header-drag-handle" class:drag-enabled={isDragEnabled} style="width: {115 - rightPinnedTabsWidth}px; left: unset; right: 158px;"></div>

    <!-- Zen mode hover trigger zone - covers area above toolbar buttons, no drag behavior -->
    {#if focusModeEnabled}
        <div class="zen-hover-trigger" 
             style="right: 0; width: 137px;"
             onmouseenter={() => { if (hasLeftToggle) { cancelFocusModeHide(); focusModeHovered = true; contentAreaScrimActive = true; } }}></div>
    {/if}

    <div class="header-icon-button view-mode-icon hover-menu-button" 
        role="button"
        tabindex="0"
        onmousedown={(e) => { toggleViewMode(); closeMenuImmediately() }}
        onmouseenter={() => menuForceClose = false}
        onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleViewMode() } }}
        class:hidden={focusModeEnabled && !focusModeHovered}>
        {@html getViewModeIcon(data.ui.viewMode)}
        <div class="view-mode-menu hover-menu menu-surface" class:menu-force-close={menuForceClose}>
            <div class="view-mode-menu-header menu-header menu-caption">View Mode</div>
            <div class="view-mode-menu-item menu-item menu-action"
                 class:active={data.ui.viewMode === 'default'}
                 role="button"
                 tabindex="0"
                 onmousedown={(e) => e.stopPropagation()} onmouseup={(e) => { e.stopPropagation(); selectViewMode('default'); closeMenuImmediately() }}
                 onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); selectViewMode('default') } }}>
                <span class="view-mode-icon-item menu-icon-item">
                    {@html getViewModeIcon('default')}
                </span>
                <span>Default</span>
                {#if data.ui.viewMode === 'default'}<span class="checkmark">•</span>{/if}
            </div>

            <!-- TODO: stage manager view <div class="view-mode-menu-item menu-item menu-action"
                    class:active={data.ui.viewMode === 'stage'}
                    role="button"
                    tabindex="0"
                    onmousedown={(e) => { e.stopPropagation(); selectViewMode('stage') }}
                    onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); selectViewMode('stage') } }}>
                <span class="view-mode-icon-item menu-icon-item">
                    {@html getViewModeIcon('stage')}
                </span>
                <span>Stage</span>
                {#if data.ui.viewMode === 'stage'}<span class="checkmark">•</span>{/if}
            </div> -->

            <div class="view-mode-menu-item menu-item menu-action"
                 class:active={data.ui.viewMode === 'leaflet'}
                 role="button"
                 tabindex="0"
                 onmousedown={(e) => e.stopPropagation()} onmouseup={(e) => { e.stopPropagation(); selectViewMode('leaflet'); closeMenuImmediately() }}
                 onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); selectViewMode('leaflet') } }}>
                <span class="view-mode-icon-item menu-icon-item">
                    {@html getViewModeIcon('leaflet')}
                </span>
                <span>Leaflet</span>
                {#if data.ui.viewMode === 'leaflet'}<span class="checkmark">•</span>{/if}
            </div>

            <div class="view-mode-menu-item menu-item menu-action"
                    class:active={data.ui.viewMode === 'tile'}
                    role="button"
                    tabindex="0"
                    onmousedown={(e) => e.stopPropagation()} onmouseup={(e) => { e.stopPropagation(); selectViewMode('tile'); closeMenuImmediately() }}
                    onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); selectViewMode('tile') } }}>
                <span class="view-mode-icon-item menu-icon-item">
                    {@html getViewModeIcon('tile')}
                </span>
                <span>Tiles</span>
                {#if data.ui.viewMode === 'tile'}<span class="checkmark">•</span>{/if}
            </div>

            <div class="view-mode-menu-item menu-item menu-action"
                    class:active={data.ui.viewMode === 'canvas'}
                    role="button"
                    tabindex="0"
                    onmousedown={(e) => e.stopPropagation()} onmouseup={(e) => { e.stopPropagation(); selectViewMode('canvas'); closeMenuImmediately() }}
                    onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); selectViewMode('canvas') } }}>
                <span class="view-mode-icon-item menu-icon-item">
                    {@html getViewModeIcon('canvas')}
                </span>
                <span>Canvas</span>
                {#if data.ui.viewMode === 'canvas'}<span class="checkmark">•</span>{/if}
            </div>

            <div class="view-mode-menu-item menu-item menu-action"
                    class:active={data.ui.viewMode === 'reading'}
                    role="button"
                    tabindex="0"
                    onmousedown={(e) => e.stopPropagation()} onmouseup={(e) => { e.stopPropagation(); selectViewMode('reading'); closeMenuImmediately() }}
                    onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); selectViewMode('reading') } }}>
                <span class="view-mode-icon-item menu-icon-item">
                    {@html getViewModeIcon('reading')}
                </span>
                <span>Reading</span>
                {#if data.ui.viewMode === 'reading'}<span class="checkmark">•</span>{/if}
            </div>

            <div class="view-mode-menu-item menu-item menu-action"
                 class:active={data.ui.viewMode === 'squat'}
                 role="button"
                 tabindex="0"
                 onmousedown={(e) => e.stopPropagation()} onmouseup={(e) => { e.stopPropagation(); selectViewMode('squat'); closeMenuImmediately() }}
                 onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); selectViewMode('squat') } }}>
                <span class="view-mode-icon-item menu-icon-item">
                    {@html getViewModeIcon('squat')}
                </span>
                <span>Squat</span>
                {#if data.ui.viewMode === 'squat'}<span class="checkmark">•</span>{/if}
            </div>

            <!--TODO: <div class="view-mode-menu-item menu-item menu-action"
                class:active={data.ui.viewMode === 'notebook'}
                role="button"
                tabindex="0"
                onmousedown={(e) => { e.stopPropagation(); selectViewMode('notebook'); closeMenuImmediately() }}
                onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); selectViewMode('notebook') } }}>
            <span class="view-mode-icon-item menu-icon-item">
                {@html getViewModeIcon('notebook')}
            </span>
            <span>Notebook</span>
            {#if data.ui.viewMode === 'notebook'}<span class="checkmark">•</span>{/if}
            </div> -->
        </div>
    </div>

    <div class="new-tab-button-wrapper" 
         style="right: 133px;"
         class:visible={showFixedNewTabButton && (!focusModeEnabled || focusModeHovered)}
         onmouseenter={() => handleNewTabButtonMouseEnter(false)}
         onmouseleave={handleNewTabButtonMouseLeave}
         role="group">
        <div class="new-tab-button visible-inner" 
             role="button"
             tabindex="0"
             onmousedown={(e) => { if (e.button === 0) openNewTab() }}
             oncontextmenu={(e) => handleNewTabButtonContextMenu(e, false)}
             onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openNewTab() } }}
             title="New Tab (⌘T)">
            <svg class="new-tab-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor">
                 <path d="M10.75 4.75a.75.75 0 00-1.5 0v4.5h-4.5a.75.75 0 000 1.5h4.5v4.5a.75.75 0 001.5 0v-4.5h4.5a.75.75 0 000-1.5h-4.5v-4.5z"/>
             </svg>
        </div>
        <div class="new-tab-header-menu fixed-menu menu-surface"
             class:visible={newTabMenuVisible && !newTabMenuInline}
             bind:this={fixedNewTabMenuElement}
             onmouseenter={handleNewTabMenuMouseEnter}
             onmouseleave={handleNewTabMenuMouseLeave}
             role="menu"
             tabindex="-1"
             aria-label="New tab options">
            <NewTabMenu active={newTabMenuVisible && !newTabMenuInline} refreshCounter={newTabMenuRefreshCounter} {partitions}
                onCreate={handleNewFromClipboard} onPartition={handleNewTabInPartition} />
        </div>
    </div>

    <!-- {#if closed.length > 0}
        <div class="trash-icon" class:hidden={focusModeEnabled}>
            {@render trashIcon()}
               
            <span class="trash-count">{closed.length}</span>
            <div class="trash-menu">
                <div class="trash-menu-header">Recently Closed  </div>
                <div class="trash-menu-items">
                    {#each closed as closedTab}
                        <div class="trash-menu-item" 
                             role="button"
                             tabindex="0"
                             onmousedown={() => restoreTab(closedTab)}
                             onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); restoreTab(closedTab) } }}
                             onmouseenter={(e) => handleTrashItemMouseEnter(closedTab, e)}
                             onmouseleave={handleTrashItemMouseLeave}>
                            <img src={closedTab.favicon} alt="" class="favicon" />
                            <span>{getTabTitle(closedTab)}</span>
                        </div>
                    {/each}
                </div>
                {#if closed.length > 0}
                    <div class="trash-menu-separator"></div>
                    <div class="trash-menu-clear" 
                         onclick={() => clearAllClosedTabs()} 
                         onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); clearAllClosedTabs() } }}
                         tabindex="0" 
                         role="button">
                        <span>
                            {@render trashIcon()}
                        </span>
                        <span>Clear All ({closed.length})</span>
                    </div>
                {/if}
            </div>
        </div>
    {/if} -->

    <div class="header-icon-button focus-mode-icon" 
        role="button"
        tabindex="0"
        onmousedown={toggleFocusMode}
        onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleFocusMode() } }}
        onmouseenter={() => { if (focusModeEnabled && hasLeftToggle) { cancelFocusModeHide(); focusModeHovered = true; contentAreaScrimActive = true; } }}
        title="Toggle Focus Mode">
        {#if focusModeEnabled}
            <svg class="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M16.59 8.59L12 13.17 7.41 8.59 6 10l6 6 6-6-1.41-1.41z"/>
            </svg>
        {:else}
            <svg class="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6 1.41 1.41z"/>
            </svg>
        {/if}
    </div>

    {#snippet helpMenu()}
    <HeaderOptionsMenu label="Help" submenu forceClose={menuForceClose}
        onOpen={() => menuForceClose = false} onClose={closeMenuImmediately}>
        {#snippet icon()}
        <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path stroke-linecap="round" stroke-linejoin="round" d="M9.75 9a2.25 2.25 0 1 1 3.81 1.62C12.5 11.3 12 11.75 12 13.5M12 16.5h.01" />
        </svg>
        {/snippet}
        {#snippet children(select)}
            <div class="menu-header menu-caption">Help</div>
            <button type="button" class="settings-menu-item menu-item menu-action" data-menu-action role="menuitem"
                onmousedown={(event) => select(event, showShortcutOverview)}
                onmouseup={(event) => select(event, showShortcutOverview)}
                onkeydown={(event) => select(event, showShortcutOverview)}>
                <span class="menu-icon-item">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" aria-hidden="true">
                        <rect x="3" y="5" width="18" height="14" rx="2" />
                        <path stroke-linecap="round" d="M7 9h.01M12 9h.01M17 9h.01M7 12h.01M12 12h.01M17 12h.01M8 15h8" />
                    </svg>
                </span>
                <span>Keyboard shortcuts</span>
            </button>
            <button type="button" class="settings-menu-item menu-item menu-action" data-menu-action role="menuitem"
                onmousedown={(event) => select(event, showGestureOverview)}
                onmouseup={(event) => select(event, showGestureOverview)}
                onkeydown={(event) => select(event, showGestureOverview)}>
                <span class="menu-icon-item">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" aria-hidden="true">
                        <rect x="3" y="7" width="18" height="14" rx="3" />
                        <path stroke-linecap="round" stroke-linejoin="round" d="M9 15V5m3 10V3m3 12V5M6 10 9 7m9 3-3-3" />
                    </svg>
                </span>
                <span>Gestures</span>
            </button>
        {/snippet}
    </HeaderOptionsMenu>
    {/snippet}

    <HeaderOptionsMenu label="Options" class="header-icon-button settings-menu-icon"
        hidden={focusModeEnabled && !focusModeHovered} forceClose={menuForceClose}
        primaryAction={() => toggleSidebar('settings')}
        onOpen={() => menuForceClose = false} onClose={closeMenuImmediately}>
        {#snippet icon()}
        <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
            <path stroke-linecap="round" d="M4 6h16M4 12h16M4 18h16" />
        </svg>
        {/snippet}
        {#snippet children(select)}
            <div class="settings-menu-header menu-header menu-caption">
                <span>Options</span>
                <span class="settings-menu-version" title={`Darc IWA version ${iwaVersion}`}>v{iwaVersion}</span>
            </div>
            
            <!-- TODO: theming supoort <div class="settings-menu-item menu-item menu-action"
                 class:active={darkMode}
                 role="button"
                 tabindex="0"
                 onmousedown={(e) => { e.stopPropagation(); toggleDarkMode(); closeMenuImmediately() }}
                 onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggleDarkMode() } }}>
                <span class="settings-menu-icon-item menu-icon-item">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M21.752 15.002A9.72 9.72 0 0 1 18 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 0 0 3 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 0 0 9.002-5.998Z" />
                    </svg>
                </span>
                <span>Dark Mode</span>
                {#if darkMode}<span class="checkmark">•</span>{/if}
            </div> -->

            <div class="settings-menu-item menu-item menu-action"
                 class:active={globalTabComplete}
                 role="button"
                 tabindex="0"
                 data-menu-action
                 onmousedown={(event) => select(event, toggleGlobalTabComplete)}
                 onmouseup={(event) => select(event, toggleGlobalTabComplete)}
                 onkeydown={(event) => select(event, toggleGlobalTabComplete)}>
                <span class="settings-menu-icon-item menu-icon-item">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M3 7.5 7.5 3m0 0L12 7.5M7.5 3v13.5m13.5 0L16.5 21m0 0L12 16.5m4.5 4.5V7.5" />
                    </svg>
                </span>
                <span>Global Tab Complete</span>
                {#if globalTabComplete}<span class="checkmark">•</span>{/if}
            </div>

            <!-- TODO: <div class="settings-menu-item menu-item menu-action"
                 class:active={batterySaver}
                 role="button"
                 tabindex="0"
                 onmousedown={(e) => { e.stopPropagation(); toggleBatterySaver(); closeMenuImmediately() }}
                 onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggleBatterySaver() } }}>
                <span class="settings-menu-icon-item menu-icon-item">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M21 10.5h.375c.621 0 1.125.504 1.125 1.125v2.25c0 .621-.504 1.125-1.125 1.125H21M4.5 10.5H18V15H4.5v-4.5ZM3.75 18h16.5v1.5H3.75V18Z" />
                    </svg>
                </span>
                <span>Battery Saver</span>
                {#if batterySaver}<span class="checkmark">•</span>{/if}
            </div>

            <div class="settings-menu-item menu-item menu-action"
                 class:active={dataSaver}
                 role="button"
                 tabindex="0"
                 onmousedown={(e) => { e.stopPropagation(); toggleDataSaver(); closeMenuImmediately() }}
                 onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggleDataSaver() } }}>
                <span class="settings-menu-icon-item menu-icon-item">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
                    </svg>
                </span>
                <span>Data Saver</span>
                {#if dataSaver}<span class="checkmark">•</span>{/if}
            </div> -->
          
            <!-- <div class="settings-menu-item menu-item menu-action"
                class:active={statusLightsEnabled}
                role="button"
                tabindex="0"
                onmousedown={(e) => { e.stopPropagation(); toggleStatusLights(); closeMenuImmediately() }}
                onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggleStatusLights() } }}>
                <span class="settings-menu-icon-item menu-icon-item">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor">
                        <circle cx="11" cy="6" r="3" stroke="currentColor" fill="none"/>
                        <circle cx="11" cy="12" r="3" stroke="currentColor" fill="none"/>
                        <circle cx="11" cy="18" r="3" stroke="currentColor" fill="none"/>
                    </svg>
                </span>
                <span>Status Lights</span>
                {#if statusLightsEnabled}<span class="checkmark">•</span>{/if}
            </div> -->

            <div class="settings-menu-item menu-item menu-action"
                class:active={devModeEnabled}
                role="button"
                tabindex="0"
                data-menu-action
                onmousedown={(event) => select(event, toggleDevMode)}
                onmouseup={(event) => select(event, toggleDevMode)}
                onkeydown={(event) => select(event, toggleDevMode)}>
                <span class="settings-menu-icon-item menu-icon-item">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M14.25 9.75 16.5 12l-2.25 2.25m-4.5 0L7.5 12l2.25-2.25M6 20.25h12A2.25 2.25 0 0 0 20.25 18V6A2.25 2.25 0 0 0 18 3.75H6A2.25 2.25 0 0 1 3.75 6v12A2.25 2.25 0 0 1 6 20.25Z" />
                    </svg>
                </span>
                <span>Dev Mode</span>
                {#if devModeEnabled}<span class="checkmark">•</span>{/if}
            </div>

            <!-- <div class="settings-menu-item menu-item menu-action"
                 class:active={tabsOpenRight}
                 role="button"
                 tabindex="0"
                 onmousedown={(e) => { e.stopPropagation(); toggleTabsOpenRight(); closeMenuImmediately() }}
                 onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggleTabsOpenRight() } }}>
                <span class="settings-menu-icon-item menu-icon-item">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M13.5 4.5 21 12l-7.5 7.5M13.5 12H3" />
                    </svg>
                </span>
                <span>Tabs Open Right</span>
                {#if tabsOpenRight}<span class="checkmark">•</span>{/if}
            </div> -->

            <div class="settings-menu-item menu-item menu-action"
                 class:active={showNavigationToolbar}
                 role="button"
                 tabindex="0"
                 data-menu-action
                 onmousedown={(event) => select(event, toggleShowNavigationToolbar)}
                 onmouseup={(event) => select(event, toggleShowNavigationToolbar)}
                 onkeydown={(event) => select(event, toggleShowNavigationToolbar)}>
                <span class="settings-menu-icon-item menu-icon-item">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M10.5 19.5 3 12m0 0 7.5-7.5M3 12h18" />
                    </svg>
                </span>
                <span>Navigation Toolbar</span>
                {#if showNavigationToolbar}<span class="checkmark">•</span>{/if}
            </div>

            <div class="settings-menu-item menu-item menu-action"
                 class:active={showSidebarUrl}
                 role="button"
                 tabindex="0"
                 data-menu-action
                 onmousedown={(event) => select(event, toggleShowSidebarUrl)}
                 onmouseup={(event) => select(event, toggleShowSidebarUrl)}
                 onkeydown={(event) => select(event, toggleShowSidebarUrl)}>
                <span class="settings-menu-icon-item menu-icon-item">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M13.19 8.688a4.5 4.5 0 0 1 1.242 7.244l-4.5 4.5a4.5 4.5 0 0 1-6.364-6.364l1.757-1.757m13.35-.622 1.757-1.757a4.5 4.5 0 0 0-6.364-6.364l-4.5 4.5a4.5 4.5 0 0 0 1.242 7.244" />
                    </svg>
                </span>
                <span>URL in Sidebar</span>
                {#if showSidebarUrl}<span class="checkmark">•</span>{/if}
            </div>

            <button type="button" class="settings-menu-item menu-item menu-action"
                    class:active={!tabSidebarVisible && rightToolbarAutohide}
                    role="menuitemcheckbox" aria-checked={!tabSidebarVisible && rightToolbarAutohide}
                    data-menu-action
                    onmousedown={(event) => select(event, toggleSidebarAutohide)}
                    onmouseup={(event) => select(event, toggleSidebarAutohide)}
                    onkeydown={(event) => select(event, toggleSidebarAutohide)}>
                <span class="settings-menu-icon-item menu-icon-item">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" aria-hidden="true">
                        <rect x="3" y="4" width="18" height="16" rx="2" />
                        <path d="M8 4v16m8-16v16" />
                    </svg>
                </span>
                <span>Autohide Sidebars</span>
                {#if !tabSidebarVisible && rightToolbarAutohide}<span class="checkmark">•</span>{/if}
            </button>
            
            <div class="settings-menu-separator menu-divider"></div>

            <div class="settings-menu-item menu-item menu-action"
                class:active={secondScreenActive}
                role="button"
                tabindex="0"
                data-menu-action
                onmousedown={(event) => select(event, toggleSecondScreen)}
                onmouseup={(event) => select(event, toggleSecondScreen)}
                onkeydown={(event) => select(event, toggleSecondScreen)}>
                <span class="settings-menu-icon-item menu-icon-item">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M9 17.25v1.007a3 3 0 01-.879 2.122L7.5 21h9l-.621-.621A3 3 0 0115 18.257V17.25m6-12V15a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 15V5.25m18 0A2.25 2.25 0 0018.75 3H5.25A2.25 2.25 0 003 5.25m18 0V12a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 12V5.25" />
                    </svg>
                </span>
                <span>Second Screen</span>
                {#if secondScreenActive}<span class="checkmark">•</span>{/if}
            </div>

            <div class="settings-menu-item menu-item menu-action"
                class:active={isFullscreen}
                role="button"
                tabindex="0"
                data-menu-action
                onmousedown={(event) => select(event, toggleFullscreen)}
                onmouseup={(event) => select(event, toggleFullscreen)}
                onkeydown={(event) => select(event, toggleFullscreen)}>
                <span class="settings-menu-icon-item menu-icon-item">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                        {#if isFullscreen}
                            <path stroke-linecap="round" stroke-linejoin="round" d="M9 9V4.5M9 9H4.5M9 9 3.75 3.75M9 15v4.5M9 15H4.5M9 15l-5.25 5.25M15 9h4.5M15 9V4.5M15 9l5.25-5.25M15 15h4.5M15 15v4.5m0-4.5 5.25 5.25" />
                        {:else}
                            <path stroke-linecap="round" stroke-linejoin="round" d="M3.75 3.75v4.5m0-4.5h4.5m-4.5 0L9 9M3.75 20.25v-4.5m0 4.5h4.5m-4.5 0L9 15M20.25 3.75h-4.5m4.5 0v4.5m0-4.5L15 9m5.25 11.25h-4.5m4.5 0v-4.5m0 4.5L15 15" />
                        {/if}
                    </svg>
                </span>
                <span>Fullscreen</span>
                {#if isFullscreen}<span class="checkmark">•</span>{/if}
            </div>
            
            <!-- <div class="settings-menu-item menu-item menu-action"
                 class:active={openSidebars.has('resources')}
                 role="button"
                 tabindex="0"
                 onmousedown={(e) => { e.stopPropagation(); toggleSidebar('resources'); closeMenuImmediately() }}
                 onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggleSidebar('resources') } }}>
                <span class="settings-menu-icon-item menu-icon-item">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.623 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z" />
                    </svg>
                </span>
                <span>Resources</span>
                {#if openSidebars.has('resources')}<span class="checkmark">•</span>{/if}
            </div>

            <div class="settings-menu-item menu-item menu-action"
                 class:active={openSidebars.has('activity')}
                 role="button"
                 tabindex="0"
                 onmousedown={(e) => { e.stopPropagation(); toggleSidebar('activity'); closeMenuImmediately() }}
                 onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggleSidebar('activity') } }}>
                <span class="settings-menu-icon-item menu-icon-item">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                    </svg>
                </span>
                <span>Activity</span>
                {#if openSidebars.has('activity')}<span class="checkmark">•</span>{/if}
            </div>
            
            <div class="settings-menu-item menu-item menu-action"
                 class:active={openSidebars.has('userMods')}
                 role="button"
                 tabindex="0"
                 onmousedown={(e) => { e.stopPropagation(); toggleSidebar('userMods'); closeMenuImmediately() }}
                 onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggleSidebar('userMods') } }}>
                <span class="settings-menu-icon-item menu-icon-item">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M17.25 6.75L22.5 12l-5.25 5.25m-10.5 0L1.5 12l5.25-5.25m7.5-3l-4.5 16.5" />
                    </svg>
                </span>
                <span>Mods</span>
                {#if openSidebars.has('userMods')}<span class="checkmark">•</span>{/if}
            </div>

            <div class="settings-menu-item menu-item menu-action"
                class:active={openSidebars.has('settings')}
                role="button"
                tabindex="0"
                onmousedown={(e) => { e.stopPropagation(); toggleSidebar('settings'); closeMenuImmediately() }}
                onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggleSidebar('settings') } }}>
                <span class="settings-menu-icon-item menu-icon-item">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z" />
                        <path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
                    </svg>
                </span>
                <span>Settings</span>
                {#if openSidebars.has('settings')}<span class="checkmark">•</span>{/if}
            </div> -->
            <div class="menu-divider"></div>
            {@render helpMenu()}
        {/snippet}
    </HeaderOptionsMenu>

    <!-- Window controls when NOT showing dev badge and NOT on Mac -->
    {#if !(!controlledFrameSupported && fallbackColor) && !isMacPlatform}
        <div class="window-controls-container">
            <button class="window-control-btn close" onmousedown={closeWindow} title="Close" aria-label="Close">
                <svg viewBox="0 0 12 12">
                    <path d="M3 3L9 9M9 3L3 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
                </svg>
            </button>
            <button class="window-control-btn minimize" onmousedown={minimizeWindow} title="Minimize" aria-label="Minimize">
                <svg viewBox="0 0 12 12">
                    <path d="M3 6h6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
                </svg>
            </button>
            <button class="window-control-btn maximize" onmousedown={maximizeWindow} title={isMaximized ? "Restore" : "Maximize"} aria-label={isMaximized ? "Restore" : "Maximize"}>
                {#if isMaximized}
                    <!-- Restore icon - two overlapping squares -->
                    <svg viewBox="0 0 12 12">
                        <rect x="1.5" y="3" width="5.5" height="5.5" stroke="currentColor" stroke-width="1.2" fill="none" rx="0.3"/>
                        <rect x="4.5" y="0.5" width="5.5" height="5.5" stroke="currentColor" stroke-width="1.2" fill="none" rx="0.3"/>
                    </svg>
                {:else}
                    <!-- Maximize icon - single square -->
                    <svg viewBox="0 0 12 12">
                        <rect x="2.5" y="2.5" width="7" height="7" stroke="currentColor" stroke-width="1.2" fill="none" rx="0.5"/>
                    </svg>
                {/if}
                <div class="window-positioning-menu" role="menu">
                    <div class="menu-item menu-action" role="menuitem" tabindex="-1" onmousedown={(e) => e.stopPropagation()} onmouseup={(e) => { e.stopPropagation(); maximizeLeft() }}>← Left Half</div>
                    <div class="menu-item menu-action" role="menuitem" tabindex="-1" onmousedown={(e) => e.stopPropagation()} onmouseup={(e) => { e.stopPropagation(); maximizeRight() }}>Right Half →</div>
                    <div class="menu-item menu-action" role="menuitem" tabindex="-1" onmousedown={(e) => e.stopPropagation()} onmouseup={(e) => { e.stopPropagation(); maximizeTop() }}>↑ Top Half</div>
                    <div class="menu-item menu-action" role="menuitem" tabindex="-1" onmousedown={(e) => e.stopPropagation()} onmouseup={(e) => { e.stopPropagation(); maximizeBottom() }}>Bottom Half ↓</div>
                    <div class="menu-item menu-action" role="menuitem" tabindex="-1" onmousedown={(e) => e.stopPropagation()} onmouseup={(e) => { e.stopPropagation(); centerGoldenRatio() }}>◈ Golden Center</div>
                    <div class="menu-item menu-action" role="menuitem" tabindex="-1" onmousedown={(e) => e.stopPropagation()} onmouseup={(e) => { e.stopPropagation(); bottomRightPane() }}>↘ Corner Pane</div>
                </div>
            </button>
        </div>
    {/if}
</header>

    {#snippet developerMenu(select)}
                <div class="dev-menu-header menu-caption">Developer</div>
                <button type="button" class="menu-item menu-action" role="menuitem" data-menu-action
                    onmousedown={(event) => select(event, () => toggleSidebar('devTools'))}
                    onmouseup={(event) => select(event, () => toggleSidebar('devTools'))}
                    onkeydown={(event) => select(event, () => toggleSidebar('devTools'))}>
                    <span>Dev Tools</span>
                </button>
                <div class="dev-menu-item menu-item menu-action"
                     role="button"
                     tabindex="0"
                     data-menu-action
                     onmousedown={(event) => select(event, () => data.loadSampleData())}
                     onmouseup={(event) => select(event, () => data.loadSampleData())}
                     onkeydown={(event) => select(event, () => data.loadSampleData())}>
                    <span class="dev-menu-icon-item menu-icon-item">
                        <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                            <path stroke-linecap="round" stroke-linejoin="round" d="M20.25 7.5l-.625 10.632a2.25 2.25 0 0 1-2.247 2.118H6.622a2.25 2.25 0 0 1-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125Z" />
                        </svg>
                    </span>
                    <span>Load Sample Data</span>
                </div>
                <div class="dev-menu-item menu-item menu-action"
                     role="button"
                     tabindex="0"
                     data-menu-action
                     onmousedown={(event) => select(event, openTestSuite)}
                     onmouseup={(event) => select(event, openTestSuite)}
                     onkeydown={(event) => select(event, openTestSuite)}>
                    <span class="dev-menu-icon-item menu-icon-item">
                        <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                            <path stroke-linecap="round" stroke-linejoin="round" d="M9.75 3.104v5.714a2.25 2.25 0 0 1-.659 1.591L5 14.5M9.75 3.104c-.251.023-.501.05-.75.082m.75-.082a24.301 24.301 0 0 1 4.5 0m0 0v5.714c0 .597.237 1.17.659 1.591L19.8 15.3M14.25 3.104c.251.023.501.05.75.082M19.8 15.3l-1.57.393A9.065 9.065 0 0 1 12 16.5a9.065 9.065 0 0 1-6.23-.693L5 15.5l.8-.2m13.2 0v3.394c0 .621-.504 1.125-1.125 1.125h-3.819M5.8 15.1v3.394c0 .621.504 1.125 1.125 1.125h3.819m0 0a1.125 1.125 0 0 1 1.125-1.125M13.05 19.62h.375a1.125 1.125 0 0 1 1.125 1.125M13.05 19.62v2.25M13.05 19.62a1.125 1.125 0 0 1 1.125-1.125m0 1.125v2.25m-8.25-4.5h.375c.621 0 1.125.504 1.125 1.125m-.75 0v2.25a1.125 1.125 0 0 0 1.125 1.125m0 0h.375a1.125 1.125 0 0 1 1.125 1.125M19.05 19.62v2.25a1.125 1.125 0 0 0 1.125-1.125" />
                        </svg>
                    </span>
                    <span>Open Test Suite</span>
                </div>
                <div class="dev-menu-item menu-item menu-action"
                        role="button"
                        tabindex="0"
                        data-menu-action
                        onmousedown={(event) => select(event, () => data.newTab(data.spaceMeta.activeSpace, { url: 'http://localhost:5601', shouldFocus: true }))}
                        onmouseup={(event) => select(event, () => data.newTab(data.spaceMeta.activeSpace, { url: 'http://localhost:5601', shouldFocus: true }))}
                        onkeydown={(event) => select(event, () => data.newTab(data.spaceMeta.activeSpace, { url: 'http://localhost:5601', shouldFocus: true }))}>
                    <span class="dev-menu-icon-item menu-icon-item">
                        <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                            <path stroke-linecap="round" stroke-linejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                        </svg>
                    </span>
                    <span>Logs</span>
                </div>
                <div class="dev-menu-item menu-item menu-action"
                     role="button"
                     tabindex="0"
                     data-menu-action
                     onmousedown={(event) => select(event, openComposeUI)}
                     onmouseup={(event) => select(event, openComposeUI)}
                     onkeydown={(event) => select(event, openComposeUI)}>
                    <span class="dev-menu-icon-item menu-icon-item">
                        <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                            <path stroke-linecap="round" stroke-linejoin="round" d="m21 7.5-9-5.25L3 7.5m18 0-9 5.25m9-5.25v9L12 21.75M3 7.5l9 5.25M3 7.5v9l9 5.25m0-9v9" />
                        </svg>
                    </span>
                    <span>Compose UI</span>
                </div>
                <div class="dev-menu-item menu-item menu-action"
                     role="button"
                     tabindex="0"
                     data-menu-action
                     onmousedown={(event) => select(event, openVSCodeWorkspace)}
                     onmouseup={(event) => select(event, openVSCodeWorkspace)}
                     onkeydown={(event) => select(event, openVSCodeWorkspace)}>
                    <span class="dev-menu-icon-item menu-icon-item">
                        <svg class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                            <path d="M23.15 2.587L18.21.21a1.494 1.494 0 0 0-1.705.29l-9.46 8.63-4.12-3.128a.999.999 0 0 0-1.276.057L.327 7.261A1 1 0 0 0 .326 8.74L3.899 12 .326 15.26a1 1 0 0 0 .001 1.479L1.65 17.94a.999.999 0 0 0 1.276.057l4.12-3.128 9.46 8.63a1.492 1.492 0 0 0 1.704.29l4.942-2.377A1.5 1.5 0 0 0 24 20.06V3.939a1.5 1.5 0 0 0-.85-1.352zm-5.146 14.861L10.826 12l7.178-5.448v10.896z"/>
                        </svg>
                    </span>
                    <span>Code</span>
                </div>
    {/snippet}

{#if !controlledFrameSupported && fallbackColor}
    <div class="dev-color-badge" style="background-color: {fallbackColor};" title="Fallback Mode - ControlledFrame API not available">
        <span class="dev-color-text">{fallbackColorName}</span>
    </div>
{/if}

{#if devModeEnabled}
    <div id="test-panel-mount"></div>
{/if}

{#if focusModeEnabled && contentAreaScrimActive}
    <div class="content-area-scrim"
         role="button"
         tabindex="0"
         onmouseenter={scheduleHideContentAreaScrim}
         onmousedown={hideContentAreaScrim}
         onkeydown={(e) => { if (e.key === 'Escape') hideContentAreaScrim() }}
         oncontextmenu={hideContentAreaScrim}></div>
{/if}

<TabContextMenu 
    menu={contextMenu} 
    onHide={hideContextMenu} 
    showDevTools={devModeEnabled}
    onSettings={switchToSettings}
    onNavigateHistory={navigateTabHistory}
    onReload={(tab) => {
        if (!tab?.id) return
        data.reloadTab(tab.id)
    }}
    {partitions}
    {contextMenuOpenTime}
    onToggleCertificateMonitor={(tab) => {
        if (!certificateMonitorForTab) {
            certificateMonitorForTab = tab
        } else {
            certificateMonitorForTab = null
        }
    }} />

{#if hoveredTab && !tabDrag.active}
  {#key hoveredTab.id}
    <div class="tab-hovercard" 
         class:trash-item={isTrashItemHover}
         class:navigation-hovercard={navigationHovercardTabId === hoveredTab.id}
         style="left: {hovercardPosition.x}px; top: {hovercardPosition.y}px; --hovercard-top: {hovercardPosition.y}px;">
       
            <TabHoverCard tab={hoveredTab}
                          bind:this={hovercardComponent}
                          showPreview={hovercardPreviewVisible}
                          onActivate={activateTab}
                          isClosedTab={false} 
                          showHistoryImmediately={closeButtonHoveredDelayed || navigationHovercardTabId === hoveredTab.id}
                          instantMode={instantHovercardsMode}
                          showDevTools={devModeEnabled}
                          availableHeight={window.innerHeight - hovercardPosition.y - 20}
                          onGoBack={() => {
                              if (!hoveredTab?.id) return
                              const tabId = hoveredTab.id
                              if (data.spaceMeta.activeTabId !== tabId) {
                                  data.activate(tabId)
                              }
                              setTimeout(() => {
                                  navigateTabHistory(tabId, 'back')
                              }, 50)
                          }}
                          onGoForward={() => {
                              if (!hoveredTab?.id) return
                              const tabId = hoveredTab.id
                              if (data.spaceMeta.activeTabId !== tabId) {
                                  data.activate(tabId)
                              }
                              setTimeout(() => {
                                  navigateTabHistory(tabId, 'forward')
                              }, 50)
                          }}
                          onReload={() => {
                              if (!hoveredTab?.id) return
                              const tabId = hoveredTab.id
                              if (data.spaceMeta.activeTabId !== tabId) {
                                  data.activate(tabId)
                              }
                              setTimeout(() => {
                                  data.reloadTab(data.getDisplayedTab(tabId)?.id ?? tabId)
                              }, 50)
                          }}
                          onCloseTab={() => {
                              if (!hoveredTab?.id) return
                              closeTab(hoveredTab)
                              hovercardUrlBarExpanded = false
                              hoveredTab = null
                              isTrashItemHover = false
                              hovercardShowTime = null
                          }}
                          onDevTools={() => {
                               if (!hoveredTab?.id) return
                               openTabDevTools(data, data.getDisplayedTab(hoveredTab.id)?.id ?? hoveredTab.id)
                           }}
                          onSettings={switchToSettings}
                          onOpenTabHistory={(tabId) => {
                               if (!tabId) return
                               // Open a new tab with the tab history page
                               data.newTab(data.spaceMeta.activeSpace, { 
                                   url: `about:tabhistory#${tabId}`,
                                   shouldFocus: true 
                               })
                               // Close the hovercard
                               hoveredTab = null
                               isTrashItemHover = false
                               hovercardShowTime = null
                           }}
                          onUrlBarExpandedChange={(expanded) => {
                               hovercardUrlBarExpanded = expanded
                           }}
                           onHistoryVisibilityChange={(visible) => {
                               if (visible) {
                                   const historyHeight = 200
                                   const neededBottom = hovercardPosition.y + (hovercardPreviewVisible && hoveredTab?.screenshot ? 180 + 80 : 80) + historyHeight
                                   if (neededBottom > window.innerHeight - 20) {
                                       const adjustment = neededBottom - (window.innerHeight - 20)
                                       hovercardPosition = { ...hovercardPosition, y: Math.max(20, hovercardPosition.y - adjustment) }
                                   }
                               }
                           }}
                           onMouseLeave={() => {
            setTimeout(() => {
                const mouseX = window.mouseX || 0
                const mouseY = window.mouseY || 0
                const elementUnderCursor = document.elementFromPoint(mouseX, mouseY)
                
                let shouldKeepOpen = false
                
                if (elementUnderCursor?.closest('.tab-hovercard')) {
                    shouldKeepOpen = true
                } else if (isTrashItemHover) {
                    shouldKeepOpen = elementUnderCursor?.closest('.trash-menu-item') || 
                                   elementUnderCursor?.closest('.trash-menu') ||
                                   elementUnderCursor?.closest('.trash-icon')
                } else {
                    const hoveredTabElement = elementUnderCursor?.closest('.tab-container')
                    if (hoveredTabElement) {
                        const allTabs = [...leftPinnedTabs, ...unpinnedTabs, ...rightPinnedTabs]
                        const matchingTab = allTabs.find(tab => tabButtons[tab.id] === hoveredTabElement)
                        shouldKeepOpen = matchingTab?.id === hoveredTab?.id
                    }
                }
                
                if (!shouldKeepOpen) {
                    closeHovercard()
                }
            }, 100)
        }} />
    </div>
  {/key}
{/if}

{#if navButtonHovered && data.spaceMeta.activeTabId && data.docs[data.spaceMeta.activeTabId]}
  {@const activeTab = data.docs[data.spaceMeta.activeTabId]}
  {#key activeTab.id}
    <div class="tab-hovercard nav-button-hovercard" 
         role="tooltip"
         style="left: {navButtonHovercardPosition.x}px; top: {navButtonHovercardPosition.y}px; --hovercard-top: {navButtonHovercardPosition.y}px;"
         onmouseenter={handleNavHovercardMouseEnter}
         onmouseleave={handleNavHovercardMouseLeave}>
        <TabHoverCard tab={activeTab} 
                      onActivate={activateTab}
                      isClosedTab={false} 
                      showHistoryImmediately={true}
                      instantMode={true}
                      showDevTools={devModeEnabled}
                      availableHeight={window.innerHeight - navButtonHovercardPosition.y - 20}
                      onGoBack={() => navigateTabHistory(activeTab.id, 'back')}
                      onGoForward={() => navigateTabHistory(activeTab.id, 'forward')}
                      onReload={() => data.reloadTab(data.getDisplayedTab(activeTab.id)?.id ?? activeTab.id)}
                      onDevTools={() => openTabDevTools(data, data.getDisplayedTab(activeTab.id)?.id ?? activeTab.id)}
                      onSettings={switchToSettings}
                      onCloseTab={() => {
                          closeTab(activeTab)
                          navButtonHovered = false
                      }} />
    </div>
  {/key}
{/if}

<TabSidebar {isDragEnabled} {headerPartOfMain} onShowApps={toggleAppsOverlay}
           onOpenPinMenu={(tabId, anchor) => { window.dispatchEvent(new CustomEvent('darc-dismiss-hovercards')); menuPinAnchor = anchor; menuPin = menuPin === tabId ? null : tabId }}
           onSettings={switchToSettings}
           onHeaderContextMenu={(event) => openAppearanceMenu(event, 'tab-sidebar')}
           headerMenuOpen={appearanceMenu?.area === 'tab-sidebar'}
           onNavigateHistory={navigateTabHistory}
           onRevealPinnedTab={(tabId) => {
               if (isPinHidden(tabId)) togglePinHidden(tabId)
           }}
           {customTabSidebarWidth} 
           {tabSidebarVisible} 
           {isResizingTabSidebar} 
           onStartResizeTabSidebar={startResizeTabSidebar}
           {devModeEnabled}
           showUrl={showSidebarUrl}
           onGoBack={goBack}
           onGoForward={goForward}
           onReload={reloadActiveTab}
           onCloseTab={() => {
               if (data.spaceMeta.activeTabId) {
                   const activeTab = data.docs[data.spaceMeta.activeTabId]
                   if (activeTab) {
                       closeTab(activeTab)
                   }
               }
           }} />


<!-- 
<div class="frame-title-bar" class:window-controls-overlay={headerPartOfMain} class:editing-url={isEditingUrl} >
    <div class="frame-header-controls">
        <button class="frame-button" title="Back" aria-label="Back" onclick={goBack}>
            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="1" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
            </svg>
        </button>
        <button class="frame-button" title="Forward" aria-label="Forward" onclick={goForward}>
            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="1" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
            </svg>
        </button>
        <button class="frame-button" title="Reload" aria-label="Reload" onclick={reloadActiveTab}>
            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="1" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
            </svg>
        </button>
    </div>

    <div class="frame-header-url-container">
        <div class="frame-header-url">
            {#if isEditingUrl}
                <form onsubmit={handleUrlSubmit} class="url-edit-form">
                    <input
                        bind:this={urlInput}
                        bind:value={editingUrlValue}
                        onkeydown={handleUrlKeydown}
                        onblur={stopEditingUrl}
                        class="url-input"
                        type="text"
                        placeholder="Enter URL or search..."
                    />
                </form>
            {:else}
                <button class="url-display-button" onclick={startEditingUrl} title="Click to edit URL">
                    <UrlRenderer url={getDisplayUrl(data.docs[data.spaceMeta.activeTabId]?.url)} variant="compact" />
                </button>
            {/if}
        </div>
    </div>

    <div class="frame-header-actions">
       <button class="frame-button" title="{tabs.find(tab => tab.id === data.spaceMeta.activeTab)?.pinned ? 'Unpin Tab' : 'Pin Tab'}" aria-label="{tabs.find(tab => tab.id === data.spaceMeta.activeTab)?.pinned ? 'Unpin Tab' : 'Pin Tab'}" onclick={() => togglePinTab(tabs.find(tab => tab.id === data.spaceMeta.activeTab))}>
            {#if tabs.find(tab => tab.id === data.spaceMeta.activeTab)?.pinned}
                <svg class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24" stroke-width="1" stroke="currentColor">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M7 4V2a1 1 0 0 1 2 0v2h6V2a1 1 0 0 1 2 0v2h1a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-1v6a1 1 0 0 1-1 1h-2v3a1 1 0 0 1-2 0v-3H8a1 1 0 0 1-1-1V9H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h1z" />
                </svg>
            {:else}
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M7 4V2a1 1 0 0 1 2 0v2h6V2a1 1 0 0 1 2 0v2h1a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-1v6a1 1 0 0 1-1 1h-2v3a1 1 0 0 1-2 0v-3H8a1 1 0 0 1-1-1V9H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h1z" />
                </svg>
            {/if}
        </button>

        <button class="frame-button" title="Settings" aria-label="Settings">
            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="1" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z" />
                <path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
            </svg>
        </button>

        TODO: ? 
        <button class="frame-button frame-close" title="Close Tab" aria-label="Close Tab" onmousedown={(e) => closeTab(data.docs[data.spaceMeta.activeTabId], e)}>
            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="1" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
        </button>
    </div>
</div> -->

<div class="scroll-gesture-progress" class:visible={!!scrollGestureProgress}
    class:triggered={scrollGestureProgress?.progress === 1} role="status" aria-live="polite"
    aria-label={scrollGestureProgress ? `${scrollGestureProgress.direction < 0 ? 'Tab grid' : 'Tab history'} ${Math.round(scrollGestureProgress.progress * 100)}%` : undefined}>
    <svg viewBox="0 0 32 32" aria-hidden="true">
        <circle class="gesture-ring-track" cx="16" cy="16" r="13" />
        <circle class="gesture-ring-fill" cx="16" cy="16" r="13" pathLength="1" style:stroke-dashoffset={1 - (scrollGestureProgress?.progress || 0)} />
        <path d={scrollGestureProgress?.direction < 0 ? 'm11 18 5-5 5 5' : 'm11 14 5 5 5-5'} />
    </svg>
    <span>{scrollGestureProgress?.direction < 0 ? 'Tab grid' : 'Tab history'}</span>
</div>

<div
    class:overlay-open={data.ui.viewMode === 'tile' || tabHistorySwitch?.visible}
    class:frame-scroll-mode={frameScrollScale !== 1}
    class:frame-scroll-animating={frameScrollAnimating}
    class:leaflet-mode={data.ui.viewMode === 'leaflet'}
    class="controlled-frame-container browser-frame"
    class:window-controls-overlay={headerPartOfMain}
    class:scrolling={isScrolling}
    class:sidebar-open={openSidebars.size > 0}
    class:no-transitions={isWindowResizing}
    class:resizing-pinned-frames={isResizingPinnedFrames}
    class:no-scroll={isLayoutChanging}
    class:has-left-pins={sidebarStateLoaded && visibleLeftPinnedTabs.length > 0}
    class:has-right-pins={sidebarStateLoaded && visibleRightPinnedTabs.length > 0}
    class:has-tab-sidebar={tabSidebarVisible}
    onscroll={handleScroll} 
    bind:this={scrollContainer}
    style="box-sizing: border-box; --space-taken: {spaceTaken}px; --left-pinned-width: {leftPinnedWidth}px; --right-pinned-width: {rightPinnedWidth}px; --left-pinned-count: {visibleLeftPinnedTabs.length}; --right-pinned-count: {visibleRightPinnedTabs.length}; --sidebar-width: {rightSidebarWidth}px; --sidebar-count: {openSidebars.size}; --tab-sidebar-width: {tabSidebarVisible ? (customTabSidebarWidth || 263) : 0}px;">

    {#if data.ui.viewMode === 'tile' || tabHistorySwitch?.visible}
        <GridView 
            onEnter={enterGridView}
            topInset={headerPartOfMain ? 35 : 52}
            historySwitch={tabHistorySwitch?.visible ? tabHistorySwitch : null}
            {controlledFrameSupported} 
            onFrameFocus={handleFrameFocus} 
            onFrameBlur={handleFrameBlur} 
            {getEnabledUserMods} 
            onTabActivate={activateTab} 
            onViewModeChange={closeGridView} 
            onTabClose={closeTab} 
            leftPinnedWidth={leftPinnedWidth} 
            rightPinnedWidth={rightPinnedWidth} 
            {rightSidebarWidth} 
            tabSidebarWidth={tabSidebarVisible ? (customTabSidebarWidth || 263) : 0} 
            {spaceTaken}
            spaces={data.spaces}
            activeSpaceId={data.spaceMeta.activeSpace}
            onSpaceSwitch={(spaceId) => { data.activateSpace(spaceId) }} />
    {/if} 
        
    {#if data.ui.viewMode === 'canvas'}
        <Excalidraw {controlledFrameSupported} onFrameFocus={handleFrameFocus} onFrameBlur={handleFrameBlur} {getEnabledUserMods} onClose={() => selectViewMode('default')} />
    <!-- {:else if data.ui.viewMode === 'reading'}
        {#each tabs as tab, tabIndex (tab.id)}
                {#key userModsHash}
                    <div class="reading-mode">
                        {#key origin(tab.url)}
                            <div class="url-display visible">
                                <UrlRenderer url={getDisplayUrl(tab.url)} variant="default" />
                            </div>
                        {/key}
                        
                        <Frame tabId={tab.id} {controlledFrameSupported} {headerPartOfMain} {isScrolling}  onFrameFocus={() => handleFrameFocus(tab.id)} onFrameBlur={() => handleFrameBlur(tab.id)} userMods={getEnabledUserMods(tab)} {statusLightsEnabled} />
                    </div>
                {/key}
        {/each} -->
    {:else}
        {#each unpinnedTabs as unpinned (unpinned.id)}
            {@const tab = data.docs[unpinned.id]}
            {#key userModsHash}
                {#if  tab.type !== 'divider'}
                    <div class:tab-group={unpinnedTabCount > 1} class:active={tab.id === data.spaceMeta.activeTabId || (data.docs[data.spaceMeta.activeTabId]?.pinned && tab.id === data.getLastActiveNonPinnedTabId())}>
                        {#key origin(tab.url)}
                            <div class="url-display visible">
                                <UrlRenderer url={getDisplayUrl(tab.url)} variant="default" />
                            </div>
                        {/key}
                        
                        <Frame bind:frameWrapper={centerFrameWrappers[tab.id]} {observer} {controlledFrameSupported} tabId={tab.id} {requestedResources} {headerPartOfMain} {isScrolling} onFrameFocus={() => handleFrameFocus(tab.id)} onFrameBlur={() => handleFrameBlur(tab.id)} userMods={getEnabledUserMods(tab)} {statusLightsEnabled} />
                    </div>
                {/if}
            {/key}
        {/each}
    {/if}

</div>

{#if menuPin && data.docs[menuPin]?.pinned === 'menu' && !data.docs[menuPin]?.archive}
    {#key menuPin}
        <PinMenu tabId={menuPin} anchor={menuPinAnchor} onClose={() => { menuPin = null }}>
            <Frame tabId={menuPin} style="width:100%;height:100%;margin:0" {controlledFrameSupported} {headerPartOfMain} userMods={getEnabledUserMods(data.docs[menuPin])} {statusLightsEnabled} />
        </PinMenu>
    {/key}
{/if}

<CertificateMonitor
    bind:certificateMonitorForTab={certificateMonitorForTab} 
/>

{#if agentEnabled}
    <Agent />
{/if}


{#if sidebarStateLoaded && visibleLeftPinnedTabs.length > 0}
    <div class="pinned-frames-left" class:window-controls-overlay={headerPartOfMain} 
    class:scrolling={isScrolling} class:no-transitions={isWindowResizing}
    class:resizing-pinned-frames={isResizingPinnedFrames}
    class:has-tab-sidebar={tabSidebarVisible}
    style="--left-pinned-width: {leftPinnedWidth}px; --left-pinned-count: {visibleLeftPinnedTabs.length}; --tab-sidebar-width: {tabSidebarVisible ? (customTabSidebarWidth || 263) : 0}px;">
        {#each visibleLeftPinnedTabs as leftPinned (leftPinned.id)}
            {@const tab = data.docs[leftPinned.id]}
            {#key userModsHash}
                {#if tab.type !== 'divider'}
                    <div class="sidepin-frame">
                        {#key origin(tab.url)}
                            <div class="url-display visible">
                                <UrlRenderer url={getDisplayUrl(tab.url)} variant="default" />
                            </div>
                        {/key}
                        
                        <Frame {observer} tabId={tab.id} {controlledFrameSupported} {requestedResources} {headerPartOfMain} {isScrolling}  onFrameFocus={() => handleFrameFocus(tab.id)} onFrameBlur={() => handleFrameBlur(tab.id)} userMods={getEnabledUserMods(tab)} {statusLightsEnabled} />
                        {@render hideSidepinButton(tab)}
                    </div>
                {/if}
            {/key}
        {/each}

        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <div class="resize-handle resize-handle-right" 
             class:active={isResizingLeft}
             role="separator"
             aria-orientation="vertical"
             aria-label="Resize left pinned tabs"
             onmousedown={startResizeLeft}
             title="Drag to resize left pinned tabs"></div>
    </div>
{/if}

{#if sidebarStateLoaded && visibleRightPinnedTabs.length > 0}
    <div class="pinned-frames-right" class:window-controls-overlay={headerPartOfMain} 
    class:scrolling={isScrolling} class:no-transitions={isWindowResizing}
    class:resizing-pinned-frames={isResizingPinnedFrames}
    style="--right-pinned-width: {rightPinnedWidth}px; --right-pinned-count: {visibleRightPinnedTabs.length}; --sidebar-width: {rightSidebarWidth}px;">
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <div class="resize-handle resize-handle-left" 
             class:active={isResizingRight}
             role="separator"
             aria-orientation="vertical"
             aria-label="Resize right pinned tabs"
             onmousedown={startResizeRight}
             title="Drag to resize right pinned tabs"></div>
        {#each visibleRightPinnedTabs as rigthPinned (rigthPinned.id)}
            {@const tab = data.docs[rigthPinned.id]}
            {#key userModsHash}
                {#if  tab.type !== 'divider'}
                    <div class="sidepin-frame">
                        {#key origin(tab.url)}
                            <div class="url-display visible">
                                <UrlRenderer url={getDisplayUrl(tab.url)} variant="default" />
                            </div>
                        {/key}
                        
                        <Frame {observer} tabId={tab.id} {controlledFrameSupported} {requestedResources} {headerPartOfMain} {isScrolling}  onFrameFocus={() => handleFrameFocus(tab.id)} onFrameBlur={() => handleFrameBlur(tab.id)} userMods={getEnabledUserMods(tab)} {statusLightsEnabled} />
                        {@render hideSidepinButton(tab)}
                    </div>
                {/if}
            {/key}
        {/each}
    </div>
{/if}

<!-- class:sidebar-right-hovered={sidebarRightHovered} onmouseenter={handleSidebarRightMouseEnter} onmouseleave={handleSidebarRightMouseLeave}  -->
<div class="sidebar-right" class:autohide={rightToolbarAutohide}
     class:menu-open={appearanceMenu?.area === 'right-toolbar' || appearanceMenu?.area === 'status-lights'} role="region" aria-label="Right toolbar"
     onmousedowncapture={(event) => { if (event.button === 2 && !event.target.closest('[data-sidebar]')) { event.preventDefault(); event.stopPropagation() } }}
     oncontextmenu={(event) => openAppearanceMenu(event, 'right-toolbar')}>
    <div class="sidebar-buttons">
        <button class="sidebar-button" 
                class:active={agentEnabled}
                title="Voice Agent" 
                aria-label="Voice Agent" 
                onmousedown={activateVoiceAgent}>
            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 1.5a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0v-6a3 3 0 0 0-3-3ZM19.5 10.5a7.5 7.5 0 0 1-15 0M12 18.75a7.5 7.5 0 0 0 7.5-7.5M12 18.75V22.5" />
            </svg>
            {#if agentEnabled}
                <div class="microphone-indicator">
                    <svg class="w-2 h-2" fill="currentColor" viewBox="0 0 24 24">
                        <path d="M12 1.5a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0v-6a3 3 0 0 0-3-3ZM19.5 10.5a7.5 7.5 0 0 1-15 0M12 18.75a7.5 7.5 0 0 0 7.5-7.5M12 18.75V22.5" />
                    </svg>
                </div>
            {/if}
        </button>

        <button class="sidebar-button" 
                class:active={mainSidebar === 'aiAgent'}
                data-sidebar="aiAgent"
                onkeydown={handleSidebarMenuKey}
                title="Agent" 
                aria-label="Agent" 
                onmousedown={(event) => { if (event.button === 0) { toggleSidebar('aiAgent') } else { openSidebarMenu(event, 'aiAgent') } }}
                onclick={(event) => { if (event.detail === 0) { toggleSidebar('aiAgent') } }}
                oncontextmenu={(event) => openSidebarMenu(event, 'aiAgent')}>
            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" d="M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 0 0-3.09 3.09ZM18.259 8.715 18 9.75l-.259-1.035a3.375 3.375 0 0 0-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 0 0 2.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 0 0 2.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 0 0-2.456 2.456ZM16.894 20.567 16.5 21.75l-.394-1.183a2.25 2.25 0 0 0-1.423-1.423L13.5 18.75l1.183-.394a2.25 2.25 0 0 0 1.423-1.423L16.5 15.75l.394 1.183a2.25 2.25 0 0 0 1.423 1.423L19.5 18.75l-1.183.394a2.25 2.25 0 0 0-1.423 1.423Z" />
            </svg>
        </button>
        
        <div class="sidebar-divider"></div>
        
        <!-- TODO: <button class="sidebar-button" title="Add" aria-label="Add">
            <svg class="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
            </svg>
        </button> -->
        
        <button class="sidebar-button" 
                class:active={mainSidebar === 'activity'}
                data-sidebar="activity"
                onkeydown={handleSidebarMenuKey}
                title="Activity" 
                aria-label="Activity"
                onmousedown={(event) => { if (event.button === 0) { toggleSidebar('activity') } else { openSidebarMenu(event, 'activity') } }}
                onclick={(event) => { if (event.detail === 0) { toggleSidebar('activity') } }}
                oncontextmenu={(event) => openSidebarMenu(event, 'activity')}>
            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
            </svg>
        </button>
        
        <button class="sidebar-button" 
                class:active={mainSidebar === 'resources'}
                data-sidebar="resources"
                onkeydown={handleSidebarMenuKey}
                title="Resources" 
                aria-label="Resources"
                onmousedown={(event) => { if (event.button === 0) { toggleSidebar('resources') } else { openSidebarMenu(event, 'resources') } }}
                onclick={(event) => { if (event.detail === 0) { toggleSidebar('resources') } }}
                oncontextmenu={(event) => openSidebarMenu(event, 'resources')}>
            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" d="M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.623 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z" />
            </svg>
        </button>

        <button class="sidebar-button" 
                class:active={mainSidebar === 'userMods'}
                data-sidebar="userMods"
                onkeydown={handleSidebarMenuKey}
                title="User Mods" 
                aria-label="User Mods"
                onmousedown={(event) => { if (event.button === 0) { toggleSidebar('userMods') } else { openSidebarMenu(event, 'userMods') } }}
                onclick={(event) => { if (event.detail === 0) { toggleSidebar('userMods') } }}
                oncontextmenu={(event) => openSidebarMenu(event, 'userMods')}>
            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" d="M17.25 6.75L22.5 12l-5.25 5.25m-10.5 0L1.5 12l5.25-5.25m7.5-3l-4.5 16.5" />
            </svg>
        </button>
        
        <button class="sidebar-button" 
                class:active={mainSidebar === 'settings'}
                data-sidebar="settings"
                onkeydown={handleSidebarMenuKey}
                title="Settings" 
                aria-label="Settings"
                onmousedown={(event) => { if (event.button === 0) { toggleSidebar('settings') } else { openSidebarMenu(event, 'settings') } }}
                onclick={(event) => { if (event.detail === 0) { toggleSidebar('settings') } }}
                oncontextmenu={(event) => openSidebarMenu(event, 'settings')}>
            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z" />
                <path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
            </svg>
        </button>

        {#if devModeEnabled}
            <AppToolbarMenu label="Developer" class="sidebar-button" side>
                {#snippet icon()}
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                    <rect x="3" y="4" width="18" height="16" rx="3" />
                    <path stroke-linecap="round" stroke-linejoin="round" d="m7 9 3 3-3 3m6 0h4" />
                </svg>
                {/snippet}
                {#snippet children(select)}
                    {@render developerMenu(select)}
                {/snippet}
            </AppToolbarMenu>
        {/if}

        

    </div>

    <div class="led-indicator-array"
         role="group"
         aria-label="Status lights"
         tabindex="-1"
         oncontextmenu={(event) => openAppearanceMenu(event, 'status-lights')}>
        {#if statusLightsEnabled}
            <!-- TODO: unify {#if agentEnabled}
                <div class="microphone-indicator">
                    <svg class="w-2 h-2" fill="currentColor" viewBox="0 0 24 24">
                        <path d="M12 1.5a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0v-6a3 3 0 0 0-3-3ZM19.5 10.5a7.5 7.5 0 0 1-15 0M12 18.75a7.5 7.5 0 0 0 7.5-7.5M12 18.75V22.5" />
                    </svg>
                </div>
            {/if} -->
            <Tooltip text={networkAccessTooltip} position="left" delay={0} multiline>
                <div class="led-target" role="img" aria-label={networkAccessTooltip}>
                    <div class="led-dot network-access" class:active={networkAccessActive}></div>
                </div>
            </Tooltip>
            <Tooltip text={blockedRequestTooltip} position="left" delay={0} multiline>
                <div class="led-target" role="img" aria-label={blockedRequestTooltip}>
                    <div class="led-dot blocked-request" class:active={blockedRequestActive}></div>
                </div>
            </Tooltip>
            <Tooltip text="Mocked activation" position="left" delay={0}>
                <div class="led-target" role="img" aria-label="Mocked activation">
                    <div class="led-dot mocked-activation" class:active={mockedActivationActive}></div>
                </div>
            </Tooltip>
            <Tooltip text={permissionRequestTooltip} position="left" delay={0} multiline>
                <div class="led-target" role="img" aria-label={permissionRequestTooltip}>
                    <div class="led-dot permission-request" class:active={permissionRequestActive}></div>
                </div>
            </Tooltip>
            <Tooltip text="Agent and MCP activity" position="left" delay={0}>
                <div class="led-target" role="img" aria-label="Agent and MCP activity">
                    <div class="led-dot agent-activity" use:flashAgentActivity></div>
                </div>
            </Tooltip>
        {/if}
    </div>
    <!-- class:drag-enabled={isDragEnabled} -->
</div>

{#if appearanceMenu}
    {#key appearanceMenu}
        <AppearanceContextMenu menu={appearanceMenu}
            label={appearanceMenu.sidebarName ? 'Sidebar' : 'Appearance'}
            items={appearanceMenu.sidebarName ? [
                { id: 'additional-sidebar', label: 'Open as additional sidebar', action: () => openAdditionalSidebar(appearanceMenu.sidebarName), disabled: openSidebars.has(appearanceMenu.sidebarName) }
            ] : appearanceMenu.area === 'status-lights' ? [
                { id: 'status-lights', label: 'Show Status Lights', actionLabel: true, checked: statusLightsEnabled, toggle: toggleStatusLights }
            ] : appearanceMenu.area === 'right-toolbar' ? [
                { id: 'right-autohide', label: 'Autohide Right Toolbar', actionLabel: true, checked: rightToolbarAutohide, toggle: toggleRightToolbarAutohide }
            ] : [
                { id: 'tab-autohide', label: 'Autohide Tab Sidebar', actionLabel: true, checked: !tabSidebarVisible, toggle: toggleTabSidebar },
                { id: 'header-navigation', label: 'Navigation in Header', checked: showNavigationToolbar, toggle: toggleShowNavigationToolbar },
                { id: 'sidebar-url', label: 'URL Bar in Sidebar', checked: showSidebarUrl, toggle: toggleShowSidebarUrl }
            ]}
            onHide={() => appearanceMenu = null} />
    {/key}
{/if}

<div class="drag-handle-bottom" class:drag-enabled={isDragEnabled}></div>

<PermissionToasts visible={!openSidebars.has('resources')} pendingCards={pendingPermissionCards} {headerPartOfMain} sidebarWidth={rightSidebarWidth} onOpenResources={switchToResources} />

{#if openSidebars.size > 0}
    <div class="sidebar-container" 
         class:window-controls-overlay={headerPartOfMain}
         class:no-transitions={isWindowResizing}
         class:resizing-pinned-frames={isResizingPinnedFrames}
         style="--sidebar-width: {rightSidebarWidth}px; --sidebar-count: {openSidebars.size}; --space-taken: {spaceTaken}px;">
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <div class="resize-handle resize-handle-left" 
             class:active={isResizingSidebar}
             role="separator"
             aria-orientation="vertical"
             aria-label="Resize sidebar"
             onmousedown={startResizeSidebar}
             title="Drag to resize sidebar"></div>
        {#each [...openSidebars].reverse() as sidebarName (sidebarName)}
        {@const switchToResources = () => switchToSidebar('resources', sidebarName)}
        {@const switchToSettings = () => switchToSidebar('settings', sidebarName)}
        {@const switchToUserMods = () => switchToSidebar('userMods', sidebarName)}
        {@const switchToActivity = () => switchToSidebar('activity', sidebarName)}
        {@const switchToAIAgent = () => switchToSidebar('aiAgent', sidebarName)}
        {@const switchToDevTools = () => switchToSidebar('devTools', sidebarName)}
        {#if sidebarName === 'resources'}
            <div class="sidebar-panel" class:new-panel={openSidebars.has('resources') && !prevOpenSidebars.has('resources') && !isSwitchingSidebars && !isWindowResizing}>
                <Resources
                    onClose={() => closeSidebar('resources')}        {requestedResources}
                    {openSidebars}
                    {switchToResources} 
                    {switchToSettings}
                    {switchToUserMods}
                    {switchToActivity}
                    switchToAgent={switchToAIAgent}
                    {switchToDevTools}
                    {devModeEnabled} />
            </div>
        {/if}
        
        {#if sidebarName === 'activity'}
            <div class="sidebar-panel" class:new-panel={openSidebars.has('activity') && !prevOpenSidebars.has('activity') && !isSwitchingSidebars && !isWindowResizing}>
                <Activity onClose={() => closeSidebar('activity')}
                         {openSidebars}
                         {switchToResources} 
                         {switchToSettings}
                         {switchToUserMods}
                         {switchToActivity}
                         switchToAgent={switchToAIAgent}
                         {switchToDevTools}
                         {devModeEnabled} />
            </div>
        {/if}
        
        {#if sidebarName === 'userMods'}
            <div class="sidebar-panel" class:new-panel={openSidebars.has('userMods') && !prevOpenSidebars.has('userMods') && !isSwitchingSidebars && !isWindowResizing}>
                <UserMods onClose={() => closeSidebar('userMods')} 
                         {openSidebars}
                         {switchToResources} 
                         {switchToSettings}
                         {switchToUserMods}
                         {switchToActivity}
                         switchToAgent={switchToAIAgent}
                         {switchToDevTools}
                         {devModeEnabled}
                         {userMods}
                         onUpdateUserMods={updateUserMods}
                         currentTab={data.docs[data.spaceMeta.activeTabId]} />
            </div>
        {/if}
        
        {#if sidebarName === 'aiAgent'}
            <div class="sidebar-panel" class:new-panel={openSidebars.has('aiAgent') && !prevOpenSidebars.has('aiAgent') && !isSwitchingSidebars && !isWindowResizing}>
                <AgentSidebar onClose={() => closeSidebar('aiAgent')} 
                         {openSidebars}
                         {switchToResources} 
                         {switchToSettings}
                         {switchToUserMods}
                         {switchToActivity}
                         {switchToAIAgent}
                         {switchToDevTools}
                         {devModeEnabled}
                         viewMode={data.ui.viewMode}
                         currentTab={data.docs[data.spaceMeta.activeTabId]}
                         currentGroup={data.getTabGroup()}
                         bind:conv={agentEnabled} />
            </div>
        {/if}
        
        {#if sidebarName === 'settings'}
            <div class="sidebar-panel" class:new-panel={openSidebars.has('settings') && !prevOpenSidebars.has('settings') && !isSwitchingSidebars && !isWindowResizing}>
                <Settings onClose={() => closeSidebar('settings')} 
                         {openSidebars}
                         {switchToResources} 
                         {switchToSettings}
                         {switchToUserMods}
                         {switchToActivity}
                         switchToAgent={switchToAIAgent}
                         {switchToDevTools}
                         {devModeEnabled}
                         {tabs}
                         closedTabs={data.closedTabs} />
            </div>
        {/if}
        
        {#if sidebarName === 'devTools'}
            <div class="sidebar-panel" class:new-panel={openSidebars.has('devTools') && !prevOpenSidebars.has('devTools') && !isSwitchingSidebars && !isWindowResizing}>
                <DevToolsSidebar onClose={() => closeSidebar('devTools')}
                                {openSidebars}
                                {switchToResources}
                                {switchToSettings}
                                {switchToUserMods}
                                {switchToActivity}
                                switchToAgent={switchToAIAgent}
                                {switchToDevTools}
                                {devModeEnabled}
                                {data}
                                currentSpaceId={data.spaceMeta.activeSpace} />
            </div>
        {/if}
        {/each}
    </div>
{/if}

{#if appsOverlayHasOpened}
    <div class="apps-overlay"
         hidden={!showAppsOverlay}
         style="--tab-sidebar-width: {tabSidebarVisible ? (customTabSidebarWidth || 263) : 0}px; --sidebar-width: {rightSidebarWidth}px;"
         role="dialog" 
         aria-label="All Apps"
         tabindex="-1"
         onmousedown={(e) => { if (e.target === e.currentTarget) closeAppsOverlay() }}>
        <div class="apps-overlay-content">
            <Apps bind:this={appsView} onClose={() => closeAppsOverlay()} />
        </div>
    </div>
{/if}

<TabDragIndicator />

{#if tabDrag.active && tabDrag.dragType !== 'divider' && (tabDrag.creating || data.docs[tabDrag.tabId])}
    {@const dragTab = tabDrag.creating ? { title: 'New Tab', url: 'about:newtab' } : data.docs[tabDrag.tabId]}
    {@const dragGroup = tabDrag.dragType === 'group' ? data.getTabGroup(tabDrag.tabId, tabDrag.sourceSpaceId) : null}
    <div class="tab-drag-preview" style="left: {tabDrag.mouseX - tabDrag.grabOffsetX}px; top: {tabDrag.mouseY - tabDrag.grabOffsetY}px; width: {tabDrag.previewWidth}px; height: {tabDrag.previewHeight}px;">
        {#if dragGroup}
            <TabGroupPreview group={dragGroup} groupId={dragGroup.id} active disabled />
            <span class="tab-drag-preview-count">{dragGroup.tabs.length}</span>
        {:else}
            <div class="favicon-wrapper">
                <Favicon tab={dragTab} />
            </div>
            <span class="tab-drag-preview-title">{getTabTitle(dragTab)}</span>
        {/if}
    </div>
{/if}

{#if tabDrag.active && tabDrag.dragType === 'divider'}
    {#if !tabDrag.indicator.visible}
        <div class="divider-drag-preview" style="left: {tabDrag.mouseX - tabDrag.grabOffsetX}px; top: {tabDrag.mouseY - tabDrag.grabOffsetY}px; width: {tabDrag.previewWidth}px; height: {tabDrag.previewHeight}px;">
            <div class="divider-drag-preview-line"></div>
        </div>
    {/if}
    {#if tabDrag.deleteZone}
        <div class="divider-drag-trash" style="left: {tabDrag.mouseX + 14}px; top: {tabDrag.mouseY + 12}px;" aria-label="Release to delete spacer">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0-1 14H6L5 6m5 4v7m4-7v7" />
            </svg>
        </div>
    {/if}
{/if}

{#if tabDrag.active && tabDrag.sidepinZone && !tabDrag.indicator.visible}
    {@const leftInset = tabSidebarVisible ? (customTabSidebarWidth || 263) : 0}
    {@const rightInset = rightSidebarWidth}
    <div class="sidepin-drop-overlay {tabDrag.sidepinZone}" style="--left-inset: {leftInset}px; --right-inset: {rightInset}px;">
        <div class="sidepin-drop-zone">
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                {#if tabDrag.sidepinZone === 'left'}
                    <rect x="3" y="3" width="7" height="18" rx="2" />
                    <rect x="14" y="3" width="7" height="18" rx="2" opacity="0.3" />
                {:else}
                    <rect x="3" y="3" width="7" height="18" rx="2" opacity="0.3" />
                    <rect x="14" y="3" width="7" height="18" rx="2" />
                {/if}
            </svg>
            <span>Pin {tabDrag.sidepinZone}</span>
        </div>
    </div>
{/if}

<style>
    @import "app.css";
    
    *:focus {
        outline: none;
    }
    
    :global(body.tab-dragging-active),
    :global(body.tab-dragging-active *) {
        cursor: grabbing !important;
        user-select: none !important;
    }
    
    /* Kill all hover by disabling pointer-events on non-dragging tabs + iframes */
    :global(body.tab-dragging-active .tab-container:not(.tab-dragging)),
    :global(body.tab-dragging-active .tab-item-container:not(.tab-dragging)),
    :global(body.tab-dragging-active iframe),
    :global(body.tab-dragging-active controlledframe) {
        pointer-events: none;
    }

    :global(body.tab-dragging-active :is(.new-tab-button-wrapper, .inline-new-tab-button-wrapper)),
    :global(body.tab-dragging-active :is(.new-tab-button-wrapper, .inline-new-tab-button-wrapper) *) {
        pointer-events: none !important;
    }

    :global(body.tab-dragging-active .new-tab-header-menu) {
        visibility: hidden !important;
        opacity: 0 !important;
    }

    .tab-drag-preview {
        position: fixed;
        z-index: 99999;
        pointer-events: none;
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 4px;
        background-color: rgb(50 50 50);
        border: 1px solid rgb(70 70 70);
        border-radius: 12px;
        box-sizing: border-box;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.5);
    }

    .divider-drag-preview {
        position: fixed;
        z-index: 99999;
        pointer-events: none;
        display: flex;
        align-items: center;
        padding: 0 16px;
    }

    .divider-drag-preview-line {
        width: 100%;
        height: 1px;
        background: rgb(255 255 255 / 50%);
    }

    .divider-drag-trash {
        position: fixed;
        z-index: 100000;
        width: 24px;
        height: 24px;
        display: grid;
        place-items: center;
        border-radius: 7px;
        background: rgb(50 50 50);
        color: rgb(235 235 235);
        box-shadow: 0 2px 10px rgb(0 0 0 / 40%);
        pointer-events: none;
    }

    .divider-drag-trash svg {
        width: 15px;
        height: 15px;
    }

    .tab-drag-preview-title {
        color: #e5e5e5;
        text-shadow: 0 0 0.3px currentColor;
        font-size: 13px;
        font-weight: 400;
        font-family: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif;
        -webkit-font-smoothing: subpixel-antialiased;
        text-rendering: optimizeLegibility;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        min-width: 0;
    }

    .tab-drag-preview-count {
        flex-shrink: 0;
        padding: 2px 6px;
        border-radius: 8px;
        background: rgb(255 255 255 / 10%);
        color: rgb(255 255 255 / 40%);
        font-size: 10px;
    }

    .tab-drag-preview :global(.favicon-wrapper) {
        opacity: 0.87;
        flex-shrink: 0;
    }

    .dev-color-badge {
        position: fixed;
        top: 10px;
        left: 10px;
        width: 75px;
        height: 20px;
        border-radius: 8px;
        z-index: 9999;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15);
        border: 1px solid rgba(255, 255, 255, 0.2);
        backdrop-filter: blur(2px);
        display: flex;
        align-items: center;
        justify-content: center;
    }
    
    .dev-color-text {
        font-size: 10px;
        font-weight: 500;
        color: white;
        text-shadow: 0 1px 2px rgba(0, 0, 0, 0.5);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .window-controls-container {
        position: fixed;
        top: calc(env(titlebar-area-y, 0px) + 8px);
        left: calc(env(titlebar-area-x, 0px) + 10px);
        display: flex;
        gap: 0px;
        z-index: 10000;
        -webkit-app-region: no-drag;
        user-select: none;
    }

    .window-control-btn {
        width: 24px;
        height: 30px;
        border: none;
        background: transparent;
        color: white;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        border-radius: 6px;
        padding-bottom: 8px;
        position: relative;
        margin-left: 1px;
    }

    .window-control-btn:first-child {
        margin-left: 0;
    }

    .window-control-btn > svg {
        opacity: 0.7;
        transition: opacity 0.2s ease;
        width: 14px;
        height: 14px;
    }

    .window-control-btn:hover > svg {
        opacity: 1;
    }

    .focus-mode .window-control-btn > svg {
        opacity: 0.34;
    }

    header.focus-mode:hover .window-control-btn > svg {
        opacity: 0.7;
    }

    .window-positioning-menu {
        position: absolute;
        top: 100%;
        left: 0;
        transform: translateY(-10px);
        background: rgba(0, 0, 0, 0.95);
        backdrop-filter: blur(12px);
        border: 1px solid rgba(255, 255, 255, 0.1);
        border-radius: 8px;
        padding: 8px;
        opacity: 0;
        visibility: hidden;
        display: none;
        flex-direction: column;
        gap: 4px;
        white-space: nowrap;
        z-index: 10001;
        min-width: 160px;
        transition: none;
    }

    .window-control-btn.maximize:hover .window-positioning-menu {
        display: flex;
        animation: menuDelayedShow 0.3s ease forwards;
        animation-delay: 1200ms;
    }

    header.window-background .window-control-btn.maximize:hover .window-positioning-menu {
        display: none;
    }

    @keyframes menuDelayedShow {
        0% {
            opacity: 0;
            visibility: hidden;
            transform: translateY(-10px);
        }
        100% {
            opacity: 1;
            visibility: visible;
            transform: translateY(0);
        }
    }

    .hover-menu {
        --menu-active-background: var(--menu-hover-background);
        --menu-active-hover-background: var(--menu-hover-background);
        --menu-active-color: var(--menu-color);
    }

    .hover-menu .menu-item {
        padding: 8px 10px;
        color: var(--menu-color);
        font: var(--menu-font);
        letter-spacing: -0.008em;
    }

    .hover-menu .menu-item.active:hover {
        color: var(--menu-color);
    }

    .hover-menu .menu-caption {
        padding: 8px 10px 6px;
        font-weight: 600;
        letter-spacing: 0.02em;
    }

    .hover-menu .settings-menu-version {
        color: var(--menu-muted-color);
        font-size: 10px;
        font-weight: 400;
        letter-spacing: 0;
    }

    .hover-menu .menu-icon-item :global(svg) {
        width: 16px;
        height: 16px;
    }

    .hover-menu .checkmark {
        color: var(--menu-color);
        font-size: 12px;
        font-weight: 600;
        line-height: 1;
    }

    .menu-item {
        padding: 6px 8px;
        color: rgba(255, 255, 255, 0.8);
        cursor: pointer;
        border-radius: 4px;
        font-size: 11px;
        transition: all 0.15s ease;
    }

    .menu-item:hover {
        background: var(--menu-hover-background);
        color: white;
    }

    @keyframes menuFadeIn {
        from {
            opacity: 0;
            transform: translateX(-50%) translateY(-4px);
        }
        to {
            opacity: 1;
            transform: translateX(-50%) translateY(0);
        }
    }

    .apps-overlay {
        border-top: 10px solid black;
        position: fixed;
        top: 35px;
        left: var(--tab-sidebar-width, 0px);
        right: var(--sidebar-width, 0px);
        bottom: 0;
        background: rgba(0, 0, 0, 0.8);
        backdrop-filter: blur(12px);
        z-index: 1002;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 70px 24px 24px;
    }

    .apps-overlay[hidden] {
        display: none;
    }

    .apps-overlay-content {
        container-type: inline-size;
        width: 67%;
        height: 67%;
        top: max(70px, calc((100% - min(67%, 1125px)) * 0.382));
        background: rgb(0, 0, 0);
        border: 1px solid rgba(255, 255, 255, 0.1);
        border-radius: 16px;
        overflow: hidden;
        box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
        position: absolute;
        overflow: visible;
        max-width: 1250px;
        max-height: 1125px;
    }

    @media (max-width: 760px) {
        .apps-overlay-content {
            width: calc(100% - 32px);
            height: min(67%, calc(100% - 94px));
        }
    }

    /* LED Indicator Array - positioned in hover sidebar */
    
    .led-indicator-array {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 8px 10px;
        align-items: center;
        position: fixed;
        min-width: 27px;
        min-height: 56px;
        box-sizing: border-box;
        -webkit-app-region: no-drag;
        right: 22px;
        bottom: 13px;
        transform: translateX(var(--sidebar-lights-shift, 0px));
        transition: transform var(--sidebar-slide-transition);
    }

    .led-target {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 17px;
        height: 11px;
        margin: -2px -5px;
        position: relative;
        flex-shrink: 0;
    }

    .led-target::before {
        /* Keep the same light hovered as the toolbar slides away from the pointer. */
        content: '';
        position: absolute;
        inset: 0 -16px 0 0;
    }

    .led-dot {
        width: 5px;
        height: 5px;
        border-radius: 50%;
        opacity: 0.17;
        transition: opacity 0.2s ease-in-out, box-shadow 0.2s ease-in-out;
        border: 1px solid rgba(255, 255, 255, 0.1);
        position: relative;
    }

    .led-dot::before {
        content: '';
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        width: 3px;
        height: 3px;
        border-radius: 50%;
        background: inherit;
        opacity: 0.8;
    }

    .led-dot.network-access {
        background: #10b981;
        border-color: #10b981;
    }

    .led-dot.blocked-request {
        background: #ef4444;
        border-color: #ef4444;
    }

    .led-dot.mocked-activation {
        background: #8b5cf6;
        border-color: #8b5cf6;
    }

    .led-dot.permission-request {
        background: #f59e0b;
        border-color: #f59e0b;
    }

    .led-dot.agent-activity {
        background: #5aaaff;
        border-color: #5aaaff;
    }

    .led-dot.active {
        opacity: 1;
        animation: ledGlow 0.3s ease-in-out;
    }

    .led-dot.network-access.active {
        box-shadow: 0 0 8px #10b981, 0 0 16px rgba(16, 185, 129, 0.5);
        animation: ledGlow 0.3s ease-in-out, networkFade 0.4s ease-in-out;
    }

    .led-dot.blocked-request.active {
        box-shadow: 0 0 8px #ef4444, 0 0 16px rgba(239, 68, 68, 0.5);
        animation: ledGlow 0.3s ease-in-out, blockedFade 0.4s ease-in-out;
    }

    .led-dot.mocked-activation.active {
        box-shadow: 0 0 8px #8b5cf6, 0 0 16px rgba(139, 92, 246, 0.5);
        animation: ledGlow 0.3s ease-in-out, mockedPulse 2s ease-in-out;
    }

    .led-dot.permission-request.active {
        box-shadow: 0 0 8px #f59e0b, 0 0 16px rgba(245, 158, 11, 0.5);
        animation: ledGlow 0.3s ease-in-out, permissionPulse 0.8s ease-in-out infinite;
    }

    @keyframes ledGlow {
        0% {
            transform: scale(1);
            opacity: 0.18;
        }
        50% {
            transform: scale(1.2);
            opacity: 1;
        }
        100% {
            transform: scale(1);
            opacity: 1;
        }
    }

    @keyframes networkFade {
        0% {
            opacity: 1;
        }
        70% {
            opacity: 1;
        }
        100% {
            opacity: 0.18;
        }
    }

    @keyframes blockedFade {
        0% {
            opacity: 1;
        }
        70% {
            opacity: 1;
        }
        100% {
            opacity: 0.18;
        }
    }

    @keyframes mockedPulse {
        0% {
            opacity: 1;
        }
        50% {
            opacity: 0.6;
        }
        100% {
            opacity: 0.18;
        }
    }

    @keyframes permissionPulse {
        0% {
            opacity: 1;
            transform: scale(1);
        }
        50% {
            opacity: 0.7;
            transform: scale(1.1);
        }
        100% {
            opacity: 1;
            transform: scale(1);
        }
    }

    .hibernation-icon {
        width: 16px;
        height: 16px;
        color: rgba(255, 255, 255, 0.7);
        flex-shrink: 0;
        margin-left: 8px;
    }

    .hovercard-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        width: 100%;
    }
</style>

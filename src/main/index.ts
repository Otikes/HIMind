import { app, shell, BrowserWindow, ipcMain, Menu, nativeImage, screen, Tray } from 'electron'
import { writeFileSync } from 'node:fs'
import { join, resolve as resolvePath } from 'node:path'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { AIClient } from '../core/ai-client'
import { ImageGenerationClient } from '../core/media/image-generation-client'
import { RPADevice } from '../core/rpa-device'
import {
  getLatestChatScreenshotComparison,
  setChatScreenshotComparisonListener,
  type ChatScreenshotComparisonLog
} from '../core/rpa/screenshot-log'
import { AppType } from '../core/rpa/types'
import { RuntimeHost } from '../core/runtime-host'
import { RuntimeLogEntry } from '../core/session-types'
import {
  createInitialWeChatChannelState,
  WeChatChannelSession
} from '../core/wechat-channel-session'
import {
  AppSettings,
  AppSettingsPatch,
  createDefaultModelServiceConfig,
  DEFAULT_MODEL_NAME,
  DEFAULT_SERVICE_BASE_URL,
  inheritModelServiceConfig,
  mergeSettings,
  ModelServiceKind,
  ModelServiceProtocolSetting,
  TextCompatibleProtocolSetting,
  withSchemaDefaults
} from './app-settings'
import {
  clearCharacterThreeViewImage,
  getCharacterStorageInfo,
  openCharacterStorageDirectory,
  pickCharacterThreeViewImage,
  readCharacterThreeViewPreview,
  revealCharacterThreeViewImage
} from './character-assets'
import {
  getDataRootInfo,
  migrateDataRootContents,
  openDataRootDirectory,
  pickDataRootDirectory,
  previewDataRootMigration,
  setConfiguredDataRootDirectory
} from './data-root'
import { checkAndRequestPermissions } from './permission'
import {
  BUNDLED_CHAT_PROVIDER_ID,
  getBundledChatProviderInstalledInfo,
  getBundledChatProviderManifestForUi,
  getInstalledProviderManifest,
  installProviderFromUrl,
  loadBundledChatProvider,
  loadInstalledProvider
} from './provider-bundle'
import {
  SkillEngineController,
  SkillPauseResult,
  SkillStartResult,
  startSkillServer,
  stopSkillServer
} from './skill-server'
import { installSafeMainProcessLogging } from './safe-main-logging'
import { AppStorage, createAppStorage } from './storage'

type EngineStatus = 'idle' | 'running' | 'error'

type WindowBounds = {
  x: number
  y: number
  width: number
  height: number
}

let storage: AppStorage | null = null
let runtime: RuntimeHost<ReturnType<typeof createInitialWeChatChannelState>> | null = null
let runtimeDevice: RPADevice | null = null
let engineStatus: EngineStatus = 'idle'
let mainWindow: BrowserWindow | null = null
let appTray: Tray | null = null
let isQuitting = false
let isMainWindowCollapsedToFloating = false
let mainWindowBoundsBeforeCollapse: Electron.Rectangle | null = null

type LoadedProviderResult = {
  provider: Awaited<ReturnType<typeof loadBundledChatProvider>>['provider']
}

const FLOATING_LOG_ROUTE = 'floating-log'
const MAIN_WINDOW_KEY = 'main'
const MAIN_WINDOW_DEFAULT_WIDTH = 560
const MAIN_WINDOW_DEFAULT_HEIGHT = 860
const MAIN_WINDOW_MIN_WIDTH = 520
const MAIN_WINDOW_MIN_HEIGHT = 820
const FLOATING_WINDOW_WIDTH = 380
const FLOATING_WINDOW_HEIGHT = 440

installSafeMainProcessLogging()
app.setName('HIMind')
app.setPath('userData', join(app.getPath('appData'), 'HIMind'))

function createMainWindow(): BrowserWindow {
  const initialWindowState = resolveInitialMainWindowState()

  mainWindow = new BrowserWindow({
    ...initialWindowState.bounds,
    minWidth: MAIN_WINDOW_MIN_WIDTH,
    minHeight: MAIN_WINDOW_MIN_HEIGHT,
    show: false,
    autoHideMenuBar: true,
    title: 'HIMind',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 12, y: 12 },
    backgroundColor: '#eef3f6',
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  if (initialWindowState.maximized) {
    mainWindow.maximize()
  }

  attachMainWindowStatePersistence(mainWindow)

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.on('minimize' as never, (event: Electron.Event) => {
    if (isQuitting) {
      return
    }

    const currentWindow = mainWindow
    if (!currentWindow || currentWindow.isDestroyed()) {
      return
    }

    event.preventDefault()

    if (
      isMainWindowCollapsedToFloating ||
      isWindowShowingRoute(currentWindow, FLOATING_LOG_ROUTE)
    ) {
      hideFloatingWindowToTray('minimize')
      return
    }

    collapseMainWindowToFloating('minimize')
  })

  mainWindow.on('focus', () => {})

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  installExternalLinkHandler(mainWindow)
  installWindowDiagnostics(mainWindow, 'main')
  loadRendererRoute(mainWindow)

  return mainWindow
}

function resolveInitialMainWindowState(): { bounds: WindowBounds; maximized: boolean } {
  const savedState = getStorage().windowState.get(MAIN_WINDOW_KEY)
  if (savedState && isVisibleOnAnyDisplay(savedState.bounds)) {
    return { bounds: savedState.bounds, maximized: savedState.isMaximized }
  }

  return {
    bounds: createDefaultMainWindowBounds(),
    maximized: false
  }
}

function createDefaultMainWindowBounds(): WindowBounds {
  const primaryDisplay = screen.getPrimaryDisplay()
  const workArea = primaryDisplay.workArea
  const safeMaxWidth = Math.max(MAIN_WINDOW_MIN_WIDTH, workArea.width - 48)
  const safeMaxHeight = Math.max(MAIN_WINDOW_MIN_HEIGHT, workArea.height - 48)
  const width = clamp(
    Math.round(workArea.width * 0.42),
    Math.min(MAIN_WINDOW_MIN_WIDTH, safeMaxWidth),
    Math.min(MAIN_WINDOW_DEFAULT_WIDTH, safeMaxWidth)
  )
  const height = clamp(
    Math.round(workArea.height * 0.88),
    Math.min(MAIN_WINDOW_MIN_HEIGHT, safeMaxHeight),
    Math.min(MAIN_WINDOW_DEFAULT_HEIGHT, safeMaxHeight)
  )

  return {
    width,
    height,
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: Math.round(workArea.y + (workArea.height - height) / 2)
  }
}

function isVisibleOnAnyDisplay(bounds: WindowBounds): boolean {
  const visibleWidth = Math.max(1, Math.round(bounds.width * 0.3))
  const visibleHeight = Math.max(1, Math.round(bounds.height * 0.3))
  const probeRect = {
    x: bounds.x + Math.round((bounds.width - visibleWidth) / 2),
    y: bounds.y + Math.round((bounds.height - visibleHeight) / 2),
    width: visibleWidth,
    height: visibleHeight
  }

  return screen.getAllDisplays().some((display) => rectanglesIntersect(display.workArea, probeRect))
}

function rectanglesIntersect(a: Electron.Rectangle, b: Electron.Rectangle): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}

function attachMainWindowStatePersistence(window: BrowserWindow): void {
  let saveTimeout: NodeJS.Timeout | null = null

  const saveState = () => {
    if (
      window.isDestroyed() ||
      isMainWindowCollapsedToFloating ||
      isWindowShowingRoute(window, FLOATING_LOG_ROUTE)
    ) {
      return
    }

    const bounds = window.isMaximized() ? window.getNormalBounds() : window.getBounds()
    getStorage().windowState.set(MAIN_WINDOW_KEY, bounds, window.isMaximized())
  }

  const scheduleSave = () => {
    if (saveTimeout) {
      clearTimeout(saveTimeout)
    }

    saveTimeout = setTimeout(() => {
      saveTimeout = null
      saveState()
    }, 150)
  }

  window.on('resize', scheduleSave)
  window.on('move', scheduleSave)
  window.on('maximize', saveState)
  window.on('unmaximize', saveState)
  window.on('close', () => {
    if (saveTimeout) {
      clearTimeout(saveTimeout)
      saveTimeout = null
    }
    saveState()
  })
}

function createTray(): Tray {
  if (appTray && !appTray.isDestroyed()) {
    return appTray
  }

  const trayIcon = nativeImage.createFromPath(icon)
  const resolvedIcon =
    process.platform === 'win32' ? trayIcon.resize({ width: 16, height: 16 }) : trayIcon

  appTray = new Tray(resolvedIcon)
  appTray.setToolTip('HIMind')
  appTray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: '显示窗口',
        click: () => {
          showCurrentWindow()
        }
      },
      {
        label: '返回主窗',
        click: () => {
          restoreMainWindow()
        }
      },
      { type: 'separator' },
      {
        label: '退出',
        click: () => {
          isQuitting = true
          app.quit()
        }
      }
    ])
  )
  appTray.on('click', () => {
    showCurrentWindow()
  })

  return appTray
}
function installExternalLinkHandler(window: BrowserWindow): void {
  window.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })
}

function installWindowDiagnostics(window: BrowserWindow, label: string): void {
  window.webContents.on('did-finish-load', () => {
    console.log(`[Window:${label}] did-finish-load ${window.webContents.getURL()}`)

    if (label === 'floating') {
      void window.webContents
        .executeJavaScript(
          `(() => ({
            title: document.title,
            href: location.href,
            bodyClass: document.body.className,
            rootChildren: document.getElementById('root')?.childElementCount ?? -1,
            hasFloatingApp: Boolean(document.querySelector('.floating-log-app')),
            htmlPreview: document.getElementById('root')?.innerHTML?.slice(0, 400) ?? ''
          }))()`,
          true
        )
        .then((result) => {
          console.log(`[Window:${label}] dom ${JSON.stringify(result)}`)
        })
        .catch((error) => {
          console.error(`[Window:${label}] dom-inspect-failed ${String(error)}`)
        })

      setTimeout(() => {
        if (window.isDestroyed()) {
          return
        }

        void window.webContents
          .capturePage()
          .then((image) => {
            const outputPath = join(app.getPath('temp'), 'himind-floating-debug.png')
            writeFileSync(outputPath, image.toPNG())
            console.log(`[Window:${label}] capture ${outputPath}`)
          })
          .catch((error) => {
            console.error(`[Window:${label}] capture-failed ${String(error)}`)
          })
      }, 800)
    }
  })

  window.webContents.on(
    'did-fail-load',
    (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      console.error(
        `[Window:${label}] did-fail-load ${JSON.stringify({
          errorCode,
          errorDescription,
          validatedURL,
          isMainFrame
        })}`
      )
    }
  )

  window.webContents.on('render-process-gone', (_event, details) => {
    console.error(`[Window:${label}] render-process-gone ${JSON.stringify(details)}`)
  })

  window.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    console.log(`[Window:${label}] console[${level}] ${sourceId}:${line} ${message}`)
  })
}

function loadRendererRoute(window: BrowserWindow, route = ''): void {
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    const baseUrl = process.env['ELECTRON_RENDERER_URL']
    const targetUrl = route ? `${baseUrl}?view=${encodeURIComponent(route)}` : baseUrl
    void window.loadURL(targetUrl)
    return
  }

  if (route) {
    void window.loadFile(join(__dirname, '../renderer/index.html'), {
      search: `view=${encodeURIComponent(route)}`
    })
    return
  }

  void window.loadFile(join(__dirname, '../renderer/index.html'))
}

function collapseMainWindowToFloating(reason: string): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return
  }

  if (!isMainWindowCollapsedToFloating) {
    mainWindowBoundsBeforeCollapse = mainWindow.getBounds()
  }

  isMainWindowCollapsedToFloating = true
  console.log(`[Window:main] collapse-to-floating ${reason}`)
  presentMainWindowAsFloating(mainWindow)
}

function restoreMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return
  }

  isMainWindowCollapsedToFloating = false

  clearFloatingWindowGlass(mainWindow)
  mainWindow.setIgnoreMouseEvents(false)
  mainWindow.setAlwaysOnTop(false)
  mainWindow.setSkipTaskbar(false)
  mainWindow.setMinimumSize(MAIN_WINDOW_MIN_WIDTH, MAIN_WINDOW_MIN_HEIGHT)

  if (mainWindowBoundsBeforeCollapse) {
    mainWindow.setBounds(mainWindowBoundsBeforeCollapse, false)
  } else {
    const savedState = getStorage().windowState.get(MAIN_WINDOW_KEY)
    if (savedState && isVisibleOnAnyDisplay(savedState.bounds)) {
      mainWindow.setBounds(savedState.bounds, false)
      if (savedState.isMaximized) {
        mainWindow.maximize()
      }
    }
  }

  if (isWindowShowingRoute(mainWindow, FLOATING_LOG_ROUTE)) {
    loadRendererRoute(mainWindow)
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore()
  }

  if (!mainWindow.isVisible()) {
    mainWindow.show()
  }

  mainWindow.focus()
  mainWindowBoundsBeforeCollapse = null
}

function showCurrentWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return
  }

  if (isMainWindowCollapsedToFloating) {
    presentMainWindowAsFloating(mainWindow)
    return
  }

  restoreMainWindow()
}

function nudgeFloatingLogWindow(window: BrowserWindow, width: number, height: number): void {
  if (window.isDestroyed()) {
    return
  }

  window.setContentSize(width + 1, height, false)
  setTimeout(() => {
    if (!window.isDestroyed()) {
      window.setContentSize(width, height, false)
      window.moveTop()
    }
  }, 60)
}

function presentMainWindowAsFloating(window: BrowserWindow): void {
  applyFloatingWindowGlass(window)
  window.setMinimumSize(320, 280)
  loadRendererRoute(window, FLOATING_LOG_ROUTE)
  window.setBounds(resolveFloatingWindowBounds(window), false)
  window.setSkipTaskbar(false)
  window.setAlwaysOnTop(false)
  window.setAlwaysOnTop(true, process.platform === 'darwin' ? 'floating' : 'screen-saver')
  window.setIgnoreMouseEvents(false)
  if (window.isMinimized()) {
    window.restore()
  }
  window.show()
  window.moveTop()
  window.focus()
  nudgeFloatingLogWindow(window, FLOATING_WINDOW_WIDTH, FLOATING_WINDOW_HEIGHT)
}

function hideFloatingWindowToTray(reason: string): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return
  }

  createTray()
  console.log(`[Window:main] hide-floating-to-tray ${reason}`)
  mainWindow.setSkipTaskbar(true)
  mainWindow.hide()
}

function resolveFloatingWindowBounds(window: BrowserWindow): Electron.Rectangle {
  const anchorDisplay = screen.getDisplayMatching(window.getBounds())
  const padding = 20

  return {
    x: Math.round(
      anchorDisplay.workArea.x + anchorDisplay.workArea.width - FLOATING_WINDOW_WIDTH - padding
    ),
    y: Math.round(
      anchorDisplay.workArea.y + anchorDisplay.workArea.height - FLOATING_WINDOW_HEIGHT - padding
    ),
    width: FLOATING_WINDOW_WIDTH,
    height: FLOATING_WINDOW_HEIGHT
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function isWindowShowingRoute(window: BrowserWindow, route: string): boolean {
  const currentUrl = window.webContents.getURL()
  return (
    currentUrl.includes(`view=${encodeURIComponent(route)}`) || currentUrl.endsWith(`#${route}`)
  )
}

function applyFloatingWindowGlass(window: BrowserWindow): void {
  if (process.platform === 'win32') {
    window.setBackgroundColor('#00000000')
    window.setOpacity(0.96)
    window.setBackgroundMaterial('acrylic')
    return
  }

  if (process.platform === 'darwin') {
    window.setOpacity(0.97)
    window.setVibrancy('under-window')
  }
}

function clearFloatingWindowGlass(window: BrowserWindow): void {
  if (process.platform === 'win32') {
    window.setBackgroundMaterial('none')
    window.setOpacity(1)
    window.setBackgroundColor('#eef3f6')
    return
  }

  if (process.platform === 'darwin') {
    window.setVibrancy(null)
    window.setOpacity(1)
  }
}

app.whenReady().then(async () => {
  electronApp.setAppUserModelId('com.himind.app')
  storage = createAppStorage(getDataRootInfo().databaseDirectory)
  createTray()

  await checkAndRequestPermissions()

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  registerIpcHandlers()
  setChatScreenshotComparisonListener((entry) => {
    broadcastScreenshotLog(entry)
  })
  startSkillServer(skillEngineController)
  createMainWindow()

  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      createMainWindow()
      return
    }

    restoreMainWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  isQuitting = true
  stopSkillServer()
  storage?.close()
  storage = null
})

function registerIpcHandlers(): void {
  ipcMain.handle('settings:getAll', async () => {
    return getStorage().settings.getAll()
  })

  ipcMain.handle('settings:set', async (_event, patch: AppSettingsPatch) => {
    const requestedDataRootDirectory = patch?.general?.dataRootDirectory?.trim()
    if (
      requestedDataRootDirectory &&
      !sameResolvedPath(requestedDataRootDirectory, getDataRootInfo().dataRootDirectory)
    ) {
      const info = setConfiguredDataRootDirectory(requestedDataRootDirectory)
      const current = storage
      storage = createAppStorage(info.databaseDirectory)
      current?.close()
    }

    const next = getStorage().settings.set(patch || {})
    return { success: true, settings: next }
  })

  ipcMain.handle('dataRoot:getInfo', async () => {
    return getDataRootInfo()
  })

  ipcMain.handle('dataRoot:previewMigration', async (_event, targetDirectory?: string) => {
    try {
      return {
        success: true,
        preview: await previewDataRootMigration(readString(targetDirectory))
      }
    } catch (error: unknown) {
      return { success: false, error: toErrorMessage(error) }
    }
  })

  ipcMain.handle('dataRoot:pickDirectory', async (event) => {
    const ownerWindow = BrowserWindow.fromWebContents(event.sender)
    return await pickDataRootDirectory(ownerWindow)
  })

  ipcMain.handle('dataRoot:applyDirectory', async (_event, payload?: unknown) => {
    try {
      const input = isRecord(payload) ? payload : {}
      const targetDirectory = readString(input.targetDirectory)
      const migrateExistingData = Boolean(input.migrateExistingData)
      const preview = await previewDataRootMigration(targetDirectory)

      if (migrateExistingData && preview.hasExistingData) {
        await migrateDataRootContents(preview.source, preview.target)
      }

      const info = setConfiguredDataRootDirectory(targetDirectory)
      const current = storage
      storage = createAppStorage(info.databaseDirectory)
      current?.close()

      return { success: true, info, migrated: migrateExistingData && preview.hasExistingData }
    } catch (error: unknown) {
      return { success: false, error: toErrorMessage(error) }
    }
  })

  ipcMain.handle('dataRoot:openDirectory', async () => {
    return await openDataRootDirectory()
  })

  ipcMain.handle('character:getStorageInfo', async () => {
    return getCharacterStorageInfo()
  })

  ipcMain.handle('character:pickThreeViewImage', async (event) => {
    try {
      const ownerWindow = BrowserWindow.fromWebContents(event.sender)
      const result = await pickCharacterThreeViewImage(ownerWindow)
      return { success: true, ...result }
    } catch (error: unknown) {
      return { success: false, error: toErrorMessage(error) }
    }
  })

  ipcMain.handle('character:clearThreeViewImage', async () => {
    try {
      await clearCharacterThreeViewImage()
      return { success: true, ...getCharacterStorageInfo() }
    } catch (error: unknown) {
      return { success: false, error: toErrorMessage(error) }
    }
  })

  ipcMain.handle('character:openStorageDirectory', async () => {
    return await openCharacterStorageDirectory()
  })

  ipcMain.handle('character:revealThreeViewImage', async (_event, filePath?: unknown) => {
    return await revealCharacterThreeViewImage(readString(filePath))
  })

  ipcMain.handle('character:getThreeViewPreview', async (_event, filePath?: unknown) => {
    return await readCharacterThreeViewPreview(readString(filePath))
  })

  ipcMain.handle('provider:installFromUrl', async (_event, manifestUrl: string) => {
    try {
      const result = await installProviderFromUrl(manifestUrl)
      const current = getStorage().settings.getAll()
      getStorage().settings.set({
        chatProvider: {
          manifestUrl,
          installed: result.installed,
          config: withSchemaDefaults(result.manifest.configSchema, current.chatProvider.config)
        }
      })

      return {
        success: true,
        installed: result.installed,
        manifest: result.manifest
      }
    } catch (error: unknown) {
      return { success: false, error: toErrorMessage(error) }
    }
  })

  ipcMain.handle('provider:getInstalled', async () => {
    const settings = getStorage().settings.getAll()

    if (settings.chatProvider.installed) {
      const manifest = await getInstalledProviderManifest(settings.chatProvider.installed)
      return {
        installed: settings.chatProvider.installed,
        manifest,
        isBuiltinDefault: false
      }
    }

    const installed = await getBundledChatProviderInstalledInfo()
    const manifest = await getBundledChatProviderManifestForUi()
    return {
      installed,
      manifest,
      isBuiltinDefault: true
    }
  })

  ipcMain.handle('engine:start', async (_event, config?: unknown) => {
    const result = await startEngineCore(config)
    if (result.ok) {
      return { success: true }
    }

    if (result.reason !== 'already_running') {
      setEngineStatus('error')
    }

    return { success: false, error: result.message || result.reason }
  })

  ipcMain.handle('engine:stop', async (_event, reason?: string) => {
    const result = await stopEngineCore(reason || 'ipc_stop')
    if (result.ok) {
      return { success: true }
    }

    return { success: false, error: result.message || result.reason }
  })

  ipcMain.handle('engine:status', async () => {
    return {
      running: runtime?.isRunning() ?? false,
      status: engineStatus
    }
  })

  ipcMain.handle('window:restoreMain', async () => {
    restoreMainWindow()
    return { success: true }
  })

  ipcMain.handle('window:hideFloatingLog', async () => {
    hideFloatingWindowToTray('ipc_hide')
    return { success: true }
  })

  ipcMain.handle('system:getCursorPosition', async () => {
    const logical = screen.getCursorScreenPoint()
    const display = screen.getDisplayMatching({
      x: logical.x,
      y: logical.y,
      width: 1,
      height: 1
    })
    const scaleFactor = display?.scaleFactor || 1
    const action =
      process.platform === 'win32'
        ? {
            x: Math.round(logical.x * scaleFactor),
            y: Math.round(logical.y * scaleFactor)
          }
        : {
            x: Math.round(logical.x),
            y: Math.round(logical.y)
          }

    return {
      x: action.x,
      y: action.y,
      action,
      logical: {
        x: Math.round(logical.x),
        y: Math.round(logical.y)
      },
      scaleFactor
    }
  })

  ipcMain.handle('engine:updateConfig', async (_event, config?: unknown) => {
    const settings = resolveSettings(config)
    const visionConfig = settings.modelServices.vision

    if (runtimeDevice) {
      runtimeDevice.setCoordinateConfig(settings.general.coordinateConfig)
      runtimeDevice.setVisionConfig({
        apiKey: visionConfig.apiKey,
        model: visionConfig.defaultModel,
        baseURL: visionConfig.baseURL,
        useFullEndpoint: visionConfig.useFullEndpoint,
        protocol: toTextCompatibleProtocol(visionConfig.protocol, settings.vision.protocol),
        authMode: visionConfig.authMode
      })
      runtimeDevice.setAppType(settings.appType)
    }

    if (runtime) {
      runtime.updateAppType(settings.appType)
    }

    if (runtime?.isRunning()) {
      try {
        const loadedProvider = await createProviderFromSettings(settings)
        runtime.updateProvider(loadedProvider.provider)
      } catch (error: unknown) {
        return { success: false, error: toErrorMessage(error) }
      }
    }

    return { success: true }
  })

  ipcMain.handle('engine:testConnection', async (_event, config?: unknown) => {
    const rawConfig = isRecord(config) ? config : {}
    const kind = readModelServiceKind(rawConfig.kind)
    const allModelServices = getStorage().settings.getAll().modelServices
    const fallback = allModelServices[kind] || allModelServices.vision
    const apiKey = readString(rawConfig.apiKey, fallback.apiKey)
    const model =
      readString(rawConfig.defaultModel) ||
      readString(rawConfig.model) ||
      fallback.defaultModel ||
      DEFAULT_MODEL_NAME
    const baseURL = readString(rawConfig.baseURL, fallback.baseURL || DEFAULT_SERVICE_BASE_URL)
    const useFullEndpoint = readBoolean(rawConfig.useFullEndpoint, fallback.useFullEndpoint)
    const authMode = readStringSetting(rawConfig.authMode, fallback.authMode || 'auto')

    if (kind === 'image') {
      const protocol = toModelServiceProtocol(rawConfig.protocol, fallback.protocol)
      const client = new ImageGenerationClient(
        createDefaultModelServiceConfig({
          vendor: readString(rawConfig.vendor, fallback.vendor),
          apiKey,
          defaultModel: model,
          models: [model],
          baseURL,
          useFullEndpoint,
          protocol,
          authMode
        })
      )

      return client.testConnection()
    }

    const protocol = toTextCompatibleProtocol(rawConfig.protocol, settingsVisionProtocol(fallback))
    const client = new AIClient({
      apiKey,
      model,
      baseURL,
      useFullEndpoint,
      protocol,
      authMode
    })

    return client.testConnection()
  })

  ipcMain.handle('engine:getRecentLogs', async (_event, limit?: number) => {
    return getStorage().runtimeHistory.getRecentLogs(limit).reverse()
  })

  ipcMain.handle('engine:getLatestScreenshotLog', async () => {
    return getLatestChatScreenshotComparison()
  })
}

async function startEngineCore(rawConfig?: unknown): Promise<SkillStartResult> {
  if (runtime?.isRunning()) {
    return { ok: false, reason: 'already_running', message: '引擎已在运行中' }
  }

  try {
    const settings = resolveSettings(rawConfig)
    const appType: AppType = settings.appType || 'wechat'
    const visionConfig = settings.modelServices.vision

    if (!visionConfig.apiKey) {
      return { ok: false, reason: 'no_vision_key', message: '请先填写视觉接口密钥' }
    }

    const loadedProvider = await createProviderFromSettings(settings)

    const device = new RPADevice()
    device.setAppType(appType)
    device.setCoordinateConfig(settings.general.coordinateConfig)
    device.setVisionConfig({
      apiKey: visionConfig.apiKey,
      model: visionConfig.defaultModel || DEFAULT_MODEL_NAME,
      baseURL: visionConfig.baseURL || DEFAULT_SERVICE_BASE_URL,
      useFullEndpoint: visionConfig.useFullEndpoint,
      protocol: toTextCompatibleProtocol(visionConfig.protocol, settings.vision.protocol),
      authMode: visionConfig.authMode || 'auto'
    })

    const channel = new WeChatChannelSession(device)
    const initialState = createInitialWeChatChannelState()
    const session = getStorage().runtimeHistory.createSession(appType, initialState)

    const runtimeInstance = new RuntimeHost({
      appType,
      channel,
      provider: loadedProvider.provider,
      initialState,
      onLog: (entry) => {
        getStorage().runtimeHistory.appendLog(session.id, entry)
        broadcastRuntimeLog(entry)
      },
      onStateChange: ({ appType: nextAppType, state }) => {
        getStorage().runtimeHistory.updateSessionState(session.id, nextAppType, state)
      },
      onSessionStop: ({ reason }) => {
        getStorage().runtimeHistory.finishSession(session.id, reason)

        if (runtime === runtimeInstance) {
          runtime = null
        }
        if (runtimeDevice === device) {
          runtimeDevice = null
        }

        setEngineStatus(resolveStopStatus(reason))
      }
    })

    runtime = runtimeInstance
    runtimeDevice = device

    void runtimeInstance.startSession().catch((error: unknown) => {
      console.error('[Main] Runtime session error:', error)
    })

    setEngineStatus('running')

    return { ok: true }
  } catch (error: unknown) {
    return {
      ok: false,
      reason: 'engine_failed',
      message: toErrorMessage(error)
    }
  }
}

async function createProviderFromSettings(settings: AppSettings): Promise<LoadedProviderResult> {
  const visionConfig = settings.modelServices.vision
  const chatConfig = inheritModelServiceConfig(settings.modelServices.chat, visionConfig)
  const imageConfig = {
    ...settings.modelServices.image,
    apiKey: settings.modelServices.image.apiKey || chatConfig.apiKey,
    baseURL: settings.modelServices.image.baseURL || chatConfig.baseURL,
    useFullEndpoint: settings.modelServices.image.useFullEndpoint,
    authMode: settings.modelServices.image.authMode || chatConfig.authMode
  }

  if (!settings.chatProvider.installed) {
    return await loadBundledChatProvider({
      apiKey: chatConfig.apiKey,
      model: chatConfig.defaultModel || DEFAULT_MODEL_NAME,
      baseURL: chatConfig.baseURL,
      useFullEndpoint: chatConfig.useFullEndpoint,
      protocol: toTextCompatibleProtocol(chatConfig.protocol, settings.vision.protocol),
      authMode: chatConfig.authMode,
      systemPrompt:
        settings.roleConfig.chatSystemPrompt || settings.chatProvider.config?.systemPrompt || '',
      imageSystemPrompt: settings.roleConfig.imageSystemPrompt || '',
      imageService: imageConfig,
      characterProfile: settings.characterProfile
    })
  }

  const installedManifest = await getInstalledProviderManifest(settings.chatProvider.installed)
  const isBundledProvider = settings.chatProvider.installed.id === BUNDLED_CHAT_PROVIDER_ID
  const required = (installedManifest?.configSchema?.required || []).filter(
    (key) => !(isBundledProvider && key === 'apiKey')
  )
  const missing = required.find((key) => {
    const value = settings.chatProvider.config?.[key]
    return value === undefined || value === null || value === ''
  })

  if (missing) {
    throw new Error(`缺少必填配置: ${missing}`)
  }

  const effectiveConfig = isBundledProvider
    ? {
        ...settings.chatProvider.config,
        apiKey: chatConfig.apiKey,
        model: settings.chatProvider.config?.model || chatConfig.defaultModel,
        baseURL: chatConfig.baseURL,
        useFullEndpoint: chatConfig.useFullEndpoint,
        protocol: toTextCompatibleProtocol(chatConfig.protocol, settings.vision.protocol),
        authMode: chatConfig.authMode,
        systemPrompt:
          settings.chatProvider.config?.systemPrompt || settings.roleConfig.chatSystemPrompt || '',
        imageSystemPrompt: settings.roleConfig.imageSystemPrompt || '',
        imageService: imageConfig,
        characterProfile: settings.characterProfile
      }
    : settings.chatProvider.config

  return await loadInstalledProvider(settings.chatProvider.installed, effectiveConfig)
}

async function stopEngineCore(stopReason: string): Promise<SkillPauseResult> {
  runtimeDevice?.cancelPendingActions(stopReason)

  if (!runtime?.isRunning()) {
    return { ok: false, reason: 'not_running', message: '引擎未运行' }
  }

  try {
    await runtime.stopSession(stopReason)
    return { ok: true }
  } catch (error: unknown) {
    return {
      ok: false,
      reason: 'pause_failed',
      message: toErrorMessage(error)
    }
  }
}

function broadcastRuntimeLog(entry: RuntimeLogEntry): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('engine:log', entry)
    }
  }
}

function broadcastScreenshotLog(entry: ChatScreenshotComparisonLog): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('engine:screenshotLog', entry)
    }
  }
}

function setEngineStatus(status: EngineStatus): void {
  engineStatus = status

  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('engine:state', { status })
    }
  }
}

function resolveStopStatus(reason?: string): EngineStatus {
  switch (reason) {
    case 'bootstrap_failed':
    case 'runtime_error':
    case 'start_failed':
    case 'chat_entrance_unverified':
      return 'error'
    default:
      return 'idle'
  }
}

function resolveSettings(rawConfig?: unknown): AppSettings {
  const current = getStorage().settings.getAll()
  if (!isRecord(rawConfig)) {
    return current
  }

  return mergeSettings(current, rawConfig as AppSettingsPatch)
}

function getStorage(): AppStorage {
  if (!storage) {
    throw new Error('SQLite storage is not initialized yet')
  }

  return storage
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function readString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function readBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function readStringSetting<T extends string>(value: unknown, fallback: T): T {
  return typeof value === 'string' ? (value as T) : fallback
}

function toTextCompatibleProtocol(
  value: unknown,
  fallback: TextCompatibleProtocolSetting = 'auto'
): TextCompatibleProtocolSetting {
  switch (value) {
    case 'openai-chat':
    case 'openai-responses':
    case 'anthropic-messages':
    case 'gemini-generate-content':
    case 'auto':
      return value
    default:
      return fallback
  }
}

function toModelServiceProtocol(
  value: unknown,
  fallback: ModelServiceProtocolSetting = 'auto'
): ModelServiceProtocolSetting {
  switch (value) {
    case 'openai-chat':
    case 'openai-responses':
    case 'anthropic-messages':
    case 'gemini-generate-content':
    case 'openai-images':
    case 'openai-audio-transcriptions':
    case 'openai-audio-speech':
    case 'custom-media-http':
    case 'auto':
      return value
    default:
      return fallback
  }
}

function settingsVisionProtocol(config: { protocol?: unknown }): TextCompatibleProtocolSetting {
  return toTextCompatibleProtocol(config.protocol, 'auto')
}

function readModelServiceKind(value: unknown): ModelServiceKind {
  switch (value) {
    case 'vision':
    case 'chat':
    case 'image':
    case 'video':
    case 'audio':
      return value
    default:
      return 'vision'
  }
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function sameResolvedPath(left: string, right: string): boolean {
  const normalizedLeft = resolvePath(left)
  const normalizedRight = resolvePath(right)
  return process.platform === 'win32'
    ? normalizedLeft.toLowerCase() === normalizedRight.toLowerCase()
    : normalizedLeft === normalizedRight
}

const skillEngineController: SkillEngineController = {
  start: () => startEngineCore(),
  pause: () => stopEngineCore('skill_pause'),
  isRunning: () => runtime?.isRunning() ?? false
}

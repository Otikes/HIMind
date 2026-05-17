import { intToRGBA, Jimp } from 'jimp'
import { desktopCapturer } from 'electron'
import { clearWechatWindowInfoCache, getWindowInfo, getWechatWindowInfo } from './window-utils'
import { AppType } from './types'
import { publishChatScreenshotDataUrl } from './screenshot-log'

interface ScreenshotCache {
  screenshotBase64: string
  nativeImage: Electron.NativeImage
  bounds: { x: number; y: number; width: number; height: number }
  display: {
    id: number
    bounds: { x: number; y: number; width: number; height: number }
    scaleFactor: number
  }
  timestamp: number
}

const screenshotCache = new Map<string, ScreenshotCache>()
const screenshotPendingPromises = new Map<string, Promise<ScreenshotCache | null>>()
const SCREENSHOT_CACHE_DURATION = 100 // 100ms

function isValidCropArea(crop?: { x: number; y: number; width: number; height: number }): boolean {
  if (!crop) return true
  return (
    Number.isFinite(crop.x) &&
    Number.isFinite(crop.y) &&
    Number.isFinite(crop.width) &&
    Number.isFinite(crop.height) &&
    crop.width > 1 &&
    crop.height > 1
  )
}

function getCropHash(crop?: { x: number; y: number; width: number; height: number }): string {
  if (!crop) return 'no-crop'
  return `${crop.x}-${crop.y}-${crop.width}-${crop.height}`
}

function getScreenshotCacheKey(
  displayId: number,
  crop?: { x: number; y: number; width: number; height: number },
  source = 'window'
): string {
  return `${source}-${displayId}-${getCropHash(crop)}`
}

export const takeWeChatScreenshot = async ({ wechatType = 'wechat' }: { wechatType: AppType }) => {
  try {
    const windowInfo = await getWindowInfo(wechatType, true)
    if (!windowInfo) return { success: false, error: '未找到应用窗口' }
    return {
      success: true,
      screenshot: windowInfo.screenshot,
      bounds: windowInfo.bounds,
      scaleFactor: windowInfo.scaleFactor
    }
  } catch (error: any) {
    return { success: false, error: error.message }
  }
}

export async function calculateRedDotPercentage(
  base64Image: string,
  onlyFirstQuadrant: boolean = false
): Promise<number | null> {
  try {
    const image = await Jimp.read(
      Buffer.from(base64Image.replace(/^data:image\/\w+;base64,/, ''), 'base64')
    )
    const { width, height } = image.bitmap
    const totalPixels = width * height
    if (totalPixels === 0) return null

    const centerX = width / 2
    const centerY = height / 2
    let redPixelCount = 0

    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) {
        if (onlyFirstQuadrant && (x <= centerX || y >= centerY)) continue
        const rgba = intToRGBA(image.getPixelColor(x, y))
        const { r, g, b, a } = rgba
        if (a > 128 && r > 150 && r > g * 1.5 && r > b * 1.5) redPixelCount++
      }
    }
    return (redPixelCount / totalPixels) * 100
  } catch {
    return null
  }
}

export async function captureWechatWindow(
  appType: AppType = 'wechat',
  crop?: { x: number; y: number; width: number; height: number },
  options?: { bypassCache?: boolean; allowScreenFallback?: boolean }
): Promise<any> {
  try {
    if (!isValidCropArea(crop)) {
      return { success: false, error: '截图区域无效' }
    }

    let windowCoreResult = await getWechatWindowInfo(appType)
    if (!windowCoreResult) return { success: false, error: '未找到窗口' }

    let { display, bounds } = windowCoreResult
    const cacheKey = getScreenshotCacheKey(display.id, crop, 'wechat-window')
    const bypassCache = options?.bypassCache === true

    if (!bypassCache) {
      const cached = screenshotCache.get(cacheKey)
      const now = Date.now()
      if (cached && now - cached.timestamp < SCREENSHOT_CACHE_DURATION) {
        const resultBounds = crop
          ? { x: bounds.x + crop.x, y: bounds.y + crop.y, width: crop.width, height: crop.height }
          : bounds
        console.log('[captureWechatWindow] 命中缓存:', {
          appType,
          cacheKey,
          ageMs: now - cached.timestamp,
          hasNativeImage: Boolean(cached.nativeImage),
          crop: crop || null
        })
        publishChatScreenshotDataUrl(cached.screenshotBase64)
        return {
          success: true,
          screenshotBase64: cached.screenshotBase64,
          nativeImage: cached.nativeImage,
          bounds: resultBounds,
          display: cached.display,
          timestamp: Date.now()
        }
      }

      const pendingPromise = screenshotPendingPromises.get(cacheKey)
      if (pendingPromise) {
        const pendingResult = await pendingPromise
        if (!pendingResult) return { success: false, error: '截图失败', display }
        publishChatScreenshotDataUrl(pendingResult.screenshotBase64)
        return {
          success: true,
          screenshotBase64: pendingResult.screenshotBase64,
          nativeImage: pendingResult.nativeImage,
          bounds: pendingResult.bounds,
          display: pendingResult.display
        }
      }
    }

    const capturePromise = (async (): Promise<ScreenshotCache | null> => {
      try {
        let captureSource: 'window' | 'screen' = 'window'
        let croppedNativeImage = await captureWechatWindowSource(windowCoreResult, crop)

        if (!croppedNativeImage) {
          clearWechatWindowInfoCache(appType)
          const refreshedWindowCore = await getWechatWindowInfo(appType, { forceRefresh: true })
          if (refreshedWindowCore) {
            windowCoreResult = refreshedWindowCore
            bounds = refreshedWindowCore.bounds
            display = refreshedWindowCore.display
            croppedNativeImage = await captureWechatWindowSource(refreshedWindowCore, crop)
          }
        }

        if (!croppedNativeImage && options?.allowScreenFallback === true) {
          console.warn('[captureWechatWindow] window source 不可用，回退到屏幕裁剪', {
            appType,
            crop: crop || null
          })
          captureSource = 'screen'
          croppedNativeImage = await captureWechatWindowFromScreen(windowCoreResult, crop)
        }

        if (!croppedNativeImage) return null

        const croppedScreenshot = croppedNativeImage.toDataURL()

        const resultBounds = crop
          ? { x: bounds.x + crop.x, y: bounds.y + crop.y, width: crop.width, height: crop.height }
          : bounds
        console.log('[captureWechatWindow] 截图几何:', {
          appType,
          source: captureSource,
          crop: crop || null,
          bounds: resultBounds,
          imageSize: croppedNativeImage.getSize(),
          display: {
            id: display.id,
            scaleFactor: display.scaleFactor,
            bounds: display.bounds
          }
        })
        const cacheResult: ScreenshotCache = {
          screenshotBase64: croppedScreenshot,
          nativeImage: croppedNativeImage,
          bounds: resultBounds,
          display,
          timestamp: Date.now()
        }
        screenshotCache.set(cacheKey, cacheResult)
        return cacheResult
      } catch (error) {
        console.error('Screenshot capture error:', error)
        return null
      } finally {
        screenshotPendingPromises.delete(cacheKey)
      }
    })()

    if (!bypassCache) {
      screenshotPendingPromises.set(cacheKey, capturePromise)
    }
    const captureResult = await capturePromise

    if (!captureResult) return { success: false, error: '截图失败', display }

    publishChatScreenshotDataUrl(captureResult.screenshotBase64)

    return {
      success: true,
      screenshotBase64: captureResult.screenshotBase64,
      nativeImage: captureResult.nativeImage,
      bounds: captureResult.bounds,
      display: captureResult.display
    }
  } catch (err: any) {
    return { success: false, error: err.message }
  }
}

async function getDesktopSources(
  options: Electron.SourcesOptions,
  timeoutMs = 5000
): Promise<Electron.DesktopCapturerSource[]> {
  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error('desktopCapturer timeout')), timeoutMs)
  })

  return (await Promise.race([
    desktopCapturer.getSources(options),
    timeoutPromise
  ])) as Electron.DesktopCapturerSource[]
}

async function captureWechatWindowSource(
  windowCoreResult: any,
  crop?: { x: number; y: number; width: number; height: number }
): Promise<Electron.NativeImage | null> {
  const { bounds, wechatWindow } = windowCoreResult
  const scaleFactor = windowCoreResult.display?.scaleFactor || 1
  const thumbnailSize = {
    width: Math.max(1, Math.round(bounds.width * scaleFactor)),
    height: Math.max(1, Math.round(bounds.height * scaleFactor))
  }

  const windowSources = await getDesktopSources({
    types: ['window'],
    thumbnailSize
  })

  const matchedSource = findWechatWindowSource(windowSources, wechatWindow)
  if (!matchedSource || matchedSource.thumbnail.isEmpty()) {
    console.warn('[captureWechatWindow] 未匹配到微信 window source', {
      hwnd: wechatWindow?.id,
      title: wechatWindow?.title,
      sourceCount: windowSources.length,
      sampleSources: windowSources.slice(0, 8).map((source) => ({
        id: source.id,
        name: source.name
      }))
    })
    return null
  }

  const sourceImage = matchedSource.thumbnail
  if (!crop) {
    return sourceImage
  }

  const sourceSize = sourceImage.getSize()
  const cropRect = {
    x: Math.round((crop.x / bounds.width) * sourceSize.width),
    y: Math.round((crop.y / bounds.height) * sourceSize.height),
    width: Math.round((crop.width / bounds.width) * sourceSize.width),
    height: Math.round((crop.height / bounds.height) * sourceSize.height)
  }

  return sourceImage.crop(clampImageCropRect(cropRect, sourceSize))
}

async function captureWechatWindowFromScreen(
  windowCoreResult: any,
  crop?: { x: number; y: number; width: number; height: number }
): Promise<Electron.NativeImage | null> {
  const {
    display,
    bounds,
    display: { scaleFactor }
  } = windowCoreResult
  const physicalWidth = Math.round(display.bounds.width * scaleFactor)
  const physicalHeight = Math.round(display.bounds.height * scaleFactor)

  const screenSources = await getDesktopSources({
    types: ['screen'],
    thumbnailSize: { width: physicalWidth, height: physicalHeight }
  })

  const matchedScreenSource =
    screenSources.find((source) => String(source.display_id) === String(display.id)) ||
    screenSources[0]
  if (!matchedScreenSource) return null

  let cropRect = {
    x: Math.round((bounds.x - display.bounds.x) * scaleFactor),
    y: Math.round((bounds.y - display.bounds.y) * scaleFactor),
    width: Math.round(bounds.width * scaleFactor),
    height: Math.round(bounds.height * scaleFactor)
  }

  if (crop) {
    const cropPhysical = {
      x: Math.round(crop.x * scaleFactor),
      y: Math.round(crop.y * scaleFactor),
      width: Math.round(crop.width * scaleFactor),
      height: Math.round(crop.height * scaleFactor)
    }
    cropRect = {
      x: Math.round(cropRect.x + cropPhysical.x),
      y: Math.round(cropRect.y + cropPhysical.y),
      width: cropPhysical.width,
      height: cropPhysical.height
    }
  }

  const sourceSize = matchedScreenSource.thumbnail.getSize()
  return matchedScreenSource.thumbnail.crop(clampImageCropRect(cropRect, sourceSize))
}

function findWechatWindowSource(
  sources: Electron.DesktopCapturerSource[],
  wechatWindow: any
): Electron.DesktopCapturerSource | null {
  const hwnd = String(wechatWindow?.id || '').trim()
  const hwndNumber = Number(hwnd)
  const hwndHex = Number.isFinite(hwndNumber) && hwndNumber > 0 ? hwndNumber.toString(16) : ''
  const title = normalizeWindowSourceText(wechatWindow?.title)
  const ownerName = normalizeWindowSourceText(wechatWindow?.owner?.name)
  const pathText = normalizeWindowSourceText(wechatWindow?.path)

  if (hwnd) {
    const byHandle = sources.find((source) => {
      const id = normalizeWindowSourceText(source.id)
      return id.includes(hwnd) || (hwndHex ? id.includes(hwndHex) : false)
    })
    if (byHandle) return byHandle
  }

  if (title) {
    const byExactTitle = sources.find((source) => normalizeWindowSourceText(source.name) === title)
    if (byExactTitle) return byExactTitle
  }

  const keywords = [title, ownerName, pathText, '微信', 'wechat', 'weixin']
    .filter(Boolean)
    .map(normalizeWindowSourceText)

  return (
    sources.find((source) => {
      const name = normalizeWindowSourceText(source.name)
      const id = normalizeWindowSourceText(source.id)
      return keywords.some((keyword) => keyword && (name.includes(keyword) || id.includes(keyword)))
    }) || null
  )
}

function normalizeWindowSourceText(value: unknown): string {
  return String(value || '')
    .trim()
    .toLowerCase()
}

function clampImageCropRect(
  crop: { x: number; y: number; width: number; height: number },
  size: { width: number; height: number }
): { x: number; y: number; width: number; height: number } {
  const x = Math.max(0, Math.min(crop.x, Math.max(0, size.width - 1)))
  const y = Math.max(0, Math.min(crop.y, Math.max(0, size.height - 1)))
  const width = Math.max(1, Math.min(crop.width, size.width - x))
  const height = Math.max(1, Math.min(crop.height, size.height - y))
  return { x, y, width, height }
}

/**
 * 截图 chatMainArea 区域，返回 NativeImage
 *
 * 从 LayoutCache 获取 chatMainArea.bbox → 计算 crop 区域 → 局部截图
 * 用于 diff 检测：对比前后两张 chatMainArea 截图判断是否有新消息
 */
export async function captureChatMainArea(appType: AppType): Promise<Electron.NativeImage | null> {
  try {
    // 延迟导入避免循环引用
    const { getLayoutCache, bboxToCropBounds } = await import('./vision-utils')

    const layout = getLayoutCache(appType)
    if (!layout?.chatMainArea?.bbox) {
      console.log('[captureChatMainArea] 未找到 chatMainArea 缓存')
      return null
    }

    const windowInfo = await getWindowInfo(appType, false)
    if (!windowInfo?.bounds) {
      console.log('[captureChatMainArea] 获取窗口信息失败')
      return null
    }

    // 从归一化 bbox (0-1000) 计算出 crop 区域（逻辑像素）
    const cropBounds = bboxToCropBounds(layout.chatMainArea.bbox, windowInfo.bounds)
    const crop = {
      x: cropBounds.x,
      y: cropBounds.y,
      width: cropBounds.width,
      height: cropBounds.height
    }

    if (!isValidCropArea(crop)) {
      console.log('[captureChatMainArea] crop 区域无效:', {
        appType,
        crop,
        bbox: layout.chatMainArea.bbox
      })
      return null
    }

    const screenshotResult = await captureWechatWindow(appType, crop, {
      allowScreenFallback: false
    })
    if (!screenshotResult.success) {
      console.log('[captureChatMainArea] 截图失败:', screenshotResult.error)
      return null
    }

    if (screenshotResult.nativeImage) {
      return screenshotResult.nativeImage
    }

    console.log('[captureChatMainArea] 截图结果无 nativeImage:', {
      appType,
      crop,
      keys: Object.keys(screenshotResult),
      hasScreenshotBase64: Boolean(screenshotResult.screenshotBase64)
    })
    return null
  } catch (error: any) {
    console.error('[captureChatMainArea] 异常:', error)
    return null
  }
}

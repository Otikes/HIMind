// src/core/rpa/has-unread.ts
// 未读消息检测 — 红点"两步走"
//
// Step 1: hasUnreadMessage — 粗检测
//   VLM 定位 chatEntranceArea → 局部 crop → 红点像素扫描 → percentage > 1%?
//
// Step 2: isChatContactUnread — 细检测
//   VLM 定位 firstContact → 局部 crop → 红点像素扫描 → percentage > 4%?
//   含边缘分析 + 自适应 crop 扩展重试

import { AIClient } from '../ai-client'
import { AppType } from './types'
import { captureWechatWindow, calculateRedDotPercentage } from './screenshot-utils'
import { getWindowInfo } from './window-utils'
import {
  getUnreadArea,
  getResolvedManualCoordinateLayout,
  getResolvedManualCoordinateLayoutSync,
  bboxToCropBounds,
  bboxToScreenCoords,
  parsePoints,
  pointToScreenCoords,
  getLayoutCache,
  BBox,
  LayoutAreaItem,
  Point
} from './vision-utils'

const IS_WINDOWS = process.platform === 'win32'

interface UnreadDetectOptions {
  forceRefresh?: boolean
  bypassScreenshotCache?: boolean
}

interface ChatEntranceSelectedOptions {
  bypassScreenshotCache?: boolean
}

// ── Step 1: 粗检测 ──

/**
 * 检测是否有未读消息
 *
 * 流程:
 * 1. 获取 chatEntranceArea（VLM 定位/缓存）
 * 2. 局部 crop 截图
 * 3. 红点像素扫描
 * 4. percentage > 1% → 有未读
 */
export async function hasUnreadMessage(
  aiClient: AIClient,
  appType: AppType,
  options: UnreadDetectOptions = {}
): Promise<{
  success: boolean
  hasUnread?: boolean
  percentage?: number
  chatEntranceArea?: { bbox: BBox; coordinates: [number, number] }
  error?: string
}> {
  const THRESHOLD = 0.45 // 0.45% 红点占比阈值

  try {
    console.log('[HasUnread] Step 1: 粗检测 — 检测聊天入口红点')

    const windowInfo = await getWindowInfo(appType, false)
    if (!windowInfo?.bounds) {
      return { success: false, error: '获取窗口信息失败' }
    }

    const manualLayout = await getResolvedManualCoordinateLayout(appType)
    if (manualLayout?.chatEntranceArea?.bbox) {
      const cropBounds = clampCropBounds(
        expandCropBounds(
          bboxToCropBounds(manualLayout.chatEntranceArea.bbox, windowInfo.bounds),
          windowInfo.bounds,
          { top: 0.16, right: 0.24, bottom: 0.12, left: 0.14 }
        ),
        windowInfo.bounds
      )

      const screenshotResult = await captureWechatWindow(appType, cropBounds, {
        bypassCache: options.bypassScreenshotCache
      })
      if (!screenshotResult.success || !screenshotResult.screenshotBase64) {
        return { success: false, error: screenshotResult.error || '局部截图失败' }
      }

      const percentage = await calculateRedDotPercentage(screenshotResult.screenshotBase64, true)
      if (percentage === null) {
        return { success: false, error: '红点计算失败' }
      }

      return {
        success: true,
        hasUnread: percentage >= THRESHOLD,
        percentage,
        chatEntranceArea: manualLayout.chatEntranceArea
      }
    }

    // 优先让 AI 直接在整窗截图里规划聊天气泡点击点，再换算成屏幕坐标点击。
    const aiEntrance = await findChatEntranceUnreadByAiPoint(aiClient, appType, windowInfo)
    if (aiEntrance) {
      console.log('[HasUnread] Step 1: AI 规划命中聊天入口点击点', {
        bbox: aiEntrance.bbox,
        coordinates: aiEntrance.coordinates
      })
      return {
        success: true,
        hasUnread: true,
        percentage: 100,
        chatEntranceArea: aiEntrance
      }
    }

    // AI 未返回可用点时，用固定栏位的红点像素扫描兜底，避免 VLM 把左上头像误判为聊天入口。
    const pixelEntrance = await findChatEntranceUnreadByPixelScan(appType, windowInfo)
    if (pixelEntrance) {
      console.log('[HasUnread] Step 1: 像素扫描命中聊天入口红点', {
        bbox: pixelEntrance.bbox,
        coordinates: pixelEntrance.coordinates
      })
      return {
        success: true,
        hasUnread: true,
        percentage: 100,
        chatEntranceArea: pixelEntrance
      }
    }

    // 1. 获取未读区域
    const unreadArea = await getUnreadArea(aiClient, appType, {
      forceRefresh: options.forceRefresh,
      requireFirstContact: false
    })
    if (!unreadArea.chatEntranceArea?.bbox) {
      return { success: false, error: '无法获取聊天入口区域' }
    }

    // 3. bbox → crop bounds
    const cropBounds = clampCropBounds(
      expandCropBounds(
        bboxToCropBounds(unreadArea.chatEntranceArea.bbox, windowInfo.bounds),
        windowInfo.bounds,
        { top: 0.1, right: 0.18, bottom: 0.08, left: 0.05 }
      ),
      windowInfo.bounds
    )

    // 4. 局部截图
    const screenshotResult = await captureWechatWindow(appType, cropBounds, {
      bypassCache: options.bypassScreenshotCache
    })
    if (!screenshotResult.success || !screenshotResult.screenshotBase64) {
      return { success: false, error: screenshotResult.error || '局部截图失败' }
    }

    // 5. 红点像素扫描（只扫第一象限=右上角）
    const percentage = await calculateRedDotPercentage(
      screenshotResult.screenshotBase64,
      true // onlyFirstQuadrant
    )

    if (percentage === null) {
      return { success: false, error: '红点计算失败' }
    }

    const hasUnread = percentage >= THRESHOLD

    console.log('[HasUnread] Step 1 结果:', {
      percentage: `${percentage.toFixed(2)}%`,
      threshold: `${THRESHOLD}%`,
      hasUnread
    })

    return {
      success: true,
      hasUnread,
      percentage,
      chatEntranceArea: unreadArea.chatEntranceArea
    }
  } catch (error: any) {
    console.error('[HasUnread] Step 1 失败:', error)
    return { success: false, error: error?.message || String(error) }
  }
}

/**
 * 点击聊天入口后的绿色选中态确认。
 *
 * 只围绕“聊天气泡图标”点击点做局部像素判断：选中态会出现大面积微信绿，
 * 未选中态只有灰色描边和红色角标。这个确认发生在继续扫描会话列表之前。
 */
export async function isChatEntranceSelected(
  _aiClient: AIClient | null,
  appType: AppType,
  coordinates: [number, number],
  options: ChatEntranceSelectedOptions = {}
): Promise<{
  success: boolean
  isSelected: boolean
  greenPercentage?: number
  crop?: { x: number; y: number; width: number; height: number }
  error?: string
}> {
  try {
    const windowInfo = await getWindowInfo(appType, false)
    if (!windowInfo?.bounds) {
      return { success: false, isSelected: false, error: '获取窗口信息失败' }
    }

    const screenshotResult = await captureWechatWindow(appType, undefined, {
      bypassCache: options.bypassScreenshotCache ?? true
    })
    if (!screenshotResult.success || !screenshotResult.screenshotBase64) {
      return {
        success: false,
        isSelected: false,
        error: screenshotResult.error || '截图失败'
      }
    }

    const { Jimp, intToRGBA } = await import('jimp')
    const buffer = Buffer.from(
      screenshotResult.screenshotBase64.replace(/^data:image\/\w+;base64,/, ''),
      'base64'
    )
    const image = await Jimp.read(buffer)
    const { width, height } = image.bitmap
    if (width <= 0 || height <= 0) {
      return { success: false, isSelected: false, error: '截图尺寸无效' }
    }

    const targetPixel = screenCoordsToImagePixel(
      coordinates,
      { width, height },
      screenshotResult,
      windowInfo
    )

    const cropSize = clampNumber(Math.round(Math.min(width, height) * 0.03), 48, 72)
    const crop = clampImageCrop(
      {
        x: Math.round(targetPixel.x - cropSize / 2),
        y: Math.round(targetPixel.y - cropSize / 2),
        width: cropSize,
        height: cropSize
      },
      { width, height }
    )

    const greenComponent = findDominantGreenComponent(image, crop, intToRGBA)
    const totalPixels = crop.width * crop.height
    const greenPercentage = greenComponent ? (greenComponent.count / totalPixels) * 100 : 0
    const cropCenter = {
      x: crop.x + crop.width / 2,
      y: crop.y + crop.height / 2
    }
    const componentCenterDistance = greenComponent
      ? Math.hypot(greenComponent.centerX - cropCenter.x, greenComponent.centerY - cropCenter.y)
      : Number.POSITIVE_INFINITY
    const isSelected = Boolean(
      greenComponent &&
      greenComponent.count >= 18 &&
      greenComponent.width >= 8 &&
      greenComponent.height >= 8 &&
      greenComponent.width <= crop.width &&
      greenComponent.height <= crop.height &&
      componentCenterDistance <= crop.width * 0.35
    )

    console.log('[HasUnread] 聊天入口绿色选中态检测:', {
      targetCoordinates: coordinates,
      targetPixel: {
        x: Number(targetPixel.x.toFixed(1)),
        y: Number(targetPixel.y.toFixed(1))
      },
      crop,
      greenComponent: greenComponent
        ? {
            count: greenComponent.count,
            bounds: [
              greenComponent.minX,
              greenComponent.minY,
              greenComponent.maxX,
              greenComponent.maxY
            ],
            width: greenComponent.width,
            height: greenComponent.height,
            center: [
              Number(greenComponent.centerX.toFixed(1)),
              Number(greenComponent.centerY.toFixed(1))
            ],
            centerDistance: Number(componentCenterDistance.toFixed(1))
          }
        : null,
      greenPercentage: `${greenPercentage.toFixed(2)}%`,
      threshold: {
        minComponentPixels: 18,
        maxCenterDistanceRatio: 0.35
      },
      isSelected,
      geometry: buildScreenshotGeometryLog(screenshotResult, { width, height }, windowInfo)
    })

    return {
      success: true,
      isSelected,
      greenPercentage,
      crop
    }
  } catch (error: any) {
    console.error('[HasUnread] 聊天入口绿色选中态检测失败:', error)
    return { success: false, isSelected: false, error: error?.message || String(error) }
  }
}

// ── Step 2: 细检测 ──

/**
 * 检测当前联系人是否有未读消息（细检测）
 *
 * 流程:
 * 1. 获取 firstContact（VLM 定位/缓存）
 * 2. 局部 crop 截图（调整为正方形）
 * 3. 红点像素扫描
 * 4. 边缘分析：如果红色像素触碰 crop 边缘，扩展重试
 * 5. percentage > 4% → 有未读
 */
export async function isChatContactUnread(
  aiClient: AIClient,
  appType: AppType,
  options: UnreadDetectOptions = {}
): Promise<{
  success: boolean
  isUnread?: boolean
  percentage?: number
  firstContact?: { bbox: BBox; coordinates: [number, number] }
  error?: string
}> {
  const THRESHOLD = 1.6 // 1.6% 红点占比阈值
  const NO_RED_THRESHOLD = 0.15 // 低于此值认为没有红点
  const MAX_RETRIES = 2
  const EXPAND_STEP = 0.1 // 每次扩展 10%

  try {
    console.log('[HasUnread] Step 2: 细检测 — 检测联系人头像红点')

    const windowInfo = await getWindowInfo(appType, false)
    if (!windowInfo?.bounds) {
      return { success: false, error: '获取窗口信息失败' }
    }

    // 先走确定性的红点像素扫描：它专门找“头像右上角红色数字/红点”，
    // 能避免 VLM 把最上方未读行下方的公众号/普通会话误当成点击目标。
    const pixelContact = await findTopUnreadContactByPixelScan(appType, windowInfo)
    if (pixelContact) {
      console.log('[HasUnread] Step 2: 像素扫描命中最靠上的未读会话', {
        bbox: pixelContact.bbox,
        coordinates: pixelContact.coordinates
      })
      return {
        success: true,
        isUnread: true,
        percentage: 100,
        firstContact: pixelContact
      }
    }

    const aiContact = await findTopUnreadContactByAiPoint(aiClient, appType, windowInfo)
    if (aiContact) {
      console.log('[HasUnread] Step 2: AI 兜底给出未读会话点击点', {
        bbox: aiContact.bbox,
        coordinates: aiContact.coordinates
      })
      return {
        success: true,
        isUnread: true,
        percentage: 100,
        firstContact: aiContact
      }
    }

    // 1. 获取未读区域
    const unreadArea = await getUnreadArea(aiClient, appType, {
      forceRefresh: options.forceRefresh,
      requireFirstContact: true
    })
    if (!unreadArea.firstContact?.bbox) {
      return { success: false, error: '无法获取第一个联系人区域' }
    }

    const { firstContact } = unreadArea

    // 3. bbox → crop bounds（调整为正方形）
    const cropBounds = clampCropBounds(
      expandCropBounds(bboxToCropBounds(firstContact.bbox, windowInfo.bounds), windowInfo.bounds, {
        top: 0.12,
        right: 0.2,
        bottom: 0.08,
        left: 0.06
      }),
      windowInfo.bounds
    )

    const currentCrop = { ...cropBounds }
    let retryCount = 0
    let lastPercentage = 0

    // 4. 边缘检测 + 扩展重试循环
    while (retryCount <= MAX_RETRIES) {
      console.log(`[HasUnread] Step 2: 第 ${retryCount + 1} 次尝试`, {
        crop: currentCrop
      })

      // 局部截图
      const screenshotResult = await captureWechatWindow(appType, currentCrop, {
        bypassCache: options.bypassScreenshotCache
      })
      if (!screenshotResult.success || !screenshotResult.screenshotBase64) {
        return { success: false, error: '局部截图失败' }
      }

      // 红点像素扫描
      const percentage = await calculateRedDotPercentage(screenshotResult.screenshotBase64, true)

      if (percentage === null) {
        return { success: false, error: '红点计算失败' }
      }

      lastPercentage = percentage

      // 4a. 占比太低，没有红点
      if (percentage < NO_RED_THRESHOLD) {
        console.log('[HasUnread] Step 2: 红点占比过低，判定无红点', {
          percentage: `${percentage.toFixed(2)}%`
        })
        return {
          success: true,
          isUnread: false,
          percentage,
          firstContact
        }
      }

      // 4b. 超过阈值，确认有红点
      if (percentage >= THRESHOLD) {
        console.log('[HasUnread] Step 2: 红点占比超过阈值，确认有红点', {
          percentage: `${percentage.toFixed(2)}%`
        })
        return {
          success: true,
          isUnread: true,
          percentage,
          firstContact
        }
      }

      // 4c. 尴尬区间 (0.5% ~ 4%)，做边缘分析
      console.log('[HasUnread] Step 2: 尴尬区间，进行边缘分析', {
        percentage: `${percentage.toFixed(2)}%`
      })

      const edgeAnalysis = await analyzeRedPixelEdge(screenshotResult.screenshotBase64)

      if (!edgeAnalysis || !edgeAnalysis.hasEdgeTouch) {
        // 无边缘触碰，用当前结果
        break
      }

      // 有边缘触碰 && 还有重试次数 → 扩展 crop
      if (retryCount < MAX_RETRIES) {
        const expandX = currentCrop.width * EXPAND_STEP
        const expandY = currentCrop.height * EXPAND_STEP

        if (edgeAnalysis.touchTop) {
          currentCrop.y -= expandY
          currentCrop.height += expandY
        }
        if (edgeAnalysis.touchRight) {
          currentCrop.width += expandX
        }
        if (edgeAnalysis.touchBottom) {
          currentCrop.height += expandY
        }
        if (edgeAnalysis.touchLeft) {
          currentCrop.x -= expandX
          currentCrop.width += expandX
        }
        const clampedCrop = clampCropBounds(currentCrop, windowInfo.bounds)
        currentCrop.x = clampedCrop.x
        currentCrop.y = clampedCrop.y
        currentCrop.width = clampedCrop.width
        currentCrop.height = clampedCrop.height

        console.log('[HasUnread] Step 2: 扩展 crop 区域', {
          retryCount: retryCount + 1,
          edge: edgeAnalysis,
          newCrop: currentCrop
        })
      }

      retryCount++
    }

    // 循环结束，用最终百分比判断
    const isUnread = lastPercentage > THRESHOLD

    console.log('[HasUnread] Step 2 最终结果:', {
      percentage: `${lastPercentage.toFixed(2)}%`,
      threshold: `${THRESHOLD}%`,
      isUnread,
      retryCount
    })

    return {
      success: true,
      isUnread,
      percentage: lastPercentage,
      firstContact
    }
  } catch (error: any) {
    console.error('[HasUnread] Step 2 失败:', error)
    return { success: false, error: error?.message || String(error) }
  }
}

function expandCropBounds(
  crop: { x: number; y: number; width: number; height: number },
  windowBounds: { width: number; height: number },
  paddingRatio: { top: number; right: number; bottom: number; left: number }
): { x: number; y: number; width: number; height: number } {
  const expandLeft = crop.width * paddingRatio.left
  const expandRight = crop.width * paddingRatio.right
  const expandTop = crop.height * paddingRatio.top
  const expandBottom = crop.height * paddingRatio.bottom

  return clampCropBounds(
    {
      x: crop.x - expandLeft,
      y: crop.y - expandTop,
      width: crop.width + expandLeft + expandRight,
      height: crop.height + expandTop + expandBottom
    },
    windowBounds
  )
}

function clampCropBounds(
  crop: { x: number; y: number; width: number; height: number },
  windowBounds: { width: number; height: number }
): { x: number; y: number; width: number; height: number } {
  const x = Math.max(0, Math.min(crop.x, windowBounds.width - 2))
  const y = Math.max(0, Math.min(crop.y, windowBounds.height - 2))
  const width = Math.max(2, Math.min(crop.width, windowBounds.width - x))
  const height = Math.max(2, Math.min(crop.height, windowBounds.height - y))
  return { x, y, width, height }
}

async function findTopUnreadContactByAiPoint(
  aiClient: AIClient,
  appType: AppType,
  windowInfo: {
    bounds: { x: number; y: number; width: number; height: number }
    scaleFactor: number
  }
): Promise<LayoutAreaItem | null> {
  try {
    const layout = getLayoutCache(appType)
    const scanRegion = getContactListScanRegion(layout, appType)
    const screenshotResult = await captureWechatWindow(appType, undefined, {
      bypassCache: true
    })
    if (!screenshotResult.success || !screenshotResult.screenshotBase64) {
      return null
    }

    const prompt = buildUnreadClickPointPrompt(appType, scanRegion, layout)
    const vlmResult = await aiClient.detectVision(prompt, screenshotResult.screenshotBase64)
    console.log('[HasUnread] AI 未读点击点返回:', vlmResult.slice(0, 240))

    const points = parsePoints(vlmResult)
    const point = points.find((candidate) =>
      isValidUnreadContactClickPoint(candidate, scanRegion, layout)
    )
    if (!point) {
      if (points.length > 0) {
        console.warn('[HasUnread] AI 未读点击点不在合法会话列表区域，回退像素扫描:', {
          points,
          scanRegion
        })
      }
      return null
    }
    const coordinates = pointToScreenCoords(point, windowInfo.bounds, windowInfo.scaleFactor)
    const imageSize = screenshotResult?.nativeImage?.getSize?.() || { width: 0, height: 0 }

    console.log('[HasUnread] AI 未读会话点击点换算完成:', {
      aiPoint: point,
      imagePixel: normalizedPointToImagePixel(point, imageSize),
      actionCoordinates: coordinates,
      scanRegion,
      geometry: buildScreenshotGeometryLog(screenshotResult, imageSize, windowInfo)
    })

    return {
      // 点坐标 bbox 会让 RPADevice 直接使用 AI 规划点，不再二次推导。
      bbox: [point[0], point[1], point[0], point[1]],
      coordinates
    }
  } catch (error) {
    console.warn('[HasUnread] AI 规划未读会话点击点失败，回退像素扫描:', error)
    return null
  }
}

function buildUnreadClickPointPrompt(
  appType: AppType,
  scanRegion: BBox,
  layout: ReturnType<typeof getLayoutCache>
): string {
  const searchBottom = Number.isFinite(layout?.searchInputBox?.bbox?.[3])
    ? Number(layout?.searchInputBox?.bbox?.[3])
    : scanRegion[1]
  const chatLeft = Number.isFinite(layout?.chatMainArea?.bbox?.[0])
    ? Number(layout?.chatMainArea?.bbox?.[0])
    : scanRegion[2]
  const appName = appType === 'wechat' ? '微信' : '企业微信'

  return `你是桌面 ${appName} 自动化的动作规划智能体，只负责规划点击点，不负责聊天回复。

## 任务
观察截图，找到“会话列表中最靠上的未读会话”，输出一个可以打开该会话的点击点。

## 点击点要求
- 必须点在未读会话整行内部，优先点会话名称、消息预览文字或该行空白处。
- 不要点击红色未读数字本身，不要点击头像边缘，不要点击左侧导航栏，不要点击搜索框。
- 必须选择头像右上角带红色未读数字/红点的那一行；不要选择没有红点的公众号、服务号、文件传输助手或普通会话行。
- 如果最上方未读会话就在搜索框下方，可以点击该行名称或消息预览区域，点击点要和红色未读气泡处于同一会话行内。
- 只允许选择会话列表区域，归一化范围大致是 x=${Math.round(scanRegion[0])}~${Math.round(scanRegion[2])}，y>${Math.round(searchBottom + 20)}，且 x<${Math.round(chatLeft)}。
- 如果没有可见未读会话，输出 NONE。

## 输出格式
只输出一行：
<point>x,y</point>
或：
NONE`
}

function isValidUnreadContactClickPoint(
  point: Point,
  scanRegion: BBox,
  layout: ReturnType<typeof getLayoutCache>
): boolean {
  const [x, y] = point
  const searchBottom = Number.isFinite(layout?.searchInputBox?.bbox?.[3])
    ? Number(layout?.searchInputBox?.bbox?.[3])
    : scanRegion[1]
  const chatLeft = Number.isFinite(layout?.chatMainArea?.bbox?.[0])
    ? Number(layout?.chatMainArea?.bbox?.[0])
    : scanRegion[2]

  return (
    x >= scanRegion[0] &&
    x <= Math.min(scanRegion[2], chatLeft - 8) &&
    y >= Math.max(scanRegion[1], searchBottom + 20) &&
    y <= scanRegion[3]
  )
}

async function findTopUnreadContactByPixelScan(
  appType: AppType,
  windowInfo: {
    bounds: { x: number; y: number; width: number; height: number }
    scaleFactor: number
  }
): Promise<LayoutAreaItem | null> {
  try {
    const layout = getLayoutCache(appType)
    const scanRegion = getContactListScanRegion(layout, appType)
    const screenshotResult = await captureWechatWindow(appType, undefined, {
      bypassCache: true
    })
    if (!screenshotResult.success || !screenshotResult.screenshotBase64) {
      return null
    }

    const { Jimp, intToRGBA } = await import('jimp')
    const buffer = Buffer.from(
      screenshotResult.screenshotBase64.replace(/^data:image\/\w+;base64,/, ''),
      'base64'
    )
    const image = await Jimp.read(buffer)
    const { width, height } = image.bitmap
    if (width <= 0 || height <= 0) return null

    const xStart = Math.max(0, Math.floor((scanRegion[0] / 1000) * width))
    const yStart = Math.max(0, Math.floor((scanRegion[1] / 1000) * height))
    const xEnd = Math.min(width - 1, Math.ceil((scanRegion[2] / 1000) * width))
    const yEnd = Math.min(height - 1, Math.ceil((scanRegion[3] / 1000) * height))
    const regionWidth = xEnd - xStart + 1
    const regionHeight = yEnd - yStart + 1
    if (regionWidth <= 1 || regionHeight <= 1) return null

    const visited = new Uint8Array(regionWidth * regionHeight)
    const candidates: Array<{ centerX: number; centerY: number; width: number; height: number }> =
      []

    const toIndex = (x: number, y: number) => (y - yStart) * regionWidth + (x - xStart)

    const isUnreadRedPixel = (x: number, y: number): boolean => {
      const { r, g, b, a } = intToRGBA(image.getPixelColor(x, y))
      return a > 128 && r >= 190 && g <= 105 && b <= 115 && r > g * 1.6 && r > b * 1.5
    }

    for (let y = yStart; y <= yEnd; y += 1) {
      for (let x = xStart; x <= xEnd; x += 1) {
        const startIndex = toIndex(x, y)
        if (visited[startIndex]) continue
        visited[startIndex] = 1
        if (!isUnreadRedPixel(x, y)) continue

        let minX = x
        let maxX = x
        let minY = y
        let maxY = y
        let count = 0
        const stack: Array<[number, number]> = [[x, y]]

        while (stack.length > 0) {
          const [cx, cy] = stack.pop()!
          count += 1
          minX = Math.min(minX, cx)
          maxX = Math.max(maxX, cx)
          minY = Math.min(minY, cy)
          maxY = Math.max(maxY, cy)

          for (let ny = cy - 1; ny <= cy + 1; ny += 1) {
            if (ny < yStart || ny > yEnd) continue
            for (let nx = cx - 1; nx <= cx + 1; nx += 1) {
              if (nx < xStart || nx > xEnd) continue
              const nextIndex = toIndex(nx, ny)
              if (visited[nextIndex]) continue
              visited[nextIndex] = 1
              if (isUnreadRedPixel(nx, ny)) {
                stack.push([nx, ny])
              }
            }
          }
        }

        const componentWidth = maxX - minX + 1
        const componentHeight = maxY - minY + 1
        const density = count / (componentWidth * componentHeight)
        const aspect = componentWidth / componentHeight

        if (
          count >= 12 &&
          componentWidth >= 4 &&
          componentHeight >= 4 &&
          componentWidth <= 70 &&
          componentHeight <= 70 &&
          aspect >= 0.45 &&
          aspect <= 2.8 &&
          density >= 0.22
        ) {
          candidates.push({
            centerX: ((minX + maxX) / 2 / width) * 1000,
            centerY: ((minY + maxY) / 2 / height) * 1000,
            width: (componentWidth / width) * 1000,
            height: (componentHeight / height) * 1000
          })
        }
      }
    }

    const topCandidate = candidates.sort((a, b) => a.centerY - b.centerY)[0]
    if (!topCandidate) {
      return null
    }

    const badgeHeightNorm = topCandidate.height
    const clickOffsetY = clampNumber(Math.max((52 / height) * 1000, badgeHeightNorm * 1.35), 22, 42)
    const clickCenterY = clampNumber(
      topCandidate.centerY + clickOffsetY,
      scanRegion[1] + 18,
      scanRegion[3]
    )
    const rowHeight = clampNumber(Math.max((54 / height) * 1000, badgeHeightNorm * 1.8), 28, 54)
    const rowBbox: BBox = [
      scanRegion[0],
      clampNumber(clickCenterY - rowHeight * 0.66, scanRegion[1], 1000),
      scanRegion[2],
      clampNumber(clickCenterY + rowHeight * 0.34, scanRegion[1], 1000)
    ]

    const rowCoordinates = bboxToScreenCoords(rowBbox, windowInfo.bounds, windowInfo.scaleFactor)

    console.log('[HasUnread] 未读红点换算为会话行点击区:', {
      redDotCenter: [
        Number(topCandidate.centerX.toFixed(1)),
        Number(topCandidate.centerY.toFixed(1))
      ],
      clickOffsetY: Number(clickOffsetY.toFixed(1)),
      clickCenterY: Number(clickCenterY.toFixed(1)),
      rowBbox,
      rowCoordinates,
      geometry: buildScreenshotGeometryLog(screenshotResult, { width, height }, windowInfo)
    })

    return {
      bbox: rowBbox,
      coordinates: rowCoordinates
    }
  } catch (error) {
    console.warn('[HasUnread] 像素扫描未读联系人失败:', error)
    return null
  }
}

async function findChatEntranceUnreadByPixelScan(
  appType: AppType,
  windowInfo: {
    bounds: { x: number; y: number; width: number; height: number }
    scaleFactor: number
  }
): Promise<LayoutAreaItem | null> {
  try {
    const layout = getLayoutCache(appType)
    const screenshotResult = await captureWechatWindow(appType, undefined, {
      bypassCache: true
    })
    if (!screenshotResult.success || !screenshotResult.screenshotBase64) {
      return null
    }

    const { Jimp, intToRGBA } = await import('jimp')
    const buffer = Buffer.from(
      screenshotResult.screenshotBase64.replace(/^data:image\/\w+;base64,/, ''),
      'base64'
    )
    const image = await Jimp.read(buffer)
    const { width, height } = image.bitmap
    if (width <= 0 || height <= 0) return null

    const chatLeft = Number.isFinite(layout?.chatMainArea?.bbox?.[0])
      ? Number(layout?.chatMainArea?.bbox?.[0])
      : 320
    const searchLeft = Number.isFinite(layout?.searchInputBox?.bbox?.[0])
      ? Number(layout?.searchInputBox?.bbox?.[0])
      : chatLeft * 0.16
    const searchTop = Number.isFinite(layout?.searchInputBox?.bbox?.[1])
      ? Number(layout?.searchInputBox?.bbox?.[1])
      : 48

    const xStart = 0
    const xEndNorm = clampNumber(
      Math.min(searchLeft - 6, chatLeft * (appType === 'wechat' ? 0.18 : 0.22)),
      32,
      90
    )
    const yStartNorm = clampNumber(Math.max(searchTop + 28, 76), 60, 140)
    const yEndNorm = appType === 'wechat' ? 260 : 360

    const xEnd = Math.min(width - 1, Math.ceil((xEndNorm / 1000) * width))
    const yStart = Math.max(0, Math.floor((yStartNorm / 1000) * height))
    const yEnd = Math.min(height - 1, Math.ceil((yEndNorm / 1000) * height))
    if (xEnd <= xStart || yEnd <= yStart) return null

    const regionWidth = xEnd - xStart + 1
    const regionHeight = yEnd - yStart + 1
    const visited = new Uint8Array(regionWidth * regionHeight)
    const candidates: Array<{
      centerX: number
      centerY: number
      width: number
      height: number
      minX: number
      maxX: number
      minY: number
      maxY: number
    }> = []

    const toIndex = (x: number, y: number) => (y - yStart) * regionWidth + (x - xStart)
    const isUnreadRedPixel = (x: number, y: number): boolean => {
      const { r, g, b, a } = intToRGBA(image.getPixelColor(x, y))
      return a > 128 && r >= 190 && g <= 110 && b <= 120 && r > g * 1.55 && r > b * 1.45
    }

    for (let y = yStart; y <= yEnd; y += 1) {
      for (let x = xStart; x <= xEnd; x += 1) {
        const startIndex = toIndex(x, y)
        if (visited[startIndex]) continue
        visited[startIndex] = 1
        if (!isUnreadRedPixel(x, y)) continue

        let minX = x
        let maxX = x
        let minY = y
        let maxY = y
        let count = 0
        const stack: Array<[number, number]> = [[x, y]]

        while (stack.length > 0) {
          const [cx, cy] = stack.pop()!
          count += 1
          minX = Math.min(minX, cx)
          maxX = Math.max(maxX, cx)
          minY = Math.min(minY, cy)
          maxY = Math.max(maxY, cy)

          for (let ny = cy - 1; ny <= cy + 1; ny += 1) {
            if (ny < yStart || ny > yEnd) continue
            for (let nx = cx - 1; nx <= cx + 1; nx += 1) {
              if (nx < xStart || nx > xEnd) continue
              const nextIndex = toIndex(nx, ny)
              if (visited[nextIndex]) continue
              visited[nextIndex] = 1
              if (isUnreadRedPixel(nx, ny)) {
                stack.push([nx, ny])
              }
            }
          }
        }

        const componentWidth = maxX - minX + 1
        const componentHeight = maxY - minY + 1
        const density = count / (componentWidth * componentHeight)
        const aspect = componentWidth / componentHeight

        if (
          count >= 10 &&
          componentWidth >= 4 &&
          componentHeight >= 4 &&
          componentWidth <= 70 &&
          componentHeight <= 70 &&
          aspect >= 0.45 &&
          aspect <= 2.8 &&
          density >= 0.22
        ) {
          candidates.push({
            centerX: ((minX + maxX) / 2 / width) * 1000,
            centerY: ((minY + maxY) / 2 / height) * 1000,
            width: (componentWidth / width) * 1000,
            height: (componentHeight / height) * 1000,
            minX,
            maxX,
            minY,
            maxY
          })
        }
      }
    }

    const topCandidate = candidates.sort((a, b) => a.centerY - b.centerY)[0]
    if (!topCandidate) return null

    const iconTarget = findChatIconTargetNearBadge(image, intToRGBA, topCandidate)
    const badgeCenterX = (topCandidate.centerX / 1000) * width
    const badgeCenterY = (topCandidate.centerY / 1000) * height
    const fallbackX = badgeCenterX - clampNumber(topCandidate.maxX - topCandidate.minX + 1, 14, 26)
    const fallbackY = badgeCenterY + clampNumber(topCandidate.maxY - topCandidate.minY + 1, 16, 30)
    const targetPixelX = iconTarget?.x ?? fallbackX
    const targetPixelY = iconTarget?.y ?? fallbackY
    const targetX = clampNumber((targetPixelX / width) * 1000, 0, xEndNorm)
    const targetY = clampNumber((targetPixelY / height) * 1000, 0, 1000)
    const bboxPaddingX = Math.max(topCandidate.width * 1.4, 18)
    const bboxPaddingY = Math.max(topCandidate.height * 1.3, 18)
    const bbox: BBox = [
      clampNumber(topCandidate.centerX - bboxPaddingX, 0, 1000),
      clampNumber(topCandidate.centerY - bboxPaddingY, 0, 1000),
      clampNumber(topCandidate.centerX + bboxPaddingX, 0, 1000),
      clampNumber(topCandidate.centerY + bboxPaddingY, 0, 1000)
    ]
    const targetCoordinates = imagePixelToScreenCoords(
      { x: targetPixelX, y: targetPixelY },
      { width, height },
      screenshotResult,
      windowInfo
    )

    console.log('[HasUnread] 聊天入口红点换算为按钮点击点:', {
      redDotCenter: [
        Number(topCandidate.centerX.toFixed(1)),
        Number(topCandidate.centerY.toFixed(1))
      ],
      iconTarget,
      targetPixel: [Number(targetPixelX.toFixed(1)), Number(targetPixelY.toFixed(1))],
      targetPoint: [Number(targetX.toFixed(1)), Number(targetY.toFixed(1))],
      targetCoordinates,
      geometry: buildScreenshotGeometryLog(screenshotResult, { width, height }, windowInfo)
    })

    return {
      bbox,
      coordinates: targetCoordinates
    }
  } catch (error) {
    console.warn('[HasUnread] 像素扫描聊天入口失败:', error)
    return null
  }
}

async function findChatEntranceUnreadByAiPoint(
  aiClient: AIClient,
  appType: AppType,
  windowInfo: {
    bounds: { x: number; y: number; width: number; height: number }
    scaleFactor: number
  }
): Promise<LayoutAreaItem | null> {
  try {
    const layout = getLayoutCache(appType)
    const scanRegion = getChatEntranceScanRegion(layout, appType)
    const screenshotResult = await captureWechatWindow(appType, undefined, {
      bypassCache: true
    })
    if (!screenshotResult.success || !screenshotResult.screenshotBase64) {
      return null
    }

    const prompt = buildChatEntranceClickPointPrompt(appType, scanRegion, layout)
    const vlmResult = await aiClient.detectVision(prompt, screenshotResult.screenshotBase64)
    console.log('[HasUnread] AI 聊天入口点击点返回:', vlmResult.slice(0, 240))

    const points = parsePoints(vlmResult)
    const point = points.find((candidate) =>
      isValidChatEntranceClickPoint(candidate, scanRegion, layout)
    )
    if (!point) {
      if (points.length > 0) {
        console.warn('[HasUnread] AI 聊天入口点击点不在合法区域，回退像素扫描:', {
          points,
          scanRegion
        })
      }
      return null
    }

    const pointBbox: BBox = [
      clampNumber(point[0] - 14, 0, 1000),
      clampNumber(point[1] - 14, 0, 1000),
      clampNumber(point[0] + 14, 0, 1000),
      clampNumber(point[1] + 14, 0, 1000)
    ]
    const coordinates = pointToScreenCoords(point, windowInfo.bounds, windowInfo.scaleFactor)
    const imageSize = screenshotResult?.nativeImage?.getSize?.() || { width: 0, height: 0 }

    console.log('[HasUnread] AI 聊天入口点击点换算完成:', {
      aiPoint: point,
      imagePixel: normalizedPointToImagePixel(point, imageSize),
      actionCoordinates: coordinates,
      scanRegion,
      geometry: buildScreenshotGeometryLog(screenshotResult, imageSize, windowInfo)
    })

    return {
      bbox: pointBbox,
      coordinates
    }
  } catch (error) {
    console.warn('[HasUnread] AI 规划聊天入口点击点失败，回退像素扫描:', error)
    return null
  }
}

function buildChatEntranceClickPointPrompt(
  appType: AppType,
  scanRegion: BBox,
  layout: ReturnType<typeof getLayoutCache>
): string {
  const appName = appType === 'wechat' ? '微信' : '企业微信'
  const searchLeft = Number.isFinite(layout?.searchInputBox?.bbox?.[0])
    ? Number(layout?.searchInputBox?.bbox?.[0])
    : scanRegion[2]

  return `你是桌面 ${appName} 自动化的动作规划智能体，只负责规划点击点，不负责聊天回复。

## 任务
观察截图，找到左侧导航栏中“带红色未读数字/红点角标”的聊天/消息气泡入口图标，并输出一个可以切换到聊天列表的点击点。

## 点击点要求
- 必须点击聊天/消息气泡图标本体内部，优先点气泡中心或绿色气泡中心。
- 如果图标旁有红色数字角标，不要点击红点或数字本身，要点击红点左下方的气泡图标。
- 只有聊天/消息气泡入口带红色未读数字/红点角标时才输出点击点；如果聊天入口没有红色未读角标，输出 NONE。
- 不要点击顶部头像，不要点击联系人图标，不要点击公众号/服务号/订阅号列表项，不要点击中间会话列表。
- 只允许选择左侧导航栏区域，归一化范围大致是 x=${Math.round(scanRegion[0])}~${Math.round(scanRegion[2])}，y=${Math.round(scanRegion[1])}~${Math.round(scanRegion[3])}，并且必须在搜索框左侧 x<${Math.round(searchLeft)}。
- 如果没有看到带红色未读角标的聊天/消息气泡入口，输出 NONE。

## 输出格式
只输出一行：
<point>x,y</point>
或：
NONE`
}

function isValidChatEntranceClickPoint(
  point: Point,
  scanRegion: BBox,
  layout: ReturnType<typeof getLayoutCache>
): boolean {
  const [x, y] = point
  const searchLeft = Number.isFinite(layout?.searchInputBox?.bbox?.[0])
    ? Number(layout?.searchInputBox?.bbox?.[0])
    : scanRegion[2] + 1

  return (
    x >= scanRegion[0] &&
    x <= Math.min(scanRegion[2], searchLeft - 4) &&
    y >= scanRegion[1] &&
    y <= scanRegion[3]
  )
}

function getChatEntranceScanRegion(
  layout: ReturnType<typeof getLayoutCache>,
  appType: AppType
): BBox {
  const manualLayout = getResolvedManualCoordinateLayoutSync(appType)
  if (manualLayout?.chatEntranceArea?.bbox) {
    const [x1, y1, x2, y2] = manualLayout.chatEntranceArea.bbox
    return [
      clampNumber(x1 - 40, 0, 1000),
      clampNumber(y1 - 60, 0, 1000),
      clampNumber(x2 + 40, 0, 1000),
      clampNumber(y2 + 60, 0, 1000)
    ]
  }

  const chatLeft = Number.isFinite(layout?.chatMainArea?.bbox?.[0])
    ? Number(layout?.chatMainArea?.bbox?.[0])
    : 320
  const searchLeft = Number.isFinite(layout?.searchInputBox?.bbox?.[0])
    ? Number(layout?.searchInputBox?.bbox?.[0])
    : chatLeft * 0.16
  const searchTop = Number.isFinite(layout?.searchInputBox?.bbox?.[1])
    ? Number(layout?.searchInputBox?.bbox?.[1])
    : 48
  const xRight = clampNumber(
    Math.min(searchLeft - 4, chatLeft * (appType === 'wechat' ? 0.18 : 0.22)),
    32,
    96
  )
  const yTop = clampNumber(Math.max(searchTop + 18, 68), 50, 150)
  const yBottom = appType === 'wechat' ? 250 : 360

  return [0, yTop, xRight, yBottom]
}

function findDominantGreenComponent(
  image: any,
  crop: { x: number; y: number; width: number; height: number },
  intToRGBA: (color: number) => { r: number; g: number; b: number; a: number }
): {
  minX: number
  maxX: number
  minY: number
  maxY: number
  width: number
  height: number
  count: number
  centerX: number
  centerY: number
} | null {
  const { width, height } = image.bitmap
  const xStart = Math.max(0, Math.floor(crop.x))
  const yStart = Math.max(0, Math.floor(crop.y))
  const xEnd = Math.min(width - 1, Math.ceil(crop.x + crop.width))
  const yEnd = Math.min(height - 1, Math.ceil(crop.y + crop.height))
  const regionWidth = xEnd - xStart + 1
  const regionHeight = yEnd - yStart + 1
  if (regionWidth <= 1 || regionHeight <= 1) return null

  const visited = new Uint8Array(regionWidth * regionHeight)
  const toIndex = (x: number, y: number) => (y - yStart) * regionWidth + (x - xStart)
  const isGreenPixel = (x: number, y: number): boolean => {
    const { r, g, b, a } = intToRGBA(image.getPixelColor(x, y))
    return a > 128 && g >= 130 && r <= 120 && b >= 70 && b <= 220 && g > r * 1.2 && g > b * 1.02
  }

  let best: { minX: number; maxX: number; minY: number; maxY: number; count: number } | null = null

  for (let y = yStart; y <= yEnd; y += 1) {
    for (let x = xStart; x <= xEnd; x += 1) {
      const idx = toIndex(x, y)
      if (visited[idx]) continue
      visited[idx] = 1
      if (!isGreenPixel(x, y)) continue

      let minX = x
      let maxX = x
      let minY = y
      let maxY = y
      let count = 0
      const stack: Array<[number, number]> = [[x, y]]

      while (stack.length > 0) {
        const [cx, cy] = stack.pop()!
        count += 1
        minX = Math.min(minX, cx)
        maxX = Math.max(maxX, cx)
        minY = Math.min(minY, cy)
        maxY = Math.max(maxY, cy)

        for (let ny = cy - 1; ny <= cy + 1; ny += 1) {
          if (ny < yStart || ny > yEnd) continue
          for (let nx = cx - 1; nx <= cx + 1; nx += 1) {
            if (nx < xStart || nx > xEnd) continue
            const nextIdx = toIndex(nx, ny)
            if (visited[nextIdx]) continue
            visited[nextIdx] = 1
            if (isGreenPixel(nx, ny)) stack.push([nx, ny])
          }
        }
      }

      const componentWidth = maxX - minX + 1
      const componentHeight = maxY - minY + 1
      if (
        count >= 18 &&
        componentWidth >= 8 &&
        componentHeight >= 8 &&
        componentWidth <= Math.round(crop.width * 0.95) &&
        componentHeight <= Math.round(crop.height * 0.95) &&
        (!best || count > best.count)
      ) {
        best = { minX, maxX, minY, maxY, count }
      }
    }
  }

  if (!best) return null

  return {
    ...best,
    width: best.maxX - best.minX + 1,
    height: best.maxY - best.minY + 1,
    centerX: (best.minX + best.maxX) / 2,
    centerY: (best.minY + best.maxY) / 2
  }
}

function findChatIconTargetNearBadge(
  image: any,
  intToRGBA: (color: number) => { r: number; g: number; b: number; a: number },
  badge: { minX: number; maxX: number; minY: number; maxY: number }
): { x: number; y: number; count: number; bbox: [number, number, number, number] } | null {
  const { width, height } = image.bitmap
  const badgeWidth = badge.maxX - badge.minX + 1
  const badgeHeight = badge.maxY - badge.minY + 1
  const xStart = Math.max(0, badge.minX - Math.round(badgeWidth * 2.4) - 18)
  const xEnd = Math.min(width - 1, badge.maxX + Math.round(badgeWidth * 0.25))
  const yStart = Math.max(0, badge.minY - Math.round(badgeHeight * 0.35))
  const yEnd = Math.min(height - 1, badge.maxY + Math.round(badgeHeight * 1.65) + 12)

  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  let count = 0

  const isChatIconPixel = (x: number, y: number): boolean => {
    const { r, g, b, a } = intToRGBA(image.getPixelColor(x, y))
    if (a <= 128) return false
    const isWeChatGreen = g >= 135 && r <= 90 && b >= 80 && b <= 210 && g > r * 1.55 && g > b * 1.05
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const isDarkGreyStroke =
      max - min <= 30 && r >= 55 && r <= 155 && g >= 55 && g <= 155 && b >= 55 && b <= 155
    return isWeChatGreen || isDarkGreyStroke
  }

  for (let y = yStart; y <= yEnd; y += 1) {
    for (let x = xStart; x <= xEnd; x += 1) {
      if (x > badge.maxX && y < badge.maxY) continue
      if (!isChatIconPixel(x, y)) continue
      count += 1
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minY = Math.min(minY, y)
      maxY = Math.max(maxY, y)
    }
  }

  if (count < 16 || !Number.isFinite(minX) || !Number.isFinite(minY)) {
    return null
  }

  return {
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
    count,
    bbox: [minX, minY, maxX, maxY]
  }
}

function getContactListScanRegion(
  layout: ReturnType<typeof getLayoutCache>,
  appType: AppType
): BBox {
  const chatLeft = Number.isFinite(layout?.chatMainArea?.bbox?.[0])
    ? Number(layout?.chatMainArea?.bbox?.[0])
    : 240
  const searchLeft = Number.isFinite(layout?.searchInputBox?.bbox?.[0])
    ? Number(layout?.searchInputBox?.bbox?.[0])
    : 38
  const searchBottom = Number.isFinite(layout?.searchInputBox?.bbox?.[3])
    ? Number(layout?.searchInputBox?.bbox?.[3])
    : 72
  const navRightGuard = appType === 'wechat' ? chatLeft * 0.18 : chatLeft * 0.14

  return [
    clampNumber(Math.max(searchLeft, navRightGuard), 45, Math.max(46, chatLeft - 30)),
    clampNumber(searchBottom + 4, 45, 180),
    clampNumber(chatLeft - 5, searchLeft + 40, 360),
    990
  ]
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function normalizedPointToImagePixel(
  point: Point,
  imageSize: { width: number; height: number }
): { x: number; y: number } | null {
  if (imageSize.width <= 0 || imageSize.height <= 0) {
    return null
  }

  return {
    x: Number(((point[0] / 1000) * imageSize.width).toFixed(1)),
    y: Number(((point[1] / 1000) * imageSize.height).toFixed(1))
  }
}

function imagePixelToScreenCoords(
  point: { x: number; y: number },
  imageSize: { width: number; height: number },
  screenshotResult: any,
  windowInfo: {
    bounds: { x: number; y: number; width: number; height: number }
    scaleFactor: number
  }
): [number, number] {
  const bounds = screenshotResult?.bounds || windowInfo.bounds
  const scaleFactor = screenshotResult?.display?.scaleFactor || windowInfo.scaleFactor || 1
  const logicalX = bounds.x + (point.x / imageSize.width) * bounds.width
  const logicalY = bounds.y + (point.y / imageSize.height) * bounds.height

  if (IS_WINDOWS) {
    return [Math.round(logicalX * scaleFactor), Math.round(logicalY * scaleFactor)]
  }

  return [Math.round(logicalX), Math.round(logicalY)]
}

function screenCoordsToImagePixel(
  coordinates: [number, number],
  imageSize: { width: number; height: number },
  screenshotResult: any,
  windowInfo: {
    bounds: { x: number; y: number; width: number; height: number }
    scaleFactor: number
  }
): { x: number; y: number } {
  const bounds = screenshotResult?.bounds || windowInfo.bounds
  const scaleFactor = screenshotResult?.display?.scaleFactor || windowInfo.scaleFactor || 1
  const screenX = coordinates[0]
  const screenY = coordinates[1]
  const logicalX = IS_WINDOWS ? screenX / scaleFactor - bounds.x : screenX - bounds.x
  const logicalY = IS_WINDOWS ? screenY / scaleFactor - bounds.y : screenY - bounds.y

  return {
    x: clampNumber(
      (logicalX / Math.max(1, bounds.width)) * imageSize.width,
      0,
      imageSize.width - 1
    ),
    y: clampNumber(
      (logicalY / Math.max(1, bounds.height)) * imageSize.height,
      0,
      imageSize.height - 1
    )
  }
}

function clampImageCrop(
  crop: { x: number; y: number; width: number; height: number },
  size: { width: number; height: number }
): { x: number; y: number; width: number; height: number } {
  const x = Math.max(0, Math.min(crop.x, Math.max(0, size.width - 1)))
  const y = Math.max(0, Math.min(crop.y, Math.max(0, size.height - 1)))
  const width = Math.max(1, Math.min(crop.width, size.width - x))
  const height = Math.max(1, Math.min(crop.height, size.height - y))
  return { x, y, width, height }
}

function buildScreenshotGeometryLog(
  screenshotResult: any,
  imageSize: { width: number; height: number },
  windowInfo: {
    bounds: { x: number; y: number; width: number; height: number }
    scaleFactor: number
  }
) {
  const bounds = screenshotResult?.bounds || windowInfo.bounds
  const scaleFactor = screenshotResult?.display?.scaleFactor || windowInfo.scaleFactor || 1
  return {
    windowBounds: windowInfo.bounds,
    screenshotBounds: bounds,
    imageSize,
    scaleFactor,
    imageToBoundsScale: {
      x: Number((imageSize.width / Math.max(1, bounds.width)).toFixed(3)),
      y: Number((imageSize.height / Math.max(1, bounds.height)).toFixed(3))
    },
    actionCoords: IS_WINDOWS ? 'physical' : 'logical'
  }
}

// ── 边缘分析 ──

interface EdgeAnalysis {
  touchTop: boolean
  touchRight: boolean
  touchBottom: boolean
  touchLeft: boolean
  hasEdgeTouch: boolean
}

/**
 * 分析红色像素的边缘分布
 * 如果红色像素触碰了 crop 的边缘，说明红点可能被截断了
 */
async function analyzeRedPixelEdge(base64Image: string): Promise<EdgeAnalysis | null> {
  try {
    const { Jimp, intToRGBA } = await import('jimp')
    const buffer = Buffer.from(base64Image.replace(/^data:image\/\w+;base64,/, ''), 'base64')
    const image = await Jimp.read(buffer)
    const { width, height } = image.bitmap

    if (width === 0 || height === 0) return null

    const EDGE_MARGIN = 2 // 边缘判定距离（像素）
    let touchTop = false
    let touchRight = false
    let touchBottom = false
    let touchLeft = false

    // 只扫第一象限（右上角）的红色像素
    const centerX = width / 2
    const centerY = height / 2

    for (let x = Math.floor(centerX); x < width; x++) {
      for (let y = 0; y < Math.floor(centerY); y++) {
        const rgba = intToRGBA(image.getPixelColor(x, y))
        const { r, g, b, a } = rgba

        if (a > 128 && r > 150 && r > g * 1.5 && r > b * 1.5) {
          // 是红色像素，检查是否在边缘
          if (y < EDGE_MARGIN) touchTop = true
          if (x >= width - EDGE_MARGIN) touchRight = true
          if (y >= Math.floor(centerY) - EDGE_MARGIN) touchBottom = true
          if (x < Math.floor(centerX) + EDGE_MARGIN) touchLeft = true
        }
      }
    }

    return {
      touchTop,
      touchRight,
      touchBottom,
      touchLeft,
      hasEdgeTouch: touchTop || touchRight || touchBottom || touchLeft
    }
  } catch (error) {
    console.error('[HasUnread] 边缘分析失败:', error)
    return null
  }
}

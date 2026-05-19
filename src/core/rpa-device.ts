// src/core/rpa-device.ts
// RPADevice — DesktopDevice 的真实 RPA 实现
//
// 串联 screenshot-utils、input-utils、has-unread、vision-utils
// 所有感知和动作能力在这里汇聚

import { DesktopDevice } from './device'
import type { ClickActionResult } from './device'
import { AIAuthModeSetting, AIClient, AIProtocolSetting } from './ai-client'
import { AppType } from './rpa/types'
import { BBox } from './rpa/vision-utils'
import type { CoordinateConfig } from '../shared/app-settings'
import { captureChatMainArea, takeWeChatScreenshot } from './rpa/screenshot-utils'
import {
  sendReplyAction,
  sendImageAction,
  clickAtAction,
  clickUnreadContactAction,
  clickCurrentPositionAction,
  cancelPendingInputActions,
  resumeInputActions
} from './rpa/input-utils'
import {
  hasUnreadMessage as hasUnreadMessageDetect,
  isChatContactUnread as isChatContactUnreadDetect,
  isChatEntranceSelected as isChatEntranceSelectedDetect
} from './rpa/has-unread'
import {
  setChatBaseline as setChatBaselineFn,
  checkChatAreaDiff,
  clearChatBaseline as clearChatBaselineFn
} from './rpa/image-compare'
import {
  detectUnreadArea as detectUnreadAreaFn,
  detectWechatLayout,
  getInputAreaFromCache,
  getLayoutCache,
  setManualCoordinateConfig,
  setLayoutCache
} from './rpa/vision-utils'
import { getWindowInfo } from './rpa/window-utils'

const IS_WINDOWS = process.platform === 'win32'

export class RPADevice implements DesktopDevice {
  private appType: AppType = 'wechat'
  private aiClient: AIClient | null = null
  private coordinateConfig: CoordinateConfig | null = null

  setAppType(appType: AppType): void {
    this.appType = appType
    if (this.coordinateConfig) {
      setManualCoordinateConfig(this.appType, this.coordinateConfig)
    }
  }

  setCoordinateConfig(config: CoordinateConfig): void {
    this.coordinateConfig = config
    setManualCoordinateConfig(this.appType, config)
    this.clearUnreadCache()
  }

  getConfiguredChatEntranceCoords(): [number, number] | null {
    const x = Number(this.coordinateConfig?.chatCoordinate?.x || '')
    const y = Number(this.coordinateConfig?.chatCoordinate?.y || '')
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return null
    }

    if (x <= 0 || y <= 0) {
      return null
    }

    return [Math.round(x), Math.round(y)]
  }

  setVisionConfig(config: {
    apiKey: string
    model?: string
    baseURL?: string
    useFullEndpoint?: boolean
    protocol?: AIProtocolSetting
    authMode?: AIAuthModeSetting
  }): void {
    if (!config.apiKey) {
      this.aiClient = null
      return
    }

    this.aiClient = new AIClient({
      apiKey: config.apiKey,
      model: config.model,
      baseURL: config.baseURL,
      useFullEndpoint: config.useFullEndpoint,
      protocol: config.protocol,
      authMode: config.authMode
    })
  }

  resumePendingActions(): void {
    resumeInputActions()
  }

  cancelPendingActions(reason = 'runtime_stop'): void {
    cancelPendingInputActions(reason)
  }

  // ── 感知层 ──

  /**
   * 启动时一次性 VLM 布局测量（并行执行）
   *
   * 并行调两个 VLM 检测任务:
   * 1. detectUnreadArea — chatEntranceArea + firstContact（红点检测用）
   * 2. detectWechatLayout — searchInputBox + headerArea + chatMainArea（diff/搜索用）
   *
   * 检测完成后，从 chatMainArea 反推 inputArea（纯计算，无外部调用）
   */
  async measureLayout(): Promise<{ success: boolean; error?: string }> {
    if (!this.aiClient) {
      console.error('[RPADevice] aiClient 未初始化，无法测量布局')
      return { success: false, error: 'AI Client 未初始化' }
    }

    try {
      const windowInfo = await getWindowInfo(this.appType, true)
      if (!windowInfo) {
        const appName = this.appType === 'wechat' ? '微信' : '企业微信'
        return { success: false, error: `未找到${appName}窗口，请确保已打开且未被完全遮挡/最小化` }
      }

      console.log('[RPADevice] 开始布局测量（并行）...')

      const [unreadResult, layoutResult] = await Promise.allSettled([
        detectUnreadAreaFn(this.aiClient, this.appType),
        detectWechatLayout(this.aiClient, this.appType)
      ])

      const unreadOk = unreadResult.status === 'fulfilled' && unreadResult.value.success
      const layoutOk = layoutResult.status === 'fulfilled' && layoutResult.value.success

      console.log('[RPADevice] VLM 检测结果:', {
        detectUnreadArea: unreadOk ? '✓' : '✗',
        detectWechatLayout: layoutOk ? '✓' : '✗'
      })

      if (unreadResult.status === 'fulfilled' && unreadResult.value.success) {
        console.log('[RPADevice] 未读区域:', {
          chatEntrance: unreadResult.value.chatEntranceArea?.coordinates,
          firstContact: unreadResult.value.firstContact?.coordinates
        })
      } else {
        const error =
          unreadResult.status === 'rejected'
            ? unreadResult.reason
            : (unreadResult.value as any)?.error
        console.warn('[RPADevice] 未读区域检测失败（可继续）:', error)
      }

      if (!layoutOk) {
        const error =
          layoutResult.status === 'rejected'
            ? layoutResult.reason
            : (layoutResult.value as any)?.error
        console.error('[RPADevice] 主布局检测失败:', error)
        return { success: false, error: `布局测量失败: ${String(error || '主布局检测失败')}` }
      }

      console.log('[RPADevice] 主布局:', {
        searchInputBox: layoutResult.value.searchInputBox?.coordinates,
        headerArea: layoutResult.value.headerArea?.coordinates,
        chatMainArea: layoutResult.value.chatMainArea?.coordinates
      })

      const inputArea = getInputAreaFromCache(this.appType)
      if (!inputArea) {
        console.error('[RPADevice] 输入框反推失败，停止启动')
        return { success: false, error: '布局测量失败: 未能定位消息输入框' }
      }

      console.log('[RPADevice] 输入框（反推）:', inputArea.coordinates)
      console.log('[RPADevice] 布局测量完成 ✓')
      return { success: true }
    } catch (error: any) {
      console.error('[RPADevice] 布局测量异常:', error)
      return { success: false, error: String(error) }
    }
  }

  async screenshot(): Promise<string> {
    const chatMainArea = await captureChatMainArea(this.appType)
    if (chatMainArea) {
      return chatMainArea.toDataURL()
    }

    console.warn('[RPADevice] chatMainArea 截图不可用，回退到整窗截图')
    const result = await takeWeChatScreenshot({ wechatType: this.appType })
    if (!result.success || !result.screenshot) {
      throw new Error(result.error || '截图失败')
    }
    return result.screenshot
  }

  async hasUnreadMessage(options?: {
    forceRefresh?: boolean
    bypassScreenshotCache?: boolean
  }): Promise<{
    success: boolean
    hasUnread: boolean
    chatEntranceArea?: { bbox: BBox; coordinates: [number, number] }
    error?: string
  }> {
    if (!this.aiClient) {
      console.warn('[RPADevice] aiClient 未初始化，无法进行视觉检测')
      return { success: false, hasUnread: false, error: 'AI Client 未初始化' }
    }

    const result = await hasUnreadMessageDetect(this.aiClient, this.appType, options)

    if (!result.success) {
      console.error('[RPADevice] hasUnreadMessage 失败:', result.error)
      return {
        success: false,
        hasUnread: false,
        chatEntranceArea: result.chatEntranceArea,
        error: result.error
      }
    }

    return {
      success: true,
      hasUnread: result.hasUnread || false,
      chatEntranceArea: result.chatEntranceArea
    }
  }

  async isChatContactUnread(options?: {
    forceRefresh?: boolean
    bypassScreenshotCache?: boolean
  }): Promise<{
    success: boolean
    isUnread: boolean
    firstContactCoords?: [number, number]
    error?: string
  }> {
    if (!this.aiClient) {
      console.warn('[RPADevice] aiClient 未初始化')
      return { success: false, isUnread: false, error: 'AI Client 未初始化' }
    }

    const result = await isChatContactUnreadDetect(this.aiClient, this.appType, options)

    if (!result.success) {
      console.error('[RPADevice] isChatContactUnread 失败:', result.error)
      return { success: false, isUnread: false, error: result.error }
    }

    const firstContactCoords = result.firstContact
      ? await this.resolveUnreadContactClickCoords(result.firstContact)
      : undefined

    if (
      firstContactCoords &&
      result.firstContact &&
      (Math.abs(firstContactCoords[0] - result.firstContact.coordinates[0]) > 2 ||
        Math.abs(firstContactCoords[1] - result.firstContact.coordinates[1]) > 2)
    ) {
      console.log('[RPADevice] 未读联系人点击坐标调整:', {
        detected: result.firstContact.coordinates,
        clickTarget: firstContactCoords,
        bbox: result.firstContact.bbox
      })
    }

    return {
      success: true,
      isUnread: result.isUnread || false,
      firstContactCoords
    }
  }

  async isChatEntranceSelected(
    coordinates: [number, number],
    options?: { bypassScreenshotCache?: boolean }
  ): Promise<{
    success: boolean
    isSelected: boolean
    greenPercentage?: number
    error?: string
  }> {
    const result = await isChatEntranceSelectedDetect(
      this.aiClient,
      this.appType,
      coordinates,
      options
    )
    if (!result.success) {
      console.warn('[RPADevice] isChatEntranceSelected 失败:', result.error)
    }

    return {
      success: result.success,
      isSelected: result.isSelected,
      greenPercentage: result.greenPercentage,
      error: result.error
    }
  }

  /**
   * 将未读红点/头像识别结果转换成更稳的会话行点击点。
   * 宽行 bbox 优先点标题/预览文字区域，减少点到头像或红点后只清未读、不切换右侧面板的概率。
   */
  private async resolveUnreadContactClickCoords(contact: {
    bbox: BBox
    coordinates: [number, number]
  }): Promise<[number, number]> {
    const windowInfo = await getWindowInfo(this.appType, false)
    if (!windowInfo?.bounds || !windowInfo?.scaleFactor) {
      return contact.coordinates
    }

    const [x1, y1, x2, y2] = normalizeBBoxForClick(contact.bbox)
    const width = x2 - x1
    const height = y2 - y1

    if (width <= 0 || height <= 0) {
      return contact.coordinates
    }

    const layout = getLayoutCache(this.appType)
    const chatLeft = layout?.chatMainArea?.bbox?.[0]
    const searchBottom = layout?.searchInputBox?.bbox?.[3]
    const isWideRowBox = width >= 80

    // 宽行向右取 58%，落在会话标题/消息预览附近，比头像区域更稳定。
    let targetX = isWideRowBox ? x1 + width * 0.58 : x2 + Math.max(width * 1.15, 24)
    if (Number.isFinite(chatLeft)) {
      targetX = Math.min(targetX, Number(chatLeft) - 14)
    }
    targetX = clampNumber(targetX, x1 + Math.min(width * 0.45, 12), 1000)

    let targetY = y1 + height * 0.5
    if (Number.isFinite(searchBottom)) {
      const searchSafeY = Number(searchBottom) + (isWideRowBox ? 30 : 18)
      targetY = Math.max(targetY, searchSafeY)
      if (isWideRowBox) {
        targetY = Math.min(targetY, y2 - Math.min(height * 0.08, 6))
      }
    }
    targetY = clampNumber(targetY, 0, 1000)

    return normalizedPointToScreenCoords(
      targetX,
      targetY,
      windowInfo.bounds,
      windowInfo.scaleFactor
    )
  }

  /**
   * 清除未读区域的 VLM 坐标缓存（chatEntranceArea + firstContact）
   * 连续检测失败时调用：强制下次 isChatContactUnread / hasUnreadMessage 重新 VLM 定位
   */
  clearUnreadCache(): void {
    const cache = getLayoutCache(this.appType)
    if (cache) {
      cache.chatEntranceArea = null
      cache.firstContact = null
      setLayoutCache(this.appType, cache)
      console.log('[RPADevice] 已清除未读区域缓存')
    }
  }

  // ── chatMainArea Diff 检测 ──

  async setChatBaseline(): Promise<boolean> {
    return setChatBaselineFn(this.appType)
  }

  async hasChatAreaChanged(): Promise<{ hasDiff: boolean; hasBaseline: boolean }> {
    return checkChatAreaDiff(this.appType)
  }

  clearChatBaseline(): void {
    clearChatBaselineFn()
  }

  // ── 动作层 ──

  async sendMessage(text: string): Promise<void> {
    const success = await sendReplyAction(this.appType, text)
    if (!success) {
      throw new Error('发送消息失败')
    }

    const confirmation = await this.waitForSendConfirmation()
    if (confirmation === 'unchanged') {
      throw new Error('发送动作已执行，但聊天区未变化；可能没有聚焦输入框或消息未真正发出')
    }
  }

  private async waitForSendConfirmation(): Promise<'changed' | 'unchanged' | 'no_baseline'> {
    const delays = [350, 550, 800]
    for (const delayMs of delays) {
      await this.sleep(delayMs)
      const diffResult = await this.hasChatAreaChanged()
      if (!diffResult.hasBaseline) {
        console.warn('[RPADevice] 发送后缺少聊天区 baseline，跳过发送确认')
        return 'no_baseline'
      }
      if (diffResult.hasDiff) {
        console.log('[RPADevice] 发送确认成功：聊天区发生变化')
        return 'changed'
      }
    }

    console.warn('[RPADevice] 发送确认失败：聊天区未发生变化')
    return 'unchanged'
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }

  async sendImage(imagePath: string, caption?: string): Promise<void> {
    const success = await sendImageAction(this.appType, imagePath, caption)
    if (!success) {
      throw new Error('发送图片失败')
    }
  }

  /**
   * 点击联系人列表中的第一个联系人
   */
  async clickUnreadContact(
    coordinates: [number, number],
    options?: { clickCount?: 1 | 2 }
  ): Promise<void> {
    await clickUnreadContactAction(coordinates, this.appType, options)
  }

  /**
   * 保持当前鼠标位置补点，不重新移动。
   */
  async clickCurrentPosition(options?: { clickCount?: 1 | 2 }): Promise<void> {
    await clickCurrentPositionAction(this.appType, options)
  }

  async clickAt(x: number, y: number): Promise<ClickActionResult> {
    return await clickAtAction([x, y], this.appType, { label: 'configured-chat-coordinate' })
  }
}

function normalizeBBoxForClick(bbox: BBox): BBox {
  const [rawX1, rawY1, rawX2, rawY2] = bbox
  const x1 = Math.max(0, Math.min(1000, Math.min(rawX1, rawX2)))
  const y1 = Math.max(0, Math.min(1000, Math.min(rawY1, rawY2)))
  const x2 = Math.max(0, Math.min(1000, Math.max(rawX1, rawX2)))
  const y2 = Math.max(0, Math.min(1000, Math.max(rawY1, rawY2)))
  return [x1, y1, x2, y2]
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function normalizedPointToScreenCoords(
  x: number,
  y: number,
  bounds: { x: number; y: number; width: number; height: number },
  scaleFactor: number
): [number, number] {
  const logicalX = (x / 1000) * bounds.width
  const logicalY = (y / 1000) * bounds.height

  if (IS_WINDOWS) {
    return [
      Math.round((bounds.x + logicalX) * scaleFactor),
      Math.round((bounds.y + logicalY) * scaleFactor)
    ]
  }

  return [Math.round(bounds.x + logicalX), Math.round(bounds.y + logicalY)]
}

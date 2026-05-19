// src/core/device.ts
// Business Atomic Device — 业务原子驱动层
//
// 当前主路径里，这个接口由 ChannelSession 依赖，用于统一访问宿主应用的感知与动作能力。
// 旧的 hook-based 编排已移除，宿主编排只保留 Runtime / Channel / Provider 这条主线。

import { AppType } from './rpa/types'
import { BBox } from './rpa/vision-utils'
import { AIAuthModeSetting, AIProtocolSetting } from './ai-client'
import type { CoordinateConfig } from '../shared/app-settings'

export type ClickActionReason =
  | 'clicked'
  | 'cancelled'
  | 'robot_unavailable'
  | 'focus_failed'
  | 'move_not_confirmed'
  | 'click_not_issued'

export interface ClickActionResult {
  success: boolean
  reason: ClickActionReason
  label: string
  target: { x: number; y: number }
  actualCursor?: { x: number; y: number }
  distanceFromTarget?: number
  focusConfirmed: boolean
  clickCount: 1 | 2
}

export interface DesktopDevice {
  // ── 配置 ──
  setAppType(appType: AppType): void
  setCoordinateConfig(config: CoordinateConfig): void
  getConfiguredChatEntranceCoords(): [number, number] | null
  setVisionConfig(config: {
    apiKey: string
    model?: string
    baseURL?: string
    useFullEndpoint?: boolean
    protocol?: AIProtocolSetting
    authMode?: AIAuthModeSetting
  }): void

  // ── 感知层 ──

  /**
   * 启动时一次性布局测量（VLM 定位 chatEntrance / firstContact / inputArea 并缓存）
   * 返回 true 表示测量成功，后续 hasUnreadMessage 可直接用缓存做红点扫描
   */
  measureLayout(): Promise<{ success: boolean; error?: string }>

  /** 全窗口截图 → base64 */
  screenshot(): Promise<string>

  /**
   * Step 1 粗检测：聊天入口是否有红点？
   * 内部流程: VLM 定位 chatEntranceArea → 局部 crop → 红点像素扫描
   */
  hasUnreadMessage(options?: { forceRefresh?: boolean; bypassScreenshotCache?: boolean }): Promise<{
    success: boolean
    hasUnread: boolean
    chatEntranceArea?: { bbox: BBox; coordinates: [number, number] }
    error?: string
  }>

  /**
   * Step 2 细检测：第一个联系人头像是否有红点？
   * 内部流程: VLM 定位 firstContact → 局部 crop → 红点扫描 + 边缘分析 + 自适应重试
   */
  isChatContactUnread(options?: {
    forceRefresh?: boolean
    bypassScreenshotCache?: boolean
  }): Promise<{
    success: boolean
    isUnread: boolean
    firstContactCoords?: [number, number]
    error?: string
  }>

  /**
   * 点击聊天入口后确认左侧聊天气泡是否已经变成绿色选中态。
   * 未确认前不应继续点击会话列表，避免落在订阅号/服务号等非聊天区域。
   */
  isChatEntranceSelected(
    coordinates: [number, number],
    options?: { bypassScreenshotCache?: boolean }
  ): Promise<{
    success: boolean
    isSelected: boolean
    greenPercentage?: number
    error?: string
  }>

  /**
   * 清除未读区域的 VLM 坐标缓存（chatEntranceArea + firstContact）
   * 当连续检测失败时，清除缓存强制重新检测
   */
  clearUnreadCache(): void

  // ── chatMainArea Diff 检测 ──

  /**
   * 保存当前 chatMainArea 截图作为 diff baseline
   * 在 channel 消费完 reply / skip 后调用
   */
  setChatBaseline(): Promise<boolean>

  /**
   * 检查 chatMainArea 是否有变化（和 baseline 对比）
   * 发现变化说明当前对话有新消息进来
   */
  hasChatAreaChanged(): Promise<{ hasDiff: boolean; hasBaseline: boolean }>

  /**
   * 清除 diff baseline
   */
  clearChatBaseline(): void

  // ── 动作层 ──

  /** 发送消息（clipboard paste + enter） */
  sendMessage(text: string): Promise<void>

  /** 发送图片（clipboard image paste + enter） */
  sendImage(imagePath: string, caption?: string): Promise<void>

  /**
   * 点击联系人列表中的第一个联系人
   */
  clickUnreadContact(coordinates: [number, number], options?: { clickCount?: 1 | 2 }): Promise<void>

  /**
   * 在当前鼠标位置补点，不重新移动。
   */
  clickCurrentPosition(options?: { clickCount?: 1 | 2 }): Promise<void>

  /** 点击指定坐标 */
  clickAt(x: number, y: number): Promise<ClickActionResult>
}

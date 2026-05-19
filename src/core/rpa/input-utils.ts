import { clipboard, nativeImage } from 'electron'
import { AppType } from './types'
import type { ClickActionReason, ClickActionResult } from '../device'
import {
  focusWechatWindow,
  getWechatWindowState,
  getWindowInfo,
  restoreWechatWindowAfterAction
} from './window-utils'
import { getInputAreaFromCache } from './vision-utils'
import { execFile } from 'node:child_process'
import { access } from 'node:fs/promises'
import { promisify } from 'node:util'
const IS_WINDOWS = process.platform === 'win32'
const IS_MAC = process.platform === 'darwin'
const execFileAsync = promisify(execFile)

import { delay, randomDelayIn, getRobot } from './util'

let inputActionEpoch = 0
let inputActionsPaused = false

export function resumeInputActions(): void {
  inputActionsPaused = false
  inputActionEpoch += 1
  console.log('[input-utils] 输入动作已恢复')
}

export function cancelPendingInputActions(reason = 'cancelled'): void {
  inputActionsPaused = true
  inputActionEpoch += 1
  console.log('[input-utils] 输入动作已取消:', { reason })
}

function createInputActionToken(label: string): number | null {
  if (inputActionsPaused) {
    console.warn('[input-utils] 输入动作已暂停，跳过:', { label })
    return null
  }
  return inputActionEpoch
}

function isInputActionActive(token: number | null | undefined): boolean {
  return token !== null && token !== undefined && !inputActionsPaused && token === inputActionEpoch
}

function assertInputActionActive(token: number | null | undefined, label: string): void {
  if (!isInputActionActive(token)) {
    throw new Error(`输入动作已取消：${label}`)
  }
}

type MousePoint = { x: number; y: number }

function getPointDistance(a: MousePoint, b: MousePoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function getRoundedPoint(point: MousePoint): MousePoint {
  return { x: Math.round(point.x), y: Math.round(point.y) }
}

function getCurrentMousePosition(): MousePoint | null {
  const robot = getRobot()
  if (!robot) return null
  return getRoundedPoint(robot.getMousePos())
}

function refreshRobotScreenMetrics(robot: any): void {
  try {
    robot?.screen?.updateMetrics?.()
  } catch {
    // Some RobotJS builds do not expose updateMetrics; the mouse route can continue without it.
  }
}

// 原版 sightflow-desktop-agent 的贝塞尔曲线仿人滑动：RobotJS 直接移动到动作坐标。
async function humanLikeMove(
  targetX: number,
  targetY: number,
  options: {
    minSteps?: number
    maxSteps?: number
    baseDelay?: number
    token?: number | null
  } = {}
): Promise<boolean> {
  if (!isInputActionActive(options.token)) return false
  const robot = getRobot()
  if (!robot) return false

  const { minSteps = 5, maxSteps = 15, baseDelay = 2 } = options
  refreshRobotScreenMetrics(robot)

  const start = getCurrentMousePosition()
  if (!start) return false

  const startPos = getRoundedPoint(start)
  const targetPos = getRoundedPoint({ x: targetX, y: targetY })
  const dx = targetPos.x - startPos.x
  const dy = targetPos.y - startPos.y
  const distance = Math.sqrt(dx * dx + dy * dy)

  if (distance < 1) {
    robot.moveMouse(targetPos.x, targetPos.y)
    return true
  }

  // 根据距离决定步数
  const steps = Math.min(
    maxSteps,
    Math.max(minSteps, Math.floor(distance / 40) + Math.floor(Math.random() * 3))
  )

  // 生成贝塞尔曲线控制点 (Cubic Bezier)
  const ctrl1X = startPos.x + dx * Math.random() * 0.5 + (Math.random() - 0.5) * distance * 0.2
  const ctrl1Y = startPos.y + dy * Math.random() * 0.5 + (Math.random() - 0.5) * distance * 0.2
  const ctrl2X =
    startPos.x + dx * (0.5 + Math.random() * 0.5) + (Math.random() - 0.5) * distance * 0.2
  const ctrl2Y =
    startPos.y + dy * (0.5 + Math.random() * 0.5) + (Math.random() - 0.5) * distance * 0.2

  for (let i = 1; i <= steps; i++) {
    if (!isInputActionActive(options.token)) return false
    const t = i / steps

    // 匀速转非线性 (Ease Out)
    const easeT = t * (2 - t)

    const mt = 1 - easeT
    const mt2 = mt * mt
    const mt3 = mt2 * mt
    const easeT2 = easeT * easeT
    const easeT3 = easeT2 * easeT

    // 贝塞尔曲线公式计算
    const x =
      mt3 * startPos.x + 3 * mt2 * easeT * ctrl1X + 3 * mt * easeT2 * ctrl2X + easeT3 * targetPos.x
    const y =
      mt3 * startPos.y + 3 * mt2 * easeT * ctrl1Y + 3 * mt * easeT2 * ctrl2Y + easeT3 * targetPos.y

    // 加入随机细微抖动 (±1像素)
    const jitterX = i === steps ? 0 : (Math.random() - 0.5) * 2
    const jitterY = i === steps ? 0 : (Math.random() - 0.5) * 2

    const nextPoint = {
      x: Math.round(x + jitterX),
      y: Math.round(y + jitterY)
    }

    robot.moveMouse(nextPoint.x, nextPoint.y)

    // 变频延迟，模拟人类微停顿
    let stepDelay = baseDelay + Math.random() * 2
    if (i > steps * 0.8) stepDelay += 2

    await delay(stepDelay)
  }

  return true
}

function shouldLogPrimaryClick(source: string, clickCount: 1 | 2): boolean {
  return source === 'target' || clickCount === 2
}

async function clickLeftButton(
  clickCount: 1 | 2 = 1,
  coordinates?: [number, number],
  token?: number | null
): Promise<{
  success: boolean
  reason: Exclude<ClickActionReason, 'focus_failed'>
  actualCursor?: MousePoint
  distanceFromTarget?: number
}> {
  if (!isInputActionActive(token)) {
    return { success: false, reason: 'cancelled' }
  }
  const robot = getRobot()
  if (!robot) {
    return { success: false, reason: 'robot_unavailable' }
  }

  let robotReady = true
  let cursorBeforeClick: MousePoint | null = null
  let actualCursor: MousePoint | undefined
  let distanceFromTarget: number | undefined
  if (coordinates) {
    const [targetX, targetY] = coordinates
    const target = getRoundedPoint({ x: targetX, y: targetY })
    const cursorBeforeMove = getCurrentMousePosition()
    const moved = await humanLikeMove(target.x, target.y, { minSteps: 4, maxSteps: 10, baseDelay: 2, token })
    if (!moved) {
      return {
        success: false,
        reason: isInputActionActive(token) ? 'move_not_confirmed' : 'cancelled',
        actualCursor: getCurrentMousePosition() || undefined
      }
    }
    robot.moveMouse(target.x, target.y)
    await randomDelayIn(25, 45)

    const actual = getCurrentMousePosition()
    actualCursor = actual || undefined
    cursorBeforeClick = actual
    const distance = actual ? getPointDistance(actual, target) : Number.POSITIVE_INFINITY
    distanceFromTarget = Number.isFinite(distance) ? Number(distance.toFixed(2)) : undefined
    if (distance > 18) {
      robotReady = false
      console.warn('[input-utils] 鼠标移动目标不匹配:', {
        target,
        cursorBeforeMove,
        actual,
        route: 'robotjs-direct',
        distance: Number(distance.toFixed(2))
      })
    }

    if (robotReady) {
      console.log('[input-utils] 鼠标移动已确认:', {
        target,
        cursorBeforeMove,
        cursor: actual,
        route: 'robotjs-direct',
        distance: Number(distance.toFixed(2))
      })
    }
  }

  if (robotReady && isInputActionActive(token)) {
    const clickSource = coordinates ? 'target' : 'cursor'
    cursorBeforeClick = cursorBeforeClick || getCurrentMousePosition()
    for (let i = 0; i < clickCount; i += 1) {
      if (!isInputActionActive(token)) {
        return {
          success: false,
          reason: 'cancelled',
          actualCursor: getCurrentMousePosition() || actualCursor
        }
      }
      robot.mouseToggle('down', 'left')
      await randomDelayIn(65, 95)
      robot.mouseToggle('up', 'left')

      if (i < clickCount - 1) {
        await randomDelayIn(90, 130)
      }
    }

    await randomDelayIn(45, 80)
    if (shouldLogPrimaryClick(clickSource, clickCount)) {
      const target = coordinates ? getRoundedPoint({ x: coordinates[0], y: coordinates[1] }) : null
      const cursorAfterClick = getCurrentMousePosition()
      actualCursor = cursorAfterClick || actualCursor
      console.log('[input-utils] RobotJS click:', {
        source: clickSource,
        clickCount,
        target,
        route: 'robotjs-direct',
        cursorBeforeClick,
        cursorAfterClick
      })
    }

    return {
      success: true,
      reason: 'clicked',
      actualCursor,
      distanceFromTarget
    }
  }

  return {
    success: false,
    reason: robotReady ? 'click_not_issued' : 'move_not_confirmed',
    actualCursor: getCurrentMousePosition() || actualCursor,
    distanceFromTarget
  }
}

type Win32KeyEvent = { vk: number; action: 'down' | 'up'; delayMs?: number }

async function sendWin32KeyEvents(
  events: Win32KeyEvent[],
  label: string,
  token?: number | null
): Promise<boolean> {
  if (!IS_WINDOWS || events.length === 0 || !isInputActionActive(token)) return false

  const lines = events
    .map((event) => {
      const flags = event.action === 'up' ? '0x0002' : '0'
      const delay = Math.max(0, Math.round(event.delayMs || 0))
      return `[Win32Keyboard]::keybd_event(${event.vk}, 0, ${flags}, [UIntPtr]::Zero)${
        delay > 0 ? `\nStart-Sleep -Milliseconds ${delay}` : ''
      }`
    })
    .join('\n')

  const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class Win32Keyboard {
  [DllImport("user32.dll")]
  public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
}
"@
${lines}
'true'
`

  try {
    const { stdout, stderr } = await execFileAsync(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
      {
        timeout: 2500,
        windowsHide: true,
        maxBuffer: 1024 * 64
      }
    )

    if (!isInputActionActive(token)) return false

    const stderrOutput = String(stderr || '').trim()
    if (stderrOutput) {
      console.warn(`[input-utils] Win32 key ${label} stderr:`, stderrOutput)
    }

    const sent = String(stdout || '')
      .trim()
      .toLowerCase()
      .includes('true')
    console.log('[input-utils] Win32 key:', { label, sent })
    return sent
  } catch (error: any) {
    console.warn(`[input-utils] Win32 key ${label} failed，回退 RobotJS:`, error?.message || error)
    return false
  }
}

async function focusTargetWindow(appType: AppType, token?: number | null): Promise<boolean> {
  if (!isInputActionActive(token)) return false
  const focused = await focusWechatWindow(appType)
  if (!isInputActionActive(token)) return false
  if (!focused) {
    console.warn('[input-utils] 置前微信窗口失败，继续尝试点击')
  }
  await randomDelayIn(260, 360)
  return isInputActionActive(token)
}

const getWeChatInputPosition = (bounds: any, scaleFactor: number) => {
  if (IS_WINDOWS) {
    const baseInputX = Math.round((bounds.x + bounds.width - 150) * scaleFactor)
    const baseInputY = Math.round((bounds.y + bounds.height - 40) * scaleFactor)
    return {
      inputX: baseInputX + (Math.random() - 0.5) * 20,
      inputY: baseInputY - Math.random() * 5
    }
  }

  const baseInputX = bounds.x + bounds.width - 250
  const baseInputY = bounds.y + bounds.height - 20
  return { inputX: baseInputX + (Math.random() - 0.5) * 20, inputY: baseInputY - Math.random() * 5 }
}

export async function sendReplyByCoordsAction(
  appType: AppType,
  x: number,
  y: number,
  text: string
): Promise<boolean> {
  const token = createInputActionToken('sendReplyByCoordsAction')
  if (token === null) return false

  const robot = getRobot()
  if (!robot) {
    console.error('[sendReplyByCoordsAction] RobotJS 缺失')
    return false
  }

  try {
    assertInputActionActive(token, 'sendReplyByCoordsAction:focus')
    if (!(await focusTargetWindow(appType, token))) return false
    console.log('[sendReplyByCoordsAction] 准备点击输入框', { x, y, textLength: text.length })
    assertInputActionActive(token, 'sendReplyByCoordsAction:click')

    const clickResult = await clickLeftButton(1, [x, y], token)
    if (!clickResult.success) {
      console.warn('[sendReplyByCoordsAction] 输入框点击未确认', clickResult)
      throw new Error(
        `输入框点击失败：${clickResult.reason}${clickResult.distanceFromTarget !== undefined ? `，distance=${clickResult.distanceFromTarget}` : ''}`
      )
    }
    console.log('[sendReplyByCoordsAction] 输入框点击已确认')
    await randomDelayIn(200, 300)
    assertInputActionActive(token, 'sendReplyByCoordsAction:clipboard')

    clipboard.writeText(text)
    await randomDelayIn(50, 100)
    console.log('[sendReplyByCoordsAction] 文本已写入剪贴板，准备粘贴')

    await pasteClipboardWithPlatformShortcut(token)

    await randomDelayIn(300, 500)
    assertInputActionActive(token, 'sendReplyByCoordsAction:send')
    console.log('[sendReplyByCoordsAction] 粘贴完成，准备发送')

    await sendEnterWithFallback(token)
    console.log('[sendReplyByCoordsAction] 发送快捷键已执行')

    return true
  } catch (err: any) {
    console.error('[sendReplyByCoordsAction] Failed:', err)
    return false
  }
}

async function resolveInputCoordinates(
  appType: AppType
): Promise<{ inputX: number; inputY: number } | null> {
  const windowInfo = await getWindowInfo(appType, false)
  if (!windowInfo?.bounds) {
    console.error('[input-utils] 无法获取窗口信息')
    return null
  }

  const inputArea = getInputAreaFromCache(appType)
  if (inputArea) {
    const inputX = inputArea.coordinates[0] + (Math.random() - 0.5) * 10
    const inputY = inputArea.coordinates[1] + (Math.random() - 0.5) * 4
    console.log(`[input-utils] 使用缓存输入框坐标: (${inputX}, ${inputY})`)
    return { inputX, inputY }
  }

  console.warn('[input-utils] 未命中缓存输入框坐标，回退到经验坐标')
  return getWeChatInputPosition(windowInfo.bounds, windowInfo.scaleFactor || 1)
}

async function focusChatInput(appType: AppType, token?: number | null): Promise<boolean> {
  const robot = getRobot()
  if (!robot || !isInputActionActive(token)) {
    console.error('[input-utils] RobotJS 缺失')
    return false
  }

  const inputPosition = await resolveInputCoordinates(appType)
  if (!inputPosition || !isInputActionActive(token)) {
    return false
  }

  if (!(await focusTargetWindow(appType, token))) return false
  const clickResult = await clickLeftButton(1, [inputPosition.inputX, inputPosition.inputY], token)
  await randomDelayIn(200, 300)
  return clickResult.success && isInputActionActive(token)
}

async function pasteClipboardWithPlatformShortcut(token?: number | null): Promise<void> {
  assertInputActionActive(token, 'paste')
  const robot = getRobot()
  if (!robot) {
    throw new Error('RobotJS 缺失')
  }

  if (
    IS_WINDOWS &&
    (await sendWin32KeyEvents(
      [
        { vk: 0x11, action: 'down', delayMs: 35 },
        { vk: 0x56, action: 'down', delayMs: 35 },
        { vk: 0x56, action: 'up', delayMs: 35 },
        { vk: 0x11, action: 'up' }
      ],
      'paste',
      token
    ))
  ) {
    await randomDelayIn(80, 140)
    assertInputActionActive(token, 'paste-after-win32')
    return
  }

  assertInputActionActive(token, 'paste-robot')
  if (IS_MAC) {
    robot.keyTap('v', ['command'])
  } else {
    robot.keyTap('v', ['control'])
  }
  await randomDelayIn(80, 140)
  assertInputActionActive(token, 'paste-after-robot')
}

async function sendEnterWithFallback(token?: number | null): Promise<void> {
  assertInputActionActive(token, 'send-enter')
  const robot = getRobot()
  if (!robot) {
    throw new Error('RobotJS 缺失')
  }

  if (
    IS_WINDOWS &&
    (await sendWin32KeyEvents(
      [
        { vk: 0x0d, action: 'down', delayMs: 35 },
        { vk: 0x0d, action: 'up', delayMs: 130 },
        { vk: 0x11, action: 'down', delayMs: 35 },
        { vk: 0x0d, action: 'down', delayMs: 35 },
        { vk: 0x0d, action: 'up', delayMs: 35 },
        { vk: 0x11, action: 'up', delayMs: 70 },
        { vk: 0x08, action: 'down', delayMs: 35 },
        { vk: 0x08, action: 'up' }
      ],
      'send-enter',
      token
    ))
  ) {
    return
  }

  assertInputActionActive(token, 'send-enter-robot')
  robot.keyTap('enter')
  await randomDelayIn(120, 180)
  assertInputActionActive(token, 'send-enter-after-first')

  if (IS_WINDOWS) {
    robot.keyTap('enter', ['control'])
    await randomDelayIn(60, 90)
    assertInputActionActive(token, 'send-enter-before-backspace')
    robot.keyTap('backspace')
    return
  }

  robot.keyTap('enter', ['command'])
  await randomDelayIn(20, 40)
  robot.keyToggle('command', 'up')
  await randomDelayIn(20, 40)
  assertInputActionActive(token, 'send-enter-before-backspace')
  robot.keyTap('backspace')
}

/**
 * 业务原子 2：极简防检测回复模式（按原版发送实现对齐）。
 * 优先从 layout cache 中拿输入框坐标，缺失时回退到经验公式，最终调用按坐标发送。
 */
export async function sendReplyAction(appType: AppType, text: string): Promise<boolean> {
  const windowInfo = await getWindowInfo(appType, false)
  if (!windowInfo || !windowInfo.bounds) {
    console.error('[sendReplyAction] 无法获取窗口信息')
    return false
  }

  let inputX: number | undefined
  let inputY: number | undefined

  const inputArea = getInputAreaFromCache(appType)
  if (inputArea) {
    inputX = inputArea.coordinates[0] + (Math.random() - 0.5) * 10
    inputY = inputArea.coordinates[1] + (Math.random() - 0.5) * 4
    console.log(`[sendReplyAction] 使用缓存输入框坐标: (${inputX}, ${inputY})`)
  }

  if (inputX === undefined || inputY === undefined) {
    console.warn('[sendReplyAction] 未命中缓存输入框坐标，回退到经验坐标')
    const pos = getWeChatInputPosition(windowInfo.bounds, windowInfo.scaleFactor || 1)
    inputX = pos.inputX
    inputY = pos.inputY
  }

  return sendReplyByCoordsAction(appType, inputX, inputY, text)
}

/**
 * 业务原子 2.5：发送生成图片
 * 1. 聚焦输入框
 * 2. 把本地图片写入剪贴板
 * 3. 粘贴图片
 * 4. Enter 发送
 * 5. 如有 caption，再补发一条文本
 */
export async function sendImageAction(
  appType: AppType,
  imagePath: string,
  caption?: string
): Promise<boolean> {
  const token = createInputActionToken('sendImageAction')
  if (token === null) return false

  const robot = getRobot()
  if (!robot) {
    console.error('[sendImageAction] RobotJS 缺失')
    return false
  }

  try {
    await access(imagePath)
    const image = nativeImage.createFromPath(imagePath)
    if (image.isEmpty()) {
      throw new Error('图片文件读取失败或格式不受支持')
    }

    const focused = await focusChatInput(appType, token)
    if (!focused) {
      return false
    }

    assertInputActionActive(token, 'sendImageAction:clipboard')
    clipboard.writeImage(image)
    await randomDelayIn(80, 140)
    await pasteClipboardWithPlatformShortcut(token)
    await randomDelayIn(800, 1200)
    assertInputActionActive(token, 'sendImageAction:send')

    await sendEnterWithFallback(token)
    await randomDelayIn(1000, 1400)
    assertInputActionActive(token, 'sendImageAction:caption')

    if (caption?.trim()) {
      return await sendReplyAction(appType, caption.trim())
    }

    return true
  } catch (err: any) {
    console.error('[sendImageAction] Failed:', err)
    return false
  }
}

async function performTargetedClickAction(
  coordinates: [number, number],
  appType: AppType,
  options: {
    actionLabel: string
    logLabel: string
    clickCount?: 1 | 2
    tokenLabel: string
    completionDelayRange?: [number, number]
  }
): Promise<ClickActionResult> {
  const token = createInputActionToken(options.tokenLabel)
  const [x, y] = coordinates
  const clickCount = options.clickCount ?? 1
  const target = { x: Math.round(x), y: Math.round(y) }
  if (token === null) {
    return {
      success: false,
      reason: 'cancelled',
      label: options.actionLabel,
      target,
      focusConfirmed: false,
      clickCount
    }
  }

  if (!getRobot()) {
    return {
      success: false,
      reason: 'robot_unavailable',
      label: options.actionLabel,
      target,
      focusConfirmed: false,
      clickCount
    }
  }

  console.log(`[${options.logLabel}] 点击坐标`, {
    label: options.actionLabel,
    x: target.x,
    y: target.y,
    appType,
    clickCount
  })

  const windowStateBefore = await getWechatWindowState(appType, { forceRefresh: true })
  const focusConfirmed = await focusWechatWindow(appType)
  if (!isInputActionActive(token)) {
    return {
      success: false,
      reason: 'cancelled',
      label: options.actionLabel,
      target,
      focusConfirmed: false,
      clickCount
    }
  }
  if (!focusConfirmed) {
    console.warn('[input-utils] 置前微信窗口失败，继续尝试点击')
  }
  await randomDelayIn(260, 360)
  if (!isInputActionActive(token)) {
    return {
      success: false,
      reason: 'cancelled',
      label: options.actionLabel,
      target,
      focusConfirmed,
      clickCount
    }
  }

  await randomDelayIn(150, 250)
  if (!isInputActionActive(token)) {
    return {
      success: false,
      reason: 'cancelled',
      label: options.actionLabel,
      target,
      focusConfirmed,
      clickCount
    }
  }

  const clickResult = await clickLeftButton(clickCount, [target.x, target.y], token)
  const result: ClickActionResult = {
    success: clickResult.success,
    reason: clickResult.reason,
    label: options.actionLabel,
    target,
    actualCursor: clickResult.actualCursor,
    distanceFromTarget: clickResult.distanceFromTarget,
    focusConfirmed,
    clickCount
  }

  if (!clickResult.success || !isInputActionActive(token)) {
    console.warn(`[${options.logLabel}] 点击未确认`, result)
    return result
  }

  await restoreWechatWindowAfterAction(appType, windowStateBefore, options.actionLabel)
  if (!isInputActionActive(token)) {
    return {
      ...result,
      success: false,
      reason: 'cancelled'
    }
  }
  console.log(`[${options.logLabel}] 点击完成`, result)
  const [delayMin, delayMax] = options.completionDelayRange ?? [120, 180]
  await randomDelayIn(delayMin, delayMax)
  return result
}

export async function clickAtAction(
  coordinates: [number, number],
  appType: AppType,
  options: { clickCount?: 1 | 2; label?: string } = {}
): Promise<ClickActionResult> {
  return await performTargetedClickAction(coordinates, appType, {
    actionLabel: options.label || 'configured-coordinate',
    logLabel: 'clickAt',
    clickCount: options.clickCount,
    tokenLabel: 'clickAtAction',
    completionDelayRange: [120, 180]
  })
}

/**
 * 业务原子 4：点击联系人列表第一个未读联系人
 *
 * 参考 whatsapp-agent-demo 的 clickUnreadContact
 */
export async function clickUnreadContactAction(
  coordinates: [number, number],
  appType: AppType,
  options: { clickCount?: 1 | 2 } = {}
): Promise<void> {
  await performTargetedClickAction(coordinates, appType, {
    actionLabel: 'clickUnreadContact',
    logLabel: 'clickUnreadContact',
    clickCount: options.clickCount,
    tokenLabel: 'clickUnreadContactAction',
    completionDelayRange: [150, 250]
  })
}

/**
 * 在当前鼠标位置补点一次。
 * 用于会话切换确认失败后的补点，不重新规划坐标、不移动鼠标，避免二次点击落到新的会话行。
 */
export async function clickCurrentPositionAction(
  appType: AppType,
  options: { clickCount?: 1 | 2 } = {}
): Promise<void> {
  const token = createInputActionToken('clickCurrentPositionAction')
  if (token === null) return

  const robot = getRobot()
  if (!robot) return

  const clickCount = options.clickCount ?? 1
  const current = getCurrentMousePosition()
  if (!current) return
  console.log('[clickCurrentPosition] 保持当前鼠标位置补点', {
    x: current.x,
    y: current.y,
    appType,
    clickCount
  })

  // 不传 coordinates，clickLeftButton 会直接使用当前鼠标位置。
  const clickResult = await clickLeftButton(clickCount, undefined, token)
  if (!clickResult.success || !isInputActionActive(token)) return

  await randomDelayIn(120, 180)
}

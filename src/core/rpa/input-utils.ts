import { clipboard, nativeImage } from 'electron'
import { AppType } from './types'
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

// 原版 whatsapp-agent-demo 的贝塞尔曲线仿人滑动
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
  const robot = getRobot()
  if (!robot || !isInputActionActive(options.token)) return false

  const { minSteps = 5, maxSteps = 15, baseDelay = 2 } = options

  const startPos = robot.getMousePos()
  const dx = targetX - startPos.x
  const dy = targetY - startPos.y
  const distance = Math.sqrt(dx * dx + dy * dy)

  if (distance < 1) {
    robot.moveMouse(Math.round(targetX), Math.round(targetY))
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
      mt3 * startPos.x + 3 * mt2 * easeT * ctrl1X + 3 * mt * easeT2 * ctrl2X + easeT3 * targetX
    const y =
      mt3 * startPos.y + 3 * mt2 * easeT * ctrl1Y + 3 * mt * easeT2 * ctrl2Y + easeT3 * targetY

    // 加入随机细微抖动 (±1像素)
    const jitterX = i === steps ? 0 : (Math.random() - 0.5) * 2
    const jitterY = i === steps ? 0 : (Math.random() - 0.5) * 2

    robot.moveMouse(Math.round(x + jitterX), Math.round(y + jitterY))

    // 变频延迟，模拟人类微停顿
    let stepDelay = baseDelay + Math.random() * 2
    if (i > steps * 0.8) stepDelay += 2

    await delay(stepDelay)
  }

  return true
}

function getPointDistance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

async function clickLeftButton(
  clickCount: 1 | 2 = 1,
  coordinates?: [number, number],
  token?: number | null
): Promise<boolean> {
  const robot = getRobot()
  if (!robot || !isInputActionActive(token)) return false

  if (IS_WINDOWS && (await clickLeftButtonWithWin32(clickCount, coordinates, token))) {
    return true
  }

  if (!isInputActionActive(token)) return false

  if (coordinates) {
    const [targetX, targetY] = coordinates
    robot.moveMouse(Math.round(targetX), Math.round(targetY))
    await randomDelayIn(35, 60)

    const actual = robot.getMousePos()
    const distance = getPointDistance(actual, {
      x: Math.round(targetX),
      y: Math.round(targetY)
    })
    if (distance > 18) {
      console.warn('[input-utils] RobotJS click target mismatch:', {
        target: { x: Math.round(targetX), y: Math.round(targetY) },
        actual,
        distance: Number(distance.toFixed(2))
      })
      return false
    }
  }

  for (let i = 0; i < clickCount; i += 1) {
    if (!isInputActionActive(token)) return false
    robot.mouseToggle('down', 'left')
    await randomDelayIn(65, 95)
    robot.mouseToggle('up', 'left')

    if (i < clickCount - 1) {
      await randomDelayIn(90, 130)
    }
  }

  return true
}

async function clickLeftButtonWithWin32(
  clickCount: 1 | 2,
  coordinates?: [number, number],
  token?: number | null
): Promise<boolean> {
  const robot = getRobot()
  if (!robot || !isInputActionActive(token)) return false

  const pos = robot.getMousePos()
  const x = Math.round(coordinates?.[0] ?? pos.x)
  const y = Math.round(coordinates?.[1] ?? pos.y)
  const clicks = clickCount === 2 ? 2 : 1
  const shouldMove = Boolean(coordinates)

  const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class Win32Mouse {
  public struct POINT { public int X; public int Y; }
  [DllImport("user32.dll")]
  public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")]
  public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr dpiContext);
  [DllImport("user32.dll", SetLastError=true)]
  public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")]
  public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll", SetLastError=true)]
  public static extern bool GetCursorPos(out POINT point);
}
"@
try { [void][Win32Mouse]::SetProcessDPIAware() } catch {}
try { [void][Win32Mouse]::SetThreadDpiAwarenessContext([IntPtr](-4)) } catch {}
$targetX = ${x}
$targetY = ${y}
$shouldMove = ${shouldMove ? '$true' : '$false'}
$actual = New-Object Win32Mouse+POINT
if ($shouldMove) {
  $moveOk = [Win32Mouse]::SetCursorPos($targetX, $targetY)
  $setCursorError = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
  Start-Sleep -Milliseconds 35
  [void][Win32Mouse]::GetCursorPos([ref]$actual)
  $distance = [Math]::Sqrt([Math]::Pow($actual.X - $targetX, 2) + [Math]::Pow($actual.Y - $targetY, 2))
  $ready = ($moveOk -and $distance -le 18)
} else {
  # 作者：ZoStar：当前位置补点不调用 SetCursorPos，避免补点阶段产生任何鼠标移动。
  Start-Sleep -Milliseconds 15
  [void][Win32Mouse]::GetCursorPos([ref]$actual)
  $targetX = $actual.X
  $targetY = $actual.Y
  $distance = 0
  $moveOk = $true
  $setCursorError = 0
  $ready = $true
}
if ($ready) {
  for ($i = 0; $i -lt ${clicks}; $i++) {
    [Win32Mouse]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 85
    [Win32Mouse]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
    if ($i -lt (${clicks} - 1)) {
      Start-Sleep -Milliseconds 120
    }
  }
}
Write-Output "$ready,$($actual.X),$($actual.Y),$distance,$moveOk,$setCursorError"
`

  try {
    const { stdout, stderr } = await execFileAsync(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
      {
        timeout: 8000,
        windowsHide: true,
        maxBuffer: 1024 * 64
      }
    )

    if (!isInputActionActive(token)) return false

    const stderrOutput = String(stderr || '').trim()
    if (stderrOutput) {
      console.warn('[input-utils] Win32 click stderr:', stderrOutput)
    }

    const stdoutText = String(stdout || '').trim()
    const [
      okText,
      actualXText,
      actualYText,
      distanceText,
      moveOkText,
      setCursorErrorText
    ] = stdoutText.split(',')
    const clicked = okText.toLowerCase().includes('true')
    console.log('[input-utils] Win32 click:', {
      x,
      y,
      clickCount,
      clicked,
      source: coordinates ? 'target' : 'cursor',
      cursorBefore: pos,
      actualCursor: {
        x: Number(actualXText),
        y: Number(actualYText)
      },
      distance: Number(distanceText),
      moveOk: String(moveOkText || '').toLowerCase().includes('true'),
      setCursorError: Number(setCursorErrorText)
    })
    return clicked
  } catch (error: any) {
    console.warn('[input-utils] Win32 click failed，回退 RobotJS:', {
      message: error?.message || String(error),
      code: error?.code,
      signal: error?.signal,
      killed: error?.killed,
      stdout: String(error?.stdout || '').trim(),
      stderr: String(error?.stderr || '').trim()
    })
    return false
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
    if (!(await humanLikeMove(x, y, { token }))) return false
    await randomDelayIn(100, 200)
    assertInputActionActive(token, 'sendReplyByCoordsAction:click')

    let clicked = await clickLeftButton(1, [x, y], token)
    if (!clicked) {
      console.warn('[sendReplyByCoordsAction] 输入框点击未确认，重新置前窗口后再试一次')
      if (!(await focusTargetWindow(appType, token))) return false
      if (!(await humanLikeMove(x, y, { minSteps: 3, maxSteps: 6, baseDelay: 1, token }))) {
        return false
      }
      await randomDelayIn(80, 140)
      clicked = await clickLeftButton(1, [x, y], token)
    }
    if (!clicked) {
      throw new Error('输入框点击失败：鼠标未到达目标坐标或点击未生效')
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
  if (!(await humanLikeMove(inputPosition.inputX, inputPosition.inputY, { token }))) return false
  await randomDelayIn(100, 200)
  const clicked = await clickLeftButton(1, [inputPosition.inputX, inputPosition.inputY], token)
  await randomDelayIn(200, 300)
  return clicked && isInputActionActive(token)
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

export type ClickPolicy = 'single' | 'double'

export function defaultClickPolicy(appType: AppType): ClickPolicy {
  return appType === 'wechat' ? 'double' : 'single'
}

/**
 * 业务原子 3：点击红点区域激活未读消息（纯视觉路线）
 *
 * 参考 whatsapp-agent-demo 的 activeUnreadByClick：
 * - 微信场景：双击红点区域（单击只是展开，双击才会切换）
 * - 企业微信场景：单击即可
 */
export async function activeUnreadByClickAction(
  coordinates: [number, number],
  appType: AppType,
  options: { clickCount?: 1 | 2 } = {}
): Promise<void> {
  const token = createInputActionToken('activeUnreadByClickAction')
  if (token === null) return

  const robot = getRobot()
  if (!robot) return

  const [centerX, centerY] = coordinates
  const clickCount = options.clickCount ?? 1

  console.log(`[activeUnreadByClick] ${clickCount === 1 ? '单击' : '双击'}红点`, {
    centerX,
    centerY,
    appType,
    clickCount
  })

  const windowStateBefore = await getWechatWindowState(appType, { forceRefresh: true })
  if (!(await focusTargetWindow(appType, token))) return

  // 移动鼠标到红点中心
  if (!(await humanLikeMove(centerX, centerY, { token }))) return

  // 移动后的随机延迟（150-250ms）
  await randomDelayIn(150, 250)
  if (!isInputActionActive(token)) return

  // 作者：ZoStar：每次真实点击后都复核 token，关闭引擎时立刻中断后续动作。
  let clicked = await clickLeftButton(1, [centerX, centerY], token)
  if (!clicked || !isInputActionActive(token)) return
  if (clickCount === 2) {
    await randomDelayIn(40, 60)
    clicked = await clickLeftButton(1, [centerX, centerY], token)
    if (!clicked || !isInputActionActive(token)) return
  }

  if (!isInputActionActive(token)) return
  await restoreWechatWindowAfterAction(appType, windowStateBefore, 'activeUnreadByClick')
  if (!isInputActionActive(token)) return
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
  const token = createInputActionToken('clickUnreadContactAction')
  if (token === null) return

  const robot = getRobot()
  if (!robot) return

  const [firstContactX, firstContactY] = coordinates
  const clickCount = options.clickCount ?? 1
  console.log('[clickUnreadContact] 点击联系人', {
    firstContactX,
    firstContactY,
    appType,
    clickCount
  })

  const windowStateBefore = await getWechatWindowState(appType, { forceRefresh: true })
  if (!(await focusTargetWindow(appType, token))) return

  // 移动鼠标到联系人位置
  if (!(await humanLikeMove(firstContactX, firstContactY, { token }))) return
  await randomDelayIn(150, 250)
  if (!isInputActionActive(token)) return

  // 作者：ZoStar：点击失败或引擎已停止时不再恢复窗口/补第二次点击，避免关闭后仍移动鼠标。
  let clicked = await clickLeftButton(1, [firstContactX, firstContactY], token)
  if (!clicked || !isInputActionActive(token)) return
  if (clickCount === 2) {
    await randomDelayIn(260, 360)
    clicked = await clickLeftButton(1, [firstContactX, firstContactY], token)
    if (!clicked || !isInputActionActive(token)) return
  }
  if (!isInputActionActive(token)) return
  await restoreWechatWindowAfterAction(appType, windowStateBefore, 'clickUnreadContact')
  if (!isInputActionActive(token)) return
  console.log('[clickUnreadContact] 点击完成')
  await randomDelayIn(150, 250)
}

/**
 * 在当前鼠标位置补点一次。
 * 作者：ZoStar：用于会话切换确认失败后的补点，不重新规划坐标、不移动鼠标，避免二次点击落到新的会话行。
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
  const current = robot.getMousePos()
  console.log('[clickCurrentPosition] 保持当前鼠标位置补点', {
    x: current.x,
    y: current.y,
    appType,
    clickCount
  })

  // 作者：ZoStar：不传 coordinates，clickLeftButton 会直接使用当前鼠标位置。
  const clicked = await clickLeftButton(clickCount, undefined, token)
  if (!clicked || !isInputActionActive(token)) return

  await randomDelayIn(120, 180)
}

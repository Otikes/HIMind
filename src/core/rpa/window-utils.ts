import { screen } from 'electron'
import activeWin from 'active-win'
import { execFile } from 'node:child_process'
import path from 'node:path'
import { promisify } from 'node:util'
import { AppType } from './types'
import { captureWechatWindow } from './screenshot-utils'

const IS_WINDOWS = process.platform === 'win32'
const IS_MAC = process.platform === 'darwin'
const execFileAsync = promisify(execFile)

// 包装带超时的 activeWin 调用
async function getOpenWindowsSafe(): Promise<any[]> {
  try {
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('active-win getOpenWindows timeout')), 5000)
    })

    // 如果系统没有给权限，activeWin在某些版本可能卡死，强制5秒超时
    const windows = await Promise.race([activeWin.getOpenWindows(), timeoutPromise])
    return windows as any[]
  } catch (err: any) {
    console.error('[window-utils] getOpenWindowsSafe error or timeout:', err.message)
    return []
  }
}

function getWechatWindow(appType: AppType, windows: any[]): any {
  const appTargetName =
    appType === 'wechat' ? ['微信', '微信.app', 'WeChat'] : ['企业微信', '企业微信.app']
  const windowTitle = appType === 'wechat' ? ['微信', 'Weixin'] : ['企业微信']

  const allWechatWindows = windows.filter((window: any) =>
    appTargetName.includes(window?.owner?.name)
  )

  if (allWechatWindows.length > 1) {
    const selected = allWechatWindows.find((window: any) => windowTitle.includes(window.title))
    return selected
  }
  if (allWechatWindows.length === 1) {
    return allWechatWindows[0]
  }
  return undefined
}

interface WindowMatchConfig {
  exactTitleNames: string[]
  titleKeywords: string[]
  pathKeywords: string[]
}

type WindowBounds = { x?: number; y?: number; width?: number; height?: number }

interface WindowCandidate {
  window: PlatformWindow
  title: string
  className: string
  executable: string
  rawPath: string
  isVisible: boolean
  isIconic: boolean
  isZoomed: boolean
  bounds: WindowBounds | null
  hasValidBounds: boolean
  score: number
}

export interface WindowDebugInfo {
  title: string
  className: string
  executable: string
  rawPath: string
  isVisible: boolean
  isIconic: boolean
  isZoomed: boolean
  bounds: WindowBounds | null
  hasValidBounds: boolean
  score: number
}

interface WindowsProcessWindowInfo {
  id: number
  processId: number
  processName: string
  title: string
  className?: string
  path: string
  isVisible: boolean
  isIconic?: boolean
  isZoomed?: boolean
  x?: number | null
  y?: number | null
  width?: number | null
  height?: number | null
}

export interface WechatWindowState {
  handle: number
  title: string
  className: string
  isVisible: boolean
  isIconic: boolean
  isZoomed: boolean
  bounds: { x: number; y: number; width: number; height: number } | null
}

function getWindowMatchConfig(appType: AppType): WindowMatchConfig {
  if (appType === 'wework') {
    return {
      exactTitleNames: ['企业微信', 'wecom', 'wxwork'],
      titleKeywords: ['企业微信', 'wecom', 'wxwork'],
      pathKeywords: ['wxwork.exe', 'wecom.exe', 'wxwork', 'wecom']
    }
  }

  return {
    exactTitleNames: ['微信', 'wechat', 'weixin'],
    titleKeywords: ['微信', 'wechat', 'weixin'],
    pathKeywords: ['weixin.exe', 'wechat.exe', 'weixin', 'wechat']
  }
}

function normalizeWindowText(value: unknown): string {
  return String(value || '')
    .trim()
    .toLowerCase()
}

function getWindowTitle(window: PlatformWindow): string {
  if (typeof window.getTitle === 'function') {
    return String(window.getTitle() || '')
  }
  return String(window.title || '')
}

function getWindowClassName(window: PlatformWindow): string {
  return String(window.className || '')
}

function getWindowPath(window: PlatformWindow): string {
  return String(window.path || '')
}

function getExecutableName(window: PlatformWindow): string {
  const rawPath = getWindowPath(window)
  if (!rawPath) return ''
  return normalizeWindowText(path.basename(rawPath))
}

function scoreWindowCandidate(window: PlatformWindow, appType: AppType): WindowCandidate {
  const config = getWindowMatchConfig(appType)
  const title = normalizeWindowText(getWindowTitle(window))
  const className = normalizeWindowText(getWindowClassName(window))
  const rawPath = normalizeWindowText(getWindowPath(window))
  const executable = getExecutableName(window)
  const bounds = getWindowBounds(window)
  const hasValidBounds = validateWindowBounds(bounds)
  const isVisible = typeof window.isVisible === 'function' ? Boolean(window.isVisible()) : true
  const isIconic = Boolean(window.isIconic)
  const isZoomed = Boolean(window.isZoomed)

  let score = 0

  if (isAuxiliaryWechatWindow(title, className)) {
    score -= 10000
  }

  if (config.exactTitleNames.includes(title)) {
    score += 120
  }
  if (config.titleKeywords.some((keyword) => title.includes(keyword))) {
    score += 70
  }
  if (config.pathKeywords.includes(executable)) {
    score += 180
  } else if (config.pathKeywords.some((keyword) => rawPath.includes(keyword))) {
    score += 140
  }
  if (isVisible) {
    score += 20
  }
  if (hasValidBounds) {
    score += 20
  }
  if (isIconic) {
    score -= 15
  }

  return {
    window,
    title,
    className,
    executable,
    rawPath,
    isVisible,
    isIconic,
    isZoomed,
    bounds,
    hasValidBounds,
    score
  }
}

function isAuxiliaryWechatWindow(title: string, className: string): boolean {
  const text = `${title} ${className}`
  return /tray|statusbar|msctfime|default ime|ime|tooltip|shadow|popup/.test(text)
}

function formatCandidate(candidate: WindowCandidate): string {
  const width = candidate.bounds?.width ?? '?'
  const height = candidate.bounds?.height ?? '?'
  const title = candidate.title || '<empty>'
  const executable = candidate.executable || '<unknown>'
  return `title="${title}" exe="${executable}" visible=${candidate.isVisible} iconic=${candidate.isIconic} zoomed=${candidate.isZoomed} bounds=${width}x${height} score=${candidate.score}`
}

function logWindowsCandidates(
  appType: AppType,
  candidates: WindowCandidate[],
  reason: string
): void {
  if (candidates.length === 0) {
    console.warn(`[window-utils] 未扫描到任何窗口候选 | appType=${appType} | reason=${reason}`)
    return
  }

  const summary = candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map(formatCandidate)
    .join(' | ')

  console.warn(
    `[window-utils] 微信窗口识别失败 | appType=${appType} | reason=${reason} | candidates=${summary}`
  )
}

function selectBestWindowCandidate(
  appType: AppType,
  windows: PlatformWindow[]
): WindowCandidate | null {
  const candidates = windows
    .map((window) => scoreWindowCandidate(window, appType))
    .filter((candidate) => candidate.score > 0)
    .sort((a, b) => b.score - a.score || getCandidateArea(b) - getCandidateArea(a))

  return candidates[0] || null
}

function getCandidateArea(candidate: WindowCandidate): number {
  return Math.max(0, candidate.bounds?.width || 0) * Math.max(0, candidate.bounds?.height || 0)
}

function toDebugInfo(candidate: WindowCandidate): WindowDebugInfo {
  return {
    title: candidate.title,
    className: candidate.className,
    executable: candidate.executable,
    rawPath: candidate.rawPath,
    isVisible: candidate.isVisible,
    isIconic: candidate.isIconic,
    isZoomed: candidate.isZoomed,
    bounds: candidate.bounds,
    hasValidBounds: candidate.hasValidBounds,
    score: candidate.score
  }
}

type PlatformWindow = {
  getBounds?: () => WindowBounds
  bounds?: WindowBounds | null
  [key: string]: any
}

async function getWechatWindowInWin(appType: AppType): Promise<PlatformWindow | null> {
  try {
    const candidatePool = await queryWindowsProcessWindows(appType)

    const bestCandidate = selectBestWindowCandidate(appType, candidatePool)
    if (!bestCandidate) {
      logWindowsCandidates(
        appType,
        candidatePool.map((window) => scoreWindowCandidate(window, appType)),
        'no_match'
      )
      return null
    }

    if (!bestCandidate.hasValidBounds) {
      logWindowsCandidates(
        appType,
        candidatePool.map((window) => scoreWindowCandidate(window, appType)),
        'invalid_bounds'
      )
      return null
    }

    return bestCandidate.window || null
  } catch (err: any) {
    console.error('[window-utils] getWechatWindowInWin error:', err?.stack || err)
    return null
  }
}

async function queryWindowsProcessWindows(appType: AppType): Promise<PlatformWindow[]> {
  const processNames = appType === 'wework' ? ['WXWork', 'WeCom'] : ['Weixin', 'WeChat']

  const processNamesLiteral = processNames.map((name) => `'${name}'`).join(', ')
  const script = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type @"
using System;
using System.Runtime.InteropServices;
public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
public static class Win32 {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")]
  public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder text, int count);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int GetClassName(IntPtr hWnd, System.Text.StringBuilder text, int count);
  [DllImport("user32.dll")]
  public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")]
  public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")]
  public static extern bool IsZoomed(IntPtr hWnd);
}
"@
$processNames = @(${processNamesLiteral})
$processById = @{}
Get-Process -Name $processNames -ErrorAction SilentlyContinue | ForEach-Object {
  $processById[[int]$_.Id] = $_
}

$rows = New-Object System.Collections.Generic.List[object]
$callback = [Win32+EnumWindowsProc]{
  param([IntPtr]$handle, [IntPtr]$lParam)

  [uint32]$windowProcessId = 0
  [void][Win32]::GetWindowThreadProcessId($handle, [ref]$windowProcessId)
  if (-not $processById.ContainsKey([int]$windowProcessId)) {
    return $true
  }

  $process = $processById[[int]$windowProcessId]
  $rect = New-Object RECT
  $ok = [Win32]::GetWindowRect($handle, [ref]$rect)
  $titleBuilder = New-Object System.Text.StringBuilder 512
  [void][Win32]::GetWindowText($handle, $titleBuilder, 512)
  $classBuilder = New-Object System.Text.StringBuilder 256
  [void][Win32]::GetClassName($handle, $classBuilder, 256)
  $processPath = $null
  try { $processPath = $process.Path } catch {}
  if (-not $processPath) {
    $processPath = ($process.ProcessName + '.exe')
  }

  $rows.Add([PSCustomObject]@{
    id = [int64]$handle
    processId = [int]$windowProcessId
    processName = $process.ProcessName
    title = $titleBuilder.ToString()
    path = $processPath
    className = $classBuilder.ToString()
    isVisible = [Win32]::IsWindowVisible($handle)
    isIconic = [Win32]::IsIconic($handle)
    isZoomed = [Win32]::IsZoomed($handle)
    x = if ($ok) { $rect.Left } else { $null }
    y = if ($ok) { $rect.Top } else { $null }
    width = if ($ok) { $rect.Right - $rect.Left } else { $null }
    height = if ($ok) { $rect.Bottom - $rect.Top } else { $null }
  })
  return $true
}
[void][Win32]::EnumWindows($callback, [IntPtr]::Zero)
if ($rows.Count -gt 0) {
  $rows | ConvertTo-Json -Depth 4 -Compress
}
`

  const { stdout, stderr } = await execFileAsync(
    'powershell.exe',
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
    {
      timeout: 7000,
      windowsHide: true,
      maxBuffer: 1024 * 1024
    }
  )

  const stderrOutput = String(stderr || '').trim()
  if (stderrOutput) {
    console.warn('[window-utils] queryWindowsProcessWindows stderr:', stderrOutput)
  }

  const output = String(stdout || '').trim()
  if (!output) {
    return []
  }

  const parsed = JSON.parse(output)
  const rows = Array.isArray(parsed) ? parsed : [parsed]
  return rows.map(toPlatformWindowFromProcessInfo)
}

function toOptionalNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }

  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) {
      return parsed
    }
  }

  return undefined
}

function toWindowBounds(info: WindowsProcessWindowInfo): WindowBounds | null {
  const x = toOptionalNumber(info.x)
  const y = toOptionalNumber(info.y)
  const width = toOptionalNumber(info.width)
  const height = toOptionalNumber(info.height)

  if (x === undefined || y === undefined || width === undefined || height === undefined) {
    return null
  }

  return { x, y, width, height }
}

function toPlatformWindowFromProcessInfo(info: WindowsProcessWindowInfo): PlatformWindow {
  const bounds = toWindowBounds(info)
  return {
    id: info.id,
    processId: info.processId,
    owner: { name: info.processName },
    title: info.title,
    className: info.className || '',
    path: info.path,
    bounds,
    getTitle: () => info.title,
    getBounds: () => bounds || {},
    isVisible: () => info.isVisible,
    isIconic: Boolean(info.isIconic),
    isZoomed: Boolean(info.isZoomed)
  }
}

async function getWechatWindowInMac(appType: AppType): Promise<PlatformWindow | null> {
  const windows = await getOpenWindowsSafe()
  if (!windows || windows.length === 0) {
    return null
  }
  return getWechatWindow(appType, windows) || null
}

function getWindowBounds(window: PlatformWindow): {
  x?: number
  y?: number
  width?: number
  height?: number
} | null {
  if (typeof window.getBounds === 'function') {
    return window.getBounds()
  }
  if (window.bounds) {
    return window.bounds
  }
  return null
}

function validateWindowBounds(
  bounds: { x?: number; y?: number; width?: number; height?: number } | null
): bounds is { x: number; y: number; width: number; height: number } {
  if (!bounds) return false
  if (
    bounds.x === undefined ||
    bounds.y === undefined ||
    !bounds.width ||
    !bounds.height ||
    (bounds.width && bounds.width < 100) ||
    (bounds.height && bounds.height < 100)
  ) {
    return false
  }
  const isVisible = bounds.width > 0 && bounds.height > 0
  return isVisible
}

interface WechatWindowInfoCache {
  result: any | null
  timestamp: number
}
const WINDOW_INFO_CACHE_DURATION = 5000 // 5 seconds cache
const wechatWindowInfoCache = new Map<AppType, WechatWindowInfoCache>()
const wechatWindowInfoPendingPromises = new Map<AppType, Promise<any>>()

export function clearWechatWindowInfoCache(appType?: AppType): void {
  if (appType) {
    wechatWindowInfoCache.delete(appType)
    wechatWindowInfoPendingPromises.delete(appType)
    return
  }

  wechatWindowInfoCache.clear()
  wechatWindowInfoPendingPromises.clear()
}

async function queryWin32WindowStateByHandle(handle: number): Promise<WechatWindowState | null> {
  if (!IS_WINDOWS || !Number.isFinite(handle) || handle <= 0) {
    return null
  }

  const script = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type @"
using System;
using System.Runtime.InteropServices;
public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
public static class Win32State {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder text, int count);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int GetClassName(IntPtr hWnd, System.Text.StringBuilder text, int count);
  [DllImport("user32.dll")]
  public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")]
  public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")]
  public static extern bool IsZoomed(IntPtr hWnd);
}
"@
$handle = [IntPtr]${Math.trunc(handle)}
$rect = New-Object RECT
$rectOk = [Win32State]::GetWindowRect($handle, [ref]$rect)
$titleBuilder = New-Object System.Text.StringBuilder 512
[void][Win32State]::GetWindowText($handle, $titleBuilder, 512)
$classBuilder = New-Object System.Text.StringBuilder 256
[void][Win32State]::GetClassName($handle, $classBuilder, 256)
[PSCustomObject]@{
  handle = [int64]$handle
  title = $titleBuilder.ToString()
  className = $classBuilder.ToString()
  isVisible = [Win32State]::IsWindowVisible($handle)
  isIconic = [Win32State]::IsIconic($handle)
  isZoomed = [Win32State]::IsZoomed($handle)
  rectOk = $rectOk
  x = if ($rectOk) { $rect.Left } else { $null }
  y = if ($rectOk) { $rect.Top } else { $null }
  width = if ($rectOk) { $rect.Right - $rect.Left } else { $null }
  height = if ($rectOk) { $rect.Bottom - $rect.Top } else { $null }
} | ConvertTo-Json -Compress
`

  try {
    const { stdout, stderr } = await execFileAsync(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
      {
        timeout: 3000,
        windowsHide: true,
        maxBuffer: 1024 * 128
      }
    )

    const stderrOutput = String(stderr || '').trim()
    if (stderrOutput) {
      console.warn('[window-utils] queryWin32WindowState stderr:', stderrOutput)
    }

    const output = String(stdout || '').trim()
    if (!output) return null
    const parsed = JSON.parse(output)
    const bounds =
      parsed?.rectOk &&
      Number.isFinite(Number(parsed.x)) &&
      Number.isFinite(Number(parsed.y)) &&
      Number.isFinite(Number(parsed.width)) &&
      Number.isFinite(Number(parsed.height))
        ? {
            x: Number(parsed.x),
            y: Number(parsed.y),
            width: Number(parsed.width),
            height: Number(parsed.height)
          }
        : null

    return {
      handle: Number(parsed.handle || handle),
      title: String(parsed.title || ''),
      className: String(parsed.className || ''),
      isVisible: Boolean(parsed.isVisible),
      isIconic: Boolean(parsed.isIconic),
      isZoomed: Boolean(parsed.isZoomed),
      bounds
    }
  } catch (err: any) {
    console.warn('[window-utils] queryWin32WindowState failed:', err?.message || err)
    return null
  }
}

export async function getWechatWindowState(
  appType: AppType,
  options: { forceRefresh?: boolean } = {}
): Promise<WechatWindowState | null> {
  const windowInfo = await getWechatWindowInfo(appType, { forceRefresh: options.forceRefresh })
  const handle = Number(windowInfo?.wechatWindow?.id)
  if (!Number.isFinite(handle) || handle <= 0) {
    return null
  }

  if (IS_WINDOWS) {
    return queryWin32WindowStateByHandle(handle)
  }

  return {
    handle,
    title: String(windowInfo?.wechatWindow?.title || ''),
    className: String(windowInfo?.wechatWindow?.className || ''),
    isVisible:
      typeof windowInfo?.wechatWindow?.isVisible === 'function'
        ? Boolean(windowInfo.wechatWindow.isVisible())
        : true,
    isIconic: Boolean(windowInfo?.wechatWindow?.isIconic),
    isZoomed: Boolean(windowInfo?.wechatWindow?.isZoomed),
    bounds: windowInfo?.bounds || null
  }
}

export async function restoreWechatWindowAfterAction(
  appType: AppType,
  before: WechatWindowState | null,
  label: string
): Promise<void> {
  if (!IS_WINDOWS || !before?.handle) {
    return
  }

  const after = await queryWin32WindowStateByHandle(before.handle)
  const needsRestore =
    !after ||
    !after.isVisible ||
    after.isIconic ||
    (before.isZoomed && !after.isZoomed)

  console.log('[window-utils] WeChat window state after action:', {
    label,
    before,
    after,
    needsRestore
  })

  if (!needsRestore) {
    return
  }

  const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class Win32Restore {
  [DllImport("user32.dll")]
  public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")]
  public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")]
  public static extern bool IsZoomed(IntPtr hWnd);
  [DllImport("user32.dll")]
  public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")]
  public static extern bool SetForegroundWindow(IntPtr hWnd);
}
"@
$handle = [IntPtr]${Math.trunc(before.handle)}
if ([Win32Restore]::IsIconic($handle)) {
  [void][Win32Restore]::ShowWindowAsync($handle, 9)
}
if (-not [Win32Restore]::IsWindowVisible($handle)) {
  [void][Win32Restore]::ShowWindowAsync($handle, 5)
}
if (${before.isZoomed ? '$true' : '$false'} -and -not [Win32Restore]::IsZoomed($handle)) {
  [void][Win32Restore]::ShowWindowAsync($handle, 3)
}
[void][Win32Restore]::BringWindowToTop($handle)
$ok = [Win32Restore]::SetForegroundWindow($handle)
if ($ok) { 'true' } else { 'false' }
`

  try {
    clearWechatWindowInfoCache(appType)
    const { stdout, stderr } = await execFileAsync(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
      {
        timeout: 3000,
        windowsHide: true,
        maxBuffer: 1024 * 128
      }
    )
    const stderrOutput = String(stderr || '').trim()
    if (stderrOutput) {
      console.warn('[window-utils] restoreWechatWindowAfterAction stderr:', stderrOutput)
    }
    console.log('[window-utils] restoreWechatWindowAfterAction:', {
      label,
      handle: before.handle,
      restored: String(stdout || '').trim().toLowerCase().includes('true'),
      current: await queryWin32WindowStateByHandle(before.handle)
    })
  } catch (err: any) {
    console.warn('[window-utils] restoreWechatWindowAfterAction failed:', err?.message || err)
  } finally {
    clearWechatWindowInfoCache(appType)
  }
}

export async function focusWechatWindow(appType: AppType): Promise<boolean> {
  if (!IS_WINDOWS) {
    return true
  }

  try {
    const windowInfo = await getWechatWindowInfo(appType, { forceRefresh: true })
    const rawHandle = windowInfo?.wechatWindow?.id
    const handle = Number(rawHandle)
    if (!Number.isFinite(handle) || handle <= 0) {
      console.warn('[window-utils] focusWechatWindow missing hwnd:', rawHandle)
      return false
    }

    const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class Win32Focus {
  [DllImport("user32.dll")]
  public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")]
  public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")]
  public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")]
  public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll", SetLastError=true)]
  public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
}
"@
$handle = [IntPtr]${Math.trunc(handle)}
if ([Win32Focus]::IsIconic($handle)) {
  [void][Win32Focus]::ShowWindowAsync($handle, 9)
} elseif (-not [Win32Focus]::IsWindowVisible($handle)) {
  [void][Win32Focus]::ShowWindowAsync($handle, 5)
}
[void][Win32Focus]::BringWindowToTop($handle)
[void][Win32Focus]::SetWindowPos($handle, [IntPtr]::Zero, 0, 0, 0, 0, 0x0001 -bor 0x0002)
$ok = [Win32Focus]::SetForegroundWindow($handle)
if ($ok) { 'true' } else { 'false' }
`

    const { stdout, stderr } = await execFileAsync(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
      {
        timeout: 3000,
        windowsHide: true,
        maxBuffer: 1024 * 256
      }
    )

    const stderrOutput = String(stderr || '').trim()
    if (stderrOutput) {
      console.warn('[window-utils] focusWechatWindow stderr:', stderrOutput)
    }

    const focused = String(stdout || '')
      .trim()
      .toLowerCase()
      .includes('true')
    console.log('[window-utils] focusWechatWindow:', {
      appType,
      handle,
      focused,
      state: await queryWin32WindowStateByHandle(handle)
    })
    return focused
  } catch (err: any) {
    console.warn('[window-utils] focusWechatWindow failed:', err?.message || err)
    return false
  }
}

export async function getWechatWindowInfo(
  appType: AppType,
  options: { forceRefresh?: boolean } = {}
) {
  const cached = wechatWindowInfoCache.get(appType)
  const now = Date.now()
  if (!options.forceRefresh && cached && now - cached.timestamp < WINDOW_INFO_CACHE_DURATION) {
    return cached.result
  }

  const pendingPromise = wechatWindowInfoPendingPromises.get(appType)
  if (!options.forceRefresh && pendingPromise) return pendingPromise

  const queryPromise = (async () => {
    try {
      const wechatWindow = IS_WINDOWS
        ? await getWechatWindowInWin(appType)
        : IS_MAC
          ? await getWechatWindowInMac(appType)
          : null
      if (!wechatWindow) return null

      const bounds = getWindowBounds(wechatWindow)
      if (!validateWindowBounds(bounds)) return null

      const display = screen.getDisplayMatching({
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height
      })

      const result = {
        wechatWindow,
        bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
        wechatType: appType,
        display: { id: display.id, scaleFactor: display.scaleFactor, bounds: display.bounds }
      }
      wechatWindowInfoCache.set(appType, { result, timestamp: Date.now() })
      return result
    } catch (e) {
      console.error('getWechatWindowInfo error:', e)
      return null
    } finally {
      wechatWindowInfoPendingPromises.delete(appType)
    }
  })()

  wechatWindowInfoPendingPromises.set(appType, queryPromise)
  return queryPromise
}

export async function debugScanWechatWindows(appType: AppType): Promise<WindowDebugInfo[]> {
  if (!IS_WINDOWS) {
    return []
  }

  try {
    const candidatePool = await queryWindowsProcessWindows(appType)
    return candidatePool
      .map((window) => scoreWindowCandidate(window, appType))
      .filter((candidate) => candidate.score > 0)
      .sort((a, b) => b.score - a.score)
      .map(toDebugInfo)
  } catch (err: any) {
    console.error('[window-utils] debugScanWechatWindows error:', err?.stack || err)
    return []
  }
}

export const getWindowInfo = async (
  appType: AppType = 'wechat',
  includeScreenshot: boolean = true
) => {
  if (!includeScreenshot) {
    const result = await getWechatWindowInfo(appType)
    if (!result) return null
    return {
      wechatWindow: result.wechatWindow,
      bounds: result.bounds,
      wechatType: result.wechatType,
      scaleFactor: result.display.scaleFactor
    }
  }

  try {
    const windowCore = await getWechatWindowInfo(appType)
    if (!windowCore) return null

    const result = await captureWechatWindow(appType)
    if (!result.success || !result.screenshotBase64) return null

    return {
      wechatWindow: windowCore.wechatWindow,
      bounds: result.bounds!,
      wechatType: windowCore.wechatType,
      scaleFactor: result.display!.scaleFactor,
      screenshot: result.screenshotBase64
    }
  } catch (error) {
    console.error('getWindowInfo failure:', error)
    return null
  }
}

/**
 * 同步获取窗口信息（从内存缓存读取，不发起系统调用）
 * 前提：measureLayout 时已经调过 getWindowInfo/getWechatWindowInfo，缓存有数据
 */
export function getWindowInfoSync(appType: AppType): {
  bounds: { x: number; y: number; width: number; height: number }
  scaleFactor: number
} | null {
  const cached = wechatWindowInfoCache.get(appType)
  if (!cached?.result) return null

  return {
    bounds: cached.result.bounds,
    scaleFactor: cached.result.display?.scaleFactor || 1
  }
}

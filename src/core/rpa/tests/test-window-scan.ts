import { debugScanWechatWindows, getWechatWindowInfo } from '../window-utils'
import { AppType } from '../types'

export async function runWindowScanTest(appType: AppType = 'wechat') {
  console.log(`[Test] Running window scan for appType=${appType} ...`)

  const candidates = await debugScanWechatWindows(appType)
  console.log('[Test] Candidates:')
  console.log(JSON.stringify(candidates, null, 2))

  const selected = await getWechatWindowInfo(appType)
  console.log('[Test] Selected window:')
  console.log(
    JSON.stringify(
      selected
        ? {
            bounds: selected.bounds,
            wechatType: selected.wechatType,
            display: selected.display
          }
        : null,
      null,
      2
    )
  )
}

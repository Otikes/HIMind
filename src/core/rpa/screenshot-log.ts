export interface ChatScreenshotSnapshot {
  dataUrl: string
  capturedAt: string
}

export interface ChatScreenshotComparisonLog {
  previous: ChatScreenshotSnapshot | null
  current: ChatScreenshotSnapshot | null
  updatedAt: string
  status: 'baseline' | 'compared'
  hasDiff: boolean | null
  diffPercentage: number | null
  identical: boolean | null
}

type ChatScreenshotComparisonListener = (entry: ChatScreenshotComparisonLog) => void

let latestChatScreenshotComparison: ChatScreenshotComparisonLog = {
  previous: null,
  current: null,
  updatedAt: '',
  status: 'baseline',
  hasDiff: null,
  diffPercentage: null,
  identical: null
}
let chatScreenshotComparisonListener: ChatScreenshotComparisonListener | null = null

export function setChatScreenshotComparisonListener(
  listener: ChatScreenshotComparisonListener | null
): void {
  chatScreenshotComparisonListener = listener
}

export function getLatestChatScreenshotComparison(): ChatScreenshotComparisonLog {
  return latestChatScreenshotComparison
}

export function publishChatScreenshotDataUrl(
  dataUrl: string,
  capturedAt = new Date().toISOString()
): void {
  if (!dataUrl) {
    return
  }

  const normalizedDataUrl = dataUrl.startsWith('data:')
    ? dataUrl
    : `data:image/png;base64,${dataUrl}`

  const entry: ChatScreenshotComparisonLog = {
    previous: latestChatScreenshotComparison.current || latestChatScreenshotComparison.previous,
    current: {
      dataUrl: normalizedDataUrl,
      capturedAt
    },
    updatedAt: capturedAt,
    status: 'baseline',
    hasDiff: null,
    diffPercentage: null,
    identical: null
  }

  latestChatScreenshotComparison = entry
  chatScreenshotComparisonListener?.(entry)
}

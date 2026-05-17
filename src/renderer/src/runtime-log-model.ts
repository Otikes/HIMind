export interface LogEntry {
  createdAt?: string
  time: string
  type: 'thinking' | 'reply' | 'skip' | 'error'
  scope: 'runtime' | 'agent'
  content: string
}

export type LogScope = LogEntry['scope']
export type LogPanelTab = 'runtime' | 'screenshot'
export type AgentActivity = 'idle' | 'planning' | 'generating' | 'completed' | 'blocked' | 'error'
export type StatusTone = 'idle' | 'active' | 'success' | 'warning' | 'error'

export interface ScreenshotSnapshot {
  dataUrl: string
  capturedAt: string
}

export interface ScreenshotComparisonLog {
  previous: ScreenshotSnapshot | null
  current: ScreenshotSnapshot | null
  updatedAt: string
  status: 'baseline' | 'compared'
  hasDiff: boolean | null
  diffPercentage: number | null
  identical: boolean | null
}

export function formatLogTime(value?: string): string {
  if (!value) {
    return new Date().toLocaleTimeString('en-US', { hour12: false })
  }

  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toLocaleTimeString('en-US', { hour12: false })
  }

  return parsed.toLocaleTimeString('en-US', { hour12: false })
}

export function deriveAgentActivity(logs: LogEntry[]): AgentActivity {
  const latestAgentLog = [...logs].reverse().find((entry) => entry.scope === 'agent')
  if (!latestAgentLog) {
    return 'idle'
  }

  if (latestAgentLog.type === 'error') {
    return 'error'
  }

  if (latestAgentLog.type === 'reply') {
    return /已发送生成图片|已发送图片并附带文案/i.test(latestAgentLog.content)
      ? 'completed'
      : 'idle'
  }

  if (latestAgentLog.type !== 'thinking') {
    return 'idle'
  }

  if (
    latestAgentLog.content.includes('图片生成失败') ||
    latestAgentLog.content.includes('未进入实际生成') ||
    latestAgentLog.content.includes('安全检查未通过')
  ) {
    return latestAgentLog.content.includes('图片生成失败') ? 'error' : 'blocked'
  }

  if (
    latestAgentLog.content.includes('当前状态：生成中') ||
    latestAgentLog.content.includes('生图提示词：') ||
    latestAgentLog.content.includes('生图负向词：') ||
    latestAgentLog.content.includes('生图参考图：')
  ) {
    return 'generating'
  }

  if (
    latestAgentLog.content.includes('正在规划出图任务') ||
    latestAgentLog.content.includes('正在分析聊天内容')
  ) {
    return 'planning'
  }

  return 'idle'
}

export function getAgentActivityTone(activity: AgentActivity): StatusTone {
  switch (activity) {
    case 'planning':
    case 'generating':
      return 'active'
    case 'completed':
      return 'success'
    case 'blocked':
      return 'warning'
    case 'error':
      return 'error'
    default:
      return 'idle'
  }
}

import { type JSX, useCallback, useEffect, useMemo, useState } from 'react'
import { t } from './i18n'
import { RuntimeLogPanel } from './RuntimeLogPanel'
import CursorPositionBadge from './CursorPositionBadge'
import { useCursorPosition } from './useCursorPosition'
import {
  deriveAgentActivity,
  formatLogTime,
  getAgentActivityTone,
  type LogEntry,
  type LogPanelTab,
  type ScreenshotComparisonLog,
  type StatusTone
} from './runtime-log-model'

type EngineStatus = 'idle' | 'running' | 'error'

function getStatusTone(status: EngineStatus): StatusTone {
  switch (status) {
    case 'running':
      return 'active'
    case 'error':
      return 'error'
    default:
      return 'idle'
  }
}

function getStatusLabel(status: EngineStatus): string {
  switch (status) {
    case 'running':
      return t('status.running')
    case 'error':
      return t('status.error')
    default:
      return t('status.idle')
  }
}

function getCombinedStatusMeta(
  status: EngineStatus,
  agentActivity: ReturnType<typeof deriveAgentActivity>
): { tone: StatusTone; label: string } {
  const statusTone = getStatusTone(status)
  const statusLabel = getStatusLabel(status)

  if (agentActivity === 'idle') {
    return { tone: statusTone, label: statusLabel }
  }

  return {
    tone: getAgentActivityTone(agentActivity),
    label: `${statusLabel} · ${t(`control.agentStatus.${agentActivity}` as never)}`
  }
}

function FloatingLogApp(): JSX.Element {
  const [status, setStatus] = useState<EngineStatus>('idle')
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [activeLogTab, setActiveLogTab] = useState<LogPanelTab>('runtime')
  const [screenshotLog, setScreenshotLog] = useState<ScreenshotComparisonLog | null>(null)
  const [engineAction, setEngineAction] = useState<'starting' | 'stopping' | null>(null)
  const cursorPosition = useCursorPosition()

  const addLog = useCallback(
    (entry: {
      type: LogEntry['type']
      scope?: LogEntry['scope']
      content: string
      createdAt?: string
    }) => {
      setLogs((prev) => [
        ...prev.slice(-199),
        {
          createdAt: entry.createdAt,
          time: formatLogTime(entry.createdAt),
          type: entry.type,
          scope: entry.scope || 'runtime',
          content: entry.content
        }
      ])
    },
    []
  )

  useEffect(() => {
    let disposed = false

    const load = async () => {
      const statusResult = (await window.electron?.invoke('engine:status')) as
        | { status?: EngineStatus; running?: boolean }
        | undefined
      const entries = (await window.electron?.invoke('engine:getRecentLogs', 120)) as
        | Array<{
            type: LogEntry['type']
            scope?: LogEntry['scope']
            content: string
            createdAt?: string
          }>
        | undefined
      const latestScreenshotLog = (await window.electron?.invoke(
        'engine:getLatestScreenshotLog'
      )) as ScreenshotComparisonLog | undefined

      if (disposed) {
        return
      }

      if (statusResult?.status) {
        setStatus(statusResult.status)
      } else if (typeof statusResult?.running === 'boolean') {
        setStatus(statusResult.running ? 'running' : 'idle')
      }

      setScreenshotLog(latestScreenshotLog || null)

      if (!entries?.length) {
        return
      }

      setLogs(
        entries.map((entry) => ({
          createdAt: entry.createdAt,
          time: formatLogTime(entry.createdAt),
          type: entry.type,
          scope: entry.scope || 'runtime',
          content: entry.content
        }))
      )
    }

    void load()

    const cleanupLog = window.electron?.on(
      'engine:log',
      (entry: {
        type: LogEntry['type']
        scope?: LogEntry['scope']
        content: string
        createdAt?: string
      }) => addLog(entry)
    )
    const cleanupState = window.electron?.on('engine:state', (data: { status: EngineStatus }) => {
      setStatus(data.status)
    })
    const cleanupScreenshot = window.electron?.on(
      'engine:screenshotLog',
      (entry: ScreenshotComparisonLog) => {
        setScreenshotLog(entry)
      }
    )

    return () => {
      disposed = true
      cleanupLog?.()
      cleanupState?.()
      cleanupScreenshot?.()
    }
  }, [addLog])

  const agentActivity = useMemo(() => deriveAgentActivity(logs), [logs])
  const combinedStatus = useMemo(
    () => getCombinedStatusMeta(status, agentActivity),
    [agentActivity, status]
  )

  const handleRestore = useCallback(async () => {
    await window.electron?.invoke('window:restoreMain')
  }, [])

  const handleHide = useCallback(async () => {
    await window.electron?.invoke('window:hideFloatingLog')
  }, [])

  const handlePrimaryAction = useCallback(async () => {
    if (engineAction) {
      return
    }

    if (status === 'running') {
      setEngineAction('stopping')
      try {
        await window.electron?.invoke('engine:stop')
      } finally {
        setEngineAction(null)
      }
      return
    }

    setEngineAction('starting')
    try {
      await window.electron?.invoke('engine:start')
    } finally {
      setEngineAction(null)
    }
  }, [engineAction, status])

  const primaryActionLabel =
    status === 'running'
      ? engineAction === 'stopping'
        ? t('control.stop.stopping')
        : t('control.stop')
      : engineAction === 'starting'
        ? t('control.start.starting')
        : t('control.start')

  return (
    <div className="floating-log-app">
      <header className="floating-log-toolbar">
        <div className="floating-log-toolbar-head">
          <div className="floating-log-title-block">
            <div className="floating-log-title-row">
              <CursorPositionBadge
                position={cursorPosition}
                className="cursor-position-badge-floating"
              />
              <div className={`control-status-chip floating-log-status-chip ${combinedStatus.tone}`}>
                <span className={`status-dot ${status}`} />
                <span className="status-text">{combinedStatus.label}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="floating-log-toolbar-body">
          <div className="floating-log-toolbar-main" />

          <div className="floating-log-toolbar-actions">
            <button
              className={`floating-log-button floating-log-button-compact ${
                status === 'running' ? 'floating-log-button-danger' : 'floating-log-button-primary'
              }`}
              disabled={Boolean(engineAction)}
              onClick={handlePrimaryAction}
            >
              {primaryActionLabel}
            </button>
            <button
              className="floating-log-button floating-log-button-secondary floating-log-button-compact"
              onClick={handleHide}
            >
              {t('floatingLog.hide')}
            </button>
            <button
              className="floating-log-button floating-log-button-highlight floating-log-button-compact"
              onClick={handleRestore}
            >
              {t('floatingLog.restore')}
            </button>
          </div>
        </div>
      </header>

      <div className="floating-log-content">
        <RuntimeLogPanel
          logs={logs}
          activeLogTab={activeLogTab}
          onTabChange={setActiveLogTab}
          screenshotLog={screenshotLog}
          compact
          hideTitle
          panelClassName="floating-log-panel"
        />
      </div>

      <footer className="floating-log-actions floating-log-actions-hidden">
        <button className="floating-log-button floating-log-button-secondary" onClick={handleHide}>
          {t('floatingLog.hide')}
        </button>
        <button className="floating-log-button floating-log-button-highlight" onClick={handleRestore}>
          {t('floatingLog.restore')}
        </button>
      </footer>
    </div>
  )
}

export default FloatingLogApp

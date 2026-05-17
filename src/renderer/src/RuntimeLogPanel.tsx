import { type JSX, useEffect, useMemo, useRef, useState } from 'react'
import { t } from './i18n'
import {
  formatLogTime,
  type LogEntry,
  type LogPanelTab,
  type ScreenshotComparisonLog,
  type ScreenshotSnapshot
} from './runtime-log-model'

function getLogEntryKey(entry: LogEntry, index: number): string {
  return `${entry.createdAt || entry.time}-${entry.scope}-${entry.type}-${index}`
}

function isCollapsibleThinkingLog(entry: LogEntry): boolean {
  return entry.type === 'thinking' && (entry.content.length > 32 || entry.content.includes('\n'))
}

function ScreenshotFrame({
  label,
  snapshot
}: {
  label: string
  snapshot: ScreenshotSnapshot | null | undefined
}): JSX.Element {
  return (
    <div className="screenshot-frame">
      <div className="screenshot-frame-header">
        <span>{label}</span>
        <span>{snapshot ? formatLogTime(snapshot.capturedAt) : '--:--:--'}</span>
      </div>
      <div className="screenshot-frame-body">
        {snapshot ? (
          <img className="screenshot-frame-image" src={snapshot.dataUrl} alt={label} />
        ) : (
          <div className="screenshot-frame-empty">{t('control.log.screenshot.emptySlot')}</div>
        )}
      </div>
    </div>
  )
}

function ScreenshotLogView({
  screenshotLog,
  compact
}: {
  screenshotLog?: ScreenshotComparisonLog | null
  compact: boolean
}): JSX.Element {
  const hasScreenshots = Boolean(screenshotLog?.previous || screenshotLog?.current)

  if (!hasScreenshots) {
    return (
      <div className={`screenshot-log${compact ? ' screenshot-log-compact' : ''}`}>
        <div className="message-log-empty">{t('control.log.empty.screenshot')}</div>
      </div>
    )
  }

  return (
    <div className={`screenshot-log${compact ? ' screenshot-log-compact' : ''}`}>
      <div className="screenshot-log-grid">
        <ScreenshotFrame
          label={t('control.log.screenshot.previous')}
          snapshot={screenshotLog?.previous}
        />
        <ScreenshotFrame
          label={t('control.log.screenshot.current')}
          snapshot={screenshotLog?.current}
        />
      </div>
    </div>
  )
}

export function RuntimeLogPanel({
  logs,
  activeLogTab,
  onTabChange,
  screenshotLog,
  compact = false,
  panelClassName = 'card control-log-card',
  hideTitle = false
}: {
  logs: LogEntry[]
  activeLogTab: LogPanelTab
  onTabChange: (value: LogPanelTab) => void
  screenshotLog?: ScreenshotComparisonLog | null
  compact?: boolean
  panelClassName?: string
  hideTitle?: boolean
}): JSX.Element {
  const logRef = useRef<HTMLDivElement>(null)
  const [expandedThinkingEntries, setExpandedThinkingEntries] = useState<Record<string, boolean>>({})
  const displayedLogs = useMemo(() => (activeLogTab === 'runtime' ? logs : []), [activeLogTab, logs])

  useEffect(() => {
    if (activeLogTab === 'runtime' && logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight
    }
  }, [activeLogTab, displayedLogs])

  const panelClasses = compact ? `${panelClassName} runtime-log-panel-compact` : panelClassName
  const toggleThinkingEntry = (entryKey: string) => {
    setExpandedThinkingEntries((current) => ({
      ...current,
      [entryKey]: !current[entryKey]
    }))
  }

  return (
    <section className={panelClasses}>
      <div className="log-card-header">
        {hideTitle ? (
          <div />
        ) : (
          <div className="card-title" style={{ marginBottom: 0 }}>
            {t(activeLogTab === 'runtime' ? 'control.log' : 'control.log.screenshotTitle')}
          </div>
        )}
      </div>

      <div className="settings-tabs settings-tabs-secondary log-tabs">
        <button
          className={`settings-tab ${activeLogTab === 'runtime' ? 'active' : ''}`}
          onClick={() => onTabChange('runtime')}
          type="button"
        >
          {t('control.log.runtimeTab')}
        </button>
        <button
          className={`settings-tab ${activeLogTab === 'screenshot' ? 'active' : ''}`}
          onClick={() => onTabChange('screenshot')}
          type="button"
        >
          {t('control.log.screenshotTab')}
        </button>
      </div>

      {activeLogTab === 'screenshot' ? (
        <ScreenshotLogView screenshotLog={screenshotLog} compact={compact} />
      ) : (
        <div className={`message-log${compact ? ' message-log-compact' : ''}`} ref={logRef}>
          {displayedLogs.length === 0 ? (
            <div className="message-log-empty">{t('control.log.empty.runtime')}</div>
          ) : (
            displayedLogs.map((entry, index) => {
              const entryKey = getLogEntryKey(entry, index)
              const collapsible = isCollapsibleThinkingLog(entry)
              const expanded = Boolean(expandedThinkingEntries[entryKey])

              return (
                <div
                  className={`log-entry ${entry.scope === 'agent' ? 'agent' : 'runtime'} ${
                    collapsible ? 'log-entry-collapsible' : ''
                  } ${expanded ? 'expanded' : ''}`}
                  key={entryKey}
                >
                  <div className="log-entry-main">
                    <span className="log-time">{entry.time}</span>
                    <span className={`log-scope ${entry.scope}`}>
                      {t(
                        entry.scope === 'agent'
                          ? 'control.log.scope.agent'
                          : 'control.log.scope.runtime'
                      )}
                    </span>
                    <span className={`log-type ${entry.type}`}>
                      {t(`control.log.${entry.type}` as never)}
                    </span>
                    <span
                      className={`log-content ${
                        collapsible && !expanded ? 'log-content-collapsed' : ''
                      }`}
                    >
                      {entry.content}
                    </span>
                    {collapsible ? (
                      <button
                        className="log-entry-toggle"
                        type="button"
                        onClick={() => toggleThinkingEntry(entryKey)}
                      >
                        {expanded ? t('control.log.collapse') : t('control.log.expand')}
                      </button>
                    ) : null}
                  </div>
                </div>
              )
            })
          )}
        </div>
      )}
    </section>
  )
}

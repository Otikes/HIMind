import { type JSX, useCallback, useEffect, useMemo, useState } from 'react'
import { createDefaultAppSettings } from '../../shared/app-settings'
import type { AppSettings } from '../../shared/app-settings'
import { t } from './i18n'
import { RuntimeLogPanel } from './RuntimeLogPanel'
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
type MetricTone = 'default' | 'success' | 'warning'

interface ControlHomeProps {
  status: EngineStatus
  setStatus: (value: EngineStatus) => void
  actionBusy: 'starting' | 'stopping' | null
  onStart: () => void
  onStop: () => void
  onSettings: () => void
}

interface HomeMetric {
  label: string
  value: string
  hint?: string
  tone: MetricTone
  editable?: boolean
}

interface HomeAdItem {
  id: string
  badge?: string
  title: string
  description: string
}

// Optional home promotions; the entire ad section stays hidden when this list is empty.
const HOME_AD_ITEMS: HomeAdItem[] = []

const PlayIcon = (): JSX.Element => (
  <svg viewBox="0 0 24 24" fill="currentColor">
    <path d="M8 5.14v14l11-7-11-7z" />
  </svg>
)

const StopIcon = (): JSX.Element => (
  <svg viewBox="0 0 24 24" fill="currentColor">
    <rect x="6" y="6" width="12" height="12" rx="2" />
  </svg>
)

const GearIcon = (): JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
)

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

function getStatusTitle(status: EngineStatus): string {
  switch (status) {
    case 'running':
      return t('control.workspace.title.running')
    case 'error':
      return t('control.workspace.title.error')
    default:
      return t('control.workspace.title.idle')
  }
}

function getCombinedStatusMeta(
  status: EngineStatus,
  agentActivity: ReturnType<typeof deriveAgentActivity>
): { tone: StatusTone; label: string } {
  const statusTone = getStatusTone(status)
  const statusLabel =
    status === 'running'
      ? t('status.running')
      : status === 'error'
        ? t('status.error')
        : t('status.idle')

  if (agentActivity === 'idle') {
    return { tone: statusTone, label: statusLabel }
  }

  return {
    tone: getAgentActivityTone(agentActivity),
    label: `${statusLabel} · ${t(`control.agentStatus.${agentActivity}` as never)}`
  }
}

function getAppTypeLabel(appType: AppSettings['appType']): string {
  return appType === 'wework'
    ? t('control.project.appType.wework')
    : t('control.project.appType.wechat')
}

function buildProjectMetrics(settings: AppSettings): HomeMetric[] {
  const chatValue =
    settings.chatProvider.installed?.name ||
    settings.modelServices.chat.defaultModel ||
    settings.vision.model ||
    t('control.project.chat.empty')
  const hasCharacterName = Boolean(settings.characterProfile.name.trim())
  const hasThreeView = Boolean(settings.characterProfile.threeViewImagePath.trim())

  return [
    {
      label: t('control.project.appType'),
      value: getAppTypeLabel(settings.appType),
      tone: 'default',
      editable: true
    },
    {
      label: t('control.project.chat'),
      value: chatValue,
      hint: settings.chatProvider.installed ? t('control.project.chat.hint.custom') : '',
      tone: settings.chatProvider.installed ? 'success' : 'default'
    },
    {
      label: t('control.project.character'),
      value: hasCharacterName
        ? settings.characterProfile.name
        : t('control.project.character.empty'),
      hint: hasThreeView ? '' : t('control.project.reference.pending'),
      tone: hasThreeView ? 'success' : hasCharacterName ? 'default' : 'warning'
    }
  ]
}

function ControlHome({
  status,
  setStatus,
  actionBusy,
  onStart,
  onStop,
  onSettings
}: ControlHomeProps): JSX.Element {
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [activeLogTab, setActiveLogTab] = useState<LogPanelTab>('runtime')
  const [screenshotLog, setScreenshotLog] = useState<ScreenshotComparisonLog | null>(null)
  const [settings, setSettings] = useState<AppSettings>(createDefaultAppSettings())
  const [updatingAppType, setUpdatingAppType] = useState(false)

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
      const loadedSettings =
        ((await window.electron?.invoke('settings:getAll')) as AppSettings | undefined) ||
        createDefaultAppSettings()
      const entries = (await window.electron?.invoke('engine:getRecentLogs', 100)) as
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

      setSettings(loadedSettings)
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

    const cleanup = window.electron?.on(
      'engine:log',
      (data: {
        type: LogEntry['type']
        scope?: LogEntry['scope']
        content: string
        createdAt?: string
      }) => {
        addLog(data)

        if (data.type === 'error' && data.content.includes('引擎无法启动')) {
          setStatus('error')
        }
      }
    )
    const cleanupScreenshot = window.electron?.on(
      'engine:screenshotLog',
      (entry: ScreenshotComparisonLog) => {
        setScreenshotLog(entry)
      }
    )

    return () => {
      disposed = true
      cleanup?.()
      cleanupScreenshot?.()
    }
  }, [addLog, setStatus])

  const projectMetrics = useMemo(() => buildProjectMetrics(settings), [settings])
  const appTypeOptions = useMemo(
    () => [
      { value: 'wechat' as const, label: t('control.project.appType.wechat') },
      { value: 'wework' as const, label: t('control.project.appType.wework') }
    ],
    []
  )
  const agentActivity = useMemo(() => deriveAgentActivity(logs), [logs])
  const combinedStatus = useMemo(
    () => getCombinedStatusMeta(status, agentActivity),
    [agentActivity, status]
  )
  const homeAds = HOME_AD_ITEMS.slice(0, 3)
  const hasAds = homeAds.length > 0
  const selectedAppTypeLabel =
    appTypeOptions.find((option) => option.value === settings.appType)?.label ||
    getAppTypeLabel(settings.appType)

  const running = status === 'running'
  const primaryActionLabel = running
    ? actionBusy === 'stopping'
      ? t('control.stop.stopping')
      : t('control.stop')
    : actionBusy === 'starting'
      ? t('control.start.starting')
      : t('control.start')

  const handleAppTypeChange = useCallback(
    async (value: AppSettings['appType']) => {
      if (value === settings.appType || updatingAppType) {
        return
      }

      setUpdatingAppType(true)

      try {
        const result = (await window.electron?.invoke('settings:set', { appType: value })) as
          | { success?: boolean; settings?: AppSettings }
          | undefined

        if (result?.settings) {
          setSettings(result.settings)
          await window.electron?.invoke('engine:updateConfig', result.settings)
          return
        }

        setSettings((current) => ({
          ...current,
          appType: value
        }))
      } finally {
        setUpdatingAppType(false)
      }
    },
    [settings.appType, updatingAppType]
  )

  return (
    <div className="control-shell fade-in">
      <section className={`card control-hero control-hero-${status}`}>
        <div className="control-hero-copy">
          <div className="control-hero-head">
            <div className="control-kicker">{t('control.workspace.badge')}</div>

            <div className="control-hero-pills">
              <div className={`control-status-chip ${combinedStatus.tone}`}>
                <span className={`status-dot ${status}`} />
                <span className="status-text">{combinedStatus.label}</span>
              </div>
            </div>
          </div>

          <h1 className="control-hero-title">{getStatusTitle(status)}</h1>
        </div>
      </section>

      <div className={`control-overview-grid ${hasAds ? 'with-ads' : 'without-ads'}`}>
        <section className="card control-project-card">
          <div className="control-section-header">
            <div className="card-title control-section-title">{t('control.project.title')}</div>
            <button
              className="bottom-btn control-settings-btn"
              disabled={Boolean(actionBusy)}
              onClick={onSettings}
              title={t('tab.settings')}
              type="button"
            >
              <span className="control-settings-label">{t('tab.settings')}</span>
              <GearIcon />
            </button>
          </div>

          <div className="control-metric-grid">
            {projectMetrics.map((metric) => (
              <div className={`control-metric control-metric-${metric.tone}`} key={metric.label}>
                <div className="control-metric-label">{metric.label}</div>
                {metric.editable ? (
                  <div
                    aria-busy={updatingAppType || Boolean(actionBusy)}
                    className="control-metric-selector"
                  >
                    <div className="control-metric-selector-value" title={selectedAppTypeLabel}>
                      {selectedAppTypeLabel}
                    </div>
                    <select
                      aria-label={metric.label}
                      className="control-metric-select"
                      disabled={updatingAppType || Boolean(actionBusy)}
                      onChange={(event) =>
                        void handleAppTypeChange(event.target.value as AppSettings['appType'])
                      }
                      value={settings.appType}
                    >
                      {appTypeOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="control-metric-value" title={metric.value}>
                    {metric.value}
                  </div>
                )}
                {metric.hint ? <div className="control-metric-hint">{metric.hint}</div> : null}
              </div>
            ))}
          </div>
        </section>

        {hasAds ? (
          <section className="card control-ads-card">
            <div className="control-section-header">
              <div>
                <div className="card-title">{t('control.ads.title')}</div>
                <div className="card-subtitle">{t('control.ads.subtitle')}</div>
              </div>
            </div>

            <div className="control-ads-grid">
              {homeAds.map((ad) => (
                <div className="control-ad-card" key={ad.id}>
                  {ad.badge ? <div className="control-ad-badge">{ad.badge}</div> : null}
                  <div className="control-ad-title">{ad.title}</div>
                  <div className="control-ad-description">{ad.description}</div>
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </div>

      <RuntimeLogPanel
        logs={logs}
        activeLogTab={activeLogTab}
        onTabChange={setActiveLogTab}
        screenshotLog={screenshotLog}
      />

      <div className="control-action-bar">
        {running ? (
          <button
            className="bottom-btn bottom-btn-stop"
            disabled={Boolean(actionBusy)}
            onClick={onStop}
            type="button"
          >
            <StopIcon />
            {primaryActionLabel}
          </button>
        ) : (
          <button
            className="bottom-btn bottom-btn-play"
            disabled={Boolean(actionBusy)}
            onClick={onStart}
            type="button"
          >
            <PlayIcon />
            {primaryActionLabel}
          </button>
        )}
      </div>
    </div>
  )
}

export default ControlHome

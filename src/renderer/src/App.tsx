import { type JSX, useCallback, useEffect, useRef, useState } from 'react'
import {
  createDefaultAppSettings,
  createDefaultCoordinateConfig,
  DEFAULT_MODEL_NAME,
  DEFAULT_SERVICE_BASE_URL
} from '../../shared/app-settings'
import type {
  AppSettings,
  AppSettingsPatch,
  CharacterProfile,
  InstalledProviderInfo,
  ModelServiceAuthModeSetting,
  ModelServiceConfig,
  ModelServiceKind,
  ModelServiceProtocolSetting,
  SelfieReferenceConfig
} from '../../shared/app-settings'
import { t } from './i18n'
import BasicSettingsCard from './BasicSettingsCard'
import type { BasicSettingsSubTab } from './BasicSettingsCard'
import ControlHome from './control-home'
import CursorPositionBadge from './CursorPositionBadge'
import { useCursorPosition } from './useCursorPosition'
import './index.css'

type EngineStatus = 'idle' | 'running' | 'error'
type EngineActionState = 'starting' | 'stopping' | null
type View = 'control' | 'settings'
type SettingsMainTab = 'basic' | 'models' | 'roles' | 'project'
type I18nKey = Parameters<typeof t>[0]
type CharacterFieldKey = Exclude<
  keyof CharacterProfile,
  'additionalDetails' | 'threeViewImagePath' | 'threeViewStorageDirectory'
>

type ProviderFieldType = 'string' | 'password' | 'select' | 'boolean'
type ProtocolOption = {
  value: ModelServiceProtocolSetting
  labelKey: I18nKey
  endpointLabel?: string
}

interface ProviderSchemaField {
  type: ProviderFieldType
  title: string
  default?: string | boolean
  enum?: string[]
}

interface ProviderManifest {
  apiVersion: 1
  id: string
  name: string
  version: string
  entry: string
  capabilities: ['chat']
  configSchema: {
    type: 'object'
    properties: Record<string, ProviderSchemaField>
    required?: string[]
  }
}

interface CharacterStorageInfo {
  profileDirectory: string
  referenceDirectory: string
}

interface DataRootInfo {
  dataRootDirectory: string
  databaseDirectory: string
  providersDirectory: string
  characterProfileDirectory: string
  characterThreeViewDirectory: string
}

interface HintTooltipProps {
  content: string
  align?: 'start' | 'end'
}

const PROVIDER_NAME_LABELS: Record<string, string> = {
  'bundled-chat-provider': '默认捆绑聊天服务'
}

const PROVIDER_FIELD_LABELS: Record<string, string> = {
  apiKey: '接口密钥',
  model: '默认模型',
  systemPrompt: '聊天风格'
}

const TEXT_PROTOCOL_VALUES = new Set<ModelServiceProtocolSetting>([
  'auto',
  'openai-chat',
  'openai-responses',
  'anthropic-messages',
  'gemini-generate-content'
])

const IMAGE_TEST_PROTOCOL_VALUES = new Set<ModelServiceProtocolSetting>([
  'auto',
  'openai-images',
  'openai-chat',
  'custom-media-http'
])

const MAIN_SETTING_TABS: Array<{ value: SettingsMainTab; labelKey: I18nKey }> = [
  { value: 'basic', labelKey: 'settings.mainTab.basic' },
  { value: 'models', labelKey: 'settings.mainTab.models' },
  { value: 'roles', labelKey: 'settings.mainTab.roles' },
  { value: 'project', labelKey: 'settings.mainTab.project' }
]

const MODEL_TAB_META: Array<{ value: ModelServiceKind; labelKey: I18nKey }> = [
  { value: 'vision', labelKey: 'settings.modelTab.vision' },
  { value: 'chat', labelKey: 'settings.modelTab.chat' },
  { value: 'image', labelKey: 'settings.modelTab.image' },
  { value: 'video', labelKey: 'settings.modelTab.video' },
  { value: 'audio', labelKey: 'settings.modelTab.audio' }
]

const CHARACTER_BASIC_FIELDS: Array<{
  key: CharacterFieldKey
  labelKey: I18nKey
  placeholderKey?: I18nKey
  type?: 'text' | 'date' | 'number' | 'select'
}> = [
  {
    key: 'name',
    labelKey: 'settings.character.name',
    placeholderKey: 'settings.character.placeholder.name'
  },
  {
    key: 'gender',
    labelKey: 'settings.character.gender',
    type: 'select'
  },
  {
    key: 'birthDate',
    labelKey: 'settings.character.birthDate'
  },
  {
    key: 'skinTone',
    labelKey: 'settings.character.skinTone',
    placeholderKey: 'settings.character.placeholder.skinTone'
  },
  {
    key: 'ethnicity',
    labelKey: 'settings.character.ethnicity',
    placeholderKey: 'settings.character.placeholder.ethnicity'
  },
  {
    key: 'heightCm',
    labelKey: 'settings.character.heightCm',
    placeholderKey: 'settings.character.placeholder.heightCm',
    type: 'number'
  },
  {
    key: 'weightKg',
    labelKey: 'settings.character.weightKg',
    placeholderKey: 'settings.character.placeholder.weightKg',
    type: 'number'
  },
  {
    key: 'waistCm',
    labelKey: 'settings.character.waistCm',
    placeholderKey: 'settings.character.placeholder.waistCm',
    type: 'number'
  },
  {
    key: 'hairDescription',
    labelKey: 'settings.character.hairDescription',
    placeholderKey: 'settings.character.placeholder.hairDescription'
  },
  {
    key: 'voiceDescription',
    labelKey: 'settings.character.voiceDescription',
    placeholderKey: 'settings.character.placeholder.voiceDescription'
  }
]

const CHARACTER_GENDER_OPTIONS: Array<{ value: string; labelKey: I18nKey }> = [
  { value: '', labelKey: 'settings.character.gender.option.empty' },
  { value: 'female', labelKey: 'settings.character.gender.option.female' },
  { value: 'male', labelKey: 'settings.character.gender.option.male' },
  { value: 'nonbinary', labelKey: 'settings.character.gender.option.nonbinary' }
]

const BIRTH_MONTH_OPTIONS = Array.from({ length: 12 }, (_, index) => ({
  value: String(index + 1).padStart(2, '0'),
  label: `${index + 1}月`
}))

const AUTH_MODE_OPTIONS: Array<{ value: ModelServiceAuthModeSetting; labelKey: I18nKey }> = [
  { value: 'auto', labelKey: 'settings.visionAuthMode.option.auto' },
  { value: 'bearer', labelKey: 'settings.visionAuthMode.option.bearer' },
  { value: 'authorization', labelKey: 'settings.visionAuthMode.option.authorization' },
  { value: 'x-api-key', labelKey: 'settings.visionAuthMode.option.xApiKey' },
  { value: 'api-key', labelKey: 'settings.visionAuthMode.option.apiKey' },
  { value: 'x-goog-api-key', labelKey: 'settings.visionAuthMode.option.xGoogApiKey' }
]

const TEXT_PROTOCOL_OPTIONS: ProtocolOption[] = [
  { value: 'auto', labelKey: 'settings.visionProtocol.option.auto' },
  {
    value: 'openai-chat',
    labelKey: 'settings.visionProtocol.option.openai',
    endpointLabel: '/chat/completions'
  },
  {
    value: 'openai-responses',
    labelKey: 'settings.visionProtocol.option.openaiResponses',
    endpointLabel: '/responses'
  },
  {
    value: 'anthropic-messages',
    labelKey: 'settings.visionProtocol.option.anthropic',
    endpointLabel: '/v1/messages'
  },
  {
    value: 'gemini-generate-content',
    labelKey: 'settings.visionProtocol.option.gemini',
    endpointLabel: 'generateContent'
  }
]

const IMAGE_VIDEO_PROTOCOL_OPTIONS: ProtocolOption[] = [
  { value: 'auto', labelKey: 'settings.visionProtocol.option.auto' },
  {
    value: 'openai-images',
    labelKey: 'settings.model.protocol.option.openaiImages',
    endpointLabel: '/images'
  },
  {
    value: 'openai-chat',
    labelKey: 'settings.visionProtocol.option.openai',
    endpointLabel: '/chat/completions'
  },
  {
    value: 'gemini-generate-content',
    labelKey: 'settings.visionProtocol.option.gemini',
    endpointLabel: 'generateContent'
  },
  { value: 'custom-media-http', labelKey: 'settings.model.protocol.option.customMedia' }
]

const AUDIO_PROTOCOL_OPTIONS: ProtocolOption[] = [
  { value: 'auto', labelKey: 'settings.visionProtocol.option.auto' },
  {
    value: 'openai-audio-transcriptions',
    labelKey: 'settings.model.protocol.option.openaiAudioTranscriptions',
    endpointLabel: '/audio/transcriptions'
  },
  {
    value: 'openai-audio-speech',
    labelKey: 'settings.model.protocol.option.openaiAudioSpeech',
    endpointLabel: '/audio/speech'
  },
  {
    value: 'openai-chat',
    labelKey: 'settings.visionProtocol.option.openai',
    endpointLabel: '/chat/completions'
  },
  { value: 'custom-media-http', labelKey: 'settings.model.protocol.option.customMedia' }
]

type CandidateModelRow = {
  key: string
  modelId: string
  displayName: string
}

const BackIcon = (): JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M19 12H5M12 19l-7-7 7-7" />
  </svg>
)

const EyeIcon = (): JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
)

const EyeOffIcon = (): JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3 3l18 18" />
    <path d="M10.6 10.7a3 3 0 0 0 4 4" />
    <path d="M9.9 5.2A11.4 11.4 0 0 1 12 5c6.4 0 10 7 10 7a18.7 18.7 0 0 1-3.2 4.2" />
    <path d="M6.6 6.7C4.1 8.3 2 12 2 12a18.2 18.2 0 0 0 6.1 5.3" />
    <path d="M14.1 14.2A3 3 0 0 1 9.8 9.9" />
  </svg>
)

function HintTooltip({ content, align = 'end' }: HintTooltipProps): JSX.Element {
  return (
    <span className={`hint-tooltip hint-tooltip-${align}`}>
      <button className="hint-tooltip-trigger" type="button" aria-label={content}>
        ?
      </button>
      <span className="hint-tooltip-content" role="tooltip">
        {content}
      </span>
    </span>
  )
}

function PasswordField({
  fieldId,
  value,
  onChange,
  placeholder,
  autoComplete = 'off'
}: {
  fieldId: string
  value: string
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void
  placeholder?: string
  autoComplete?: string
}): JSX.Element {
  const [visibility, setVisibility] = useState({ fieldId, visible: false })
  const visible = visibility.fieldId === fieldId ? visibility.visible : false

  return (
    <div className="password-input-wrap">
      <input
        className="form-input password-input"
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        autoComplete={autoComplete}
      />
      <button
        className="password-toggle"
        type="button"
        aria-label={
          visible ? t('settings.passwordVisibility.hide') : t('settings.passwordVisibility.show')
        }
        aria-pressed={visible}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setVisibility({ fieldId, visible: !visible })}
      >
        {visible ? <EyeOffIcon /> : <EyeIcon />}
      </button>
    </div>
  )
}

function ProtocolSelect({
  value,
  options,
  onChange
}: {
  value: ModelServiceProtocolSetting
  options: ProtocolOption[]
  onChange: (value: ModelServiceProtocolSetting) => void
}): JSX.Element {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const selected = options.find((option) => option.value === value) || options[0]

  useEffect(() => {
    if (!open) {
      return
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  return (
    <div className="protocol-select-wrap" ref={rootRef}>
      <button
        className="protocol-select-trigger"
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('settings.model.protocol')}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="protocol-select-name">{t(selected.labelKey)}</span>
        {selected.endpointLabel ? (
          <span className="protocol-select-endpoint">{selected.endpointLabel}</span>
        ) : null}
      </button>

      {open ? (
        <div className="protocol-select-menu" role="listbox">
          {options.map((option) => {
            const isSelected = option.value === value
            return (
              <button
                key={option.value}
                className={`protocol-select-option${isSelected ? ' protocol-select-option-selected' : ''}`}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(option.value)
                  setOpen(false)
                }}
              >
                <span className="protocol-select-name">{t(option.labelKey)}</span>
                {option.endpointLabel ? (
                  <span className="protocol-select-endpoint">{option.endpointLabel}</span>
                ) : null}
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

function App(): JSX.Element {
  const [view, setView] = useState<View>('control')
  const [status, setStatus] = useState<EngineStatus>('idle')
  const [engineAction, setEngineAction] = useState<EngineActionState>(null)
  const cursorPosition = useCursorPosition()

  useEffect(() => {
    const syncStatus = async () => {
      const result = (await window.electron?.invoke('engine:status')) as
        | { status?: EngineStatus; running?: boolean }
        | undefined

      if (result?.status) {
        setStatus(result.status)
        return
      }

      if (typeof result?.running === 'boolean') {
        setStatus(result.running ? 'running' : 'idle')
      }
    }

    void syncStatus()
  }, [])

  useEffect(() => {
    const cleanup = window.electron?.on('engine:state', (data: { status: EngineStatus }) => {
      setStatus(data.status)
    })

    return cleanup
  }, [])

  const handleStart = useCallback(async () => {
    if (engineAction) {
      return
    }

    setEngineAction('starting')

    try {
      const settings = (await window.electron?.invoke('settings:getAll')) as AppSettings | undefined

      if (!settings?.vision?.apiKey) {
        showToast(t('control.start.novisionkey'), 'error')
        return
      }

      const providerInfo = (await window.electron?.invoke('provider:getInstalled')) as
        | {
            manifest: ProviderManifest | null
            isBuiltinDefault?: boolean
          }
        | undefined

      const required = providerInfo?.manifest?.configSchema?.required || []
      const missing = required.find((key) => {
        const value = settings.chatProvider.config?.[key]
        return value === undefined || value === null || value === ''
      })

      if (missing) {
        showToast(`${t('control.start.missingProviderField')}: ${missing}`, 'error')
        return
      }

      const result = await window.electron?.invoke('engine:start', settings)
      if (result?.success) {
        setStatus('running')
        showToast(t('toast.engineStarted'), 'success')
      } else {
        setStatus('error')
        showToast(result?.error || t('toast.startFailed'), 'error')
      }
    } finally {
      setEngineAction(null)
    }
  }, [engineAction])

  const handleStop = useCallback(async () => {
    if (engineAction) {
      return
    }

    setEngineAction('stopping')

    try {
      await window.electron?.invoke('engine:stop')
      setStatus('idle')
      showToast(t('toast.engineStopped'), 'success')
    } finally {
      setEngineAction(null)
    }
  }, [engineAction])

  return (
    <div className="app">
      {view === 'settings' ? (
        <header className="app-header app-header-compact">
          <button
            className="settings-back-button"
            onClick={() => setView('control')}
            title={t('tab.control')}
            type="button"
          >
            <BackIcon />
            <span>{t('tab.control')}</span>
          </button>
          <div className="settings-header-title">{t('tab.settings')}</div>
          <CursorPositionBadge
            position={cursorPosition}
            className="cursor-position-badge-settings-header"
          />
        </header>
      ) : null}

      <div
        className={`app-content ${view === 'control' ? 'app-content-control' : 'app-content-settings'}`}
      >
        {view === 'control' ? (
          <ControlHome
            actionBusy={engineAction}
            onSettings={() => setView('settings')}
            onStart={handleStart}
            onStop={handleStop}
            setStatus={setStatus}
            status={status}
          />
        ) : (
          <SettingsPanel />
        )}
      </div>

      <Toast />
    </div>
  )
}

function SettingsPanel() {
  const [draft, setDraft] = useState<AppSettings>(createDefaultAppSettings())
  const [mainTab, setMainTab] = useState<SettingsMainTab>('basic')
  const [basicSubTab, setBasicSubTab] = useState<BasicSettingsSubTab>('directory')
  const [modelTab, setModelTab] = useState<ModelServiceKind>('vision')
  const [installedManifest, setInstalledManifest] = useState<ProviderManifest | null>(null)
  const [testingKind, setTestingKind] = useState<ModelServiceKind | null>(null)
  const [installingProvider, setInstallingProvider] = useState(false)
  const [isBuiltinDefault, setIsBuiltinDefault] = useState(false)
  const [characterStorageDirectory, setCharacterStorageDirectory] = useState('')
  const [dataRootInfo, setDataRootInfo] = useState<DataRootInfo | null>(null)
  const [threeViewPreviewSrc, setThreeViewPreviewSrc] = useState('')
  const [threeViewPreviewFailed, setThreeViewPreviewFailed] = useState(false)
  const [updatingThreeViewImage, setUpdatingThreeViewImage] = useState(false)
  const [openingCharacterDirectory, setOpeningCharacterDirectory] = useState(false)
  const [openingThreeViewLocation, setOpeningThreeViewLocation] = useState(false)
  const [pickingDataRoot, setPickingDataRoot] = useState(false)
  const [openingDataRoot, setOpeningDataRoot] = useState(false)
  const [savingCoordinateConfig, setSavingCoordinateConfig] = useState(false)

  useEffect(() => {
    const load = async () => {
      const loadedSettings =
        ((await window.electron?.invoke('settings:getAll')) as AppSettings | undefined) ||
        createDefaultAppSettings()
      const storageInfo = (await window.electron?.invoke('character:getStorageInfo')) as
        | CharacterStorageInfo
        | undefined
      const loadedDataRootInfo = (await window.electron?.invoke('dataRoot:getInfo')) as
        | DataRootInfo
        | undefined
      const providerInfo = (await window.electron?.invoke('provider:getInstalled')) as
        | {
            installed: InstalledProviderInfo | null
            manifest: ProviderManifest | null
            isBuiltinDefault?: boolean
          }
        | undefined

      let nextDraft = loadedSettings

      if (providerInfo?.manifest) {
        nextDraft = {
          ...loadedSettings,
          chatProvider: {
            ...loadedSettings.chatProvider,
            installed: providerInfo.isBuiltinDefault
              ? loadedSettings.chatProvider.installed
              : providerInfo.installed || loadedSettings.chatProvider.installed,
            config: applyManifestDefaults(providerInfo.manifest, loadedSettings.chatProvider.config)
          }
        }
      }

      if (loadedDataRootInfo?.dataRootDirectory) {
        nextDraft = {
          ...nextDraft,
          general: {
            ...nextDraft.general,
            dataRootDirectory: loadedDataRootInfo.dataRootDirectory
          }
        }
      }

      setDraft(nextDraft)
      setInstalledManifest(providerInfo?.manifest || null)
      setIsBuiltinDefault(Boolean(providerInfo?.isBuiltinDefault))
      setCharacterStorageDirectory(storageInfo?.referenceDirectory || '')
      setDataRootInfo(loadedDataRootInfo || null)
    }

    void load()
  }, [])

  useEffect(() => {
    let cancelled = false

    const loadThreeViewPreview = async () => {
      const imagePath = draft.characterProfile.threeViewImagePath.trim()
      if (!imagePath) {
        setThreeViewPreviewSrc('')
        setThreeViewPreviewFailed(false)
        return
      }

      const result = (await window.electron?.invoke('character:getThreeViewPreview', imagePath)) as
        | {
            success?: boolean
            dataUrl?: string
          }
        | undefined

      if (cancelled) {
        return
      }

      if (result?.success && result.dataUrl) {
        setThreeViewPreviewSrc(result.dataUrl)
        setThreeViewPreviewFailed(false)
        return
      }

      setThreeViewPreviewSrc('')
      setThreeViewPreviewFailed(Boolean(imagePath))
    }

    void loadThreeViewPreview()

    return () => {
      cancelled = true
    }
  }, [draft.characterProfile.threeViewImagePath])

  const updateDraft = useCallback((updater: (current: AppSettings) => AppSettings) => {
    setDraft((current) => updater(current))
  }, [])

  const persistSettings = useCallback(
    async (patch: AppSettingsPatch): Promise<AppSettings | null> => {
      const result = (await window.electron?.invoke('settings:set', patch)) as
        | { success?: boolean; settings?: AppSettings }
        | undefined

      if (!result?.settings) {
        showToast(t('settings.saveFailed'), 'error')
        return null
      }

      setDraft(result.settings)
      return result.settings
    },
    []
  )

  const handleSaveModelService = useCallback(
    async (kind: ModelServiceKind) => {
      if (kind === 'chat' && installedManifest) {
        const required = installedManifest.configSchema.required || []
        const missing = required.find((key) => {
          const value = draft.chatProvider.config?.[key]
          return value === undefined || value === null || value === ''
        })

        if (missing) {
          showToast(`${t('settings.providerField.required')}: ${missing}`, 'error')
          return
        }
      }

      const patch: AppSettingsPatch = {
        modelServices: {
          [kind]: draft.modelServices[kind]
        }
      }

      if (kind === 'chat') {
        patch.chatProvider = {
          manifestUrl: draft.chatProvider.manifestUrl.trim(),
          installed: isBuiltinDefault ? null : draft.chatProvider.installed,
          config: draft.chatProvider.config
        }
      }

      const nextSettings = await persistSettings(patch)
      if (!nextSettings) {
        return
      }

      await window.electron?.invoke('engine:updateConfig', nextSettings)

      showToast(t('settings.model.saved'), 'success')
    },
    [draft, installedManifest, isBuiltinDefault, persistSettings]
  )

  const handleTestModelService = useCallback(
    async (kind: ModelServiceKind) => {
      const config = draft.modelServices[kind]
      const effectiveModel = config.defaultModel || config.models[0] || ''

      if (!config.apiKey.trim()) {
        showToast(t('settings.model.validation.apiKey'), 'error')
        return
      }

      if (!config.baseURL.trim()) {
        showToast(t('settings.model.validation.baseUrl'), 'error')
        return
      }

      if (!effectiveModel) {
        showToast(t('settings.model.validation.defaultModel'), 'error')
        return
      }

      if (!supportsConnectionTest(kind, config.protocol)) {
        showToast(t('settings.model.test.unsupported'), 'error')
        return
      }

      setTestingKind(kind)
      try {
        const result = await window.electron?.invoke('engine:testConnection', {
          kind,
          apiKey: config.apiKey,
          defaultModel: effectiveModel,
          baseURL: config.baseURL,
          useFullEndpoint: config.useFullEndpoint,
          protocol: config.protocol,
          authMode: config.authMode
        })

        if (result?.success) {
          showToast(t('settings.testConnection.success'), 'success')
        } else {
          showToast(`${t('settings.testConnection.fail')}: ${result?.error || ''}`, 'error')
        }
      } catch (error) {
        showToast(
          `${t('settings.testConnection.fail')}: ${error instanceof Error ? error.message : String(error)}`,
          'error'
        )
      } finally {
        setTestingKind(null)
      }
    },
    [draft.modelServices]
  )

  const handleSaveCharacterProfile = useCallback(async () => {
    const nextSettings = await persistSettings({ characterProfile: draft.characterProfile })
    if (!nextSettings) {
      return
    }

    await window.electron?.invoke('engine:updateConfig', nextSettings)
    showToast(t('settings.character.saved'), 'success')
  }, [draft.characterProfile, persistSettings])

  const handlePickThreeViewImage = useCallback(async () => {
    setUpdatingThreeViewImage(true)
    try {
      const result = (await window.electron?.invoke('character:pickThreeViewImage')) as
        | {
            success?: boolean
            canceled?: boolean
            imagePath?: string
            referenceDirectory?: string
            error?: string
          }
        | undefined

      if (!result?.success) {
        showToast(result?.error || t('settings.character.reference.uploadFailed'), 'error')
        return
      }

      if (result.canceled) {
        return
      }

      if (result.referenceDirectory) {
        setCharacterStorageDirectory(result.referenceDirectory)
      }

      updateDraft((current) => ({
        ...current,
        characterProfile: {
          ...current.characterProfile,
          threeViewImagePath: result.imagePath || ''
        }
      }))
      showToast(t('settings.character.reference.uploaded'), 'success')
    } finally {
      setUpdatingThreeViewImage(false)
    }
  }, [updateDraft])

  const handleClearThreeViewImage = useCallback(async () => {
    setUpdatingThreeViewImage(true)
    try {
      const result = (await window.electron?.invoke('character:clearThreeViewImage')) as
        | { success?: boolean; referenceDirectory?: string; error?: string }
        | undefined

      if (!result?.success) {
        showToast(result?.error || t('settings.character.reference.clearFailed'), 'error')
        return
      }

      if (result.referenceDirectory) {
        setCharacterStorageDirectory(result.referenceDirectory)
      }

      updateDraft((current) => ({
        ...current,
        characterProfile: {
          ...current.characterProfile,
          threeViewImagePath: ''
        }
      }))
      showToast(t('settings.character.reference.cleared'), 'success')
    } finally {
      setUpdatingThreeViewImage(false)
    }
  }, [updateDraft])

  const handleOpenCharacterStorage = useCallback(async () => {
    setOpeningCharacterDirectory(true)
    try {
      const result = (await window.electron?.invoke('character:openStorageDirectory')) as
        | { success?: boolean; error?: string }
        | undefined

      if (!result?.success) {
        showToast(result?.error || t('settings.character.reference.openFailed'), 'error')
      }
    } finally {
      setOpeningCharacterDirectory(false)
    }
  }, [])

  const handleRevealThreeViewImage = useCallback(async () => {
    const imagePath = draft.characterProfile.threeViewImagePath.trim()
    if (!imagePath) {
      showToast(t('settings.character.reference.notUploaded'), 'error')
      return
    }

    setOpeningThreeViewLocation(true)
    try {
      const result = (await window.electron?.invoke(
        'character:revealThreeViewImage',
        imagePath
      )) as { success?: boolean; error?: string } | undefined

      if (!result?.success) {
        showToast(result?.error || t('settings.character.reference.revealFailed'), 'error')
      }
    } finally {
      setOpeningThreeViewLocation(false)
    }
  }, [draft.characterProfile.threeViewImagePath])

  const handleInstallProvider = useCallback(async () => {
    if (!draft.chatProvider.manifestUrl.trim()) {
      showToast(t('settings.providerManifest.required'), 'error')
      return
    }

    setInstallingProvider(true)
    try {
      const result = await window.electron?.invoke(
        'provider:installFromUrl',
        draft.chatProvider.manifestUrl.trim()
      )

      if (!result?.success || !result?.manifest) {
        showToast(result?.error || t('settings.providerInstall.failed'), 'error')
        return
      }

      const manifest = result.manifest as ProviderManifest
      const installed = (result.installed || null) as InstalledProviderInfo | null

      updateDraft((current) => ({
        ...current,
        chatProvider: {
          ...current.chatProvider,
          manifestUrl: draft.chatProvider.manifestUrl.trim(),
          installed,
          config: applyManifestDefaults(manifest, current.chatProvider.config)
        }
      }))

      setInstalledManifest(manifest)
      setIsBuiltinDefault(false)
      showToast(t('settings.providerInstall.success'), 'success')
    } finally {
      setInstallingProvider(false)
    }
  }, [draft.chatProvider.manifestUrl, updateDraft])

  const handlePickDataRootDirectory = useCallback(async () => {
    setPickingDataRoot(true)
    try {
      const result = (await window.electron?.invoke('dataRoot:pickDirectory')) as
        | { success?: boolean; canceled?: boolean; info?: DataRootInfo; error?: string }
        | undefined

      if (!result?.success) {
        showToast(result?.error || t('settings.basic.dataRoot.pickFailed'), 'error')
        return
      }

      if (result.canceled || !result.info) {
        return
      }

      const previewResult = (await window.electron?.invoke(
        'dataRoot:previewMigration',
        result.info.dataRootDirectory
      )) as
        | {
            success?: boolean
            preview?: {
              hasExistingData?: boolean
              entries?: string[]
              source?: { dataRootDirectory?: string }
            }
            error?: string
          }
        | undefined

      if (!previewResult?.success) {
        showToast(previewResult?.error || t('settings.basic.dataRoot.pickFailed'), 'error')
        return
      }

      let migrateExistingData = false
      if (previewResult.preview?.hasExistingData) {
        const sourceDirectory = previewResult.preview.source?.dataRootDirectory || ''
        const entries = (previewResult.preview.entries || []).join('、')
        migrateExistingData = window.confirm(
          `${t('settings.basic.dataRoot.migrationConfirm')}\n\n${t('settings.basic.dataRoot.migrationSource')}: ${sourceDirectory}\n${t('settings.basic.dataRoot.migrationItems')}: ${entries}`
        )
      }

      const applyResult = (await window.electron?.invoke('dataRoot:applyDirectory', {
        targetDirectory: result.info.dataRootDirectory,
        migrateExistingData
      })) as
        | { success?: boolean; info?: DataRootInfo; migrated?: boolean; error?: string }
        | undefined

      if (!applyResult?.success || !applyResult.info) {
        showToast(applyResult?.error || t('settings.basic.dataRoot.pickFailed'), 'error')
        return
      }

      setDataRootInfo(applyResult.info)
      setCharacterStorageDirectory(applyResult.info.characterThreeViewDirectory)

      const nextSettings = await persistSettings({
        general: {
          dataRootDirectory: applyResult.info.dataRootDirectory
        }
      })

      if (!nextSettings) {
        return
      }

      showToast(
        applyResult.migrated
          ? t('settings.basic.dataRoot.migrated')
          : t('settings.basic.dataRoot.saved'),
        'success'
      )
    } finally {
      setPickingDataRoot(false)
    }
  }, [persistSettings])

  const handleOpenDataRootDirectory = useCallback(async () => {
    setOpeningDataRoot(true)
    try {
      const result = (await window.electron?.invoke('dataRoot:openDirectory')) as
        | { success?: boolean; error?: string }
        | undefined

      if (!result?.success) {
        showToast(result?.error || t('settings.basic.dataRoot.openFailed'), 'error')
      }
    } finally {
      setOpeningDataRoot(false)
    }
  }, [])

  const handleSaveCoordinateConfig = useCallback(async () => {
    setSavingCoordinateConfig(true)
    try {
      const nextSettings = await persistSettings({
        general: {
          coordinateConfig: draft.general.coordinateConfig
        }
      })

      if (!nextSettings) {
        return
      }

      await window.electron?.invoke('engine:updateConfig', nextSettings)
      showToast(t('settings.basic.coordinates.saved'), 'success')
    } finally {
      setSavingCoordinateConfig(false)
    }
  }, [draft.general.coordinateConfig, persistSettings])

  const activeModelService = draft.modelServices[modelTab]
  const showSettingsFooter = mainTab === 'basic' || mainTab === 'models' || mainTab === 'roles'

  return (
    <div className="slide-up settings-panel">
      <div className="settings-nav-shell">
        <div className="settings-tabs settings-tabs-primary">
          {MAIN_SETTING_TABS.map((tab) => (
            <button
              key={tab.value}
              className={`settings-tab ${mainTab === tab.value ? 'active' : ''}`}
              onClick={() => setMainTab(tab.value)}
            >
              {t(tab.labelKey)}
            </button>
          ))}
        </div>

        {mainTab === 'models' ? (
          <div className="settings-tabs settings-tabs-secondary">
            {MODEL_TAB_META.map((tab) => (
              <button
                key={tab.value}
                className={`settings-tab ${modelTab === tab.value ? 'active' : ''}`}
                onClick={() => setModelTab(tab.value)}
              >
                {t(tab.labelKey)}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="settings-panel-body">
        {mainTab === 'basic' ? (
          <BasicSettingsCard
            activeSubTab={basicSubTab}
            dataRootInfo={dataRootInfo}
            dataRootDirectory={draft.general.dataRootDirectory}
            coordinateConfig={draft.general.coordinateConfig}
            onSubTabChange={setBasicSubTab}
            onCoordinateChange={(key, value) =>
              updateDraft((current) => ({
                ...current,
                general: {
                  ...current.general,
                  coordinateConfig: {
                    ...createDefaultCoordinateConfig(current.general.coordinateConfig),
                    [key]: value
                  }
                }
              }))
            }
          />
        ) : mainTab === 'models' ? (
          <ModelServiceCard
            kind={modelTab}
            config={activeModelService}
            chatProvider={modelTab === 'chat' ? draft.chatProvider : null}
            providerManifest={modelTab === 'chat' ? installedManifest : null}
            isBuiltinDefault={modelTab === 'chat' ? isBuiltinDefault : false}
            installingProvider={modelTab === 'chat' ? installingProvider : false}
            onChange={(patch) =>
              updateDraft((current) => ({
                ...current,
                modelServices: {
                  ...current.modelServices,
                  [modelTab]: mergeModelServiceDraft(current.modelServices[modelTab], patch)
                }
              }))
            }
            onSelfieChange={(patch) =>
              updateDraft((current) => ({
                ...current,
                modelServices: {
                  ...current.modelServices,
                  [modelTab]: {
                    ...current.modelServices[modelTab],
                    selfieReference: {
                      ...current.modelServices[modelTab].selfieReference,
                      ...patch
                    }
                  }
                }
              }))
            }
            onManifestUrlChange={(value) =>
              updateDraft((current) => ({
                ...current,
                chatProvider: {
                  ...current.chatProvider,
                  manifestUrl: value
                }
              }))
            }
            onProviderConfigChange={(fieldKey, value) =>
              updateDraft((current) => {
                const nextChatConfig = {
                  ...current.chatProvider.config,
                  [fieldKey]: value
                }

                if (fieldKey !== 'model') {
                  return {
                    ...current,
                    chatProvider: {
                      ...current.chatProvider,
                      config: nextChatConfig
                    }
                  }
                }

                const nextModelValue = String(value || '').trim()
                const nextModels = nextModelValue
                  ? Array.from(
                      new Set(
                        [nextModelValue, ...current.modelServices.chat.models].filter(Boolean)
                      )
                    )
                  : current.modelServices.chat.models

                return {
                  ...current,
                  chatProvider: {
                    ...current.chatProvider,
                    config: nextChatConfig
                  },
                  modelServices: {
                    ...current.modelServices,
                    chat: mergeModelServiceDraft(current.modelServices.chat, {
                      defaultModel: nextModelValue,
                      models: nextModels
                    })
                  }
                }
              })
            }
            onInstallProvider={() => void handleInstallProvider()}
          />
        ) : mainTab === 'roles' ? (
          <CharacterProfileCard
            characterProfile={draft.characterProfile}
            storageDirectory={characterStorageDirectory}
            threeViewPreviewSrc={threeViewPreviewSrc}
            threeViewPreviewFailed={threeViewPreviewFailed}
            updatingThreeViewImage={updatingThreeViewImage}
            openingStorageDirectory={openingCharacterDirectory}
            openingThreeViewLocation={openingThreeViewLocation}
            onChange={(key, value) =>
              updateDraft((current) => ({
                ...current,
                characterProfile: {
                  ...current.characterProfile,
                  [key]: value
                }
              }))
            }
            onUploadThreeViewImage={() => void handlePickThreeViewImage()}
            onClearThreeViewImage={() => void handleClearThreeViewImage()}
            onOpenStorageDirectory={() => void handleOpenCharacterStorage()}
            onRevealThreeViewImage={() => void handleRevealThreeViewImage()}
          />
        ) : (
          <ProjectAboutCard />
        )}
      </div>

      {showSettingsFooter ? (
        <div className="settings-global-footer">
          <div className="settings-global-footer-inner">
            {mainTab === 'models' ? (
              <div className="settings-actions settings-actions-global">
                <button
                  className="btn btn-secondary"
                  onClick={() => void handleTestModelService(modelTab)}
                  disabled={
                    testingKind === modelTab ||
                    !supportsConnectionTest(modelTab, activeModelService.protocol)
                  }
                >
                  {testingKind === modelTab
                    ? t('settings.testConnection.testing')
                    : t('settings.testConnection')}
                </button>
                <button
                  className="btn btn-primary"
                  onClick={() => void handleSaveModelService(modelTab)}
                >
                  {t('settings.model.save')}
                </button>
              </div>
            ) : mainTab === 'roles' ? (
              <div className="settings-actions settings-actions-global">
                <button
                  className="btn btn-primary btn-large"
                  onClick={() => void handleSaveCharacterProfile()}
                >
                  {t('settings.character.save')}
                </button>
              </div>
            ) : basicSubTab === 'directory' ? (
              <div className="settings-actions settings-actions-global">
                <button
                  className="btn btn-primary"
                  type="button"
                  onClick={() => void handlePickDataRootDirectory()}
                  disabled={pickingDataRoot}
                >
                  {pickingDataRoot
                    ? t('settings.basic.dataRoot.picking')
                    : t('settings.basic.dataRoot.pick')}
                </button>
                <button
                  className="btn btn-secondary"
                  type="button"
                  onClick={() => void handleOpenDataRootDirectory()}
                  disabled={openingDataRoot}
                >
                  {openingDataRoot
                    ? t('settings.basic.dataRoot.opening')
                    : t('settings.basic.dataRoot.open')}
                </button>
              </div>
            ) : (
              <div className="settings-actions settings-actions-global">
                <button
                  className="btn btn-primary btn-large"
                  onClick={() => void handleSaveCoordinateConfig()}
                  disabled={savingCoordinateConfig}
                >
                  {savingCoordinateConfig
                    ? t('settings.basic.coordinates.saving')
                    : t('settings.basic.coordinates.save')}
                </button>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function ProjectAboutCard(): JSX.Element {
  return (
    <div className="settings-stack">
      <div className="card project-about-card">
        <div className="card-title">{t('settings.project.title')}</div>
        <div className="card-subtitle">{t('settings.project.subtitle')}</div>

        <div className="project-about-section">
          <div className="project-about-heading">{t('settings.project.source.title')}</div>
          <p className="project-about-paragraph">{t('settings.project.source.body')}</p>
          <a
            className="project-about-link"
            href="https://github.com/sightflow-dev/sightflow-desktop-agent"
            rel="noreferrer"
            target="_blank"
          >
            {t('settings.project.source.linkLabel')}
          </a>
        </div>

        <div className="project-about-section">
          <div className="project-about-heading">{t('settings.project.usage.title')}</div>
          <p className="project-about-paragraph">{t('settings.project.usage.body')}</p>
        </div>

        <div className="project-about-section">
          <div className="project-about-heading">{t('settings.project.license.title')}</div>
          <p className="project-about-paragraph">{t('settings.project.license.body')}</p>
        </div>

        <div className="project-about-section">
          <div className="project-about-heading">{t('settings.project.compliance.title')}</div>
          <p className="project-about-paragraph">{t('settings.project.compliance.body')}</p>
        </div>

        <div className="project-about-section">
          <div className="project-about-heading">{t('settings.project.derivative.title')}</div>
          <p className="project-about-paragraph">{t('settings.project.derivative.body')}</p>
        </div>
      </div>

      <div className="card project-about-card">
        <div className="card-title">{t('settings.project.capabilities.title')}</div>
        <div className="card-subtitle">{t('settings.project.capabilities.subtitle')}</div>
        <ul className="project-about-list">
          <li>{t('settings.project.capability.automation')}</li>
          <li>{t('settings.project.capability.chat')}</li>
          <li>{t('settings.project.capability.image')}</li>
          <li>{t('settings.project.capability.character')}</li>
          <li>{t('settings.project.capability.expandability')}</li>
        </ul>
      </div>
    </div>
  )
}

function ModelServiceCard({
  kind,
  config,
  chatProvider,
  providerManifest,
  isBuiltinDefault,
  installingProvider,
  onChange,
  onSelfieChange,
  onManifestUrlChange,
  onProviderConfigChange,
  onInstallProvider
}: {
  kind: ModelServiceKind
  config: ModelServiceConfig
  chatProvider?: AppSettings['chatProvider'] | null
  providerManifest?: ProviderManifest | null
  isBuiltinDefault?: boolean
  installingProvider?: boolean
  onChange: (patch: Partial<ModelServiceConfig>) => void
  onSelfieChange: (patch: Partial<SelfieReferenceConfig>) => void
  onManifestUrlChange?: (value: string) => void
  onProviderConfigChange?: (fieldKey: string, value: unknown) => void
  onInstallProvider?: () => void
}) {
  const protocolOptions = getProtocolOptions(kind)
  const supportsSelfie = kind === 'image' || kind === 'video'
  const shouldShowProviderSection =
    kind === 'chat' &&
    chatProvider &&
    onManifestUrlChange &&
    onProviderConfigChange &&
    onInstallProvider
  const providerModelField =
    shouldShowProviderSection && providerManifest
      ? providerManifest.configSchema.properties.model || null
      : null
  const providerExposesModelField = Boolean(providerModelField)
  const apiKeyHint =
    kind === 'vision'
      ? t('settings.visionApiKey.hint')
      : t(`settings.model.apiKey.hint.${kind}` as never)
  const defaultModelHint =
    kind === 'vision' && config.defaultModel === DEFAULT_MODEL_NAME && !config.vendor.trim()
      ? t('settings.model.defaultHint.vision')
      : t('settings.model.defaultModel.hint')
  const modelsHint = t('settings.model.models.hint')
  const candidateModelRows = toCandidateModelRows(config)
  const baseUrlHint =
    kind === 'vision'
      ? t('settings.visionBaseUrl.hint')
      : t(`settings.model.baseUrl.hint.${kind}` as never)
  const protocolHint =
    kind === 'vision' || kind === 'chat'
      ? t('settings.visionProtocol.hint')
      : t(`settings.model.protocol.hint.${kind}` as never)
  const authModeHint = t('settings.visionAuthMode.hint')

  return (
    <div className="settings-stack">
      <div className="card">
        <div className="card-title-row">
          <div className="card-title">{t(`settings.modelTab.${kind}` as never)}</div>
          <HintTooltip content={t(`settings.model.kindHint.${kind}` as never)} align="start" />
        </div>

        <div className="form-group">
          <label className="form-label">{t('settings.model.vendor')}</label>
          <input
            className="form-input"
            value={config.vendor}
            onChange={(event) => onChange({ vendor: event.target.value })}
            placeholder={t('settings.model.vendor.placeholder')}
            autoComplete="off"
          />
        </div>

        <div className="form-group">
          <div className="form-label-row">
            <label className="form-label">{t('settings.model.apiKey')}</label>
            <HintTooltip content={apiKeyHint} align="start" />
          </div>
          <PasswordField
            fieldId={`${kind}-apiKey`}
            value={config.apiKey}
            onChange={(event) => onChange({ apiKey: event.target.value })}
            placeholder={t('settings.model.apiKey.placeholder')}
            autoComplete="off"
          />
        </div>

        {!providerExposesModelField ? (
          <div className="form-group">
            <div className="form-label-row">
              <label className="form-label">{t('settings.model.defaultModel')}</label>
              <HintTooltip content={defaultModelHint} align="start" />
            </div>
            <input
              className="form-input"
              value={config.defaultModel}
              onChange={(event) => onChange({ defaultModel: event.target.value })}
              placeholder={t('settings.model.defaultModel.placeholder')}
              autoComplete="off"
            />
          </div>
        ) : null}

        {providerExposesModelField &&
        providerModelField &&
        chatProvider &&
        onProviderConfigChange ? (
          <div className="form-group">
            <div className="form-label-row">
              <label className="form-label">{t('settings.model.defaultModel')}</label>
              <HintTooltip content={defaultModelHint} align="start" />
            </div>
            <input
              className="form-input"
              value={String(chatProvider.config.model || config.defaultModel || '')}
              onChange={(event) => onProviderConfigChange('model', event.target.value)}
              placeholder={t('settings.model.defaultModel.placeholder')}
              autoComplete="off"
            />
          </div>
        ) : null}

        <div className="form-group">
          <div className="form-label-row">
            <label className="form-label">{t('settings.model.models')}</label>
            <HintTooltip content={modelsHint} align="start" />
          </div>
          <div className="model-table">
            <div className="model-table-header">
              <div>{t('settings.model.models.column.modelId')}</div>
              <div>{t('settings.model.models.column.displayName')}</div>
              <div />
            </div>

            <div className="model-table-body">
              {candidateModelRows.map((row, index) => (
                <div className="model-table-row" key={row.key}>
                  <input
                    className="form-input"
                    value={row.modelId}
                    onChange={(event) => {
                      const nextRows = candidateModelRows.map((item, itemIndex) =>
                        itemIndex === index ? { ...item, modelId: event.target.value } : item
                      )
                      onChange(buildModelListPatch(nextRows, config.defaultModel))
                    }}
                    placeholder={t('settings.model.models.placeholder.modelId')}
                    autoComplete="off"
                  />
                  <input
                    className="form-input"
                    value={row.displayName}
                    onChange={(event) => {
                      const nextRows = candidateModelRows.map((item, itemIndex) =>
                        itemIndex === index ? { ...item, displayName: event.target.value } : item
                      )
                      onChange(buildModelListPatch(nextRows, config.defaultModel))
                    }}
                    placeholder={t('settings.model.models.placeholder.displayName')}
                    autoComplete="off"
                  />
                  <button
                    className="btn btn-ghost model-table-remove"
                    type="button"
                    onClick={() => {
                      const nextRows = candidateModelRows.filter(
                        (_, itemIndex) => itemIndex !== index
                      )
                      onChange(buildModelListPatch(nextRows, config.defaultModel))
                    }}
                  >
                    {t('settings.model.models.remove')}
                  </button>
                </div>
              ))}
            </div>

            <div className="settings-actions model-table-actions">
              <button
                className="btn btn-secondary"
                type="button"
                onClick={() =>
                  onChange(
                    buildModelListPatch(
                      [
                        ...candidateModelRows,
                        {
                          key: createCandidateRowKey(candidateModelRows.length),
                          modelId: '',
                          displayName: ''
                        }
                      ],
                      config.defaultModel
                    )
                  )
                }
              >
                {t('settings.model.models.add')}
              </button>
            </div>
          </div>
        </div>

        <div className="form-group">
          <div className="form-label-row">
            <label className="form-label">{t('settings.model.baseUrl')}</label>
            <HintTooltip content={baseUrlHint} align="start" />
          </div>
          <div className="endpoint-input-wrap">
            <input
              className="form-input endpoint-input"
              value={config.baseURL}
              onChange={(event) => onChange({ baseURL: event.target.value })}
              placeholder={
                kind === 'vision'
                  ? DEFAULT_SERVICE_BASE_URL
                  : t('settings.model.baseUrl.placeholder')
              }
              autoComplete="off"
            />
            <label className="endpoint-toggle">
              <input
                className="endpoint-toggle-input"
                type="checkbox"
                checked={config.useFullEndpoint}
                onChange={(event) => onChange({ useFullEndpoint: event.target.checked })}
              />
              <span className="endpoint-toggle-label">{t('settings.model.baseUrl.fullEndpoint')}</span>
              <span className="endpoint-toggle-track" aria-hidden="true">
                <span className="endpoint-toggle-thumb" />
              </span>
            </label>
          </div>
        </div>

        <div className="form-group">
          <div className="form-label-row">
            <label className="form-label">{t('settings.model.protocol')}</label>
            <HintTooltip content={protocolHint} align="start" />
          </div>
          <ProtocolSelect
            value={config.protocol}
            options={protocolOptions}
            onChange={(value) => onChange({ protocol: value })}
          />
        </div>

        <div className="form-group">
          <div className="form-label-row">
            <label className="form-label">{t('settings.model.authMode')}</label>
            <HintTooltip content={authModeHint} align="start" />
          </div>
          <select
            className="form-input"
            value={config.authMode}
            onChange={(event) =>
              onChange({ authMode: event.target.value as ModelServiceAuthModeSetting })
            }
          >
            {AUTH_MODE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {t(option.labelKey)}
              </option>
            ))}
          </select>
        </div>

        {shouldShowProviderSection ? (
          <>
            <div className="form-section-divider" />

            <div className="form-section-block">
              <div className="card-title-row">
                <div className="card-title">{t('settings.chatProvider')}</div>
                <HintTooltip
                  content={
                    isBuiltinDefault
                      ? t('settings.providerBuiltin.hint')
                      : t('settings.providerAdvanced.hint')
                  }
                  align="start"
                />
              </div>

              <div className="form-group">
                <label className="form-label">{t('settings.providerManifest')}</label>
                <input
                  className="form-input"
                  value={chatProvider.manifestUrl}
                  onChange={(event) => onManifestUrlChange(event.target.value)}
                  placeholder={t('settings.providerManifest.placeholder')}
                  autoComplete="off"
                />
              </div>

              <div className="settings-actions">
                <button
                  className="btn btn-secondary"
                  onClick={onInstallProvider}
                  disabled={!chatProvider.manifestUrl.trim() || Boolean(installingProvider)}
                >
                  {installingProvider
                    ? t('settings.providerInstall.installing')
                    : t('settings.providerInstall')}
                </button>
              </div>

              {chatProvider.installed ? (
                <div className="form-group">
                  <label className="form-label">{t('settings.providerInstalled')}</label>
                  <div className="form-hint">
                    {getProviderDisplayName(chatProvider.installed, providerManifest || null)} ·{' '}
                    {chatProvider.installed.version}
                  </div>
                  <div className="form-hint">
                    {new Date(chatProvider.installed.installedAt).toLocaleString()}
                  </div>
                </div>
              ) : null}

              {providerManifest ? (
                <>
                  {Object.entries(providerManifest.configSchema.properties)
                    .filter(([fieldKey]) => fieldKey !== 'model')
                    .map(([fieldKey, field]) => (
                      <DynamicProviderField
                        key={fieldKey}
                        fieldKey={fieldKey}
                        field={field}
                        value={chatProvider.config[fieldKey]}
                        onChange={(value) => onProviderConfigChange(fieldKey, value)}
                      />
                    ))}
                </>
              ) : (
                <div className="form-hint">{t('settings.providerInstall.required')}</div>
              )}
            </div>
          </>
        ) : null}

        {supportsSelfie ? (
          <>
            <div className="form-section-divider" />

            <div className="form-section-block">
              <div className="card-title-row">
                <div className="card-title">{t('settings.model.selfieReference.title')}</div>
                <HintTooltip content={t('settings.model.selfieReference.hint')} align="start" />
              </div>

              <label className="checkbox-field">
                <input
                  className="checkbox-input"
                  type="checkbox"
                  checked={config.selfieReference.enabled}
                  onChange={(event) => onSelfieChange({ enabled: event.target.checked })}
                />
                <span>{t('settings.model.selfieReference.enabled')}</span>
              </label>

              <div className="form-group">
                <label className="form-label">{t('settings.model.selfieReference.keywords')}</label>
                <textarea
                  className="form-input"
                  rows={3}
                  value={formatMultilineList(config.selfieReference.triggerKeywords)}
                  onChange={(event) =>
                    onSelfieChange({ triggerKeywords: parseMultilineList(event.target.value) })
                  }
                  placeholder={t('settings.model.selfieReference.keywords.placeholder')}
                />
              </div>

              <div className="form-group">
                <label className="form-label">
                  {t('settings.model.selfieReference.instruction')}
                </label>
                <textarea
                  className="form-input"
                  rows={4}
                  value={config.selfieReference.instruction}
                  onChange={(event) => onSelfieChange({ instruction: event.target.value })}
                  placeholder={t('settings.model.selfieReference.instruction.placeholder')}
                />
              </div>
            </div>
          </>
        ) : null}
      </div>

      {kind === 'image' || kind === 'video' || kind === 'audio' ? (
        <div className="card">
          <div className="card-title">{t('settings.model.futureTitle')}</div>
          <div className="card-subtitle">{t('settings.model.futureHint')}</div>
        </div>
      ) : null}
    </div>
  )
}

function CharacterProfileCard({
  characterProfile,
  storageDirectory,
  threeViewPreviewSrc,
  threeViewPreviewFailed,
  updatingThreeViewImage,
  openingStorageDirectory,
  openingThreeViewLocation,
  onChange,
  onUploadThreeViewImage,
  onClearThreeViewImage,
  onOpenStorageDirectory,
  onRevealThreeViewImage
}: {
  characterProfile: CharacterProfile
  storageDirectory: string
  threeViewPreviewSrc: string
  threeViewPreviewFailed: boolean
  updatingThreeViewImage: boolean
  openingStorageDirectory: boolean
  openingThreeViewLocation: boolean
  onChange: (key: CharacterFieldKey | 'additionalDetails', value: string) => void
  onUploadThreeViewImage: () => void
  onClearThreeViewImage: () => void
  onOpenStorageDirectory: () => void
  onRevealThreeViewImage: () => void
}) {
  const birthDateParts = parseBirthDateParts(characterProfile.birthDate)

  return (
    <div className="settings-stack">
      <div className="card">
        <div className="card-title-row">
          <div className="card-title">{t('settings.mainTab.roles')}</div>
          <HintTooltip content={t('settings.character.hint')} align="start" />
        </div>

        <div className="form-grid">
          {CHARACTER_BASIC_FIELDS.map((field) => (
            <div className="form-group" key={field.key}>
              <label className="form-label">{t(field.labelKey)}</label>
              {field.key === 'birthDate' ? (
                <div className="birth-date-composer">
                  <div className="birth-date-grid">
                    <select
                      className="birth-date-select"
                      value={birthDateParts.year}
                      onChange={(event) =>
                        onChange(
                          'birthDate',
                          buildBirthDateValue(event.target.value, birthDateParts.month)
                        )
                      }
                    >
                      <option value="">{t('settings.character.birthDate.yearPlaceholder')}</option>
                      {getBirthYearOptions().map((year) => (
                        <option key={year} value={year}>
                          {year}年
                        </option>
                      ))}
                    </select>

                    <div className="birth-date-divider" />

                    <select
                      className="birth-date-select birth-date-select-month"
                      value={birthDateParts.month}
                      onChange={(event) =>
                        onChange(
                          'birthDate',
                          buildBirthDateValue(birthDateParts.year, event.target.value)
                        )
                      }
                      disabled={!birthDateParts.year}
                    >
                      <option value="">{t('settings.character.birthDate.monthPlaceholder')}</option>
                      {BIRTH_MONTH_OPTIONS.map((month) => (
                        <option key={month.value} value={month.value}>
                          {month.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : field.type === 'select' ? (
                <select
                  className="form-input"
                  value={characterProfile[field.key]}
                  onChange={(event) => onChange(field.key, event.target.value)}
                >
                  {CHARACTER_GENDER_OPTIONS.map((option) => (
                    <option key={option.value || 'empty'} value={option.value}>
                      {t(option.labelKey)}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  className="form-input"
                  type={field.type || 'text'}
                  value={characterProfile[field.key]}
                  onChange={(event) => onChange(field.key, event.target.value)}
                  placeholder={field.placeholderKey ? t(field.placeholderKey) : ''}
                  autoComplete="off"
                />
              )}
            </div>
          ))}
        </div>

        <div className="form-group">
          <div className="form-label-row">
            <label className="form-label">{t('settings.character.additionalDetails')}</label>
            <HintTooltip content={t('settings.character.additionalDetails.hint')} align="start" />
          </div>
          <textarea
            className="form-input"
            rows={6}
            value={characterProfile.additionalDetails}
            onChange={(event) => onChange('additionalDetails', event.target.value)}
            placeholder={t('settings.character.placeholder.additionalDetails')}
          />
        </div>
      </div>

      <div className="card">
        <div className="card-title-row">
          <div className="card-title">{t('settings.character.reference.title')}</div>
          <HintTooltip content={t('settings.character.reference.hint')} align="start" />
        </div>

        <div className="character-storage">
          <div className="form-label">{t('settings.character.reference.storagePath')}</div>
          <div className="path-chip">
            {storageDirectory || t('settings.character.reference.storageEmpty')}
          </div>
          <div className="settings-actions">
            <button
              className="btn btn-secondary"
              onClick={onOpenStorageDirectory}
              disabled={openingStorageDirectory}
            >
              {openingStorageDirectory
                ? t('settings.character.reference.opening')
                : t('settings.character.reference.openDirectory')}
            </button>
          </div>
        </div>

        <div className="reference-grid">
          <div className="reference-card">
            <div className="reference-card-header">
              <div className="reference-title-stack">
                <div className="reference-title-row">
                  <div className="reference-title">{t('settings.character.reference.single')}</div>
                  <HintTooltip
                    content={t('settings.character.reference.singleHint')}
                    align="start"
                  />
                </div>
              </div>
            </div>

            {characterProfile.threeViewImagePath ? (
              <button
                type="button"
                className="reference-preview"
                onClick={onRevealThreeViewImage}
                onContextMenu={(event) => {
                  event.preventDefault()
                  onRevealThreeViewImage()
                }}
                title={t('settings.character.reference.reveal')}
              >
                {threeViewPreviewSrc ? (
                  <img
                    className="reference-preview-image"
                    src={threeViewPreviewSrc}
                    alt={t('settings.character.reference.single')}
                  />
                ) : (
                  <div className="reference-preview-empty">
                    {threeViewPreviewFailed
                      ? t('settings.character.reference.previewFailed')
                      : t('settings.character.reference.uploading')}
                  </div>
                )}
              </button>
            ) : (
              <div className="reference-preview reference-preview-placeholder">
                <div className="reference-preview-empty">
                  {t('settings.character.reference.notUploaded')}
                </div>
              </div>
            )}

            {characterProfile.threeViewImagePath ? (
              <div className="reference-file-row">
                <div className="reference-file-name">
                  {getFileNameFromPath(characterProfile.threeViewImagePath)}
                </div>
                <button
                  className="btn btn-ghost"
                  onClick={onRevealThreeViewImage}
                  disabled={openingThreeViewLocation || updatingThreeViewImage}
                >
                  {openingThreeViewLocation
                    ? t('settings.character.reference.opening')
                    : t('settings.character.reference.reveal')}
                </button>
              </div>
            ) : null}

            <div className="reference-actions">
              <button
                className="btn btn-secondary"
                onClick={onUploadThreeViewImage}
                disabled={updatingThreeViewImage}
              >
                {updatingThreeViewImage
                  ? t('settings.character.reference.uploading')
                  : characterProfile.threeViewImagePath
                    ? t('settings.character.reference.replace')
                    : t('settings.character.reference.upload')}
              </button>
              <button
                className="btn btn-danger"
                onClick={onClearThreeViewImage}
                disabled={!characterProfile.threeViewImagePath || updatingThreeViewImage}
              >
                {t('settings.character.reference.clear')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function DynamicProviderField({
  fieldKey,
  field,
  value,
  onChange
}: {
  fieldKey: string
  field: ProviderSchemaField
  value: unknown
  onChange: (value: unknown) => void
}) {
  const label = getProviderFieldLabel(fieldKey, field)
  const normalizedValue =
    value !== undefined
      ? value
      : field.default !== undefined
        ? field.default
        : field.type === 'boolean'
          ? false
          : ''

  return (
    <div className="form-group">
      <label className="form-label">{label}</label>
      {field.type === 'select' ? (
        <select
          className="form-input"
          value={String(normalizedValue)}
          onChange={(event) => onChange(event.target.value)}
        >
          {(field.enum || []).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : field.type === 'boolean' ? (
        <label className="checkbox-field">
          <input
            className="checkbox-input"
            type="checkbox"
            checked={Boolean(normalizedValue)}
            onChange={(event) => onChange(event.target.checked)}
          />
          <span>{label}</span>
        </label>
      ) : fieldKey === 'systemPrompt' ? (
        <textarea
          className="form-input"
          rows={4}
          value={String(normalizedValue)}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : field.type === 'password' ? (
        <PasswordField
          fieldId={`provider-${fieldKey}`}
          value={String(normalizedValue)}
          onChange={(event) => onChange(event.target.value)}
          autoComplete="off"
        />
      ) : (
        <input
          className="form-input"
          type="text"
          value={String(normalizedValue)}
          onChange={(event) => onChange(event.target.value)}
          autoComplete="off"
        />
      )}
    </div>
  )
}

function getProviderDisplayName(
  provider: InstalledProviderInfo | null | undefined,
  manifest: ProviderManifest | null
) {
  return (
    (provider?.id && PROVIDER_NAME_LABELS[provider.id]) ||
    (manifest?.id && PROVIDER_NAME_LABELS[manifest.id]) ||
    provider?.name ||
    manifest?.name ||
    ''
  )
}

function getProviderFieldLabel(fieldKey: string, field: ProviderSchemaField) {
  return PROVIDER_FIELD_LABELS[fieldKey] || field.title
}

function mergeModelServiceDraft(
  current: ModelServiceConfig,
  patch: Partial<ModelServiceConfig>
): ModelServiceConfig {
  return {
    ...current,
    ...patch,
    modelDisplayNames: patch.modelDisplayNames
      ? {
          ...(current.modelDisplayNames || {}),
          ...patch.modelDisplayNames
        }
      : current.modelDisplayNames || {},
    selfieReference: patch.selfieReference
      ? {
          ...current.selfieReference,
          ...patch.selfieReference
        }
      : current.selfieReference
  }
}

function getFileNameFromPath(filePath: string): string {
  const normalized = String(filePath || '').trim()
  if (!normalized) {
    return ''
  }

  const segments = normalized.split(/[\\/]/)
  return segments[segments.length - 1] || normalized
}

function applyManifestDefaults(
  manifest: ProviderManifest,
  current: Record<string, unknown>
): Record<string, unknown> {
  const next = { ...current }
  for (const [key, field] of Object.entries(manifest.configSchema.properties || {})) {
    if (next[key] === undefined && field.default !== undefined) {
      next[key] = field.default
    }
  }
  return next
}

function formatMultilineList(values: string[]): string {
  return values.join('\n')
}

function toCandidateModelRows(config: ModelServiceConfig): CandidateModelRow[] {
  const modelDisplayNames = config.modelDisplayNames || {}
  const rows = config.models.map((modelId, index) => ({
    key: createCandidateRowKey(index),
    modelId,
    displayName: modelDisplayNames[modelId] || ''
  }))

  return rows.length > 0
    ? rows
    : [
        {
          key: createCandidateRowKey(0),
          modelId: '',
          displayName: ''
        }
      ]
}

function buildModelListPatch(
  rows: CandidateModelRow[],
  currentDefaultModel: string
): Partial<ModelServiceConfig> {
  const models: string[] = []
  const modelDisplayNames: Record<string, string> = {}

  for (const row of rows) {
    const modelId = row.modelId.trim()
    const displayName = row.displayName.trim()
    if (!modelId) {
      continue
    }

    if (!models.includes(modelId)) {
      models.push(modelId)
    }

    if (displayName) {
      modelDisplayNames[modelId] = displayName
    }
  }

  const normalizedDefaultModel = currentDefaultModel.trim()
  if (normalizedDefaultModel && !models.includes(normalizedDefaultModel)) {
    models.unshift(normalizedDefaultModel)
  }

  return {
    models,
    modelDisplayNames
  }
}

function createCandidateRowKey(index: number): string {
  return `candidate-model-${index}`
}

function parseMultilineList(value: string): string[] {
  return Array.from(
    new Set(
      value
        .split(/\r?\n|,/)
        .map((item) => item.trim())
        .filter(Boolean)
    )
  )
}

function parseBirthDateParts(value: string): { year: string; month: string } {
  const normalized = String(value || '').trim()
  const match = normalized.match(/^(\d{4})(?:-(\d{1,2}))?/)
  if (!match) {
    return { year: '', month: '' }
  }

  return {
    year: match[1] || '',
    month: match[2] ? match[2].padStart(2, '0') : ''
  }
}

function buildBirthDateValue(year: string, month: string): string {
  const normalizedYear = String(year || '').trim()
  const normalizedMonth = String(month || '').trim()

  if (!normalizedYear) {
    return ''
  }

  return normalizedMonth ? `${normalizedYear}-${normalizedMonth.padStart(2, '0')}` : normalizedYear
}

function getBirthYearOptions(): string[] {
  const currentYear = new Date().getFullYear()
  const earliestYear = 1940
  const years: string[] = []

  for (let year = currentYear; year >= earliestYear; year -= 1) {
    years.push(String(year))
  }

  return years
}

function supportsConnectionTest(
  kind: ModelServiceKind,
  protocol: ModelServiceProtocolSetting
): boolean {
  switch (kind) {
    case 'image':
      return IMAGE_TEST_PROTOCOL_VALUES.has(protocol)
    case 'vision':
    case 'chat':
      return TEXT_PROTOCOL_VALUES.has(protocol)
    default:
      return false
  }
}

function getProtocolOptions(kind: ModelServiceKind) {
  switch (kind) {
    case 'image':
    case 'video':
      return IMAGE_VIDEO_PROTOCOL_OPTIONS
    case 'audio':
      return AUDIO_PROTOCOL_OPTIONS
    case 'vision':
    case 'chat':
    default:
      return TEXT_PROTOCOL_OPTIONS
  }
}

let showToastHandler: ((message: string, type: 'success' | 'error') => void) | null = null

function showToast(message: string, type: 'success' | 'error') {
  showToastHandler?.(message, type)
}

function Toast(): JSX.Element {
  const [visible, setVisible] = useState(false)
  const [message, setMessage] = useState('')
  const [type, setType] = useState<'success' | 'error'>('success')
  const timerRef = useRef<number | undefined>(undefined)

  const handleShowToast = useCallback((nextMessage: string, nextType: 'success' | 'error') => {
    setMessage(nextMessage)
    setType(nextType)
    setVisible(true)

    if (timerRef.current) {
      clearTimeout(timerRef.current)
    }

    timerRef.current = window.setTimeout(() => setVisible(false), 2500)
  }, [])

  useEffect(() => {
    showToastHandler = handleShowToast

    return () => {
      if (showToastHandler === handleShowToast) {
        showToastHandler = null
      }

      if (timerRef.current) {
        clearTimeout(timerRef.current)
      }
    }
  }, [handleShowToast])

  return <div className={`toast ${type} ${visible ? 'show' : ''}`}>{message}</div>
}

export default App

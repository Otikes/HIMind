import {
  AppSettings,
  AppSettingsPatch,
  CharacterProfile,
  CoordinateConfig,
  CoordinatePointConfig,
  CoordinateQuadConfig,
  createDefaultAppSettings,
  createDefaultCharacterProfile,
  createDefaultCoordinateConfig,
  createDefaultCoordinatePointConfig,
  createDefaultCoordinateQuadConfig,
  createDefaultGeneralConfig,
  createDefaultModelServiceConfig,
  createDefaultRoleConfig,
  createDefaultSelfieReferenceConfig,
  DEFAULT_MODEL_NAME,
  DEFAULT_SERVICE_BASE_URL,
  ModelServiceAuthModeSetting,
  ModelServiceConfig,
  ModelServiceKind,
  ModelServiceProtocolSetting,
  MODEL_SERVICE_KINDS,
  RoleConfig,
  SelfieReferenceConfig,
  TextCompatibleProtocolSetting
} from '../shared/app-settings'

export {
  createDefaultAppSettings,
  createDefaultCharacterProfile,
  createDefaultCoordinateConfig,
  createDefaultCoordinatePointConfig,
  createDefaultCoordinateQuadConfig,
  createDefaultGeneralConfig,
  createDefaultModelServiceConfig,
  createDefaultRoleConfig,
  createDefaultSelfieReferenceConfig,
  DEFAULT_MODEL_NAME,
  DEFAULT_SERVICE_BASE_URL,
  MODEL_SERVICE_KINDS
} from '../shared/app-settings'
export type {
  AppSettings,
  AppSettingsPatch,
  CharacterProfile,
  CoordinateConfig,
  CoordinatePointConfig,
  CoordinateQuadConfig,
  GeneralConfig,
  ModelServiceAuthModeSetting,
  ModelServiceConfig,
  ModelServiceKind,
  ModelServiceProtocolSetting,
  RoleConfig,
  SelfieReferenceConfig,
  TextCompatibleProtocolSetting
} from '../shared/app-settings'

const TEXT_PROTOCOL_OPTIONS = new Set<TextCompatibleProtocolSetting>([
  'auto',
  'openai-chat',
  'openai-responses',
  'anthropic-messages',
  'gemini-generate-content'
])

const MEDIA_PROTOCOL_OPTIONS = new Set<ModelServiceProtocolSetting>([
  ...TEXT_PROTOCOL_OPTIONS,
  'openai-images',
  'openai-audio-transcriptions',
  'openai-audio-speech',
  'custom-media-http'
])

const AUTH_MODE_OPTIONS = new Set<ModelServiceAuthModeSetting>([
  'auto',
  'bearer',
  'authorization',
  'x-api-key',
  'api-key',
  'x-goog-api-key'
])

const LEGACY_DEMO_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3'
const LEGACY_MODEL_SUFFIX = 'seed-2-0-lite-260215'

export function mergeSettings(current: AppSettings, patch: AppSettingsPatch): AppSettings {
  const next = {
    ...current,
    ...patch,
    general: mergeGeneralConfig(current.general, patch.general),
    vision: {
      ...current.vision,
      ...(patch.vision || {})
    },
    modelServices: mergeModelServices(current.modelServices, patch.modelServices || {}),
    characterProfile: mergeCharacterProfile(current.characterProfile, patch.characterProfile),
    roleConfig: {
      ...current.roleConfig,
      ...(patch.roleConfig || {})
    },
    chatProvider: {
      ...current.chatProvider,
      ...(patch.chatProvider || {}),
      config: {
        ...current.chatProvider.config,
        ...(patch.chatProvider?.config || {})
      }
    }
  } satisfies AppSettings

  return normalizeSettings(next)
}

export function normalizeSettings(raw: unknown): AppSettings {
  const rawObject = asObject(raw)
  const rawVision = asObject(rawObject.vision)
  const rawChatProvider = asObject(rawObject.chatProvider)
  const oldApiKey = readString(rawObject.apiKey)
  const oldModel = readString(rawObject.model, DEFAULT_MODEL_NAME)
  const oldSystemPrompt = readString(rawObject.systemPrompt)
  const rawProviderConfig = asRecord(rawChatProvider.config)

  const legacyVision = normalizeModelServiceConfig('vision', rawVision, {
    vendor: 'Builtin Example',
    baseURL: DEFAULT_SERVICE_BASE_URL,
    apiKey: oldApiKey,
    useFullEndpoint: readBoolean(rawVision.useFullEndpoint, false),
    protocol: normalizeTextCompatibleProtocol(rawVision.protocol),
    authMode: normalizeAuthMode(rawVision.authMode),
    defaultModel: readString(rawVision.model, oldModel || DEFAULT_MODEL_NAME),
    models: [readString(rawVision.model, oldModel || DEFAULT_MODEL_NAME)],
    modelDisplayNames: {},
    selfieReference: createDefaultSelfieReferenceConfig({ enabled: false })
  })

  if (rawProviderConfig.apiKey === undefined && oldApiKey) {
    rawProviderConfig.apiKey = oldApiKey
  }
  if (rawProviderConfig.model === undefined && oldModel) {
    rawProviderConfig.model = oldModel
  }
  if (rawProviderConfig.systemPrompt === undefined && oldSystemPrompt) {
    rawProviderConfig.systemPrompt = oldSystemPrompt
  }

  const modelServices = normalizeModelServices(
    rawObject.modelServices,
    legacyVision,
    rawProviderConfig
  )
  const roleConfig = normalizeRoleConfig(rawObject.roleConfig, rawProviderConfig)
  const characterProfile = normalizeCharacterProfile(rawObject.characterProfile, roleConfig)

  return {
    locale: rawObject.locale === 'en' ? 'en' : 'zh',
    appType: rawObject.appType === 'wework' ? 'wework' : 'wechat',
    general: normalizeGeneralConfig(rawObject.general),
    vision: {
      apiKey: modelServices.vision.apiKey,
      model: modelServices.vision.defaultModel || DEFAULT_MODEL_NAME,
      baseURL: modelServices.vision.baseURL || DEFAULT_SERVICE_BASE_URL,
      useFullEndpoint: modelServices.vision.useFullEndpoint,
      protocol: normalizeTextCompatibleProtocol(modelServices.vision.protocol),
      authMode: modelServices.vision.authMode
    },
    modelServices,
    characterProfile,
    roleConfig,
    chatProvider: {
      manifestUrl: readString(
        rawChatProvider.manifestUrl,
        readString(rawObject.providerManifestUrl)
      ),
      installed: normalizeInstalledProviderInfo(rawChatProvider.installed),
      config: rawProviderConfig
    }
  }
}

function normalizeGeneralConfig(raw: unknown) {
  return createDefaultGeneralConfig(asObject(raw))
}

function mergeGeneralConfig(
  current: AppSettings['general'],
  patch?: AppSettingsPatch['general']
): AppSettings['general'] {
  if (!patch) {
    return current
  }

  return createDefaultGeneralConfig({
    ...current,
    ...patch,
    coordinateConfig: mergeCoordinateConfig(current.coordinateConfig, patch.coordinateConfig)
  })
}

function mergeCoordinateConfig(
  current: CoordinateConfig,
  patch?: Partial<CoordinateConfig>
): CoordinateConfig {
  if (!patch) {
    return current
  }

  return createDefaultCoordinateConfig({
    ...current,
    ...patch,
    chatCoordinate: mergeCoordinatePointConfig(current.chatCoordinate, patch.chatCoordinate),
    contactsCoordinate: mergeCoordinatePointConfig(
      current.contactsCoordinate,
      patch.contactsCoordinate
    ),
    chatListArea: mergeCoordinateQuadConfig(current.chatListArea, patch.chatListArea),
    chatContentArea: mergeCoordinateQuadConfig(current.chatContentArea, patch.chatContentArea),
    outputArea: mergeCoordinateQuadConfig(current.outputArea, patch.outputArea)
  })
}

function mergeCoordinateQuadConfig(
  current: CoordinateQuadConfig,
  patch?: Partial<CoordinateQuadConfig>
): CoordinateQuadConfig {
  if (!patch) {
    return current
  }

  return createDefaultCoordinateQuadConfig({
    ...current,
    ...patch,
    topLeft: mergeCoordinatePointConfig(current.topLeft, patch.topLeft),
    topRight: mergeCoordinatePointConfig(current.topRight, patch.topRight),
    bottomRight: mergeCoordinatePointConfig(current.bottomRight, patch.bottomRight),
    bottomLeft: mergeCoordinatePointConfig(current.bottomLeft, patch.bottomLeft)
  })
}

function mergeCoordinatePointConfig(
  current: CoordinatePointConfig,
  patch?: Partial<CoordinatePointConfig>
): CoordinatePointConfig {
  if (!patch) {
    return current
  }

  return createDefaultCoordinatePointConfig({
    ...current,
    ...patch
  })
}

export function inheritModelServiceConfig(
  config: ModelServiceConfig,
  fallback: ModelServiceConfig
): ModelServiceConfig {
  const models = config.models.length > 0 ? config.models : fallback.models
  return {
    vendor: config.vendor || fallback.vendor,
    apiKey: config.apiKey || fallback.apiKey,
    baseURL: config.baseURL || fallback.baseURL,
    useFullEndpoint: config.useFullEndpoint,
    protocol: config.protocol || fallback.protocol,
    authMode: config.authMode || fallback.authMode,
    defaultModel: config.defaultModel || fallback.defaultModel,
    models,
    modelDisplayNames: normalizeModelDisplayNames(
      asRecord(config.modelDisplayNames),
      models,
      fallback.modelDisplayNames
    ),
    selfieReference: {
      ...fallback.selfieReference,
      ...config.selfieReference
    }
  }
}

export function withSchemaDefaults(
  schema: { properties: Record<string, { default?: unknown }> },
  current: Record<string, unknown>
): Record<string, unknown> {
  const next = { ...current }
  for (const [key, field] of Object.entries(schema.properties || {})) {
    if (next[key] === undefined && field.default !== undefined) {
      next[key] = field.default
    }
  }
  return next
}

function normalizeModelServices(
  rawModelServices: unknown,
  legacyVision: ModelServiceConfig,
  rawProviderConfig: Record<string, unknown>
): Record<ModelServiceKind, ModelServiceConfig> {
  const rawServices = asObject(rawModelServices)
  const defaults = createDefaultAppSettings().modelServices
  const rawChat = asObject(rawServices.chat)

  const chatFallback = inheritModelServiceConfig(
    normalizeModelServiceConfig('chat', rawServices.chat, {
      ...legacyVision,
      vendor: readString(rawChat.vendor, legacyVision.vendor || 'Builtin Chat'),
      apiKey: readString(rawChat.apiKey, legacyVision.apiKey),
      baseURL: readString(rawChat.baseURL, legacyVision.baseURL),
      protocol: normalizeTextCompatibleProtocol(rawChat.protocol ?? legacyVision.protocol),
      authMode: normalizeAuthMode(rawChat.authMode ?? legacyVision.authMode),
      defaultModel: readString(
        rawChat.defaultModel,
        readString(rawProviderConfig.model, legacyVision.defaultModel)
      ),
      models: normalizeStringList(
        rawChat.models,
        readString(rawProviderConfig.model, legacyVision.defaultModel)
      ),
      selfieReference: createDefaultSelfieReferenceConfig({ enabled: false })
    }),
    legacyVision
  )

  return {
    vision: inheritModelServiceConfig(
      normalizeModelServiceConfig('vision', rawServices.vision, {
        ...defaults.vision,
        ...legacyVision
      }),
      defaults.vision
    ),
    chat: chatFallback,
    image: normalizeModelServiceConfig('image', rawServices.image, defaults.image),
    video: normalizeModelServiceConfig('video', rawServices.video, defaults.video),
    audio: normalizeModelServiceConfig('audio', rawServices.audio, defaults.audio)
  }
}

function normalizeModelServiceConfig(
  kind: ModelServiceKind,
  rawValue: unknown,
  fallback: ModelServiceConfig
): ModelServiceConfig {
  const raw = asObject(rawValue)
  const rawVendor = readString(raw.vendor, fallback.vendor)
  const rawApiKey = readString(raw.apiKey, fallback.apiKey)
  const rawBaseURL = readString(raw.baseURL, fallback.baseURL)
  const useFullEndpoint = readBoolean(raw.useFullEndpoint, fallback.useFullEndpoint)
  const defaultModel = readString(raw.defaultModel, readString(raw.model, fallback.defaultModel))
  const models = normalizeStringList(raw.models, defaultModel, fallback.models)
  const modelDisplayNames = normalizeModelDisplayNames(
    asRecord(raw.modelDisplayNames),
    models,
    fallback.modelDisplayNames
  )
  const migratedLegacyDefaults = shouldMigrateLegacyDemoConfig({
    vendor: rawVendor,
    apiKey: rawApiKey,
    baseURL: rawBaseURL,
    defaultModel,
    models
  })
  const next = createDefaultModelServiceConfig({
    ...fallback,
    vendor: migratedLegacyDefaults ? fallback.vendor : rawVendor,
    apiKey: rawApiKey,
    baseURL: migratedLegacyDefaults ? fallback.baseURL : rawBaseURL,
    useFullEndpoint,
    protocol: normalizeProtocol(kind, raw.protocol ?? fallback.protocol),
    authMode: normalizeAuthMode(raw.authMode ?? fallback.authMode),
    defaultModel: migratedLegacyDefaults ? fallback.defaultModel : defaultModel,
    models: migratedLegacyDefaults ? fallback.models : models,
    modelDisplayNames: migratedLegacyDefaults ? fallback.modelDisplayNames : modelDisplayNames,
    selfieReference: normalizeSelfieReferenceConfig(
      raw.selfieReference,
      resolveSelfieFallback(kind, fallback.selfieReference)
    )
  })

  if (!supportsSelfieReference(kind)) {
    next.selfieReference = resolveSelfieFallback(kind, next.selfieReference)
  }

  return next
}

function mergeModelServices(
  current: Record<ModelServiceKind, ModelServiceConfig>,
  incoming: Partial<Record<ModelServiceKind, Partial<ModelServiceConfig>>>
): Record<ModelServiceKind, ModelServiceConfig> {
  const next = {} as Record<ModelServiceKind, ModelServiceConfig>

  for (const kind of MODEL_SERVICE_KINDS) {
    next[kind] = normalizeModelServiceConfig(kind, incoming[kind], current[kind])
  }

  return next
}

function mergeCharacterProfile(
  current: CharacterProfile,
  patch?: AppSettingsPatch['characterProfile']
): CharacterProfile {
  if (!patch) {
    return current
  }

  return createDefaultCharacterProfile({ ...current, ...patch })
}

function normalizeCharacterProfile(
  rawValue: unknown,
  roleConfig?: RoleConfig
): CharacterProfile {
  const raw = asObject(rawValue)
  const legacyRoleDescription = roleConfig?.imageSystemPrompt?.trim() || ''
  const defaults = createDefaultCharacterProfile()
  const legacyReferenceImages = asObject(raw.referenceImages)

  return createDefaultCharacterProfile({
    name: readString(raw.name, defaults.name),
    gender: readString(raw.gender, defaults.gender),
    birthDate: readString(raw.birthDate, defaults.birthDate),
    skinTone: readString(raw.skinTone, defaults.skinTone),
    ethnicity: readString(raw.ethnicity, defaults.ethnicity),
    hairDescription: readString(raw.hairDescription, defaults.hairDescription),
    voiceDescription: readString(raw.voiceDescription, defaults.voiceDescription),
    heightCm: readString(raw.heightCm, defaults.heightCm),
    weightKg: readString(raw.weightKg, defaults.weightKg),
    waistCm: readString(raw.waistCm, defaults.waistCm),
    additionalDetails: readString(raw.additionalDetails, legacyRoleDescription || defaults.additionalDetails),
    threeViewImagePath: readString(
      raw.threeViewImagePath,
      readString(
        raw.referenceImagePath,
        readString(
          legacyReferenceImages.frontPath,
          readString(legacyReferenceImages.sidePath, readString(legacyReferenceImages.backPath))
        )
      )
    )
  })
}

function normalizeRoleConfig(
  rawValue: unknown,
  rawProviderConfig: Record<string, unknown>
): RoleConfig {
  const raw = asObject(rawValue)
  const defaults = createDefaultRoleConfig()
  return {
    chatSystemPrompt: readString(
      raw.chatSystemPrompt,
      readString(rawProviderConfig.systemPrompt, defaults.chatSystemPrompt)
    ),
    visionSystemPrompt: readString(raw.visionSystemPrompt, defaults.visionSystemPrompt),
    imageSystemPrompt: readString(raw.imageSystemPrompt, defaults.imageSystemPrompt),
    videoSystemPrompt: readString(raw.videoSystemPrompt, defaults.videoSystemPrompt),
    audioSystemPrompt: readString(raw.audioSystemPrompt, defaults.audioSystemPrompt)
  }
}

function normalizeSelfieReferenceConfig(
  rawValue: unknown,
  fallback: SelfieReferenceConfig
): SelfieReferenceConfig {
  const raw = asObject(rawValue)
  return {
    enabled: readBoolean(raw.enabled, fallback.enabled),
    triggerKeywords: normalizeStringList(raw.triggerKeywords, '', fallback.triggerKeywords),
    instruction: readString(raw.instruction, fallback.instruction)
  }
}

function normalizeInstalledProviderInfo(value: unknown): AppSettings['chatProvider']['installed'] {
  const raw = asObject(value)
  if (!raw.id || !raw.name || !raw.version || !raw.entryFile || !raw.installedAt) {
    return null
  }

  return {
    id: readString(raw.id),
    name: readString(raw.name),
    version: readString(raw.version),
    entryFile: readString(raw.entryFile),
    installedAt: readString(raw.installedAt)
  }
}

function normalizeProtocol(
  kind: ModelServiceKind,
  value: unknown
): ModelServiceProtocolSetting {
  return kind === 'vision' || kind === 'chat'
    ? normalizeTextCompatibleProtocol(value)
    : normalizeMediaProtocol(value)
}

function normalizeTextCompatibleProtocol(value: unknown): TextCompatibleProtocolSetting {
  return TEXT_PROTOCOL_OPTIONS.has(value as TextCompatibleProtocolSetting)
    ? (value as TextCompatibleProtocolSetting)
    : 'auto'
}

function normalizeMediaProtocol(value: unknown): ModelServiceProtocolSetting {
  return MEDIA_PROTOCOL_OPTIONS.has(value as ModelServiceProtocolSetting)
    ? (value as ModelServiceProtocolSetting)
    : 'auto'
}

function normalizeAuthMode(value: unknown): ModelServiceAuthModeSetting {
  return AUTH_MODE_OPTIONS.has(value as ModelServiceAuthModeSetting)
    ? (value as ModelServiceAuthModeSetting)
    : 'auto'
}

function normalizeStringList(
  rawValue: unknown,
  preferredValue = '',
  fallback: string[] = []
): string[] {
  const items = Array.isArray(rawValue)
    ? rawValue
    : typeof rawValue === 'string'
      ? rawValue
          .split(/\r?\n|,/)
          .map((item) => item.trim())
          .filter(Boolean)
      : []

  const normalized = [...items, ...fallback, preferredValue]
    .map((item) => String(item || '').trim())
    .filter(Boolean)

  return Array.from(new Set(normalized))
}

function normalizeModelDisplayNames(
  rawValue: Record<string, unknown>,
  models: string[],
  fallback: Record<string, string> = {}
): Record<string, string> {
  const next: Record<string, string> = {}

  for (const model of models) {
    const rawDisplayName = rawValue[model]
    const fallbackDisplayName = fallback[model]
    const displayName = readString(rawDisplayName, fallbackDisplayName).trim()
    if (displayName) {
      next[model] = displayName
    }
  }

  return next
}

function supportsSelfieReference(kind: ModelServiceKind): boolean {
  return kind === 'image' || kind === 'video'
}

function resolveSelfieFallback(
  kind: ModelServiceKind,
  fallback?: SelfieReferenceConfig
): SelfieReferenceConfig {
  if (supportsSelfieReference(kind)) {
    return createDefaultSelfieReferenceConfig(fallback)
  }

  return createDefaultSelfieReferenceConfig({
    ...fallback,
    enabled: false
  })
}

function shouldMigrateLegacyDemoConfig(input: {
  vendor: string
  apiKey: string
  baseURL: string
  defaultModel: string
  models: string[]
}): boolean {
  const vendorMatches = isLegacyDemoVendorName(input.vendor)
  const apiKeyEmpty = !input.apiKey.trim()
  const baseURLMatches = normalizeUrl(input.baseURL) === normalizeUrl(LEGACY_DEMO_BASE_URL)
  const defaultModelMatches = isLegacyDemoModelName(input.defaultModel)
  const modelsLookLegacy =
    input.models.length === 0 ||
    input.models.every((item) => isLegacyDemoModelName(item))

  return vendorMatches && apiKeyEmpty && baseURLMatches && defaultModelMatches && modelsLookLegacy
}

function isLegacyDemoVendorName(value: string): boolean {
  const normalized = String(value || '').trim().toLowerCase()
  return normalized.includes('ark') && normalized.includes('/')
}

function isLegacyDemoModelName(value: string): boolean {
  const normalized = String(value || '').trim().toLowerCase()
  return normalized.endsWith(LEGACY_MODEL_SUFFIX)
}

function normalizeUrl(value: string): string {
  return String(value || '')
    .trim()
    .replace(/\/+$/, '')
    .toLowerCase()
}

function readString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function readBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {}
}

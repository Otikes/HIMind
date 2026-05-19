export const DEFAULT_MODEL_NAME = 'gpt-4.1-mini'
export const DEFAULT_SERVICE_BASE_URL = 'https://api.openai.com/v1'
export const MODEL_SERVICE_KINDS = ['vision', 'chat', 'image', 'video', 'audio'] as const

export type Locale = 'zh' | 'en'
export type ModelServiceKind = (typeof MODEL_SERVICE_KINDS)[number]
export type TextCompatibleProtocolSetting =
  | 'auto'
  | 'openai-chat'
  | 'openai-responses'
  | 'anthropic-messages'
  | 'gemini-generate-content'
export type ModelServiceProtocolSetting =
  | TextCompatibleProtocolSetting
  | 'openai-images'
  | 'openai-audio-transcriptions'
  | 'openai-audio-speech'
  | 'custom-media-http'
export type ModelServiceAuthModeSetting =
  | 'auto'
  | 'bearer'
  | 'authorization'
  | 'x-api-key'
  | 'api-key'
  | 'x-goog-api-key'

export interface SelfieReferenceConfig {
  enabled: boolean
  triggerKeywords: string[]
  instruction: string
}

export interface ModelServiceConfig {
  vendor: string
  apiKey: string
  baseURL: string
  useFullEndpoint: boolean
  protocol: ModelServiceProtocolSetting
  authMode: ModelServiceAuthModeSetting
  defaultModel: string
  models: string[]
  modelDisplayNames: Record<string, string>
  selfieReference: SelfieReferenceConfig
}

type ModelServiceConfigInput = Omit<Partial<ModelServiceConfig>, 'selfieReference'> & {
  selfieReference?: Partial<SelfieReferenceConfig>
}

export interface CharacterProfile {
  name: string
  gender: string
  birthDate: string
  skinTone: string
  ethnicity: string
  hairDescription: string
  voiceDescription: string
  heightCm: string
  weightKg: string
  waistCm: string
  additionalDetails: string
  threeViewStorageDirectory: string
  threeViewImagePath: string
}

export interface RoleConfig {
  chatSystemPrompt: string
  visionSystemPrompt: string
  imageSystemPrompt: string
  videoSystemPrompt: string
  audioSystemPrompt: string
}

export interface InstalledProviderInfo {
  id: string
  name: string
  version: string
  entryFile: string
  installedAt: string
}

export interface CoordinatePointConfig {
  x: string
  y: string
}

export interface CoordinateQuadConfig {
  topLeft: CoordinatePointConfig
  topRight: CoordinatePointConfig
  bottomRight: CoordinatePointConfig
  bottomLeft: CoordinatePointConfig
}

export interface CoordinateConfig {
  chatCoordinate: CoordinatePointConfig
  contactsCoordinate: CoordinatePointConfig
  chatListArea: CoordinateQuadConfig
  chatContentArea: CoordinateQuadConfig
  outputArea: CoordinateQuadConfig
}

export interface GeneralConfig {
  dataRootDirectory: string
  coordinateConfig: CoordinateConfig
}

export interface AppSettings {
  locale: Locale
  appType: 'wechat' | 'wework'
  general: GeneralConfig
  vision: {
    apiKey: string
    model: string
    baseURL: string
    useFullEndpoint: boolean
    protocol: TextCompatibleProtocolSetting
    authMode: ModelServiceAuthModeSetting
  }
  modelServices: Record<ModelServiceKind, ModelServiceConfig>
  characterProfile: CharacterProfile
  roleConfig: RoleConfig
  chatProvider: {
    manifestUrl: string
    installed: InstalledProviderInfo | null
    config: Record<string, unknown>
  }
}

export interface AppSettingsPatch {
  locale?: AppSettings['locale']
  appType?: AppSettings['appType']
  general?: Partial<GeneralConfig>
  vision?: Partial<AppSettings['vision']>
  modelServices?: Partial<Record<ModelServiceKind, Partial<ModelServiceConfig>>>
  characterProfile?: Partial<CharacterProfile>
  roleConfig?: Partial<RoleConfig>
  chatProvider?: {
    manifestUrl?: string
    installed?: InstalledProviderInfo | null
    config?: Record<string, unknown>
  }
}

export function createDefaultSelfieReferenceConfig(
  overrides: Partial<SelfieReferenceConfig> = {}
): SelfieReferenceConfig {
  return {
    enabled: overrides.enabled ?? true,
    triggerKeywords: dedupeTrimmedStrings(
      overrides.triggerKeywords || [
        '自拍',
        '自拍照',
        '生活照',
        '真人照',
        '半身照',
        '发我照片',
        '你的照片',
        '你照片呢'
      ]
    ),
    instruction:
      overrides.instruction ||
      '当用户要求自拍照、生活照或真人近景时，优先调用人物三视图（正面、侧面、背面）作为角色参考，重点锁定脸型、五官、发型、肤色和身材比例一致性；最终穿搭、鞋子、首饰与发饰按用户要求或场景重新补足。'
  }
}

export function createDefaultModelServiceConfig(
  overrides: ModelServiceConfigInput = {}
): ModelServiceConfig {
  const defaultModel = String(overrides.defaultModel || '').trim()
  const models = dedupeTrimmedStrings([...(overrides.models || []), defaultModel])

  return {
    vendor: overrides.vendor || '',
    apiKey: overrides.apiKey || '',
    baseURL: overrides.baseURL || '',
    useFullEndpoint: Boolean(overrides.useFullEndpoint),
    protocol: overrides.protocol || 'auto',
    authMode: overrides.authMode || 'auto',
    defaultModel,
    models,
    modelDisplayNames: normalizeModelDisplayNames(overrides.modelDisplayNames, models),
    selfieReference: createDefaultSelfieReferenceConfig(overrides.selfieReference)
  }
}

export function createDefaultCharacterProfile(
  overrides: Partial<CharacterProfile> = {}
): CharacterProfile {
  return {
    name: String(overrides.name || '').trim(),
    gender: String(overrides.gender || '').trim(),
    birthDate: String(overrides.birthDate || '').trim(),
    skinTone: String(overrides.skinTone || '').trim(),
    ethnicity: String(overrides.ethnicity || '').trim(),
    hairDescription: String(overrides.hairDescription || '').trim(),
    voiceDescription: String(overrides.voiceDescription || '').trim(),
    heightCm: String(overrides.heightCm || '').trim(),
    weightKg: String(overrides.weightKg || '').trim(),
    waistCm: String(overrides.waistCm || '').trim(),
    additionalDetails: String(overrides.additionalDetails || '').trim(),
    threeViewStorageDirectory: String(overrides.threeViewStorageDirectory || '').trim(),
    threeViewImagePath: String(overrides.threeViewImagePath || '').trim()
  }
}

export function createDefaultRoleConfig(): RoleConfig {
  return {
    chatSystemPrompt: '',
    visionSystemPrompt: '',
    imageSystemPrompt: '',
    videoSystemPrompt: '',
    audioSystemPrompt: ''
  }
}

export function createDefaultCoordinatePointConfig(
  overrides: Partial<CoordinatePointConfig> = {}
): CoordinatePointConfig {
  return {
    x: String(overrides.x || '').trim(),
    y: String(overrides.y || '').trim()
  }
}

export function createDefaultCoordinateQuadConfig(
  overrides: Partial<CoordinateQuadConfig> = {}
): CoordinateQuadConfig {
  return {
    topLeft: createDefaultCoordinatePointConfig(overrides.topLeft),
    topRight: createDefaultCoordinatePointConfig(overrides.topRight),
    bottomRight: createDefaultCoordinatePointConfig(overrides.bottomRight),
    bottomLeft: createDefaultCoordinatePointConfig(overrides.bottomLeft)
  }
}

export function createDefaultCoordinateConfig(
  overrides: Partial<CoordinateConfig> = {}
): CoordinateConfig {
  return {
    chatCoordinate: createDefaultCoordinatePointConfig(overrides.chatCoordinate),
    contactsCoordinate: createDefaultCoordinatePointConfig(overrides.contactsCoordinate),
    chatListArea: createDefaultCoordinateQuadConfig(overrides.chatListArea),
    chatContentArea: createDefaultCoordinateQuadConfig(overrides.chatContentArea),
    outputArea: createDefaultCoordinateQuadConfig(overrides.outputArea)
  }
}

export function createDefaultGeneralConfig(
  overrides: Partial<GeneralConfig> = {}
): GeneralConfig {
  return {
    dataRootDirectory: String(overrides.dataRootDirectory || '').trim(),
    coordinateConfig: createDefaultCoordinateConfig(overrides.coordinateConfig)
  }
}

export function createDefaultAppSettings(): AppSettings {
  return {
    locale: 'zh',
    appType: 'wechat',
    general: createDefaultGeneralConfig(),
    vision: {
      apiKey: '',
      model: DEFAULT_MODEL_NAME,
      baseURL: DEFAULT_SERVICE_BASE_URL,
      useFullEndpoint: false,
      protocol: 'auto',
      authMode: 'auto'
    },
    modelServices: {
      vision: createDefaultModelServiceConfig({
        vendor: 'Builtin Example',
        baseURL: DEFAULT_SERVICE_BASE_URL,
        defaultModel: DEFAULT_MODEL_NAME,
        models: [DEFAULT_MODEL_NAME],
        selfieReference: { enabled: false }
      }),
      chat: createDefaultModelServiceConfig({
        vendor: 'Builtin Example',
        baseURL: DEFAULT_SERVICE_BASE_URL,
        defaultModel: DEFAULT_MODEL_NAME,
        models: [DEFAULT_MODEL_NAME],
        selfieReference: { enabled: false }
      }),
      image: createDefaultModelServiceConfig(),
      video: createDefaultModelServiceConfig(),
      audio: createDefaultModelServiceConfig({
        selfieReference: { enabled: false }
      })
    },
    characterProfile: createDefaultCharacterProfile(),
    roleConfig: createDefaultRoleConfig(),
    chatProvider: {
      manifestUrl: '',
      installed: null,
      config: {}
    }
  }
}

function dedupeTrimmedStrings(values: string[]): string[] {
  return Array.from(
    new Set(
      values
        .map((value) => String(value || '').trim())
        .filter(Boolean)
    )
  )
}

function normalizeModelDisplayNames(
  raw: Partial<Record<string, string>> | undefined,
  models: string[]
): Record<string, string> {
  const next: Record<string, string> = {}
  const source = raw || {}

  for (const model of models) {
    const displayName = String(source[model] || '').trim()
    if (displayName) {
      next[model] = displayName
    }
  }

  return next
}

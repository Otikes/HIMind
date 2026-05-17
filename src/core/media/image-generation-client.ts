import { app } from 'electron'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type {
  ModelServiceAuthModeSetting,
  ModelServiceConfig
} from '../../shared/app-settings'

export interface GeneratePhotoRequest {
  prompt: string
  negativePrompt?: string
  size?: string
  referenceImages?: Array<{ path: string; label?: string }>
  metadata?: Record<string, unknown>
}

export interface GeneratedPhotoResult {
  imagePath: string
  prompt: string
  mimeType: string
  debugPath: string
}

interface OpenAiEditFormDataOptions {
  imageFieldName: 'image' | 'image[]'
  includeInputFidelity: boolean
  includeOutputFormat: boolean
  includeResponseFormat: boolean
}

const OPENAI_IMAGE_SIZE_VALUES = ['1024x1024', '1024x1536', '1536x1024'] as const

const IMAGE_CONNECTION_TEST_PROMPT =
  'A simple studio portrait placeholder with neutral lighting and a plain light gray background.'

export class ImageGenerationClient {
  constructor(private readonly config: ModelServiceConfig) {}

  isConfigured(): boolean {
    return this.getConfigurationIssues().length === 0
  }

  getConfigurationIssues(): string[] {
    const issues: string[] = []

    if (!this.config.apiKey.trim()) {
      issues.push('缺少接口密钥')
    }

    if (!this.config.baseURL.trim()) {
      issues.push('缺少服务地址')
    }

    if (!this.resolveProtocol()) {
      issues.push(`当前协议 ${this.config.protocol || '未设置'} 不支持生图`)
    }

    if (!this.resolveDefaultModel()) {
      issues.push('缺少默认模型')
    }

    return issues
  }

  getDebugSummary(): { protocol: string; model: string; baseURL: string } {
    return {
      protocol: this.resolveProtocol() || this.config.protocol || 'unknown',
      model: this.resolveDefaultModel() || '(empty)',
      baseURL: this.config.baseURL.trim() || '(empty)'
    }
  }

  async testConnection(): Promise<{ success: boolean; error?: string }> {
    try {
      const protocol = this.resolveProtocol()
      if (!protocol) {
        throw new Error('当前图片服务协议不支持测试，请切换到 OpenAI Images 或自定义媒体接口')
      }

      const model = this.resolveDefaultModel()
      if (!model) {
        throw new Error('当前图片服务缺少默认模型，无法执行测试')
      }

      const payload = await this.requestGeneration(protocol, model, {
        prompt: IMAGE_CONNECTION_TEST_PROMPT,
        size: '1024x1024'
      })
      const extracted = extractImagePayload(payload)

      if (!extracted.base64 && !extracted.url) {
        throw new Error('图片服务返回成功，但未返回可识别的图片数据')
      }

      return { success: true }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error)
      }
    }
  }

  async generatePhoto(request: GeneratePhotoRequest): Promise<GeneratedPhotoResult> {
    const protocol = this.resolveProtocol()
    if (!protocol) {
      throw new Error('当前图片服务协议不支持生图，请把生图协议切到 OpenAI Images 或自定义媒体接口')
    }

    const model = this.resolveDefaultModel()
    if (!model) {
      throw new Error('当前图片服务缺少默认模型，无法执行生图')
    }

    const effectiveRequest =
      protocol === 'openai-images' ? normalizeOpenAiPhotoRequest(model, request) : request
    const responsePayload = await this.requestGeneration(protocol, model, effectiveRequest)
    const saved = await this.persistGeneratedAsset(responsePayload, {
      prompt: effectiveRequest.prompt,
      negativePrompt: effectiveRequest.negativePrompt || '',
      referenceImages: effectiveRequest.referenceImages || [],
      model,
      protocol,
      metadata: {
        ...(effectiveRequest.metadata || {}),
        requestedSize: request.size || '',
        effectiveSize: effectiveRequest.size || ''
      }
    })

    return saved
  }

  private resolveProtocol(): 'openai-images' | 'custom-media-http' | null {
    switch (this.config.protocol) {
      case 'openai-images':
      case 'custom-media-http':
        return this.config.protocol
      case 'openai-chat':
        return 'openai-images'
      case 'auto':
        return 'openai-images'
      default:
        return null
    }
  }

  private resolveDefaultModel(): string {
    return (
      this.config.defaultModel.trim() ||
      this.config.models.find((item) => item.trim())?.trim() ||
      (this.resolveProtocol() === 'openai-images' ? 'gpt-image-1' : '')
    )
  }

  private async requestGeneration(
    protocol: 'openai-images' | 'custom-media-http',
    model: string,
    request: GeneratePhotoRequest
  ): Promise<unknown> {
    switch (protocol) {
      case 'custom-media-http':
        return await this.postJson(this.config.baseURL, {
          model,
          prompt: request.prompt,
          negative_prompt: request.negativePrompt || '',
          size: request.size || '1024x1024',
          response_format: 'b64_json',
          reference_images: await this.buildReferenceImagePayloads(request.referenceImages)
        })
      case 'openai-images':
      default: {
        const editEndpoint = ensureEndpoint(this.config.baseURL, '/images/edits')
        const endpoint = ensureEndpoint(this.config.baseURL, '/images/generations')
        const bodies = this.buildOpenAiGenerationBodies(model, request)

        let lastError: unknown
        if (request.referenceImages?.length) {
          const sizeCandidates = getOpenAiSizeCandidates(model, request.size)
          const editAttempts: OpenAiEditFormDataOptions[] = [
            {
              imageFieldName: 'image[]',
              includeInputFidelity: true,
              includeOutputFormat: true,
              includeResponseFormat: false
            },
            {
              imageFieldName: 'image',
              includeInputFidelity: true,
              includeOutputFormat: true,
              includeResponseFormat: false
            },
            {
              imageFieldName: 'image[]',
              includeInputFidelity: false,
              includeOutputFormat: false,
              includeResponseFormat: true
            },
            {
              imageFieldName: 'image',
              includeInputFidelity: false,
              includeOutputFormat: false,
              includeResponseFormat: true
            }
          ]

          for (const size of sizeCandidates) {
            for (const options of editAttempts) {
              try {
                return await this.postMultipart(
                  editEndpoint,
                  await this.buildOpenAiEditFormData(model, request, options, size)
                )
              } catch (error) {
                lastError = error
                console.warn('[ImageGenerationClient] OpenAI 图片编辑请求失败，尝试兼容参数:', {
                  size,
                  imageFieldName: options.imageFieldName,
                  includeInputFidelity: options.includeInputFidelity,
                  includeOutputFormat: options.includeOutputFormat,
                  includeResponseFormat: options.includeResponseFormat,
                  error: error instanceof Error ? error.message : String(error)
                })
              }
            }
          }

          throw lastError instanceof Error ? lastError : new Error(String(lastError))
        }

        for (const body of bodies) {
          try {
            return await this.postJson(endpoint, cleanUndefinedFields(body))
          } catch (error) {
            lastError = error
          }
        }

        throw lastError instanceof Error ? lastError : new Error(String(lastError))
      }
    }
  }

  private async postJson(url: string, body: Record<string, unknown>): Promise<unknown> {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeaders(this.config.apiKey, this.config.authMode)
      },
      body: JSON.stringify(body)
    })

    if (!response.ok) {
      throw new Error(await buildHttpErrorMessage(response))
    }

    return await response.json()
  }

  private async postMultipart(url: string, body: FormData): Promise<unknown> {
    const response = await fetch(url, {
      method: 'POST',
      headers: buildAuthHeaders(this.config.apiKey, this.config.authMode),
      body
    })

    if (!response.ok) {
      throw new Error(await buildHttpErrorMessage(response))
    }

    return await response.json()
  }

  private async persistGeneratedAsset(
    payload: unknown,
    debugPayload: Record<string, unknown>
  ): Promise<GeneratedPhotoResult> {
    const outputDir = path.join(app.getPath('userData'), 'generated-images')
    await mkdir(outputDir, { recursive: true })

    const assetId = `${Date.now()}-${randomUUID()}`
    const extracted = extractImagePayload(payload)

    let bytes: Uint8Array
    let mimeType = extracted.mimeType || 'image/png'

    if (extracted.base64) {
      bytes = Buffer.from(stripDataUrlPrefix(extracted.base64), 'base64')
      if (extracted.base64.startsWith('data:')) {
        mimeType = extracted.base64.slice(5, extracted.base64.indexOf(';')) || mimeType
      }
    } else if (extracted.url) {
      const response = await fetch(extracted.url)
      if (!response.ok) {
        throw new Error(`下载生成图片失败: ${response.status} ${response.statusText}`)
      }
      bytes = new Uint8Array(await response.arrayBuffer())
      mimeType = response.headers.get('content-type') || mimeType
    } else {
      throw new Error('生图接口未返回可识别的图片数据')
    }

    const extension = mimeType.includes('jpeg') || mimeType.includes('jpg') ? '.jpg' : '.png'
    const imagePath = path.join(outputDir, `${assetId}${extension}`)
    const debugPath = path.join(outputDir, `${assetId}.json`)

    await writeFile(imagePath, bytes)
    await writeFile(
      debugPath,
      `${JSON.stringify(
        {
          ...debugPayload,
          referenceImages: debugPayload.referenceImages || [],
          imagePath,
          mimeType,
          savedAt: new Date().toISOString()
        },
        null,
        2
      )}\n`,
      'utf8'
    )

    return {
      imagePath,
      prompt: String(debugPayload.prompt || ''),
      mimeType,
      debugPath
    }
  }

  private buildOpenAiGenerationBodies(
    model: string,
    request: GeneratePhotoRequest
  ): Array<Record<string, unknown>> {
    return getOpenAiSizeCandidates(model, request.size).flatMap((size) => [
      {
        model,
        prompt: request.prompt,
        size,
        n: 1
      },
      {
        model,
        prompt: request.prompt,
        size,
        n: 1,
        response_format: 'b64_json'
      },
      {
        model,
        prompt: request.prompt,
        size,
        n: 1,
        response_format: 'b64_json',
        negative_prompt: request.negativePrompt || undefined
      }
    ])
  }

  private async buildOpenAiEditFormData(
    model: string,
    request: GeneratePhotoRequest,
    options: OpenAiEditFormDataOptions,
    size: string
  ): Promise<FormData> {
    const formData = new FormData()
    formData.set('model', model)
    formData.set('prompt', request.prompt)
    formData.set('size', size)
    formData.set('n', '1')
    if (options.includeInputFidelity) {
      formData.set('input_fidelity', 'high')
    }
    if (options.includeOutputFormat) {
      formData.set('output_format', 'png')
    }
    if (options.includeResponseFormat) {
      formData.set('response_format', 'b64_json')
    }

    for (const referenceImage of request.referenceImages || []) {
      const bytes = await readFile(referenceImage.path)
      const mimeType = detectMimeType(referenceImage.path)
      const blob = new Blob([bytes], { type: mimeType })
      formData.append(options.imageFieldName, blob, path.basename(referenceImage.path))
    }

    return formData
  }

  private async buildReferenceImagePayloads(
    referenceImages?: Array<{ path: string; label?: string }>
  ): Promise<Array<{ label: string; file_name: string; mime_type: string; data_url: string }>> {
    const payloads: Array<{
      label: string
      file_name: string
      mime_type: string
      data_url: string
    }> = []

    for (const referenceImage of referenceImages || []) {
      const bytes = await readFile(referenceImage.path)
      const mimeType = detectMimeType(referenceImage.path)
      payloads.push({
        label: referenceImage.label || path.basename(referenceImage.path),
        file_name: path.basename(referenceImage.path),
        mime_type: mimeType,
        data_url: `data:${mimeType};base64,${Buffer.from(bytes).toString('base64')}`
      })
    }

    return payloads
  }
}

function extractImagePayload(payload: unknown): { base64?: string; url?: string; mimeType?: string } {
  const raw = asObject(payload)
  const candidates = [
    raw.b64_json,
    raw.imageBase64,
    raw.base64,
    raw.image,
    asObject(raw.data?.[0]).b64_json,
    asObject(raw.data?.[0]).imageBase64,
    asObject(raw.data?.[0]).url,
    asObject(raw.images?.[0]).b64_json,
    asObject(raw.images?.[0]).url,
    asObject(raw.output?.[0]).b64_json,
    asObject(raw.output?.[0]).image_url,
    raw.url
  ]

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      if (/^https?:\/\//i.test(candidate) || candidate.startsWith('data:image/')) {
        return candidate.startsWith('data:image/')
          ? { base64: candidate }
          : { url: candidate }
      }

      if (/^[A-Za-z0-9+/=]+$/.test(candidate.trim())) {
        return { base64: candidate.trim() }
      }
    }
  }

  return {}
}

function normalizeOpenAiPhotoRequest(
  model: string,
  request: GeneratePhotoRequest
): GeneratePhotoRequest {
  const normalizedSize = normalizeOpenAiImageSize(model, request.size)
  if ((request.size || '') !== normalizedSize) {
    console.warn('[ImageGenerationClient] 已规范化 OpenAI 生图尺寸:', {
      model,
      requestedSize: request.size || '(empty)',
      effectiveSize: normalizedSize
    })
  }

  return {
    ...request,
    size: normalizedSize,
    metadata: {
      ...(request.metadata || {}),
      requestedSize: request.size || '',
      effectiveSize: normalizedSize
    }
  }
}

function getOpenAiSizeCandidates(model: string, requestedSize?: string): string[] {
  const normalizedSize = normalizeOpenAiImageSize(model, requestedSize)
  return dedupeStrings([normalizedSize, '1024x1024'])
}

function normalizeOpenAiImageSize(_model: string, requestedSize?: string): string {
  const value = String(requestedSize || '').trim().toLowerCase()
  if (isSupportedOpenAiImageSize(value)) {
    return value
  }

  const match = value.match(/^(\d+)\s*x\s*(\d+)$/)
  if (!match) {
    return '1024x1024'
  }

  const width = Number(match[1])
  const height = Number(match[2])
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return '1024x1024'
  }

  if (width === height) {
    return '1024x1024'
  }

  return width > height ? '1536x1024' : '1024x1536'
}

function isSupportedOpenAiImageSize(value: string): value is (typeof OPENAI_IMAGE_SIZE_VALUES)[number] {
  return (OPENAI_IMAGE_SIZE_VALUES as readonly string[]).includes(value)
}

function dedupeStrings(values: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    const normalized = value.trim()
    if (!normalized || seen.has(normalized)) {
      continue
    }
    seen.add(normalized)
    result.push(normalized)
  }
  return result
}

function buildAuthHeaders(
  apiKey: string,
  authMode: ModelServiceAuthModeSetting
): Record<string, string> {
  switch (authMode) {
    case 'authorization':
      return { Authorization: apiKey }
    case 'x-api-key':
      return { 'x-api-key': apiKey }
    case 'api-key':
      return { 'api-key': apiKey }
    case 'x-goog-api-key':
      return { 'x-goog-api-key': apiKey }
    case 'bearer':
    case 'auto':
    default:
      return { Authorization: `Bearer ${apiKey}` }
  }
}

function ensureEndpoint(baseURL: string, endpointPath: string): string {
  const normalized = String(baseURL || '').trim().replace(/\/+$/, '')
  if (!normalized) {
    return endpointPath
  }

  const normalizedEndpoint = endpointPath.toLowerCase()
  const knownTextEndpointSuffixes = ['/chat/completions', '/responses', '/messages']

  try {
    const url = new URL(normalized)
    const lowerPath = url.pathname.toLowerCase()

    if (lowerPath.endsWith(normalizedEndpoint)) {
      return url.toString()
    }

    const matchedTextSuffix = knownTextEndpointSuffixes.find((suffix) =>
      lowerPath.endsWith(suffix)
    )

    if (matchedTextSuffix) {
      url.pathname = `${url.pathname.slice(0, url.pathname.length - matchedTextSuffix.length)}${endpointPath}`
      return url.toString()
    }

    url.pathname = `${url.pathname.replace(/\/+$/, '')}${endpointPath}`
    return url.toString()
  } catch {
    const lower = normalized.toLowerCase()
    if (lower.includes(normalizedEndpoint)) {
      return normalized
    }

    for (const suffix of knownTextEndpointSuffixes) {
      if (lower.endsWith(suffix)) {
        return `${normalized.slice(0, normalized.length - suffix.length)}${endpointPath}`
      }
    }

    return `${normalized}${endpointPath}`
  }
}

async function buildHttpErrorMessage(response: Response): Promise<string> {
  const text = await response.text()
  try {
    const parsed = JSON.parse(text)
    const nested = parsed?.error || parsed
    const message = nested?.message || parsed?.message || text.slice(0, 200)
    return `生图接口请求失败: ${response.status} - ${message}`
  } catch {
    return `生图接口请求失败: ${response.status} - ${text.slice(0, 200)}`
  }
}

function cleanUndefinedFields<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, fieldValue]) => fieldValue !== undefined)
  ) as T
}

function stripDataUrlPrefix(value: string): string {
  const marker = 'base64,'
  const index = value.indexOf(marker)
  return index === -1 ? value : value.slice(index + marker.length)
}

function detectMimeType(filePath: string): string {
  switch (path.extname(filePath).toLowerCase()) {
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg'
    case '.webp':
      return 'image/webp'
    case '.bmp':
      return 'image/bmp'
    case '.png':
    default:
      return 'image/png'
  }
}

function asObject(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, any>)
    : {}
}

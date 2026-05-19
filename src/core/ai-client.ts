// src/core/ai-client.ts
// AI 客户端 — 统一封装所有大模型调用
//
// 当前支持：
// 1. OpenAI 兼容 /chat/completions
// 2. OpenAI Responses /responses
// 3. Anthropic /v1/messages
// 4. Gemini generateContent
//
// 两种用途：
//   1. 聊天回复：截图 → AI 分析 → 回复文字
//   2. VLM 视觉检测：截图 → AI 分析 → bbox/point 坐标

export type AIProtocol =
  | 'openai-chat'
  | 'openai-responses'
  | 'anthropic-messages'
  | 'gemini-generate-content'

export type AIProtocolSetting = 'auto' | AIProtocol

export type AIAuthMode =
  | 'bearer'
  | 'authorization'
  | 'x-api-key'
  | 'api-key'
  | 'x-goog-api-key'

export type AIAuthModeSetting = 'auto' | AIAuthMode

export interface AIClientConfig {
  apiKey: string
  model: string
  baseURL: string
  useFullEndpoint: boolean
  systemPrompt: string
  protocol: AIProtocolSetting
  authMode: AIAuthModeSetting
}

interface ImagePayload {
  dataUrl: string
  rawData: string
  mimeType: string
  isRemoteUrl: boolean
}

interface PreparedRequest {
  protocol: AIProtocol
  authMode: AIAuthMode
  url: string
  headers: Record<string, string>
  body: Record<string, any>
}

interface ParsedErrorPayload {
  message: string
  code?: string
  type?: string
}

const DEFAULT_MODEL = 'gpt-4.1-mini'
const DEFAULT_BASE_URL = 'https://api.openai.com/v1'
const DEFAULT_PROTOCOL: AIProtocolSetting = 'auto'
const DEFAULT_AUTH_MODE: AIAuthModeSetting = 'auto'
const DEFAULT_TEXT_TIMEOUT_MS = 30_000
const DEFAULT_VISION_TIMEOUT_MS = 45_000
const DEFAULT_ANTHROPIC_VERSION = '2023-06-01'

const REPLY_SYSTEM_PROMPT = `你是一个微信自动回复助手。你会收到一张微信/企业微信的聊天窗口截图。

## 你的任务
分析截图中的聊天内容，生成合适的回复。

## 规则
1. 只输出回复文字，不要解释、不要添加多余内容
2. **防自我循环**：仔细观察截图。聊天窗口中，右侧的气泡是"我"发送的。如果最后一条消息是右侧气泡（即"我"自己发送的），必须输出 [SKIP]
3. 如果最新消息是系统消息、群公告、红包、转账等非对话消息，输出 [SKIP]
4. 如果无法判断是否需要回复，输出 [SKIP]
5. 回复要自然、口语化，像真人对话`

export class AIClient {
  private config: AIClientConfig

  constructor(config: Partial<AIClientConfig> & { apiKey: string }) {
    this.config = {
      apiKey: String(config.apiKey || '').trim(),
      model: String(config.model || DEFAULT_MODEL).trim(),
      baseURL: String(config.baseURL || DEFAULT_BASE_URL).trim(),
      useFullEndpoint: Boolean(config.useFullEndpoint),
      systemPrompt: config.systemPrompt || REPLY_SYSTEM_PROMPT,
      protocol: config.protocol || DEFAULT_PROTOCOL,
      authMode: config.authMode || DEFAULT_AUTH_MODE
    }
  }

  /**
   * 发送截图给 AI，获取聊天回复
   */
  async getReply(screenshotBase64: string): Promise<string | null> {
    const startTime = Date.now()
    try {
      console.log('[AIClient] getReply 开始...')
      const replyText = await this.callVision(
        this.config.systemPrompt,
        '请根据截图中微信聊天窗口的最新消息进行回复。',
        screenshotBase64
      )

      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1)
      console.log(`[AIClient] getReply 完成 (${elapsed}s):`, replyText?.slice(0, 100))

      if (!replyText || replyText.trim() === '[SKIP]') {
        return null
      }

      return replyText.trim()
    } catch (error: any) {
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1)
      console.error(`[AIClient] 聊天回复失败 (${elapsed}s):`, error?.message || error)
      throw error
    }
  }

  /**
   * VLM 视觉检测 — 发送截图 + prompt，获取 bbox/point 文本
   * 供 vision-utils.ts 调用
   */
  async detectVision(prompt: string, screenshotBase64: string): Promise<string> {
    return await this.callVision(
      '你是一个视觉分析专家。请严格按照用户要求的格式输出检测结果。',
      prompt,
      screenshotBase64
    )
  }

  /**
   * 通用多模态分析调用：允许上层传入自定义 system prompt 和截图分析任务。
   */
  async analyzeImage(
    systemPrompt: string,
    userText: string,
    screenshotBase64: string
  ): Promise<string> {
    return await this.callVision(systemPrompt, userText, screenshotBase64)
  }

  /**
   * 纯文本调用（不带图片）— 用于 testConnection 等
   */
  async callText(userMessage: string): Promise<string> {
    const request = this.buildTextRequest(userMessage)
    const data = await this.callAPI(request, DEFAULT_TEXT_TIMEOUT_MS)
    return this.extractText(data, request.protocol)
  }

  /**
   * 测试 API 连接
   */
  async testConnection(): Promise<{ success: boolean; error?: string }> {
    try {
      await this.callText('你好，请回复"连接成功"。')
      return { success: true }
    } catch (error: any) {
      return { success: false, error: error?.message || String(error) }
    }
  }

  updateConfig(config: Partial<AIClientConfig>): void {
    Object.assign(this.config, config)
    this.config.apiKey = String(this.config.apiKey || '').trim()
    this.config.model = String(this.config.model || DEFAULT_MODEL).trim()
    this.config.baseURL = String(this.config.baseURL || DEFAULT_BASE_URL).trim()
    this.config.useFullEndpoint = Boolean(this.config.useFullEndpoint)
    this.config.protocol = this.normalizeProtocolSetting(this.config.protocol)
    this.config.authMode = this.normalizeAuthModeSetting(this.config.authMode)
  }

  getApiKey(): string {
    return this.config.apiKey
  }

  // ── 内部方法 ──

  /**
   * 视觉调用：system prompt + 用户文本 + 图片
   */
  private async callVision(
    systemPrompt: string,
    userText: string,
    imageBase64: string
  ): Promise<string> {
    const request = this.buildVisionRequest(systemPrompt, userText, imageBase64)
    const data = await this.callAPI(request, DEFAULT_VISION_TIMEOUT_MS)
    return this.extractText(data, request.protocol)
  }

  private buildTextRequest(userMessage: string): PreparedRequest {
    const protocol = this.resolveProtocol()
    const authMode = this.resolveAuthMode(protocol)
    const url = this.resolveEndpoint(protocol)

    switch (protocol) {
      case 'anthropic-messages':
        return {
          protocol,
          authMode,
          url,
          headers: this.buildHeaders(authMode, protocol),
          body: {
            model: this.config.model,
            max_tokens: 512,
            messages: [
              {
                role: 'user',
                content: [{ type: 'text', text: userMessage }]
              }
            ]
          }
        }
      case 'gemini-generate-content':
        return {
          protocol,
          authMode,
          url,
          headers: this.buildHeaders(authMode, protocol),
          body: {
            contents: [
              {
                role: 'user',
                parts: [{ text: userMessage }]
              }
            ]
          }
        }
      case 'openai-responses':
        return {
          protocol,
          authMode,
          url,
          headers: this.buildHeaders(authMode, protocol),
          body: {
            model: this.config.model,
            input: [
              {
                role: 'user',
                content: [{ type: 'input_text', text: userMessage }]
              }
            ],
            stream: false
          }
        }
      case 'openai-chat':
      default:
        return {
          protocol,
          authMode,
          url,
          headers: this.buildHeaders(authMode, protocol),
          body: {
            model: this.config.model,
            messages: [{ role: 'user', content: userMessage }],
            stream: false,
            ...this.getOpenAIExtraFields(url)
          }
        }
    }
  }

  private buildVisionRequest(
    systemPrompt: string,
    userText: string,
    imageBase64: string
  ): PreparedRequest {
    const protocol = this.resolveProtocol()
    const authMode = this.resolveAuthMode(protocol)
    const url = this.resolveEndpoint(protocol)
    const image = this.parseImagePayload(imageBase64)

    switch (protocol) {
      case 'anthropic-messages':
        if (image.isRemoteUrl) {
          throw new Error('Anthropic 协议当前仅支持 base64 图片输入，请不要传远程图片 URL')
        }
        return {
          protocol,
          authMode,
          url,
          headers: this.buildHeaders(authMode, protocol),
          body: {
            model: this.config.model,
            max_tokens: 1024,
            system: systemPrompt,
            messages: [
              {
                role: 'user',
                content: [
                  {
                    type: 'image',
                    source: {
                      type: 'base64',
                      media_type: image.mimeType,
                      data: image.rawData
                    }
                  },
                  { type: 'text', text: userText }
                ]
              }
            ]
          }
        }
      case 'gemini-generate-content':
        if (image.isRemoteUrl) {
          throw new Error('Gemini 协议当前仅支持 base64 图片输入，请不要传远程图片 URL')
        }
        return {
          protocol,
          authMode,
          url,
          headers: this.buildHeaders(authMode, protocol),
          body: {
            systemInstruction: {
              parts: [{ text: systemPrompt }]
            },
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    inlineData: {
                      mimeType: image.mimeType,
                      data: image.rawData
                    }
                  },
                  { text: userText }
                ]
              }
            ]
          }
        }
      case 'openai-responses':
        return {
          protocol,
          authMode,
          url,
          headers: this.buildHeaders(authMode, protocol),
          body: {
            model: this.config.model,
            instructions: systemPrompt,
            input: [
              {
                role: 'user',
                content: [
                  { type: 'input_image', image_url: image.dataUrl },
                  { type: 'input_text', text: userText }
                ]
              }
            ],
            stream: false
          }
        }
      case 'openai-chat':
      default:
        return {
          protocol,
          authMode,
          url,
          headers: this.buildHeaders(authMode, protocol),
          body: {
            model: this.config.model,
            messages: [
              { role: 'system', content: systemPrompt },
              {
                role: 'user',
                content: [
                  { type: 'image_url', image_url: { url: image.dataUrl } },
                  { type: 'text', text: userText }
                ]
              }
            ],
            stream: false,
            ...this.getOpenAIExtraFields(url)
          }
        }
    }
  }

  /**
   * 底层 HTTP 调用
   */
  private async callAPI(request: PreparedRequest, timeoutMs: number): Promise<any> {
    const callStart = Date.now()
    const bodyStr = JSON.stringify(request.body)
    const bodySizeKB = (bodyStr.length / 1024).toFixed(0)

    console.log(
      `[AIClient] callAPI 开始 | protocol=${request.protocol} | auth=${request.authMode} | model=${this.config.model} | payload=${bodySizeKB}KB | timeout=${timeoutMs / 1000}s`
    )

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const response = await fetch(request.url, {
        method: 'POST',
        headers: request.headers,
        body: bodyStr,
        signal: controller.signal
      })

      const fetchElapsed = ((Date.now() - callStart) / 1000).toFixed(1)
      console.log(`[AIClient] 收到响应 status=${response.status} (${fetchElapsed}s)`)

      if (!response.ok) {
        const errorText = await response.text()
        console.error(`[AIClient] API 错误: ${response.status}`, errorText)
        throw new Error(this.buildHttpErrorMessage(response.status, errorText, request))
      }

      const json = await response.json()
      const totalElapsed = ((Date.now() - callStart) / 1000).toFixed(1)
      console.log(`[AIClient] 解析完成 (${totalElapsed}s)`)
      return json
    } catch (error: any) {
      const elapsed = ((Date.now() - callStart) / 1000).toFixed(1)
      if (error?.name === 'AbortError') {
        console.error(`[AIClient] ⏱ 超时！已等待 ${elapsed}s，上限 ${timeoutMs / 1000}s`)
        throw new Error(`AI API 请求超时 (${timeoutMs / 1000}s)`)
      }
      console.error(`[AIClient] 请求异常 (${elapsed}s):`, error?.message)
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  private resolveProtocol(): AIProtocol {
    const setting = this.normalizeProtocolSetting(this.config.protocol)
    if (setting !== 'auto') {
      return setting
    }

    const baseURL = this.config.baseURL.toLowerCase()
    if (
      baseURL.includes('anthropic.com') ||
      baseURL.includes('/v1/messages')
    ) {
      return 'anthropic-messages'
    }
    if (
      baseURL.includes('generativelanguage.googleapis.com') ||
      baseURL.includes(':generatecontent')
    ) {
      return 'gemini-generate-content'
    }
    if (baseURL.includes('/responses')) {
      return 'openai-responses'
    }
    return 'openai-chat'
  }

  private resolveAuthMode(protocol: AIProtocol): AIAuthMode {
    const setting = this.normalizeAuthModeSetting(this.config.authMode)
    if (setting !== 'auto') {
      return setting
    }

    const baseURL = this.config.baseURL.toLowerCase()
    if (protocol === 'anthropic-messages') {
      return 'x-api-key'
    }
    if (protocol === 'gemini-generate-content') {
      return 'x-goog-api-key'
    }
    if (
      baseURL.includes('.openai.azure.com') ||
      baseURL.includes('/openai/deployments/')
    ) {
      return 'api-key'
    }
    return 'bearer'
  }

  private resolveEndpoint(protocol: AIProtocol): string {
    const baseURL = this.normalizeBaseURL(this.config.baseURL)
    if (this.config.useFullEndpoint) {
      return baseURL
    }

    switch (protocol) {
      case 'anthropic-messages':
        return this.ensureEndpoint(baseURL, '/messages')
      case 'gemini-generate-content':
        return this.ensureGeminiEndpoint(baseURL)
      case 'openai-responses':
        return this.ensureEndpoint(baseURL, '/responses')
      case 'openai-chat':
      default:
        return this.ensureEndpoint(baseURL, '/chat/completions')
    }
  }

  private buildHeaders(authMode: AIAuthMode, protocol: AIProtocol): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    }

    switch (authMode) {
      case 'authorization':
        headers.Authorization = this.config.apiKey
        break
      case 'x-api-key':
        headers['x-api-key'] = this.config.apiKey
        break
      case 'api-key':
        headers['api-key'] = this.config.apiKey
        break
      case 'x-goog-api-key':
        headers['x-goog-api-key'] = this.config.apiKey
        break
      case 'bearer':
      default:
        headers.Authorization = `Bearer ${this.config.apiKey}`
        break
    }

    if (protocol === 'anthropic-messages') {
      headers['anthropic-version'] = DEFAULT_ANTHROPIC_VERSION
    }

    return headers
  }

  private getOpenAIExtraFields(url: string): Record<string, any> {
    if (this.isArkEndpoint(url)) {
      return { thinking: { type: 'disabled' } }
    }
    return {}
  }

  /**
   * 从不同协议返回值中提取文本
   */
  private extractText(responseData: any, protocol: AIProtocol): string {
    switch (protocol) {
      case 'anthropic-messages': {
        const content = responseData?.content
        const text = this.flattenTextContent(content)
        if (text) return text
        break
      }
      case 'gemini-generate-content': {
        const parts = responseData?.candidates?.[0]?.content?.parts
        const text = this.flattenTextContent(parts)
        if (text) return text
        break
      }
      case 'openai-responses': {
        const text = this.extractResponsesText(responseData)
        if (text) return text
        break
      }
      case 'openai-chat':
      default: {
        const content = responseData?.choices?.[0]?.message?.content
        const text = this.flattenTextContent(content)
        if (text) return text
        break
      }
    }

    console.warn(
      '[AIClient] 无法解析回复格式:',
      JSON.stringify(responseData).slice(0, 500)
    )
    return ''
  }

  private extractResponsesText(responseData: any): string {
    if (typeof responseData?.output_text === 'string' && responseData.output_text.trim()) {
      return responseData.output_text.trim()
    }

    const output = responseData?.output
    if (!Array.isArray(output)) {
      return ''
    }

    return output
      .flatMap((item) => {
        if (typeof item?.text === 'string') {
          return item.text
        }

        const content = item?.content
        if (!Array.isArray(content)) {
          return []
        }

        return content
          .map((contentItem) => {
            if (typeof contentItem === 'string') return contentItem
            if (typeof contentItem?.text === 'string') return contentItem.text
            return ''
          })
          .filter(Boolean)
      })
      .filter(Boolean)
      .join('\n')
      .trim()
  }

  private flattenTextContent(content: any): string {
    if (typeof content === 'string') {
      return content
    }
    if (!Array.isArray(content)) {
      return ''
    }

    return content
      .map((item) => {
        if (typeof item === 'string') return item
        if (typeof item?.text === 'string') return item.text
        if (typeof item?.content === 'string') return item.content
        return ''
      })
      .filter(Boolean)
      .join('\n')
      .trim()
  }

  private parseImagePayload(imageBase64: string): ImagePayload {
    const value = String(imageBase64 || '').trim()
    const dataUrlMatch = value.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/)

    if (dataUrlMatch) {
      return {
        dataUrl: value,
        rawData: dataUrlMatch[2],
        mimeType: dataUrlMatch[1],
        isRemoteUrl: false
      }
    }

    if (/^https?:\/\//i.test(value)) {
      return {
        dataUrl: value,
        rawData: value,
        mimeType: 'image/png',
        isRemoteUrl: true
      }
    }

    const rawData = this.stripBase64Prefix(value)
    return {
      dataUrl: `data:image/png;base64,${rawData}`,
      rawData,
      mimeType: 'image/png',
      isRemoteUrl: false
    }
  }

  private buildHttpErrorMessage(
    status: number,
    errorText: string,
    request: PreparedRequest
  ): string {
    const parsed = this.parseErrorPayload(errorText)
    const message = parsed.message || errorText.slice(0, 200)
    const hints = this.buildErrorHints(status, parsed, request)
    const requestMeta = [
      `协议=${this.getProtocolLabel(request.protocol)}`,
      `鉴权=${this.getAuthLabel(request.authMode)}`,
      `地址=${this.getDisplayUrl(request.url)}`
    ].join('，')

    return `API request failed: ${status} - ${message}${hints ? `。${hints}` : ''} (${requestMeta})`
  }

  private parseErrorPayload(errorText: string): ParsedErrorPayload {
    try {
      const parsed = JSON.parse(errorText)
      const nested = parsed?.error || parsed
      return {
        message:
          nested?.message ||
          parsed?.message ||
          errorText.slice(0, 200),
        code: nested?.code || parsed?.code,
        type: nested?.type || parsed?.type
      }
    } catch {
      return { message: errorText.slice(0, 200) }
    }
  }

  private buildErrorHints(
    status: number,
    error: ParsedErrorPayload,
    request: PreparedRequest
  ): string {
    const message = `${error.message} ${error.code || ''} ${error.type || ''}`.toLowerCase()
    const hints: string[] = []

    if (status === 401 || status === 403) {
      hints.push('请确认当前密钥、服务地址和鉴权方式属于同一平台')

      if (
        message.includes('api key format is incorrect') ||
        message.includes('invalid api key') ||
        message.includes('incorrect api key') ||
        message.includes('authenticationerror') ||
        message.includes('unauthorized')
      ) {
        hints.push('常见原因是把其他平台的 key 发到了当前地址，或当前服务不接受现在的鉴权头')
      }

      if (
        (request.protocol === 'openai-chat' || request.protocol === 'openai-responses') &&
        request.authMode === 'bearer'
      ) {
        hints.push('如果这是 Azure OpenAI、Anthropic 网关或自建代理，可尝试把鉴权方式切到 api-key、x-api-key 或 Authorization 原样')
      }
    }

    if (status === 404) {
      switch (request.protocol) {
        case 'anthropic-messages':
          hints.push('Anthropic 协议通常应指向 /v1 或完整 /v1/messages 端点')
          break
        case 'gemini-generate-content':
          hints.push('Gemini 协议通常应指向 /v1beta，最终会拼成 /models/{model}:generateContent')
          break
        case 'openai-responses':
          hints.push('OpenAI Responses 协议通常应填写 base URL（如 /v1、/api/v3）或完整 /responses 端点')
          break
        case 'openai-chat':
        default:
          hints.push('OpenAI 兼容协议通常应填写 base URL（如 /v1、/api/v3）或完整 /chat/completions 端点')
          break
      }
    }

    if (
      status === 400 &&
      (message.includes('unknown field') ||
        message.includes('unsupported') ||
        message.includes('invalid request'))
    ) {
      hints.push('请检查所选协议是否和服务实际协议一致，并确认当前模型支持图像输入')
    }

    return hints.join('；')
  }

  private getProtocolLabel(protocol: AIProtocol): string {
    switch (protocol) {
      case 'anthropic-messages':
        return 'Anthropic Messages'
      case 'gemini-generate-content':
        return 'Gemini GenerateContent'
      case 'openai-responses':
        return 'OpenAI Responses'
      case 'openai-chat':
      default:
        return 'OpenAI Chat Completions'
    }
  }

  private getAuthLabel(authMode: AIAuthMode): string {
    switch (authMode) {
      case 'authorization':
        return 'Authorization 原样'
      case 'x-api-key':
        return 'x-api-key'
      case 'api-key':
        return 'api-key'
      case 'x-goog-api-key':
        return 'x-goog-api-key'
      case 'bearer':
      default:
        return 'Bearer'
    }
  }

  private getDisplayUrl(url: string): string {
    try {
      const parsed = new URL(url)
      return `${parsed.origin}${parsed.pathname}`
    } catch {
      return url
    }
  }

  private normalizeBaseURL(baseURL: string): string {
    const normalized = String(baseURL || DEFAULT_BASE_URL).trim()
    if (!normalized) {
      return DEFAULT_BASE_URL
    }
    return normalized.replace(/\/+$/, '')
  }

  private ensureEndpoint(baseURL: string, endpointPath: string): string {
    const normalizedPath = endpointPath.toLowerCase()
    const knownTextEndpointSuffixes = ['/chat/completions', '/responses', '/messages']

    try {
      const parsed = new URL(baseURL)
      const lowerPath = parsed.pathname.toLowerCase()

      if (lowerPath.endsWith(normalizedPath)) {
        return parsed.toString()
      }

      const matchedTextSuffix = knownTextEndpointSuffixes.find((suffix) =>
        lowerPath.endsWith(suffix)
      )
      if (matchedTextSuffix) {
        parsed.pathname = `${parsed.pathname.slice(0, parsed.pathname.length - matchedTextSuffix.length)}${endpointPath}`
        return parsed.toString()
      }

      if (parsed.search) {
        return parsed.toString()
      }

      parsed.pathname = `${parsed.pathname.replace(/\/+$/, '')}${endpointPath}`
      return parsed.toString()
    } catch {
      const lower = baseURL.toLowerCase()

      if (lower.endsWith(normalizedPath)) {
        return baseURL
      }

      for (const suffix of knownTextEndpointSuffixes) {
        if (lower.endsWith(suffix)) {
          return `${baseURL.slice(0, baseURL.length - suffix.length)}${endpointPath}`
        }
      }
    }

    if (baseURL.includes('?')) {
      return baseURL
    }

    return `${baseURL}${endpointPath}`
  }

  private ensureGeminiEndpoint(baseURL: string): string {
    const lower = baseURL.toLowerCase()

    if (lower.includes(':generatecontent')) {
      return baseURL
    }

    if (baseURL.includes('?')) {
      return baseURL
    }

    if (/\/models\/[^/]+$/i.test(baseURL)) {
      return `${baseURL}:generateContent`
    }

    return `${baseURL}/models/${encodeURIComponent(this.config.model)}:generateContent`
  }

  private isArkEndpoint(url: string): boolean {
    return /volces\.com|volcengine\.com/i.test(url)
  }

  private normalizeProtocolSetting(protocol: AIProtocolSetting | undefined): AIProtocolSetting {
    switch (protocol) {
      case 'anthropic-messages':
      case 'gemini-generate-content':
      case 'openai-responses':
      case 'openai-chat':
      case 'auto':
        return protocol
      default:
        return DEFAULT_PROTOCOL
    }
  }

  private normalizeAuthModeSetting(authMode: AIAuthModeSetting | undefined): AIAuthModeSetting {
    switch (authMode) {
      case 'authorization':
      case 'x-api-key':
      case 'api-key':
      case 'x-goog-api-key':
      case 'bearer':
      case 'auto':
        return authMode
      default:
        return DEFAULT_AUTH_MODE
    }
  }

  private stripBase64Prefix(base64: string): string {
    const idx = base64.indexOf('base64,')
    return idx !== -1 ? base64.slice(idx + 'base64,'.length) : base64
  }
}

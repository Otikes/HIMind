const DEFAULT_MODEL = 'gpt-4.1-mini'
const DEFAULT_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3'
const DEFAULT_PROTOCOL = 'auto'
const DEFAULT_AUTH_MODE = 'auto'
const DEFAULT_PROMPT = `你是一个微信自动回复助手。你会收到一张微信/企业微信的聊天窗口截图。

## 你的任务
分析截图中的聊天内容，生成合适的回复。

## 规则
1. 只输出回复文字，不要解释、不要添加多余内容
2. 防自我循环：仔细观察截图。聊天窗口中，右侧的气泡是"我"发送的。如果最后一条消息是右侧气泡，必须输出 [SKIP]
3. 如果最新消息是系统消息、群公告、红包、转账等非对话消息，输出 [SKIP]
4. 如果无法判断是否需要回复，输出 [SKIP]
5. 回复要自然、口语化，像真人对话`

export const manifest = {
  id: 'bundled-chat-provider',
  apiVersion: 1
}

export function createProvider(context) {
  const providerConfig = context && context.providerConfig ? context.providerConfig : {}

  return {
    async *run(input) {
      if (!input || !input.screenshot) {
        yield { type: 'skip' }
        return
      }

      const apiKey = providerConfig.apiKey
      if (!apiKey) {
        yield { type: 'error', error: '聊天服务缺少接口密钥' }
        return
      }

      yield { type: 'thinking', content: '正在分析聊天内容...' }

      try {
        const reply = await requestReply({
          screenshot: input.screenshot,
          apiKey,
          model: providerConfig.model || DEFAULT_MODEL,
          systemPrompt: providerConfig.systemPrompt || DEFAULT_PROMPT,
          baseURL: providerConfig.baseURL || DEFAULT_BASE_URL,
          protocol: providerConfig.protocol || DEFAULT_PROTOCOL,
          authMode: providerConfig.authMode || DEFAULT_AUTH_MODE
        })

        if (!reply || reply.trim() === '[SKIP]') {
          yield { type: 'skip' }
          return
        }

        yield { type: 'reply_text', content: reply.trim() }
      } catch (error) {
        const message = error && error.message ? error.message : String(error)
        if (context && context.host && typeof context.host.log === 'function') {
          context.host.log(`provider error: ${message}`)
        }
        yield { type: 'error', error: message || '聊天服务调用失败' }
      }
    }
  }
}

async function requestReply({ screenshot, apiKey, model, systemPrompt, baseURL, protocol, authMode }) {
  const resolvedProtocol = resolveProtocol(protocol, baseURL)
  const resolvedAuthMode = resolveAuthMode(authMode, resolvedProtocol, baseURL)
  const url = resolveEndpoint(baseURL, resolvedProtocol, model)
  const headers = buildHeaders(apiKey, resolvedAuthMode, resolvedProtocol)
  const body = buildBody({
    protocol: resolvedProtocol,
    model,
    systemPrompt,
    userText: '请根据截图中微信聊天窗口的最新消息进行回复。',
    image: parseImagePayload(screenshot),
    url
  })

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body)
  })

  if (!response.ok) {
    const errorText = await response.text()
    throw new Error(buildHttpErrorMessage(response.status, errorText, resolvedProtocol, resolvedAuthMode, url))
  }

  const json = await response.json()
  return extractText(json, resolvedProtocol)
}

function buildBody({ protocol, model, systemPrompt, userText, image, url }) {
  switch (protocol) {
    case 'anthropic-messages':
      if (image.isRemoteUrl) {
        throw new Error('Anthropic 协议当前仅支持 base64 图片输入')
      }
      return {
        model,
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
    case 'gemini-generate-content':
      if (image.isRemoteUrl) {
        throw new Error('Gemini 协议当前仅支持 base64 图片输入')
      }
      return {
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
    case 'openai-chat':
    default:
      return {
        model,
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
        ...(isArkEndpoint(url) ? { thinking: { type: 'disabled' } } : {})
      }
  }
}

function resolveProtocol(protocol, baseURL) {
  if (protocol === 'openai-chat' || protocol === 'anthropic-messages' || protocol === 'gemini-generate-content') {
    return protocol
  }

  const lower = String(baseURL || '').toLowerCase()
  if (lower.includes('anthropic.com') || lower.includes('/v1/messages')) {
    return 'anthropic-messages'
  }
  if (lower.includes('generativelanguage.googleapis.com') || lower.includes(':generatecontent')) {
    return 'gemini-generate-content'
  }
  return 'openai-chat'
}

function resolveAuthMode(authMode, protocol, baseURL) {
  if (
    authMode === 'bearer' ||
    authMode === 'authorization' ||
    authMode === 'x-api-key' ||
    authMode === 'api-key' ||
    authMode === 'x-goog-api-key'
  ) {
    return authMode
  }

  const lower = String(baseURL || '').toLowerCase()
  if (protocol === 'anthropic-messages') {
    return 'x-api-key'
  }
  if (protocol === 'gemini-generate-content') {
    return 'x-goog-api-key'
  }
  if (lower.includes('.openai.azure.com') || lower.includes('/openai/deployments/')) {
    return 'api-key'
  }
  return 'bearer'
}

function resolveEndpoint(baseURL, protocol, model) {
  const normalized = normalizeBaseURL(baseURL)

  switch (protocol) {
    case 'anthropic-messages':
      return ensureEndpoint(normalized, '/messages')
    case 'gemini-generate-content':
      return ensureGeminiEndpoint(normalized, model)
    case 'openai-chat':
    default:
      return ensureEndpoint(normalized, '/chat/completions')
  }
}

function buildHeaders(apiKey, authMode, protocol) {
  const headers = {
    'Content-Type': 'application/json'
  }

  switch (authMode) {
    case 'authorization':
      headers.Authorization = apiKey
      break
    case 'x-api-key':
      headers['x-api-key'] = apiKey
      break
    case 'api-key':
      headers['api-key'] = apiKey
      break
    case 'x-goog-api-key':
      headers['x-goog-api-key'] = apiKey
      break
    case 'bearer':
    default:
      headers.Authorization = `Bearer ${apiKey}`
      break
  }

  if (protocol === 'anthropic-messages') {
    headers['anthropic-version'] = '2023-06-01'
  }

  return headers
}

function extractText(responseData, protocol) {
  switch (protocol) {
    case 'anthropic-messages':
      return flattenTextContent(responseData && responseData.content)
    case 'gemini-generate-content':
      return flattenTextContent(
        responseData &&
          responseData.candidates &&
          responseData.candidates[0] &&
          responseData.candidates[0].content &&
          responseData.candidates[0].content.parts
      )
    case 'openai-chat':
    default:
      return flattenTextContent(
        responseData &&
          responseData.choices &&
          responseData.choices[0] &&
          responseData.choices[0].message &&
          responseData.choices[0].message.content
      )
  }
}

function flattenTextContent(content) {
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

function parseImagePayload(screenshot) {
  const value = String(screenshot || '').trim()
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

  const rawData = stripBase64Prefix(value)
  return {
    dataUrl: `data:image/png;base64,${rawData}`,
    rawData,
    mimeType: 'image/png',
    isRemoteUrl: false
  }
}

function buildHttpErrorMessage(status, errorText, protocol, authMode, url) {
  const parsed = parseErrorPayload(errorText)
  const meta = `协议=${getProtocolLabel(protocol)}，鉴权=${getAuthLabel(authMode)}，地址=${getDisplayUrl(url)}`
  const hints = buildErrorHints(status, parsed, protocol, authMode)
  return `API request failed: ${status} - ${parsed.message}${hints ? `。${hints}` : ''} (${meta})`
}

function parseErrorPayload(errorText) {
  try {
    const parsed = JSON.parse(errorText)
    const nested = parsed && parsed.error ? parsed.error : parsed
    return {
      message: nested?.message || parsed?.message || String(errorText).slice(0, 200),
      code: nested?.code || parsed?.code,
      type: nested?.type || parsed?.type
    }
  } catch {
    return { message: String(errorText).slice(0, 200) }
  }
}

function buildErrorHints(status, error, protocol, authMode) {
  const message = `${error.message || ''} ${error.code || ''} ${error.type || ''}`.toLowerCase()
  const hints = []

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
    if (protocol === 'openai-chat' && authMode === 'bearer') {
      hints.push('如果这是 Azure OpenAI、Anthropic 网关或自建代理，可尝试改为 api-key、x-api-key 或 Authorization 原样')
    }
  }

  if (status === 404) {
    if (protocol === 'anthropic-messages') {
      hints.push('Anthropic 协议通常应指向 /v1 或完整 /v1/messages 端点')
    } else if (protocol === 'gemini-generate-content') {
      hints.push('Gemini 协议通常应指向 /v1beta，最终会拼成 /models/{model}:generateContent')
    } else {
      hints.push('OpenAI 兼容协议通常应填写 base URL（如 /v1、/api/v3）或完整 /chat/completions 端点')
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

function getProtocolLabel(protocol) {
  switch (protocol) {
    case 'anthropic-messages':
      return 'Anthropic Messages'
    case 'gemini-generate-content':
      return 'Gemini GenerateContent'
    case 'openai-chat':
    default:
      return 'OpenAI Chat Completions'
  }
}

function getAuthLabel(authMode) {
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

function getDisplayUrl(url) {
  try {
    const parsed = new URL(url)
    return `${parsed.origin}${parsed.pathname}`
  } catch {
    return url
  }
}

function normalizeBaseURL(baseURL) {
  const normalized = String(baseURL || DEFAULT_BASE_URL).trim()
  return (normalized || DEFAULT_BASE_URL).replace(/\/+$/, '')
}

function ensureEndpoint(baseURL, endpointPath) {
  const lower = baseURL.toLowerCase()
  if (lower.includes(endpointPath.toLowerCase())) {
    return baseURL
  }
  if (baseURL.includes('?')) {
    return baseURL
  }
  return `${baseURL}${endpointPath}`
}

function ensureGeminiEndpoint(baseURL, model) {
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
  return `${baseURL}/models/${encodeURIComponent(model)}:generateContent`
}

function isArkEndpoint(url) {
  return /volces\.com|volcengine\.com/i.test(url)
}

function stripBase64Prefix(base64) {
  const idx = String(base64).indexOf('base64,')
  return idx !== -1 ? String(base64).slice(idx + 'base64,'.length) : String(base64)
}

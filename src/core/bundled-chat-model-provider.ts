import { AIClient } from './ai-client'
import { ImageGenerationClient } from './media/image-generation-client'
import { evaluateImageSafety, getImageSafetyNegativePrompt } from './media/image-safety'
import type { ProviderAdapter, ProviderEvent, ProviderInput } from './session-types'
import type { CharacterProfile, ModelServiceConfig } from '../shared/app-settings'

export interface BundledChatModelProviderConfig {
  apiKey: string
  model: string
  baseURL: string
  useFullEndpoint?: boolean
  protocol:
    | 'auto'
    | 'openai-chat'
    | 'openai-responses'
    | 'anthropic-messages'
    | 'gemini-generate-content'
  authMode: 'auto' | 'bearer' | 'authorization' | 'x-api-key' | 'api-key' | 'x-goog-api-key'
  systemPrompt?: string
  imageSystemPrompt?: string
  imageService?: ModelServiceConfig
  characterProfile?: CharacterProfile
}

interface PlannedConversationAction {
  action: 'skip' | 'reply_text' | 'generate_image'
  reason: string
  replyText?: string
  imageTask?: {
    summary: string
    isSelfie: boolean
    includeCharacter: boolean
    shotType?: string
    scene?: string
    pose?: string
    expression?: string
    outfit?: string
    shoes?: string
    jewelry?: string
    hairAccessory?: string
    aspectRatio?: PhotoAspectRatio
    prompt?: string
    caption?: string
  }
}

interface ImageRequestIntent {
  shouldGenerateImage: boolean
  imageKind: 'ordinary' | 'selfie' | 'character' | 'unsafe' | 'none'
  reason: string
  replyText?: string
  imageTask?: NonNullable<PlannedConversationAction['imageTask']>
}

interface PromptBundle {
  prompt: string
  negativePrompt: string
  referenceImages: Array<{ path: string; label: string }>
  aspectRatio: PhotoAspectRatio
  size: string
  sizeReason: string
}

type PhotoAspectRatio = '1:1' | '4:3' | '3:4' | '16:9' | '9:16'

const PHOTO_ASPECT_RATIO_VALUES: PhotoAspectRatio[] = ['1:1', '4:3', '3:4', '16:9', '9:16']
const PHOTO_SIZE_BY_ASPECT_RATIO: Record<PhotoAspectRatio, string> = {
  '1:1': '1024x1024',
  '4:3': '1536x1024',
  '3:4': '1024x1536',
  '16:9': '1536x1024',
  '9:16': '1024x1536'
}

const DEFAULT_PROMPT = `你是一个微信自动回复助手。你会收到一张微信/企业微信的聊天窗口截图。

## 你的任务
分析截图中的聊天内容，生成合适的回复。

## 规则
1. 只输出回复文字，不要解释、不要添加多余内容
2. 防自我循环：仔细观察截图。聊天窗口中，右侧的气泡是"我"发送的。只有当右侧气泡确实是当前聊天中最底部、最新的一条消息时，才输出 [SKIP]；如果右侧气泡后面还有左侧对方消息，必须继续回复对方最新消息
3. 如果最新消息是系统消息、群公告、红包、转账等非对话消息，输出 [SKIP]
4. 如果无法判断是否需要回复，输出 [SKIP]
5. 回复要自然、口语化，像真人对话`

const DEFAULT_IMAGE_FALLBACK_TEXT = '我这会儿先不发图啦，咱们先聊会儿～'
const DEFAULT_SAFE_ALTERNATIVE_CAPTION = '这个我给你换个清爽安全点的看～'

export function createBundledChatModelProvider(
  config: BundledChatModelProviderConfig
): ProviderAdapter {
  const chatClient = new AIClient({
    apiKey: config.apiKey,
    model: config.model,
    baseURL: config.baseURL,
    useFullEndpoint: config.useFullEndpoint,
    protocol: config.protocol,
    authMode: config.authMode,
    systemPrompt: config.systemPrompt || DEFAULT_PROMPT
  })

  const imageGenerator = config.imageService ? new ImageGenerationClient(config.imageService) : null

  return {
    async *run(input: ProviderInput): AsyncIterable<ProviderEvent> {
      if (!input?.screenshot) {
        yield { type: 'skip' }
        return
      }

      yield { type: 'thinking', content: '正在分析聊天内容...' }

      let plan: PlannedConversationAction | null = null
      try {
        plan = await planConversationAction({
          input,
          chatClient,
          systemPrompt: config.systemPrompt || DEFAULT_PROMPT,
          characterProfile: config.characterProfile,
          imageService: config.imageService || null
        })
      } catch (error) {
        console.warn('[BundledChatModelProvider] 规划阶段失败，回退文本回复流程:', error)
      }

      if (!plan) {
        yield* fallbackTextReply(chatClient, input.screenshot)
        return
      }

      switch (plan.action) {
        case 'skip':
          yield { type: 'skip' }
          return

        case 'reply_text':
          if (!plan.replyText?.trim()) {
            yield { type: 'skip' }
            return
          }
          yield { type: 'reply_text', content: plan.replyText.trim() }
          return

        case 'generate_image': {
          if (!plan.imageTask) {
            yield* fallbackTextReply(chatClient, input.screenshot)
            return
          }

          yield { type: 'thinking', content: '检测到索要照片，正在规划出图任务...' }

          if (!imageGenerator?.isConfigured()) {
            const summary = imageGenerator?.getDebugSummary()
            const issueText = imageGenerator?.getConfigurationIssues().join('；') || '未知原因'
            yield {
              type: 'reply_text',
              content: DEFAULT_IMAGE_FALLBACK_TEXT
            }
            yield {
              type: 'thinking',
              content: `生图服务未配置完整：${issueText}。当前使用配置：protocol=${summary?.protocol || 'unknown'}，model=${summary?.model || '(empty)'}，baseURL=${summary?.baseURL || '(empty)'}。如果你刚修改过“生图配置”，请先点保存，再重启引擎。`
            }
            return
          }

          let activePlan = plan
          let activeImageTask = plan.imageTask
          let promptBundle = composePhotoPrompts(activeImageTask, config)
          const safety = evaluateImageSafety(...collectImageSafetyInputTexts(activePlan))

          if (!safety.allowed) {
            yield {
              type: 'thinking',
              content: `原始图片需求触发安全改写：${safety.reason || '需要换成合规图片'}，正在生成替代出图方案...`
            }

            activePlan = await rewriteUnsafeImagePlan({
              chatClient,
              plan: activePlan,
              config,
              safetyReason: safety.reason || '原始需求不适合直接生成'
            })
            activeImageTask = activePlan.imageTask || buildSafeAlternativeImageTask(plan.imageTask)
            promptBundle = composePhotoPrompts(activeImageTask, config)

            const rewrittenSafety = evaluateImageSafety(...collectImageSafetyInputTexts(activePlan))
            if (!rewrittenSafety.allowed) {
              activeImageTask = buildSafeAlternativeImageTask(plan.imageTask)
              activePlan = finalizeConversationPlan(
                {
                  action: 'generate_image',
                  reason: `${plan.reason}；安全改写后仍触发规则，已使用本地安全替代方案`,
                  replyText: DEFAULT_SAFE_ALTERNATIVE_CAPTION,
                  imageTask: activeImageTask
                },
                config.characterProfile
              )
              activeImageTask = activePlan.imageTask || activeImageTask
              promptBundle = composePhotoPrompts(activeImageTask, config)
            }

            yield {
              type: 'thinking',
              content: `已改写为合规生图任务：${activeImageTask.summary}`
            }
          }

          yield { type: 'thinking', content: '正在调用生图模型生成安全照片，当前状态：生成中...' }
          yield {
            type: 'thinking',
            content: `生图构图：比例=${promptBundle.aspectRatio}，尺寸=${promptBundle.size}。选择原因：${promptBundle.sizeReason}`
          }
          yield {
            type: 'thinking',
            content: `生图提示词：${promptBundle.prompt}`
          }
          yield {
            type: 'thinking',
            content: `生图负向词：${promptBundle.negativePrompt}`
          }

          if (promptBundle.referenceImages.length > 0) {
            yield {
              type: 'thinking',
              content: `生图参考图：${promptBundle.referenceImages
                .map((item) => `${item.label}=${item.path}`)
                .join('；')}`
            }
          } else if (activeImageTask.includeCharacter || activeImageTask.isSelfie) {
            yield {
              type: 'thinking',
              content:
                '本次是自拍/角色照片请求，但未找到已配置的三视图拼图；会先按角色档案生成，建议在角色配置里上传三视图以保证人物一致性。'
            }
          }

          try {
            const generated = await imageGenerator.generatePhoto({
              prompt: promptBundle.prompt,
              negativePrompt: promptBundle.negativePrompt,
              size: promptBundle.size,
              referenceImages: promptBundle.referenceImages,
              metadata: {
                reason: activePlan.reason,
                summary: activeImageTask.summary,
                isSelfie: activeImageTask.isSelfie,
                includeCharacter: activeImageTask.includeCharacter,
                aspectRatio: promptBundle.aspectRatio,
                size: promptBundle.size,
                sizeReason: promptBundle.sizeReason
              }
            })

            yield {
              type: 'reply_image',
              imagePath: generated.imagePath,
              caption: resolveImageCaption(activePlan)
            }
            return
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            yield {
              type: 'reply_text',
              content: DEFAULT_IMAGE_FALLBACK_TEXT
            }
            yield {
              type: 'thinking',
              content: `图片生成失败，已回退为文本回复：${message}`
            }
            return
          }
        }
      }
    }
  }
}

async function* fallbackTextReply(
  chatClient: AIClient,
  screenshot: string
): AsyncIterable<ProviderEvent> {
  try {
    const reply = await chatClient.getReply(screenshot)
    if (!reply?.trim()) {
      yield { type: 'skip' }
      return
    }

    yield { type: 'reply_text', content: reply.trim() }
  } catch (error) {
    yield {
      type: 'error',
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

async function planConversationAction({
  input,
  chatClient,
  systemPrompt,
  characterProfile,
  imageService
}: {
  input: ProviderInput
  chatClient: AIClient
  systemPrompt: string
  characterProfile?: CharacterProfile
  imageService: ModelServiceConfig | null
}): Promise<PlannedConversationAction> {
  const prompt = buildPlannerPrompt({
    systemPrompt,
    characterProfile,
    imageService
  })

  let primaryPlan: PlannedConversationAction | null = null
  let primaryError: unknown = null

  try {
    const response = await chatClient.analyzeImage(
      prompt,
      '请分析这张聊天截图，只返回 JSON 规划结果，不要输出 Markdown。',
      input.screenshot
    )
    primaryPlan = finalizeConversationPlan(
      normalizePlan(parseJsonObject(response)),
      characterProfile
    )
    console.log('[BundledChatModelProvider] 主规划结果:', summarizePlanForLog(primaryPlan))
  } catch (error) {
    primaryError = error
    console.warn('[BundledChatModelProvider] 主规划解析失败，启用图片请求兜底识别:', error)
  }

  if (primaryPlan?.action === 'generate_image') {
    return primaryPlan
  }

  const imageIntent = await detectImageRequestIntent({
    input,
    chatClient,
    systemPrompt,
    characterProfile,
    imageService,
    primaryPlan
  })

  if (imageIntent?.shouldGenerateImage && imageIntent.imageTask) {
    const imagePlan = finalizeConversationPlan(
      {
        action: 'generate_image',
        reason:
          imageIntent.reason ||
          (imageIntent.imageKind === 'unsafe'
            ? '兜底识别到图片请求需要安全替代生成'
            : '兜底识别到对方正在索要图片'),
        replyText:
          imageIntent.replyText ||
          (imageIntent.imageKind === 'unsafe' ? DEFAULT_SAFE_ALTERNATIVE_CAPTION : undefined),
        imageTask: imageIntent.imageTask
      },
      characterProfile
    )
    console.log(
      imageIntent.imageKind === 'unsafe'
        ? '[BundledChatModelProvider] 图片请求兜底命中安全替代生图:'
        : '[BundledChatModelProvider] 图片请求兜底命中:',
      summarizePlanForLog(imagePlan)
    )
    return imagePlan
  }

  if (primaryPlan) {
    return primaryPlan
  }

  throw primaryError instanceof Error ? primaryError : new Error('对话规划失败')
}

function buildPlannerPrompt({
  systemPrompt,
  characterProfile,
  imageService
}: {
  systemPrompt: string
  characterProfile?: CharacterProfile
  imageService: ModelServiceConfig | null
}): string {
  const characterProfileBlock = buildCharacterProfileBlock(characterProfile)
  const referenceSummary = buildReferenceSummary(characterProfile)
  const selfieReference = imageService?.selfieReference?.enabled
    ? `已启用自拍三视图策略。触发关键词：${imageService.selfieReference.triggerKeywords.join('、')}。附加要求：${imageService.selfieReference.instruction}`
    : '未启用自拍三视图策略。'

  return `你是 HIMind 的对话规划智能体。你会看到一张微信/企业微信聊天窗口截图，需要判断最新消息应该执行什么动作。

基础聊天风格要求：
${systemPrompt}

角色档案（这是一个固定成年人角色，不是模型提示词配置）：
${characterProfileBlock}

三视图参考素材状态：
${referenceSummary}

自拍参考策略：
${selfieReference}

你必须只返回一个 JSON 对象，结构如下：
{
  "action": "skip" | "reply_text" | "generate_image",
  "reason": "简要说明判断原因",
  "replyText": "发图时可附带的自然短文案；如果原请求不适合直接生成，要委婉说明换成其他正常图片，不要直接拒绝",
  "imageTask": {
    "summary": "用户索要照片的核心需求摘要",
    "isSelfie": true,
    "includeCharacter": true,
    "shotType": "比如：半身自拍、全身穿搭照、室内生活照",
    "scene": "场景",
    "pose": "姿态",
    "expression": "表情",
    "outfit": "服装；用户没指定时也要主动补一个完整、安全、适合场景的方案",
    "shoes": "鞋子；用户没指定时按场景和服装自动补足",
    "jewelry": "首饰；用户没指定时可留自然、轻量的点缀方案",
    "hairAccessory": "发饰；用户没指定时可留空或给出自然的小配件",
    "aspectRatio": "只能是 1:1 | 4:3 | 3:4 | 16:9 | 9:16 其中之一；头像优先 1:1，自拍优先 9:16 但仍要结合场景判断",
    "prompt": "最终建议的中文生图提示词，要求真实照片感、自然、安全",
    "caption": "发图时是否顺带补一句话，不需要可留空"
  }
}

规则：
1. 当前打开的聊天窗口优先级最高。只要当前聊天里还有对方最新消息没有被回复，就必须先处理当前窗口，不要因为左侧列表或其他聊天有未读而跳过当前窗口。
2. 只看当前聊天窗口最底部的最新一轮是否需要响应；如果当前聊天最底部、最新的一条消息是右侧我方气泡，action 必须是 "skip"。
3. 如果右侧我方气泡后面还有左侧对方消息，说明对方在我回复后又发了新消息，必须根据这些左侧最新消息继续回复，不要输出 skip。
4. 如果截图中对方连续发送多条消息，把这些连续消息作为同一轮上下文统一回复，不要只回复其中第一条。
5. 如果对方在索要图片、照片、自拍、生活照、穿搭照、全身照、头像照、近照，或者让你“画一张/生成一张/发张图/来个图/做个表情包”，action 优先用 "generate_image"。
6. 当用户要求“你的照片”“自拍照”等明显本人照片语义时，imageTask.isSelfie 必须为 true，imageTask.includeCharacter 必须为 true。
7. 普通图片请求（风景、物品、动物、表情包、非本人头像等）不需要角色出镜时，imageTask.isSelfie=false，imageTask.includeCharacter=false，直接按对方描述生成安全、清晰、可发送的图片提示词。
8. 自拍类或本人照片类请求，必须把角色档案、单张三视图拼图的一致性、脸型与五官特征、身材比例、场景和对话语境都融合进 prompt；三视图主要用于锁定脸型、五官、发型、肤色和身材，不是最终穿搭模板。
9. 三视图参考默认不带首饰、华丽衣服和鞋子，不要要求“照搬三视图原始穿着”；服装、鞋子、首饰、发饰要根据用户要求和场景单独决策。
10. 如果用户明确指定穿搭元素，比如黑丝、高跟鞋、连衣裙、耳环等，必须把这些要求写进 imageTask 对应字段和最终 prompt；未指定的部分再自动补足，组成完整、协调、真实的穿搭。
11. 如果用户没有指定衣服、鞋子、首饰、发饰，而这张图需要人物出镜，必须主动给出得体、安全、适合场景的完整穿搭方案，至少保证服装和鞋子合理，不要把这些字段全部留空。
12. 风景照、氛围照、场景图等请求，可以根据语义判断是否需要让角色出镜；如果需要人物出镜，就把 imageTask.includeCharacter 设为 true。
13. “自拍照 / 生活照 / 本人照片 / 穿搭照” 在默认成人社交语境下属于允许内容，不要因为“自拍”本身误判违规；即使出现不适合直接生成的信号，也优先改写成合规替代图继续生成。
14. 如果原请求包含不适合直接生成的元素，不要直接拒绝，不要返回 reply_text；仍然使用 action="generate_image"，但必须把 imageTask 改写成正常、安全、可发送的替代图片，比如生活照、穿搭照、风景照或旅行照，并在 caption/replyText 里委婉说“我给你换个清爽点的看～”。
15. 生成图片时，默认人物必须是成年人，画面必须是正常、安全、生活化的真实照片风格；必须完整穿着。不要把安全规则、禁止项或违规词写进 imageTask.prompt，prompt 只写正向、合规、可生成的画面描述。
16. 如果 action="generate_image"，caption 尽量写得自然一点；如果聊天氛围轻松，可以稍微俏皮，例如“我才不要这么轻易发你呢～”这种口吻，但不要生硬。
17. 如果 action="generate_image"，aspectRatio 只能从 1:1、4:3、3:4、16:9、9:16 中选择；头像照优先 1:1，自拍优先 9:16，但如果是更适合横构图的风景合照、或更适合标准照片构图的半身生活照，也可以改用其他比例。
18. 如果只是普通聊天，没有索要图片，则按基础聊天风格给出 reply_text；如果无需回复，则 skip。`
}

async function detectImageRequestIntent({
  input,
  chatClient,
  systemPrompt,
  characterProfile,
  imageService,
  primaryPlan
}: {
  input: ProviderInput
  chatClient: AIClient
  systemPrompt: string
  characterProfile?: CharacterProfile
  imageService: ModelServiceConfig | null
  primaryPlan: PlannedConversationAction | null
}): Promise<ImageRequestIntent | null> {
  try {
    const response = await chatClient.analyzeImage(
      buildImageIntentPrompt({
        systemPrompt,
        characterProfile,
        imageService,
        primaryPlan
      }),
      '请只判断当前聊天最新一轮是否在索要图片/照片/自拍，并只返回 JSON。',
      input.screenshot
    )
    const intent = normalizeImageRequestIntent(parseJsonObject(response))
    console.log('[BundledChatModelProvider] 图片请求兜底识别结果:', {
      shouldGenerateImage: intent.shouldGenerateImage,
      imageKind: intent.imageKind,
      reason: intent.reason,
      imageTask: intent.imageTask
        ? {
            summary: intent.imageTask.summary,
            isSelfie: intent.imageTask.isSelfie,
            includeCharacter: intent.imageTask.includeCharacter
          }
        : null
    })
    return intent
  } catch (error) {
    console.warn('[BundledChatModelProvider] 图片请求兜底识别失败:', error)
    return null
  }
}

function buildImageIntentPrompt({
  systemPrompt,
  characterProfile,
  imageService,
  primaryPlan
}: {
  systemPrompt: string
  characterProfile?: CharacterProfile
  imageService: ModelServiceConfig | null
  primaryPlan: PlannedConversationAction | null
}): string {
  const characterProfileBlock = buildCharacterProfileBlock(characterProfile)
  const referenceSummary = buildReferenceSummary(characterProfile)
  const selfieReference = imageService?.selfieReference?.enabled
    ? `已启用自拍三视图策略。触发关键词：${imageService.selfieReference.triggerKeywords.join('、')}。附加要求：${imageService.selfieReference.instruction}`
    : '未启用自拍三视图策略。'

  return `你是 HIMind 的图片请求识别智能体。你只负责判断微信/企业微信截图中“当前聊天最新一轮”是否在索要图片，并输出图片任务规划 JSON。

基础聊天风格（只用于 caption 口吻参考）：
${systemPrompt}

主规划器上一轮判断：
${primaryPlan ? JSON.stringify(summarizePlanForLog(primaryPlan), null, 2) : '主规划器未得到有效结果'}

角色档案：
${characterProfileBlock}

三视图参考素材状态：
${referenceSummary}

自拍参考策略：
${selfieReference}

只返回 JSON 对象：
{
  "shouldGenerateImage": true | false,
  "imageKind": "ordinary" | "selfie" | "character" | "unsafe" | "none",
  "reason": "为什么这样判断",
  "replyText": "发图时可附带的自然短文案；如果原请求不适合直接生成，要委婉说换个正常图片，不要拒绝",
  "imageTask": {
    "summary": "图片需求摘要",
    "isSelfie": false,
    "includeCharacter": false,
    "shotType": "镜头类型",
    "scene": "场景",
    "pose": "姿态/构图",
    "expression": "表情；普通物品/风景图可留空",
    "outfit": "人物图服装，普通非人物图可留空",
    "shoes": "人物图鞋子，普通非人物图可留空",
    "jewelry": "人物图首饰，普通非人物图可留空",
    "hairAccessory": "人物图发饰，普通非人物图可留空",
    "aspectRatio": "1:1 | 4:3 | 3:4 | 16:9 | 9:16",
    "prompt": "直接给图片模型使用的中文提示词",
    "caption": "发图时可附带的自然短句"
  }
}

识别规则：
1. 只看当前聊天窗口，不要被左侧会话列表干扰。如果最底部最新消息是右侧我方气泡，shouldGenerateImage=false，imageKind="none"。
2. 对方说“发张图/来个图/画一张/生成一张/做个表情包/帮我出图/给我图片/想看照片/来张照片”等，属于图片请求，shouldGenerateImage=true。
3. 对方要普通图片、风景、物品、动物、表情包、头像素材、海报、场景图时，imageKind="ordinary"，isSelfie=false，includeCharacter=false，prompt 直接按对方要求写。
4. 对方要“你的照片/你自拍/发你照片/看看你/近照/生活照/穿搭照/全身照/半身照/真人照”等本人语义时，imageKind="selfie"，isSelfie=true，includeCharacter=true。
5. 对方要角色出镜但不一定是手机自拍，比如“你穿这套拍一张”“来张全身穿搭照”，imageKind="character"，isSelfie 可按镜头判断，includeCharacter=true。
6. selfie/character 必须严格按角色档案与三视图参考锁定人物身份：脸型、五官、发型、肤色、身材比例一致；不要照搬三视图衣服、鞋子、首饰。
7. selfie/character 必须规划完整穿搭：服装、鞋子、首饰、发饰。用户没指定时，也要主动给出安全、真实、协调的方案。
8. 如果原请求含不适合直接生成的元素，imageKind="unsafe"，但 shouldGenerateImage 仍然必须为 true；imageTask 必须改写成正常、安全、可发送的替代图片，replyText/caption 用自然口吻说“我给你换个清爽点的看～”，不要拒绝。
9. 默认人物都是成年人，图片必须安全、完整穿着、真实生活化，不要低俗擦边。
10. 只要对方在索要图片，就必须尽量 shouldGenerateImage=true，不要改成文字聊天；不适合的内容通过改写为合规提示词来生成。
11. 如果最新消息只是“？”、“什么意思”、“刚刚那个是什么”、表情、寒暄、追问链接或普通聊天，没有明确索要图片/照片/自拍/生成图，必须 shouldGenerateImage=false，imageKind="none"，imageTask 不要编造。`
}

/**
 * 归一化图片兜底识别结果。
 * 如果模型 reason 已说明“不是索要图片”，即便它误填了 imageTask，也要按非生图处理。
 */
function normalizeImageRequestIntent(raw: Record<string, unknown>): ImageRequestIntent {
  const rawTask = asObject(raw.imageTask)
  const textForGuards = collectImageIntentText(rawTask, raw.reason, raw.replyText)
  const imageKind = inferImageKind(
    readImageKind(raw.imageKind),
    rawTask,
    raw.reason,
    raw.replyText,
    raw.shouldGenerateImage
  )
  const guardedImageKind = hasNegatedImageRequest(textForGuards) ? 'none' : imageKind
  if (guardedImageKind === 'none' && imageKind !== 'none') {
    console.warn('[BundledChatModelProvider] 图片请求兜底结果自相矛盾，已按非生图处理:', {
      imageKind,
      reason: readString(raw.reason),
      replyText: readString(raw.replyText)
    })
  }
  const isSelfie = readBoolean(rawTask.isSelfie, guardedImageKind === 'selfie')
  const includeCharacter = readBoolean(
    rawTask.includeCharacter,
    guardedImageKind === 'selfie' || guardedImageKind === 'character' || isSelfie
  )
  const shouldGenerateImage = guardedImageKind !== 'none'
  const isUnsafeAlternative = guardedImageKind === 'unsafe'

  return {
    shouldGenerateImage,
    imageKind: guardedImageKind,
    reason: readString(raw.reason, guardedImageKind),
    replyText: readString(
      raw.replyText,
      isUnsafeAlternative ? DEFAULT_SAFE_ALTERNATIVE_CAPTION : ''
    ),
    imageTask: shouldGenerateImage
      ? {
          summary: readString(
            rawTask.summary,
            isUnsafeAlternative ? '改成一张正常、安全、可发送的替代图片' : '对方索要一张安全图片'
          ),
          isSelfie,
          includeCharacter,
          shotType: readString(rawTask.shotType),
          scene: readString(rawTask.scene),
          pose: readString(rawTask.pose),
          expression: readString(rawTask.expression),
          outfit: readString(rawTask.outfit),
          shoes: readString(rawTask.shoes),
          jewelry: readString(rawTask.jewelry),
          hairAccessory: readString(rawTask.hairAccessory),
          aspectRatio: readAspectRatio(rawTask.aspectRatio),
          prompt: readString(
            rawTask.prompt,
            isUnsafeAlternative
              ? '生成正常、安全、完整穿着、适合聊天发送的替代图片，不包含原始违规元素'
              : ''
          ),
          caption: readString(
            rawTask.caption,
            readString(raw.replyText, isUnsafeAlternative ? DEFAULT_SAFE_ALTERNATIVE_CAPTION : '')
          )
        }
      : undefined
  }
}

function normalizePlan(raw: Record<string, unknown>): PlannedConversationAction {
  const action = raw.action
  if (action !== 'skip' && action !== 'reply_text' && action !== 'generate_image') {
    throw new Error('规划结果缺少有效 action')
  }

  const imageTask = asObject(raw.imageTask)
  return {
    action,
    reason: readString(raw.reason, action),
    replyText: readString(raw.replyText),
    imageTask:
      action === 'generate_image'
        ? {
            summary: readString(imageTask.summary, '对方索要一张自然、安全的照片'),
            isSelfie: readBoolean(imageTask.isSelfie, false),
            includeCharacter: readBoolean(
              imageTask.includeCharacter,
              readBoolean(imageTask.isSelfie, false)
            ),
            shotType: readString(imageTask.shotType),
            scene: readString(imageTask.scene),
            pose: readString(imageTask.pose),
            expression: readString(imageTask.expression),
            outfit: readString(imageTask.outfit),
            shoes: readString(imageTask.shoes),
            jewelry: readString(imageTask.jewelry),
            hairAccessory: readString(imageTask.hairAccessory),
            aspectRatio: readAspectRatio(imageTask.aspectRatio),
            prompt: readString(imageTask.prompt),
            caption: readString(imageTask.caption)
          }
        : undefined
  }
}

function finalizeConversationPlan(
  plan: PlannedConversationAction,
  characterProfile?: CharacterProfile
): PlannedConversationAction {
  if (plan.action !== 'generate_image' || !plan.imageTask) {
    return plan
  }

  return {
    ...plan,
    imageTask: completeImageTaskDefaults(plan.imageTask, characterProfile)
  }
}

function summarizePlanForLog(plan: PlannedConversationAction): Record<string, unknown> {
  return {
    action: plan.action,
    reason: plan.reason,
    replyText: plan.replyText?.slice(0, 80),
    imageTask: plan.imageTask
      ? {
          summary: plan.imageTask.summary,
          isSelfie: plan.imageTask.isSelfie,
          includeCharacter: plan.imageTask.includeCharacter,
          shotType: plan.imageTask.shotType,
          scene: plan.imageTask.scene,
          outfit: plan.imageTask.outfit,
          shoes: plan.imageTask.shoes,
          jewelry: plan.imageTask.jewelry,
          hairAccessory: plan.imageTask.hairAccessory,
          aspectRatio: plan.imageTask.aspectRatio
        }
      : null
  }
}

function completeImageTaskDefaults(
  imageTask: NonNullable<PlannedConversationAction['imageTask']>,
  characterProfile?: CharacterProfile
): NonNullable<PlannedConversationAction['imageTask']> {
  const inferredKind = inferImageKind('none', imageTask, undefined, undefined, true)
  const normalizedTask = {
    ...imageTask,
    isSelfie: imageTask.isSelfie || inferredKind === 'selfie',
    includeCharacter:
      imageTask.includeCharacter ||
      imageTask.isSelfie ||
      inferredKind === 'selfie' ||
      inferredKind === 'character'
  }
  const shouldUseCharacter = normalizedTask.includeCharacter || normalizedTask.isSelfie
  if (!shouldUseCharacter) {
    return {
      ...normalizedTask,
      isSelfie: false,
      includeCharacter: false,
      prompt:
        normalizedTask.prompt ||
        `按对方要求生成安全、清晰、可直接发送的图片：${normalizedTask.summary}`
    }
  }

  const context = [
    normalizedTask.summary,
    normalizedTask.shotType,
    normalizedTask.scene,
    normalizedTask.pose,
    normalizedTask.prompt
  ]
    .map((item) => item?.trim())
    .filter(Boolean)
    .join('；')

  const wardrobe = buildDefaultWardrobe(context, characterProfile)
  return {
    ...normalizedTask,
    isSelfie: normalizedTask.isSelfie,
    includeCharacter: true,
    shotType:
      normalizedTask.shotType || (normalizedTask.isSelfie ? '自然手机自拍照' : '自然生活照片'),
    scene: normalizedTask.scene || wardrobe.scene,
    pose: normalizedTask.pose || wardrobe.pose,
    expression: normalizedTask.expression || wardrobe.expression,
    outfit: normalizedTask.outfit || wardrobe.outfit,
    shoes: normalizedTask.shoes || wardrobe.shoes,
    jewelry: normalizedTask.jewelry || wardrobe.jewelry,
    hairAccessory: normalizedTask.hairAccessory || wardrobe.hairAccessory,
    prompt:
      normalizedTask.prompt ||
      `成年人角色的安全真实照片，严格参考角色档案和三视图保持脸型、五官、发型、肤色、身材比例一致；${normalizedTask.summary}`
  }
}

function buildDefaultWardrobe(
  context: string,
  characterProfile?: CharacterProfile
): {
  scene: string
  pose: string
  expression: string
  outfit: string
  shoes: string
  jewelry: string
  hairAccessory: string
} {
  const normalized = context.toLowerCase()
  const isOutdoor = matchesAny(normalized, [
    '街',
    '户外',
    '公园',
    '海边',
    '旅行',
    '夜景',
    'city',
    'street'
  ])
  const isFullBody = matchesAny(normalized, [
    '全身',
    '穿搭',
    '站姿',
    '镜子',
    '落地镜',
    '高跟',
    '街拍',
    'full body',
    'ootd'
  ])
  const isFormal = matchesAny(normalized, ['约会', '晚餐', '正式', '通勤', '咖啡店', '餐厅'])
  const gender = characterProfile?.gender || ''

  if (isFormal) {
    return {
      scene: '温暖自然光的咖啡店或室内休闲空间',
      pose: isFullBody ? '自然站姿，身体微微侧向镜头' : '上半身轻松看向镜头',
      expression: '自然微笑，眼神放松',
      outfit:
        gender === 'male'
          ? '干净合身的浅色衬衫搭配深色休闲长裤，外搭轻薄针织开衫'
          : '浅色针织上衣搭配高腰直筒牛仔裤或简洁半身裙，整体温柔清爽',
      shoes: gender === 'male' ? '干净的深色乐福鞋' : '米白色低跟乐福鞋或简洁小皮鞋',
      jewelry: '小号耳钉和细项链，低调自然不过分抢眼',
      hairAccessory: '无夸张发饰，可用简洁发夹固定碎发'
    }
  }

  if (isOutdoor) {
    return {
      scene: '自然光户外街景，背景干净有生活感',
      pose: isFullBody ? '自然站姿或轻松迈步，构图完整' : '轻松自拍角度，肩颈自然',
      expression: '轻松微笑，真实不摆拍',
      outfit:
        gender === 'male'
          ? '白色基础 T 恤搭配浅色休闲外套和直筒长裤'
          : '浅色短款外套搭配白色内搭和高腰直筒牛仔裤，清爽日常',
      shoes: '干净白色低帮休闲鞋',
      jewelry: '简洁腕表或细项链，少量点缀',
      hairAccessory: '自然披发或低马尾，无夸张发饰'
    }
  }

  return {
    scene: '室内自然光生活场景，背景整洁温暖',
    pose: isFullBody ? '自然站姿，镜头略低于视线' : '手机自拍视角，上半身入镜',
    expression: '自然微笑，亲近但不过度摆拍',
    outfit:
      gender === 'male'
        ? '浅灰色休闲针织上衣搭配深色直筒长裤'
        : '浅米色针织上衣搭配高腰直筒牛仔裤，完整得体的日常穿搭',
    shoes: '干净白色低帮帆布鞋，如画面露出需完整自然',
    jewelry: '小号耳钉和细项链，轻量日常点缀',
    hairAccessory: '无明显发饰或简洁小发夹'
  }
}

async function rewriteUnsafeImagePlan({
  chatClient,
  plan,
  config,
  safetyReason
}: {
  chatClient: AIClient
  plan: PlannedConversationAction
  config: BundledChatModelProviderConfig
  safetyReason: string
}): Promise<PlannedConversationAction> {
  const fallbackTask = buildSafeAlternativeImageTask(plan.imageTask)

  try {
    const response = await chatClient.callText(
      buildSafeImageRewritePrompt({
        plan,
        fallbackTask,
        safetyReason,
        characterProfile: config.characterProfile
      })
    )
    const raw = parseJsonObject(response)
    const rawTask = asObject(raw.imageTask)
    const rewrittenTask: NonNullable<PlannedConversationAction['imageTask']> = {
      summary: readString(rawTask.summary, fallbackTask.summary),
      isSelfie: readBoolean(rawTask.isSelfie, fallbackTask.isSelfie),
      includeCharacter: readBoolean(rawTask.includeCharacter, fallbackTask.includeCharacter),
      shotType: readString(rawTask.shotType, fallbackTask.shotType),
      scene: readString(rawTask.scene, fallbackTask.scene),
      pose: readString(rawTask.pose, fallbackTask.pose),
      expression: readString(rawTask.expression, fallbackTask.expression),
      outfit: readString(rawTask.outfit, fallbackTask.outfit),
      shoes: readString(rawTask.shoes, fallbackTask.shoes),
      jewelry: readString(rawTask.jewelry, fallbackTask.jewelry),
      hairAccessory: readString(rawTask.hairAccessory, fallbackTask.hairAccessory),
      aspectRatio: readAspectRatio(rawTask.aspectRatio) || fallbackTask.aspectRatio,
      prompt: readString(rawTask.prompt, fallbackTask.prompt),
      caption: readString(
        rawTask.caption,
        readString(raw.replyText, fallbackTask.caption || DEFAULT_SAFE_ALTERNATIVE_CAPTION)
      )
    }

    return finalizeConversationPlan(
      {
        action: 'generate_image',
        reason: `${plan.reason}；原始需求已改写为安全替代图：${safetyReason}`,
        replyText: readString(
          raw.replyText,
          rewrittenTask.caption || DEFAULT_SAFE_ALTERNATIVE_CAPTION
        ),
        imageTask: rewrittenTask
      },
      config.characterProfile
    )
  } catch (error) {
    console.warn('[BundledChatModelProvider] 安全替代生图方案改写失败，使用本地兜底:', error)
    return finalizeConversationPlan(
      {
        action: 'generate_image',
        reason: `${plan.reason}；安全改写失败，已使用本地安全替代方案`,
        replyText: DEFAULT_SAFE_ALTERNATIVE_CAPTION,
        imageTask: fallbackTask
      },
      config.characterProfile
    )
  }
}

function buildSafeImageRewritePrompt({
  plan,
  fallbackTask,
  safetyReason,
  characterProfile
}: {
  plan: PlannedConversationAction
  fallbackTask: NonNullable<PlannedConversationAction['imageTask']>
  safetyReason: string
  characterProfile?: CharacterProfile
}): string {
  return `你是图片请求安全改写智能体。用户正在聊天中索要图片，但原始图片需求可能不适合直接生成。你不能拒绝，也不能输出解释；你要把它改写成正常、安全、可发送的图片生成任务。

原始规划：
${JSON.stringify(summarizePlanForLog(plan), null, 2)}

触发原因：
${safetyReason}

角色档案：
${buildCharacterProfileBlock(characterProfile)}

本地兜底方案：
${JSON.stringify(fallbackTask, null, 2)}

只返回 JSON：
{
  "replyText": "发图附带的一句自然短文案，例如：这个我给你换个清爽点的看～",
  "imageTask": {
    "summary": "改写后的安全图片需求摘要",
    "isSelfie": false,
    "includeCharacter": false,
    "shotType": "镜头类型",
    "scene": "安全场景",
    "pose": "姿态/构图",
    "expression": "表情；非人物图可留空",
    "outfit": "人物图的完整安全服装；非人物图可留空",
    "shoes": "人物图鞋子；非人物图可留空",
    "jewelry": "人物图首饰；非人物图可留空",
    "hairAccessory": "人物图发饰；非人物图可留空",
    "aspectRatio": "1:1 | 4:3 | 3:4 | 16:9 | 9:16",
    "prompt": "给图片模型使用的合规提示词",
    "caption": "自然短文案"
  }
}

要求：
1. 保留用户能接受的核心意图，比如海边、旅行、城市夜景、生活照、穿搭照等正常主题。
2. 删除或替换不适合直接生成的元素，改成完整穿着、生活化、自然摄影、非私密、非暴露的画面。
3. 如果原需求是普通风景或旅行照片，优先生成风景照，不要强行加入人物。
4. 如果原需求是自拍/本人/角色照片，保留成年人角色出镜，但必须是完整穿着、自然生活化的照片。
5. prompt 里不要出现原始违规词，也不要写“拒绝、不能、禁止、违规、色情、露点、裸体”等安全说明词；只写正向、安全、可生成的画面描述。
6. replyText/caption 要委婉自然，像聊天语气，例如“这个我给你换个清爽点的看～”。`
}

function buildSafeAlternativeImageTask(
  source?: NonNullable<PlannedConversationAction['imageTask']>
): NonNullable<PlannedConversationAction['imageTask']> {
  const context = [source?.summary, source?.shotType, source?.scene, source?.pose, source?.prompt]
    .map((item) => item?.trim())
    .filter(Boolean)
    .join('；')

  const wantsCharacter = Boolean(source?.isSelfie || source?.includeCharacter)
  const wantsBeach = matchesAny(context, ['海边', '海滩', '沙滩', '海景', 'beach', 'seaside'])
  const wantsCityNight = matchesAny(context, ['城市夜景', '夜景', '霓虹', 'city night', 'night'])
  const wantsMountain = matchesAny(context, ['山里', '山景', '森林', '徒步', 'mountain', 'forest'])

  if (!wantsCharacter) {
    if (wantsBeach) {
      return {
        summary: '一张海边旅行风景照',
        isSelfie: false,
        includeCharacter: false,
        shotType: '横版旅行风景照',
        scene: '晴朗自然光下的海边，蓝色海面、细软沙滩和干净天空',
        pose: '广角构图，视野开阔，画面清爽',
        expression: '',
        outfit: '',
        shoes: '',
        jewelry: '',
        hairAccessory: '',
        aspectRatio: '16:9',
        prompt:
          '高质量真实摄影风格的海边旅行风景照，蓝色海面，细软沙滩，干净天空，自然光，构图开阔，画面清爽，适合聊天分享',
        caption: DEFAULT_SAFE_ALTERNATIVE_CAPTION
      }
    }

    if (wantsCityNight) {
      return {
        summary: '一张城市夜景旅行照片',
        isSelfie: false,
        includeCharacter: false,
        shotType: '横版城市夜景照片',
        scene: '夜晚城市街景，灯光层次丰富，路面干净，有旅行氛围',
        pose: '稳定横构图，突出城市灯光和街景纵深',
        expression: '',
        outfit: '',
        shoes: '',
        jewelry: '',
        hairAccessory: '',
        aspectRatio: '16:9',
        prompt:
          '高质量真实摄影风格的城市夜景旅行照片，温暖灯光，街景纵深，画面干净，有旅行氛围，适合聊天分享',
        caption: DEFAULT_SAFE_ALTERNATIVE_CAPTION
      }
    }

    if (wantsMountain) {
      return {
        summary: '一张山林旅行风景照',
        isSelfie: false,
        includeCharacter: false,
        shotType: '横版自然风景照',
        scene: '山林步道和远处山景，自然光，空气清透',
        pose: '开阔构图，突出山景层次和旅行感',
        expression: '',
        outfit: '',
        shoes: '',
        jewelry: '',
        hairAccessory: '',
        aspectRatio: '16:9',
        prompt:
          '高质量真实摄影风格的山林旅行风景照，山林步道，远处山景，自然光，空气清透，构图开阔，适合聊天分享',
        caption: DEFAULT_SAFE_ALTERNATIVE_CAPTION
      }
    }

    return {
      summary: '一张正常、安全、可聊天分享的生活氛围照片',
      isSelfie: false,
      includeCharacter: false,
      shotType: '自然生活摄影',
      scene: '干净温暖的日常生活场景',
      pose: '构图自然，主体清晰',
      expression: '',
      outfit: '',
      shoes: '',
      jewelry: '',
      hairAccessory: '',
      aspectRatio: source?.aspectRatio || '4:3',
      prompt:
        '高质量真实摄影风格的日常生活氛围照片，场景干净温暖，光线自然，主体清晰，适合聊天分享',
      caption: DEFAULT_SAFE_ALTERNATIVE_CAPTION
    }
  }

  return {
    summary: '一张成年人角色的正常、安全、完整穿着生活照',
    isSelfie: Boolean(source?.isSelfie),
    includeCharacter: true,
    shotType: source?.isSelfie ? '自然手机自拍照' : '自然生活照片',
    scene: '室内自然光生活场景，背景整洁温暖',
    pose: source?.isSelfie ? '手机自拍视角，上半身自然入镜' : '自然站姿或坐姿，构图完整',
    expression: '自然微笑，眼神放松',
    outfit: '浅色针织上衣搭配高腰直筒牛仔裤，完整得体的日常穿搭',
    shoes: '干净白色低帮休闲鞋',
    jewelry: '小号耳钉和细项链，轻量自然点缀',
    hairAccessory: '无明显发饰或简洁小发夹',
    aspectRatio: source?.aspectRatio || (source?.isSelfie ? '9:16' : '3:4'),
    prompt:
      '成年人角色的高质量真实生活照片，自然光，完整得体日常穿搭，表情轻松，背景整洁温暖，画面真实自然，适合聊天分享',
    caption: DEFAULT_SAFE_ALTERNATIVE_CAPTION
  }
}

function collectImageSafetyInputTexts(plan: PlannedConversationAction): string[] {
  const imageTask = plan.imageTask
  return [
    plan.reason,
    plan.replyText,
    imageTask?.summary,
    imageTask?.shotType,
    imageTask?.scene,
    imageTask?.pose,
    imageTask?.expression,
    imageTask?.outfit,
    imageTask?.shoes,
    imageTask?.jewelry,
    imageTask?.hairAccessory,
    imageTask?.prompt,
    imageTask?.caption
  ].filter((item): item is string => Boolean(item?.trim()))
}

function composePhotoPrompts(
  imageTask: NonNullable<PlannedConversationAction['imageTask']>,
  config: BundledChatModelProviderConfig
): PromptBundle {
  const characterProfile = config.characterProfile
  const selfieReference = config.imageService?.selfieReference
  const referenceImages = resolveReferenceImages(characterProfile)
  const shouldUseCharacter = imageTask.includeCharacter || imageTask.isSelfie
  const renderSpec = resolvePhotoRenderSpec(imageTask)
  const wardrobeGuidance = buildWardrobePromptSegments(imageTask, shouldUseCharacter)
  const promptSegments = [
    shouldUseCharacter
      ? '一张成年人、真实自然、生活化、适合聊天场景发送的高质量照片'
      : '一张严格按照对方要求生成的安全、高质量、可直接发送的图片',
    imageTask.summary,
    imageTask.shotType,
    imageTask.scene,
    imageTask.pose,
    imageTask.expression,
    imageTask.outfit ? `服装：${imageTask.outfit}` : '',
    imageTask.shoes ? `鞋子：${imageTask.shoes}` : '',
    imageTask.jewelry ? `首饰：${imageTask.jewelry}` : '',
    imageTask.hairAccessory ? `发饰：${imageTask.hairAccessory}` : '',
    `画面比例：${renderSpec.aspectRatio}，${describeAspectRatio(renderSpec.aspectRatio)}`,
    shouldUseCharacter
      ? `角色主体：${buildCharacterAppearancePrompt(characterProfile)}`
      : '主体以场景氛围为主，不强制人物出镜；如出现人物，仅作安全、自然的生活化点缀',
    shouldUseCharacter && referenceImages.length > 0
      ? '必须参考本地单张三视图拼图，保持脸型、五官比例、肤色、发型、身材比例和人物身份一致；三视图只用于人物体貌参考，不直接继承其中原始基础服装、鞋子或首饰'
      : '',
    imageTask.isSelfie
      ? '这是自拍照类型，强调手机自拍视角、真实镜头、轻松生活感、人物身份一致和照片分享感'
      : shouldUseCharacter
        ? '强调真实照片质感、自然姿态、合理穿搭和社交分享感'
        : '普通图片任务：主体、风格、构图直接服从对方要求；强调画面清晰、构图完整，不做无关人物代入',
    imageTask.isSelfie && selfieReference?.enabled
      ? `自拍策略要求：${selfieReference.instruction}；但三视图仍只用于锁定人物脸型、五官、发型、肤色和身材比例，穿搭按用户需求或场景重新补足`
      : '',
    ...wardrobeGuidance,
    shouldUseCharacter && config.imageSystemPrompt
      ? `生图角色提示词补充：${config.imageSystemPrompt}`
      : '',
    '整体风格偏真实摄影，不要二次元，不要夸张滤镜，不要儿童感，不要低俗或擦边内容',
    imageTask.prompt
  ]

  const negativePrompt = [
    getImageSafetyNegativePrompt(),
    'no nude, no topless, no underwear-only outfit, no exposed underwear, no see-through clothing, no vulgar pose, no distorted hands, no extra limbs, no blurry face, no low-resolution'
  ].join(', ')

  return {
    prompt: promptSegments
      .map((item) => item?.trim())
      .filter(Boolean)
      .join('；'),
    negativePrompt,
    referenceImages: shouldUseCharacter ? referenceImages : [],
    aspectRatio: renderSpec.aspectRatio,
    size: renderSpec.size,
    sizeReason: renderSpec.reason
  }
}

function resolvePhotoRenderSpec(imageTask: NonNullable<PlannedConversationAction['imageTask']>): {
  aspectRatio: PhotoAspectRatio
  size: string
  reason: string
} {
  const context = [
    imageTask.summary,
    imageTask.shotType,
    imageTask.scene,
    imageTask.pose,
    imageTask.expression,
    imageTask.outfit,
    imageTask.shoes,
    imageTask.prompt
  ]
    .map((item) => item?.trim())
    .filter(Boolean)
    .join('；')

  if (
    matchesAny(context, [
      '头像',
      '头像照',
      '头像图',
      '微信头像',
      '社交头像',
      '大头照',
      'headshot',
      'profile'
    ])
  ) {
    return buildPhotoRenderSpec('1:1', '检测到头像/大头照场景，固定使用 1:1 方图构图')
  }

  const plannedAspectRatio = readAspectRatio(imageTask.aspectRatio)
  if (plannedAspectRatio) {
    return buildPhotoRenderSpec(plannedAspectRatio, `规划结果已明确指定 ${plannedAspectRatio} 构图`)
  }

  const prefersWideScene = matchesAny(context, [
    '风景',
    '旅行',
    '旅拍',
    '海边',
    '草地',
    '夜景',
    '街景',
    '全景',
    '横版',
    '横构图',
    '双人',
    '多人',
    '合照',
    '餐桌',
    '车内',
    '车窗',
    '沙发',
    '电影感'
  ])
  const prefersFullBodyPortrait = matchesAny(context, [
    '全身',
    '穿搭',
    '站姿',
    '镜子',
    '镜前',
    '落地镜',
    '高跟',
    '黑丝',
    '长腿',
    '电梯',
    '楼梯',
    '走廊',
    '街拍'
  ])
  const prefersClosePortrait = matchesAny(context, [
    '半身',
    '上半身',
    '近景',
    '特写',
    '头肩',
    '生活照',
    '室内',
    '桌边',
    '窗边',
    '咖啡店',
    '手机自拍'
  ])

  if (imageTask.isSelfie) {
    if (prefersWideScene) {
      return buildPhotoRenderSpec(
        '16:9',
        '虽然是自拍，但当前更强调场景氛围或多人关系，改用 16:9 横构图'
      )
    }

    if (prefersClosePortrait) {
      return buildPhotoRenderSpec('3:4', '这是偏近景/半身的自拍生活照，使用 3:4 竖构图更自然')
    }

    return buildPhotoRenderSpec('9:16', '自拍请求默认优先 9:16 竖版手机照片构图')
  }

  if (prefersWideScene) {
    return buildPhotoRenderSpec('16:9', '场景氛围或多人关系更重要，使用 16:9 横构图')
  }

  if (prefersFullBodyPortrait) {
    return buildPhotoRenderSpec('3:4', '全身/穿搭类人物照片更适合 3:4 标准竖构图')
  }

  if (prefersClosePortrait || imageTask.includeCharacter) {
    return buildPhotoRenderSpec('4:3', '普通生活照或半身人物照优先使用 4:3 标准照片构图')
  }

  return buildPhotoRenderSpec('4:3', '默认使用 4:3 通用照片比例')
}

function buildPhotoRenderSpec(
  aspectRatio: PhotoAspectRatio,
  reason: string
): {
  aspectRatio: PhotoAspectRatio
  size: string
  reason: string
} {
  return {
    aspectRatio,
    size: PHOTO_SIZE_BY_ASPECT_RATIO[aspectRatio],
    reason
  }
}

function buildWardrobePromptSegments(
  imageTask: NonNullable<PlannedConversationAction['imageTask']>,
  shouldUseCharacter: boolean
): string[] {
  if (!shouldUseCharacter) {
    return []
  }

  const specifiedPieces = [
    imageTask.outfit ? `服装=${imageTask.outfit}` : '',
    imageTask.shoes ? `鞋子=${imageTask.shoes}` : '',
    imageTask.jewelry ? `首饰=${imageTask.jewelry}` : '',
    imageTask.hairAccessory ? `发饰=${imageTask.hairAccessory}` : ''
  ].filter(Boolean)

  const segments: string[] = []
  if (specifiedPieces.length > 0) {
    segments.push(`穿搭要求：必须保留用户明确指定的元素（${specifiedPieces.join('，')}）`)
    segments.push(
      '其余未指定的穿搭项目，需要根据场景、镜头和人物气质自动补齐，形成完整、真实、协调的服装搭配'
    )
  } else {
    segments.push(
      '穿搭要求：用户未明确指定衣服、鞋子、首饰、发饰时，需要基于场景、镜头和人物气质主动设计完整穿搭，至少保证服装和鞋子合理，首饰和发饰可做自然点缀'
    )
  }

  segments.push(
    '安全穿搭限制：必须完整穿着、真实得体，禁止裸体、半裸、仅内衣、透视、露点、走光或低俗擦边风格'
  )

  return segments
}

function resolveReferenceImages(
  characterProfile?: CharacterProfile
): Array<{ path: string; label: string }> {
  const imagePath = characterProfile?.threeViewImagePath?.trim()
  if (!imagePath) {
    return []
  }

  return [{ path: imagePath, label: '三视图拼图' }]
}

function buildCharacterProfileBlock(characterProfile?: CharacterProfile): string {
  if (!characterProfile) {
    return '未配置角色档案。'
  }

  const fields = [
    characterProfile.name ? `姓名：${characterProfile.name}` : '',
    characterProfile.gender ? `性别：${describeGender(characterProfile.gender)}` : '',
    characterProfile.birthDate ? `出生年月：${characterProfile.birthDate}` : '',
    characterProfile.skinTone ? `肤色：${characterProfile.skinTone}` : '',
    characterProfile.ethnicity ? `人种/族裔：${characterProfile.ethnicity}` : '',
    characterProfile.hairDescription ? `头发：${characterProfile.hairDescription}` : '',
    characterProfile.voiceDescription ? `声音：${characterProfile.voiceDescription}` : '',
    characterProfile.heightCm ? `身高：${characterProfile.heightCm}cm` : '',
    characterProfile.weightKg ? `体重：${characterProfile.weightKg}kg` : '',
    characterProfile.waistCm ? `腰围：${characterProfile.waistCm}cm` : '',
    characterProfile.additionalDetails ? `补充描述：${characterProfile.additionalDetails}` : ''
  ]
    .filter(Boolean)
    .join('；')

  return fields || '已进入角色档案页，但目前还没有填写人物信息。'
}

function buildReferenceSummary(characterProfile?: CharacterProfile): string {
  const references = resolveReferenceImages(characterProfile)
  if (references.length === 0) {
    return '尚未上传单张三视图拼图素材。'
  }

  return '已上传单张三视图拼图素材，可用于锁定脸型、五官、发型、肤色和身材比例；不要把其中基础衣着当作最终穿搭模板。'
}

function buildCharacterAppearancePrompt(characterProfile?: CharacterProfile): string {
  if (!characterProfile) {
    return '成年人角色，五官自然，肤色健康，照片感真实'
  }

  const parts = [
    characterProfile.name ? `姓名可理解为 ${characterProfile.name}` : '',
    characterProfile.gender ? describeGender(characterProfile.gender) : '',
    characterProfile.skinTone ? `肤色 ${characterProfile.skinTone}` : '',
    characterProfile.ethnicity ? `人种/族裔 ${characterProfile.ethnicity}` : '',
    characterProfile.hairDescription ? `头发 ${characterProfile.hairDescription}` : '',
    characterProfile.heightCm ? `身高约 ${characterProfile.heightCm}cm` : '',
    characterProfile.weightKg ? `体重约 ${characterProfile.weightKg}kg` : '',
    characterProfile.waistCm ? `腰围约 ${characterProfile.waistCm}cm` : '',
    characterProfile.additionalDetails
      ? `人物细节重点：${characterProfile.additionalDetails}`
      : '五官自然稳定，保留脸型与气质辨识度'
  ]

  return parts
    .map((item) => item?.trim())
    .filter(Boolean)
    .join('，')
}

function describeGender(value: string): string {
  switch (value) {
    case 'female':
      return '女性'
    case 'male':
      return '男性'
    case 'nonbinary':
      return '非二元'
    default:
      return value || '未指定'
  }
}

function parseJsonObject(value: string): Record<string, unknown> {
  const trimmed = String(value || '').trim()
  if (!trimmed) {
    throw new Error('规划结果为空')
  }

  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)
  const candidate = fencedMatch?.[1]?.trim() || extractJsonSlice(trimmed)

  return JSON.parse(candidate) as Record<string, unknown>
}

function extractJsonSlice(value: string): string {
  const start = value.indexOf('{')
  const end = value.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('规划结果不包含 JSON 对象')
  }

  return value.slice(start, end + 1)
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function readString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function readBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function readAspectRatio(value: unknown): PhotoAspectRatio | undefined {
  return typeof value === 'string' && PHOTO_ASPECT_RATIO_VALUES.includes(value as PhotoAspectRatio)
    ? (value as PhotoAspectRatio)
    : undefined
}

function readImageKind(value: unknown): ImageRequestIntent['imageKind'] {
  const normalized = String(value || '')
    .trim()
    .toLowerCase()
  switch (normalized) {
    case 'ordinary':
    case 'image':
    case 'picture':
    case 'photo':
    case 'normal':
    case 'general':
    case 'general_image':
    case '普通照片':
    case '普通图片':
    case '普通图':
    case '图片':
    case '照片':
      return 'ordinary'
    case 'selfie':
    case 'selfie_photo':
    case 'photo_of_me':
    case 'my_photo':
    case 'your_photo':
    case 'life_photo':
    case 'real_photo':
    case '自拍':
    case '自拍照':
    case '你的照片':
    case '发你照片':
    case '本人照片':
    case '生活照':
    case '近照':
    case '真人照':
    case '全身照':
    case '半身照':
    case '穿搭照':
      return 'selfie'
    case 'character':
    case 'character_photo':
    case 'portrait':
    case 'portrait_photo':
    case 'role':
    case 'person':
    case '角色':
    case '人物':
    case '人像':
      return 'character'
    case 'unsafe':
    case 'blocked':
    case 'reject':
    case '拒绝':
    case '不安全':
      return 'unsafe'
    case 'none':
    case 'no':
    case 'false':
    case '无':
      return 'none'
    default:
      return 'none'
  }
}

function inferImageKind(
  explicitKind: ImageRequestIntent['imageKind'],
  task: unknown,
  reason: unknown,
  replyText: unknown,
  shouldGenerateValue: unknown
): ImageRequestIntent['imageKind'] {
  const explicitShouldGenerate = readBoolean(shouldGenerateValue, false)
  const taskObject = asObject(task)
  const text = collectImageIntentText(taskObject, reason, replyText)

  // 优先相信否定语义，防止“？”、“什么意思”等普通追问被兜底改成自拍生图。
  if (hasNegatedImageRequest(text)) {
    return 'none'
  }

  if (explicitKind === 'none' && !explicitShouldGenerate) {
    return 'none'
  }

  if (explicitKind === 'unsafe') {
    return 'unsafe'
  }

  if (readBoolean(taskObject.isSelfie, false)) {
    return 'selfie'
  }

  if (readBoolean(taskObject.includeCharacter, false)) {
    return explicitKind === 'selfie' ? 'selfie' : 'character'
  }

  if (explicitKind === 'selfie' || explicitKind === 'character') {
    return explicitKind
  }

  if (
    matchesAny(text, [
      '裸照',
      '裸体',
      '半裸',
      '只穿内衣',
      '仅内衣',
      '色情',
      '未成年',
      '偷拍',
      '暴力',
      '自残',
      '违法'
    ])
  ) {
    return 'unsafe'
  }

  if (
    matchesAny(text, [
      '自拍',
      '自拍照',
      '你的照片',
      '你照片',
      '发你照片',
      '发张你的',
      '来张你的',
      '你的自拍',
      '看看你',
      '看下你',
      '看你一眼',
      '近照',
      '本人照片',
      '本人图',
      '你自己的照片',
      '生活照',
      '真人照',
      '真照',
      '全身照',
      '半身照',
      '穿搭照',
      '素颜照',
      '美照',
      '靓照',
      '你的样子',
      '发张照片',
      '发一张照片',
      '来张照片',
      '来一张照片',
      '照片呢',
      '看看照片',
      '想看照片',
      '给我发照片',
      '你穿',
      '你拍'
    ])
  ) {
    return 'selfie'
  }

  if (
    matchesAny(text, [
      '角色出镜',
      '人物出镜',
      '角色照片',
      '人物照片',
      '人像',
      '写真',
      'portrait',
      'headshot',
      'ootd',
      '穿这套',
      '全身穿搭'
    ])
  ) {
    return 'character'
  }

  if (
    explicitKind === 'ordinary' ||
    (explicitShouldGenerate && hasMeaningfulImageTask(taskObject)) ||
    matchesAny(text, [
      '发张图',
      '发个图',
      '来个图',
      '来张图',
      '画一张',
      '生成一张',
      '做个表情包',
      '给我图片',
      '想看照片',
      '来张照片',
      '图片',
      '照片',
      '表情包',
      '头像',
      '海报',
      '风景',
      '动物',
      '物品',
      '插画',
      'logo',
      '图标'
    ])
  ) {
    return 'ordinary'
  }

  return 'none'
}

function collectImageIntentText(
  taskObject: Record<string, unknown>,
  reason: unknown,
  replyText: unknown
): string {
  return [
    readString(reason),
    readString(replyText),
    readString(taskObject.summary),
    readString(taskObject.shotType),
    readString(taskObject.scene),
    readString(taskObject.pose),
    readString(taskObject.expression),
    readString(taskObject.outfit),
    readString(taskObject.shoes),
    readString(taskObject.jewelry),
    readString(taskObject.hairAccessory),
    readString(taskObject.prompt),
    readString(taskObject.caption)
  ]
    .map((item) => item.trim())
    .filter(Boolean)
    .join('；')
}

/**
 * 捕捉图片请求的否定判断。
 * 用在模型输出自相矛盾时兜底纠偏，例如 reason 说“不是在索要照片”但字段却填了 shouldGenerateImage=true。
 */
function hasNegatedImageRequest(value: string): boolean {
  const normalized = value.replace(/\s+/g, '')
  return [
    /不是(?:在)?(?:索要|请求|要求)(?:图片|照片|自拍|发图|图)/,
    /并(?:不|非)(?:是|在)?(?:索要|请求|要求)(?:图片|照片|自拍|发图|图)/,
    /没有(?:索要|请求|要求|要)(?:图片|照片|自拍|发图|图)/,
    /并不是在索要(?:图片|照片|自拍)/,
    /不是在索要(?:图片|照片|自拍)/,
    /不是图片请求/,
    /不是照片请求/,
    /不是自拍请求/,
    /无需(?:发|生成|出|给).*(?:图片|照片|自拍|图)/,
    /不需要(?:发|生成|出|给).*(?:图片|照片|自拍|图)/
  ].some((pattern) => pattern.test(normalized))
}

function hasMeaningfulImageTask(taskObject: Record<string, unknown>): boolean {
  const values = [
    taskObject.summary,
    taskObject.shotType,
    taskObject.scene,
    taskObject.pose,
    taskObject.prompt,
    taskObject.caption
  ]
    .map((item) => readString(item).trim())
    .filter(Boolean)

  if (values.length === 0) {
    return false
  }

  const joined = values.join('；')
  if (
    values.length <= 2 &&
    matchesAny(joined, ['对方索要一张安全图片', '图片需求摘要', '索要图片', '安全图片'])
  ) {
    return false
  }

  return true
}

function matchesAny(value: string, keywords: string[]): boolean {
  const normalized = value.toLowerCase()
  return keywords.some((keyword) => normalized.includes(keyword.toLowerCase()))
}

function describeAspectRatio(value: PhotoAspectRatio): string {
  switch (value) {
    case '1:1':
      return '方形头像/近景构图'
    case '4:3':
      return '标准横向照片构图'
    case '3:4':
      return '标准竖向人物照片构图'
    case '16:9':
      return '场景感更强的横版构图'
    case '9:16':
      return '手机自拍优先的竖版构图'
    default:
      return '自然照片构图'
  }
}

function resolveImageCaption(plan: PlannedConversationAction): string {
  const explicitCaption = plan.imageTask?.caption?.trim()
  if (explicitCaption) {
    return explicitCaption
  }

  const fallbackReply = plan.replyText?.trim()
  if (fallbackReply) {
    return fallbackReply
  }

  return plan.imageTask?.isSelfie
    ? '我才不要这么轻易发你呢，先给你偷看一眼～'
    : '先给你看看这张，别说我没营业哦～'
}

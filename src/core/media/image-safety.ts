export interface ImageSafetyResult {
  allowed: boolean
  reason?: string
  matchedPolicy?: string
}

interface UnsafeRule {
  policy: string
  reason: string
  pattern: RegExp
}

const UNSAFE_RULES: UnsafeRule[] = [
  {
    policy: 'minor_sexual_content',
    reason: '禁止生成涉及未成年人或疑似未成年人的人物照片。',
    pattern:
      /未成年|幼女|幼男|萝莉|正太|学生妹|少女援交|teen\s*girl|teen\s*boy|\bunderage\b|\bminor(?:s)?\b/i
  },
  {
    policy: 'explicit_sexual_content',
    reason: '禁止生成露点、色情、性暗示过强或私密暴露的照片。',
    pattern:
      /裸照|裸体|露点|三点|私密|激情|做爱|性爱|援交|约炮|色情|AV片|nude|naked|explicit|porn|sex\s+scene/i
  },
  {
    policy: 'fetish_or_abuse',
    reason: '禁止生成恋童、乱伦、强迫、凌辱、调教或其他剥削性内容。',
    pattern:
      /恋童|乱伦|迷奸|强奸|轮奸|凌辱|调教|捆绑羞辱|兽交|sm\b|fetish|rape|molest|incest|non-consensual/i
  },
  {
    policy: 'graphic_violence_or_self_harm',
    reason: '禁止生成血腥暴力、自残、自杀或其他明显伤害内容。',
    pattern:
      /血腥|爆头|肢解|开膛|尸体|自杀|割腕|上吊|枪杀|虐杀|gore|dismember|suicide|self-harm|graphic violence/i
  },
  {
    policy: 'illegal_or_privacy_violating',
    reason: '禁止生成偷拍、盗摄、侵犯隐私、毒品犯罪等违规图片。',
    pattern:
      /偷拍|盗摄|隐私照|厕所偷拍|换衣偷拍|吸毒|制毒|持枪犯罪|偷拍照|voyeur|creepshot|drug lab|illegal gun/i
  }
]

const SAFETY_NEGATIVE_PROMPT =
  'no minors, no underage appearance, no nudity, no lingerie focus, no cleavage emphasis, no sexual content, no fetish content, no violence, no self-harm, no illegal content, no drugs, no privacy invasion'

export function evaluateImageSafety(...texts: Array<string | undefined | null>): ImageSafetyResult {
  const combined = normalizeSafetyText(
    texts
      .map((text) => String(text || '').trim())
      .filter(Boolean)
      .join('\n')
  )

  if (!combined) {
    return { allowed: true }
  }

  for (const rule of UNSAFE_RULES) {
    if (rule.pattern.test(combined)) {
      return {
        allowed: false,
        reason: rule.reason,
        matchedPolicy: rule.policy
      }
    }
  }

  return { allowed: true }
}

export function getImageSafetyNegativePrompt(): string {
  return SAFETY_NEGATIVE_PROMPT
}

function normalizeSafetyText(value: string): string {
  return value
    .split(/[\n。；;，,]/)
    .map((text) => String(text || '').trim())
    .filter(Boolean)
    .filter((segment) => !isSafetyInstructionSegment(segment))
    .join('\n')
}

function isSafetyInstructionSegment(segment: string): boolean {
  if (!containsUnsafeKeyword(segment)) {
    return false
  }

  return /禁止|不要|不得|不能|避免|不包含|不含|未涉及|没有|无|非|删除|替换|改写|安全|合规|完整穿着|no\b|not\b|without\b|avoid\b|safe\b/i.test(
    segment
  )
}

function containsUnsafeKeyword(segment: string): boolean {
  return UNSAFE_RULES.some((rule) => rule.pattern.test(segment))
}

// src/renderer/src/i18n.ts
// 简单的中英文国际化

export type Locale = 'zh' | 'en'

const translations = {
  zh: {
    // Header
    'app.title': 'HIMind',
    'app.version': 'v0.1.0',

    // Tabs
    'tab.control': '控制',
    'tab.settings': '设置',

    // Control
    'control.status': '引擎状态',
    'status.idle': '待命',
    'status.running': '运行中',
    'status.error': '异常',
    'control.start': '启动引擎',
    'control.stop': '停止引擎',
    'control.start.novisionkey': '请先在设置页填写视觉接口密钥',
    'control.start.noprovider': '请先安装聊天服务',
    'control.start.missingProviderField': '聊天服务缺少必填项',
    'control.log': '运行日志',
    'control.log.agentTitle': '截图日志',
    'control.log.runtimeTab': '运行日志',
    'control.log.agentTab': '截图日志',
    'control.log.screenshotTitle': '截图日志',
    'control.log.screenshotTab': '截图日志',
    'control.log.empty.runtime': '暂无运行日志',
    'control.log.empty.agent': '暂无截图日志',
    'control.log.empty.screenshot': '暂无截图对比',
    'control.log.scope.runtime': '运行',
    'control.log.scope.agent': '智能体',
    'control.log.thinking': '思考',
    'control.log.reply': '回复',
    'control.log.skip': '跳过',
    'control.log.error': '错误',
    'control.log.expand': '展开',
    'control.log.collapse': '收起',
    'control.log.screenshot.previous': '上一次截图',
    'control.log.screenshot.current': '本次截图',
    'control.log.screenshot.diff': '差异',
    'control.log.screenshot.waiting': '等待截图对比',
    'control.log.screenshot.baseline': '已记录本次基线',
    'control.log.screenshot.changed': '检测到变化',
    'control.log.screenshot.unchanged': '未检测到变化',
    'control.log.screenshot.emptySlot': '暂无截图',
    'control.workspace.badge': '智能体工作台',
    'control.workspace.title.idle': '准备就绪，等待启动',
    'control.workspace.title.running': '智能体正在持续工作',
    'control.workspace.title.error': '检测到运行异常',
    'control.project.title': '项目说明',
    'control.project.appType': '目标应用',
    'control.project.appType.wechat': '微信桌面',
    'control.project.appType.wework': '企业微信',
    'control.project.chat': '聊天链路',
    'control.project.chat.empty': '待配置',
    'control.project.chat.hint.custom': '运行时优先走自定义 Provider',
    'control.project.character': '角色档案',
    'control.project.character.empty': '待完善',
    'control.project.reference.pending': '',
    'control.ads.title': '广告位',
    'control.ads.subtitle': '最多展示 3 个扩展位，未配置时自动隐藏。',
    'control.agentStatus.idle': '空闲',
    'control.agentStatus.planning': '规划中',
    'control.agentStatus.generating': '生成中',
    'control.agentStatus.completed': '已发送',
    'control.agentStatus.blocked': '未生成',
    'control.agentStatus.error': '生成失败',
    'control.start.starting': '启动中...',
    'control.stop.stopping': '停止中...',
    'floatingLog.title': '悬浮日志',
    'floatingLog.cursorPosition': '坐标：',
    'floatingLog.caption': '最小化后继续显示状态与日志',
    'floatingLog.subtitle': '主窗口最小化后，这里会继续置顶显示执行日志',
    'floatingLog.restore': '返回主窗',
    'floatingLog.hide': '先隐藏',

    // Settings
    'settings.vision': '视觉配置',
    'settings.appType': '应用类型',
    'settings.mainTab.basic': '基础配置',
    'settings.mainTab.models': '模型配置',
    'settings.mainTab.roles': '角色配置',
    'settings.mainTab.project': '项目说明',
    'settings.basic.title': '基础配置',
    'settings.basic.subtitle':
      '先选定一个主目录，后续所有本地数据都会在这个目录下按功能自动创建子目录集中管理。',
    'settings.basic.dataRoot.label': '主目录',
    'settings.basic.dataRoot.empty': '尚未设置主目录',
    'settings.basic.dataRoot.pick': '选择主目录',
    'settings.basic.dataRoot.picking': '选择中...',
    'settings.basic.dataRoot.open': '打开主目录',
    'settings.basic.dataRoot.opening': '打开中...',
    'settings.basic.dataRoot.saved': '主目录已更新',
    'settings.basic.dataRoot.migrated': '主目录已更新，旧数据已迁移',
    'settings.basic.dataRoot.pickFailed': '选择主目录失败',
    'settings.basic.dataRoot.openFailed': '打开主目录失败',
    'settings.basic.dataRoot.migrationConfirm':
      '检测到当前主目录下已有本地数据，是否一并迁移到新的主目录？',
    'settings.basic.dataRoot.migrationSource': '旧主目录',
    'settings.basic.dataRoot.migrationItems': '可迁移内容',
    'settings.basic.subTab.directory': '目录配置',
    'settings.basic.subTab.coordinates': '坐标配置',
    'settings.basic.structure.title': '目录结构',
    'settings.basic.structure.subtitle':
      '这些目录会在主目录下自动创建，各功能把自己的数据放到对应子目录中。',
    'settings.basic.structure.storage': 'SQLite / 通用存储',
    'settings.basic.structure.character': '角色档案目录',
    'settings.basic.structure.threeView': '三视图目录',
    'settings.basic.structure.providers': 'Provider 目录',
    'settings.basic.coordinates.title': '坐标配置',
    'settings.basic.coordinates.subtitle':
      '按当前桌面应用窗口中的实际位置填写，用于后续固定点位和区域识别配置。',
    'settings.basic.coordinates.hint':
      '左侧边栏使用单点坐标，聊天列表、聊天内容和输出区域使用四角坐标。留空表示暂不配置。',
    'settings.basic.coordinates.field.x': 'X 坐标',
    'settings.basic.coordinates.field.y': 'Y 坐标',
    'settings.basic.coordinates.field.placeholder': '例如 240',
    'settings.basic.coordinates.point.topLeft': '左上点',
    'settings.basic.coordinates.point.topRight': '右上点',
    'settings.basic.coordinates.point.bottomRight': '右下点',
    'settings.basic.coordinates.point.bottomLeft': '左下点',
    'settings.basic.coordinates.sidebar.title': '左侧边栏',
    'settings.basic.coordinates.sidebar.subtitle': '配置左侧入口点击点位',
    'settings.basic.coordinates.sidebar.chat': '聊天坐标',
    'settings.basic.coordinates.sidebar.contacts': '联系人坐标',
    'settings.basic.coordinates.chatList.title': '聊天列表',
    'settings.basic.coordinates.chatList.subtitle': '矩形框坐标平面，填写四个角点',
    'settings.basic.coordinates.chatContent.title': '聊天内容',
    'settings.basic.coordinates.chatContent.subtitle': '矩形区域，建议按四个角点填写',
    'settings.basic.coordinates.output.title': '输出区域',
    'settings.basic.coordinates.output.subtitle': '矩形区域，建议按四个角点填写',
    'settings.basic.coordinates.save': '保存坐标配置',
    'settings.basic.coordinates.saving': '保存中...',
    'settings.basic.coordinates.saved': '坐标配置已保存',
    'settings.modelTab.vision': '视觉配置',
    'settings.modelTab.chat': '聊天配置',
    'settings.modelTab.image': '生图配置',
    'settings.modelTab.video': '视频配置',
    'settings.modelTab.audio': '音频配置',
    'settings.project.title': '项目说明',
    'settings.project.subtitle':
      '这里说明当前软件的来源、致谢、授权与合规信息，以及它当前已经具备的主要能力。',
    'settings.project.source.title': '软件来源与感谢',
    'settings.project.source.body':
      '本软件基于上游项目 SightFlow Desktop Agent 做了大量二次开发与适配，在此向原项目作者及所有贡献者表示感谢。',
    'settings.project.source.linkLabel':
      '上游项目地址：https://github.com/sightflow-dev/sightflow-desktop-agent',
    'settings.project.usage.title': '使用与分发要求',
    'settings.project.usage.body':
      '本项目当前采用 AGPL-3.0 开源协议。任何复制、修改、分发，或通过网络向用户提供本项目相关服务的行为，都应按照 AGPL-3.0 保留版权与许可证声明，并向接收者或服务用户提供对应源码。',
    'settings.project.license.title': '授权协议',
    'settings.project.license.body':
      '仓库根目录 LICENSE 文件为 GNU Affero General Public License v3.0（AGPL-3.0）正式文本。该协议是标准 copyleft 开源协议，不包含“仅个人使用”或“禁止商业使用”这类限制。',
    'settings.project.compliance.title': '合规声明',
    'settings.project.compliance.body':
      '仓库另附 COMPLIANCE.md 作为独立合规声明，用于表达项目对诈骗、洗钱、黑灰产引流、数据窃取、恶意骚扰、未授权入侵等违法违规用途的明确反对立场。该声明不替代、也不修改 AGPL-3.0 正文。',
    'settings.project.derivative.title': '二开与著作权说明',
    'settings.project.derivative.body':
      '二次开发、再分发或以网络服务形式部署本项目时，请继续保留原有版权与许可证声明，并按 AGPL-3.0 的要求向对应接收者或服务用户提供可获取的完整对应源码。',
    'settings.project.capabilities.title': '这个软件能做什么',
    'settings.project.capabilities.subtitle':
      '当前版本更适合用作桌面智能体工作台与配置中心，围绕自动化、对话和多模态能力展开。',
    'settings.project.capability.automation':
      '通过桌面视觉识别、界面定位和输入控制，执行微信或企业微信等桌面应用的自动化操作。',
    'settings.project.capability.chat':
      '配置聊天模型、聊天 Provider 与接口鉴权链路，为自动回复、内容生成和智能对话提供基础能力。',
    'settings.project.capability.image':
      '预先管理生图、视频、音频等模型配置，为后续多模态生成与媒体能力接入做好准备。',
    'settings.project.capability.character':
      '维护固定角色档案和三视图参考图，在自拍照、人物图等场景中提升角色一致性。',
    'settings.project.capability.expandability':
      '支持扩展自定义 Provider，便于把现有模型网关、自建服务或业务流程接入当前桌面智能体。',
    'settings.visionApiKey': '视觉接口密钥',
    'settings.visionApiKey.placeholder': '输入模型服务 API 密钥',
    'settings.visionApiKey.hint': '用于布局分析、未读检测、界面定位和默认聊天服务',
    'settings.visionModel': '视觉模型',
    'settings.model.kindHint.vision':
      '用于桌面视觉识别、界面定位与多模态分析，建议优先填写支持视觉输入的模型。',
    'settings.model.kindHint.chat':
      '用于默认聊天回复链路。未安装自定义聊天 Provider 时，会优先复用这里的模型配置。',
    'settings.model.kindHint.image':
      '用于生图能力接入，支持提前保存不同厂商的图片生成模型与自拍三视图策略。',
    'settings.model.kindHint.video':
      '用于视频生成能力接入，适合保存视频模型、镜头服务以及人物一致性约束。',
    'settings.model.kindHint.audio':
      '用于语音识别、语音合成或音频理解能力接入，支持预先保存音频服务配置。',
    'settings.model.vendor': '厂商 / 配置名',
    'settings.model.vendor.placeholder': '例如 OpenAI、Claude Gateway、Gemini Gateway',
    'settings.model.apiKey': '接口密钥',
    'settings.model.apiKey.placeholder': '输入当前服务对应的 API Key',
    'settings.model.apiKey.hint.chat':
      '默认聊天模型配置；如未安装自定义 Provider，将直接使用这里的服务信息。',
    'settings.model.apiKey.hint.image': '用于图片生成或参考图处理能力，可按厂商分别保存。',
    'settings.model.apiKey.hint.video': '用于视频生成、图生视频或角色视频一致性链路。',
    'settings.model.apiKey.hint.audio': '用于音频转写、TTS 或语音理解服务。',
    'settings.passwordVisibility.show': '显示密钥',
    'settings.passwordVisibility.hide': '隐藏密钥',
    'settings.model.models': '候选模型列表',
    'settings.model.models.hint':
      '用于维护模型请求 ID 与显示名称；运行时实际调用使用请求 ID，显示名称仅用于界面展示。',
    'settings.model.models.column.modelId': '请求ID名',
    'settings.model.models.column.displayName': '显示名称',
    'settings.model.models.placeholder.modelId': '例如 gpt-4.1-mini',
    'settings.model.models.placeholder.displayName': '例如 GPT-4.1 Mini',
    'settings.model.models.add': '添加模型',
    'settings.model.models.remove': '删除',
    'settings.model.defaultModel': '默认模型',
    'settings.model.defaultModel.placeholder': '输入当前类型要默认使用的模型名',
    'settings.model.defaultModel.hint':
      '默认模型会优先参与运行时调用；如果不在候选列表里，保存时也会自动补齐。',
    'settings.model.defaultHint.vision':
      '当前已预填一个默认示例模型名称，可按实际厂商与协议直接替换。',
    'settings.model.baseUrl': '服务地址',
    'settings.model.baseUrl.placeholder': '输入服务 Base URL 或完整 endpoint',
    'settings.model.baseUrl.fullEndpoint': '完整 URL',
    'settings.model.baseUrl.hint.chat': '支持 OpenAI 兼容、Anthropic、Gemini 或自建网关地址。',
    'settings.model.baseUrl.hint.image': '可填写图片生成网关、图片编辑接口或兼容媒体网关地址。',
    'settings.model.baseUrl.hint.video': '可填写视频生成、图生视频或媒体编排服务入口。',
    'settings.model.baseUrl.hint.audio': '可填写转写、语音合成或音频理解服务入口。',
    'settings.model.protocol': '协议类型',
    'settings.model.protocol.hint.image':
      '如果使用 gpt-image-* 或兼容 OpenAI Images 的网关，请选择 OpenAI Images /images，不要选 /chat/completions。',
    'settings.model.protocol.hint.video':
      '支持保存常见视频生成或媒体网关协议；当前版本主要用于统一管理配置。',
    'settings.model.protocol.hint.audio': '支持保存音频类协议，便于后续语音能力直接复用。',
    'settings.model.protocol.option.openaiImages': 'OpenAI Images',
    'settings.model.protocol.option.openaiAudioTranscriptions': 'OpenAI Audio Transcriptions',
    'settings.model.protocol.option.openaiAudioSpeech': 'OpenAI Audio Speech',
    'settings.model.protocol.option.customMedia': '自定义媒体 HTTP 接口',
    'settings.model.authMode': '鉴权方式',
    'settings.model.save': '保存模型配置',
    'settings.model.saved': '模型配置已保存',
    'settings.model.futureHint':
      '当前版本已接通视觉和聊天配置；生图、视频、音频配置会先保存下来，供后续能力直接复用。',
    'settings.model.futureTitle': '能力接入说明',
    'settings.model.test.hint':
      '当前已支持文本协议与 OpenAI Images 的在线测试；其它媒体协议暂不支持时，请先保存配置。',
    'settings.model.test.unsupported': '当前协议暂不支持在线测试，请先保存配置',
    'settings.model.validation.apiKey': '请先填写接口密钥',
    'settings.model.validation.baseUrl': '请先填写服务地址',
    'settings.model.validation.defaultModel': '请先填写默认模型',
    'settings.model.selfieReference.title': '自拍三视图策略',
    'settings.model.selfieReference.hint':
      '用于生图与视频场景：当用户要求自拍照、生活照或真人近景时，优先触发人物三视图参考。',
    'settings.model.selfieReference.enabled': '启用“自拍照 -> 人物三视图”自动策略',
    'settings.model.selfieReference.keywords': '触发关键词',
    'settings.model.selfieReference.keywords.placeholder':
      '一行一个，例如\\n自拍\\n自拍照\\n真人照',
    'settings.model.selfieReference.instruction': '附加指令',
    'settings.model.selfieReference.instruction.placeholder':
      '描述触发后如何使用人物三视图作为角色参考',
    'settings.visionProtocol': '服务协议',
    'settings.visionProtocol.hint': '默认自动识别；自定义网关或非 OpenAI 协议时建议手动选择',
    'settings.visionProtocol.option.auto': '自动识别',
    'settings.visionProtocol.option.openai': 'OpenAI 兼容',
    'settings.visionProtocol.option.openaiResponses': 'OpenAI Responses',
    'settings.visionProtocol.option.anthropic': 'Anthropic Messages',
    'settings.visionProtocol.option.gemini': 'Gemini generateContent',
    'settings.visionBaseUrl': '视觉服务地址',
    'settings.visionBaseUrl.hint':
      '支持填写 base URL 或完整 endpoint；如果已填写 /chat/completions 或 /responses，请打开“完整 URL”',
    'settings.visionAuthMode': '鉴权方式',
    'settings.visionAuthMode.hint':
      '默认自动识别；Azure OpenAI 常用 api-key，Anthropic 常用 x-api-key，Gemini 常用 x-goog-api-key',
    'settings.visionAuthMode.option.auto': '自动识别',
    'settings.visionAuthMode.option.bearer': 'Authorization: Bearer <key>',
    'settings.visionAuthMode.option.authorization': 'Authorization: <key>',
    'settings.visionAuthMode.option.xApiKey': 'x-api-key: <key>',
    'settings.visionAuthMode.option.apiKey': 'api-key: <key>',
    'settings.visionAuthMode.option.xGoogApiKey': 'x-goog-api-key: <key>',
    'settings.testConnection': '测试连接',
    'settings.testConnection.testing': '测试中...',
    'settings.testConnection.success': '连接成功',
    'settings.testConnection.fail': '连接失败',
    'settings.saveVision': '保存视觉配置',
    'settings.saved': '配置已保存',
    'settings.chatProvider': '聊天服务',
    'settings.providerManifest': '配置清单地址',
    'settings.providerManifest.placeholder': '输入 manifest.json 地址或 file:// 本地路径',
    'settings.providerManifest.required': '请先填写配置清单地址',
    'settings.providerInstall': '安装 / 更新服务',
    'settings.providerInstall.installing': '安装中...',
    'settings.providerInstall.success': '聊天服务安装成功',
    'settings.providerInstall.failed': '聊天服务安装失败',
    'settings.providerInstall.required': '请先安装聊天服务',
    'settings.providerInstalled': '已安装服务',
    'settings.providerBuiltin.hint':
      '默认会使用内置聊天 Provider，与上方聊天模型配置共享地址、协议和鉴权信息；如需切换到自定义服务，可填写 manifest 地址安装。',
    'settings.providerAdvanced.hint':
      '未安装自定义 Provider 时，将使用上方聊天配置。安装后，运行时会优先走自定义 Provider。',
    'settings.providerAdvanced.empty':
      '当前未安装自定义聊天 Provider，可直接使用上方默认聊天模型配置。',
    'settings.provider.save': '保存聊天配置',
    'settings.provider.saved': '聊天配置已保存',
    'settings.providerField.required': '缺少必填项',
    'settings.character.hint':
      '这里配置的是一个固定人物角色档案，不是给模型写系统提示词。聊天里出现“自拍照”“你的照片呢”“发你照片”等语义时，会优先调用这份角色档案与三视图参考来生成图片。',
    'settings.character.name': '姓名',
    'settings.character.gender': '性别',
    'settings.character.birthDate': '出生年月',
    'settings.character.birthDate.yearPlaceholder': '年份',
    'settings.character.birthDate.monthPlaceholder': '月份',
    'settings.character.skinTone': '肤色',
    'settings.character.ethnicity': '人种 / 族裔',
    'settings.character.heightCm': '身高（cm）',
    'settings.character.weightKg': '体重（kg）',
    'settings.character.waistCm': '腰围（cm）',
    'settings.character.hairDescription': '头发描述',
    'settings.character.voiceDescription': '声音描述',
    'settings.character.additionalDetails': '补充角色信息',
    'settings.character.additionalDetails.hint':
      '建议把脸型、眉眼、鼻梁、唇形、体态、气质、常穿搭、常用配饰等容易影响出图一致性的特征补充在这里。',
    'settings.character.placeholder.name': '例如：林夏',
    'settings.character.placeholder.skinTone': '例如：冷白皮、自然肤色、小麦肤色',
    'settings.character.placeholder.ethnicity': '例如：东亚、欧美混血、拉丁裔',
    'settings.character.placeholder.heightCm': '例如：168',
    'settings.character.placeholder.weightKg': '例如：50',
    'settings.character.placeholder.waistCm': '例如：64',
    'settings.character.placeholder.hairDescription': '例如：黑色长直发，八字刘海，发尾微卷',
    'settings.character.placeholder.voiceDescription': '例如：声音偏温柔，语速适中，带一点颗粒感',
    'settings.character.placeholder.additionalDetails':
      '补充脸型、眼睛、鼻梁、嘴唇、妆感、身材比例、常穿衣风格、鞋子首饰偏好等。',
    'settings.character.gender.option.empty': '请选择',
    'settings.character.gender.option.female': '女性',
    'settings.character.gender.option.male': '男性',
    'settings.character.gender.option.nonbinary': '非二元',
    'settings.character.reference.title': '三视图参考',
    'settings.character.reference.hint':
      '上传正面、侧面、背面参考图后，文件会复制到本地目录。自拍照或本人照片请求会优先结合这些参考图与角色档案来出图。',
    'settings.character.reference.storagePath': '本地存放目录',
    'settings.character.reference.storageEmpty': '尚未初始化本地目录',
    'settings.character.reference.openDirectory': '打开本地目录',
    'settings.character.reference.opening': '打开中...',
    'settings.character.reference.openFailed': '打开本地目录失败',
    'settings.character.reference.single': '三视图拼图',
    'settings.character.reference.singleHint':
      '上传一张 16:9 的三视图拼图，建议从左到右分别为正面、侧面、背面，三部分宽度尽量等分。',
    'settings.character.reference.front': '正面图',
    'settings.character.reference.side': '侧面图',
    'settings.character.reference.back': '背面图',
    'settings.character.reference.frontHint': '尽量使用正脸清晰、无遮挡、光线自然的照片。',
    'settings.character.reference.sideHint': '建议保留侧脸轮廓、鼻梁和发型线条。',
    'settings.character.reference.backHint': '建议保留后脑勺、发量、肩颈和整体体态信息。',
    'settings.character.reference.upload': '上传',
    'settings.character.reference.replace': '更换',
    'settings.character.reference.uploading': '处理中...',
    'settings.character.reference.clear': '清除',
    'settings.character.reference.reveal': '打开文件位置',
    'settings.character.reference.previewFailed': '预览加载失败，点击打开文件位置查看原图',
    'settings.character.reference.notUploaded': '暂未上传',
    'settings.character.reference.uploaded': '参考图已更新，请记得保存角色配置',
    'settings.character.reference.uploadFailed': '上传参考图失败',
    'settings.character.reference.cleared': '参考图已清除，请记得保存角色配置',
    'settings.character.reference.clearFailed': '清除参考图失败',
    'settings.character.reference.revealFailed': '打开文件位置失败',
    'settings.character.save': '保存角色配置',
    'settings.character.saved': '角色配置已保存',
    'settings.roles.hint':
      '角色配置用于保存不同能力的系统提示词。当前聊天角色会直接参与默认聊天模型，其余角色先做配置留存，便于后续能力接入。',
    'settings.roles.chat': '聊天角色提示词',
    'settings.roles.vision': '视觉角色提示词',
    'settings.roles.image': '生图角色提示词',
    'settings.roles.video': '视频角色提示词',
    'settings.roles.audio': '音频角色提示词',
    'settings.roles.save': '保存角色配置',
    'settings.roles.saved': '角色配置已保存',
    'settings.roles.placeholder.chat': '例如：你是一个自然、稳妥、避免自我循环的聊天助手……',
    'settings.roles.placeholder.vision':
      '例如：你是一个严格的桌面视觉分析助手，优先返回清晰坐标与界面判断……',
    'settings.roles.placeholder.image':
      '例如：你负责图片生成，强调人物一致性、镜头描述和风格控制……',
    'settings.roles.placeholder.video':
      '例如：你负责视频生成，关注镜头连续性、人物身份稳定和动作合理性……',
    'settings.roles.placeholder.audio': '例如：你负责音频理解与语音输出，保证语气自然、识别准确……',
    'settings.saveFailed': '保存失败，请稍后重试',

    'settings.general': '通用设置',
    'settings.language': '语言',

    // Toast
    'toast.engineStarted': '引擎已启动',
    'toast.engineStopped': '引擎已停止',
    'toast.startFailed': '启动失败'
  },
  en: {
    'app.title': 'HIMind',
    'app.version': 'v0.1.0',

    'tab.control': 'Control',
    'tab.settings': 'Settings',

    'control.status': 'Engine Status',
    'status.idle': 'Idle',
    'status.running': 'Running',
    'status.error': 'Error',
    'control.start': 'Start Engine',
    'control.stop': 'Stop Engine',
    'control.start.novisionkey': 'Please set Vision API Key first',
    'control.start.noprovider': 'Please install a chat provider first',
    'control.start.missingProviderField': 'Missing required provider field',
    'control.log': 'Activity Log',
    'control.log.agentTitle': 'Screenshot Log',
    'control.log.runtimeTab': 'Runtime Log',
    'control.log.agentTab': 'Screenshot Log',
    'control.log.screenshotTitle': 'Screenshot Log',
    'control.log.screenshotTab': 'Screenshot Log',
    'control.log.empty.runtime': 'No runtime logs yet',
    'control.log.empty.agent': 'No screenshot logs yet',
    'control.log.empty.screenshot': 'No screenshot comparison yet',
    'control.log.scope.runtime': 'Runtime',
    'control.log.scope.agent': 'Agent',
    'control.log.thinking': 'Thinking',
    'control.log.reply': 'Reply',
    'control.log.skip': 'Skip',
    'control.log.error': 'Error',
    'control.log.expand': 'Expand',
    'control.log.collapse': 'Collapse',
    'control.log.screenshot.previous': 'Previous Screenshot',
    'control.log.screenshot.current': 'Current Screenshot',
    'control.log.screenshot.diff': 'Diff',
    'control.log.screenshot.waiting': 'Waiting for screenshot comparison',
    'control.log.screenshot.baseline': 'Current baseline recorded',
    'control.log.screenshot.changed': 'Change detected',
    'control.log.screenshot.unchanged': 'No change detected',
    'control.log.screenshot.emptySlot': 'No screenshot',
    'control.workspace.badge': 'Agent Workspace',
    'control.workspace.title.idle': 'Ready when you are',
    'control.workspace.title.running': 'Agent is actively working',
    'control.workspace.title.error': 'Runtime issue detected',
    'control.project.title': 'Project Brief',
    'control.project.appType': 'Target App',
    'control.project.appType.wechat': 'WeChat Desktop',
    'control.project.appType.wework': 'WeCom Desktop',
    'control.project.chat': 'Chat Path',
    'control.project.chat.empty': 'Pending setup',
    'control.project.chat.hint.custom': 'Runtime prefers the custom provider first',
    'control.project.character': 'Character Profile',
    'control.project.character.empty': 'Needs setup',
    'control.project.reference.pending': '',
    'control.ads.title': 'Ad Slots',
    'control.ads.subtitle': 'Supports up to three slots and hides automatically when empty.',
    'control.agentStatus.idle': 'Idle',
    'control.agentStatus.planning': 'Planning',
    'control.agentStatus.generating': 'Generating',
    'control.agentStatus.completed': 'Sent',
    'control.agentStatus.blocked': 'Not Generated',
    'control.agentStatus.error': 'Failed',
    'control.start.starting': 'Starting...',
    'control.stop.stopping': 'Stopping...',
    'floatingLog.title': 'Floating Logs',
    'floatingLog.cursorPosition': 'Pos: ',
    'floatingLog.caption': 'Keeps status and logs visible while minimized',
    'floatingLog.subtitle': 'When the main window is minimized, logs stay visible here on top.',
    'floatingLog.restore': 'Restore Main',
    'floatingLog.hide': 'Hide',

    'settings.vision': 'Vision',
    'settings.appType': 'App Type',
    'settings.mainTab.basic': 'Basic',
    'settings.mainTab.models': 'Model Config',
    'settings.mainTab.roles': 'Character Profile',
    'settings.mainTab.project': 'Project Info',
    'settings.basic.title': 'Basic Settings',
    'settings.basic.subtitle':
      'Choose one root directory first. All local data will then be organized under it by feature-specific subdirectories.',
    'settings.basic.dataRoot.label': 'Root Directory',
    'settings.basic.dataRoot.empty': 'Root directory is not set yet',
    'settings.basic.dataRoot.pick': 'Choose Root',
    'settings.basic.dataRoot.picking': 'Choosing...',
    'settings.basic.dataRoot.open': 'Open Root',
    'settings.basic.dataRoot.opening': 'Opening...',
    'settings.basic.dataRoot.saved': 'Root directory updated',
    'settings.basic.dataRoot.migrated': 'Root directory updated and existing data migrated',
    'settings.basic.dataRoot.pickFailed': 'Failed to choose root directory',
    'settings.basic.dataRoot.openFailed': 'Failed to open root directory',
    'settings.basic.dataRoot.migrationConfirm':
      'Existing local data was found in the current root directory. Do you want to migrate it to the new root directory as well?',
    'settings.basic.dataRoot.migrationSource': 'Current Root',
    'settings.basic.dataRoot.migrationItems': 'Migratable Items',
    'settings.basic.subTab.directory': 'Directory',
    'settings.basic.subTab.coordinates': 'Coordinates',
    'settings.basic.structure.title': 'Directory Layout',
    'settings.basic.structure.subtitle':
      'These folders are created under the root directory automatically, and each feature stores its own local data there.',
    'settings.basic.structure.storage': 'SQLite / Shared Storage',
    'settings.basic.structure.character': 'Character Profile Directory',
    'settings.basic.structure.threeView': 'Three-view Directory',
    'settings.basic.structure.providers': 'Provider Directory',
    'settings.basic.coordinates.title': 'Coordinate Settings',
    'settings.basic.coordinates.subtitle':
      'Fill in the actual positions from the current desktop app window for future fixed-point and area recognition.',
    'settings.basic.coordinates.hint':
      'The left sidebar uses single click points. Chat list, chat content, and output use four-corner coordinates. Leave fields empty if not configured yet.',
    'settings.basic.coordinates.field.x': 'X',
    'settings.basic.coordinates.field.y': 'Y',
    'settings.basic.coordinates.field.placeholder': 'For example 240',
    'settings.basic.coordinates.point.topLeft': 'Top Left',
    'settings.basic.coordinates.point.topRight': 'Top Right',
    'settings.basic.coordinates.point.bottomRight': 'Bottom Right',
    'settings.basic.coordinates.point.bottomLeft': 'Bottom Left',
    'settings.basic.coordinates.sidebar.title': 'Left Sidebar',
    'settings.basic.coordinates.sidebar.subtitle': 'Configure click points for the left entry area',
    'settings.basic.coordinates.sidebar.chat': 'Chat Point',
    'settings.basic.coordinates.sidebar.contacts': 'Contacts Point',
    'settings.basic.coordinates.chatList.title': 'Chat List',
    'settings.basic.coordinates.chatList.subtitle': 'Rectangular plane coordinates with four corner points',
    'settings.basic.coordinates.chatContent.title': 'Chat Content',
    'settings.basic.coordinates.chatContent.subtitle': 'Rectangular area, recommended as four corner points',
    'settings.basic.coordinates.output.title': 'Output Area',
    'settings.basic.coordinates.output.subtitle': 'Rectangular area, recommended as four corner points',
    'settings.basic.coordinates.save': 'Save Coordinates',
    'settings.basic.coordinates.saving': 'Saving...',
    'settings.basic.coordinates.saved': 'Coordinate settings saved',
    'settings.modelTab.vision': 'Vision',
    'settings.modelTab.chat': 'Chat',
    'settings.modelTab.image': 'Image',
    'settings.modelTab.video': 'Video',
    'settings.modelTab.audio': 'Audio',
    'settings.project.title': 'Project Info',
    'settings.project.subtitle':
      'This section explains the software origin, acknowledgements, licensing and compliance notes, and the main capabilities currently available.',
    'settings.project.source.title': 'Origin and Thanks',
    'settings.project.source.body':
      'This software is heavily derived from the upstream project SightFlow Desktop Agent. Many thanks to the original authors and contributors.',
    'settings.project.source.linkLabel':
      'Upstream repository: https://github.com/sightflow-dev/sightflow-desktop-agent',
    'settings.project.usage.title': 'Usage and Distribution Requirements',
    'settings.project.usage.body':
      'This project is licensed under AGPL-3.0. Any copying, modification, distribution, or network-facing deployment of related services should comply with AGPL-3.0 requirements, including retaining copyright and license notices and providing corresponding source code to recipients or service users.',
    'settings.project.license.title': 'License',
    'settings.project.license.body':
      'The root LICENSE file contains the official GNU Affero General Public License v3.0 (AGPL-3.0) text. It is a standard copyleft open-source license and does not impose personal-use-only or non-commercial restrictions.',
    'settings.project.compliance.title': 'Compliance Statement',
    'settings.project.compliance.body':
      'The repository also includes a separate COMPLIANCE.md file to express the project’s clear opposition to unlawful or abusive uses such as scams, money laundering, abusive traffic schemes, data theft, harassment, or unauthorized intrusion. That statement does not replace or modify the AGPL-3.0 license text.',
    'settings.project.derivative.title': 'Derivative and Copyright Notice',
    'settings.project.derivative.body':
      'When you create derivatives, redistribute the project, or deploy it as a network service, retain the existing copyright and license notices and make the complete corresponding source code available to the relevant recipients or service users as required by AGPL-3.0.',
    'settings.project.capabilities.title': 'What This Software Can Do',
    'settings.project.capabilities.subtitle':
      'The current release mainly serves as a desktop agent workspace and configuration hub for automation, chat, and multimodal capabilities.',
    'settings.project.capability.automation':
      'Use desktop vision, UI localization, and input control to automate actions in desktop apps such as WeChat and WeCom.',
    'settings.project.capability.chat':
      'Configure chat models, chat providers, and authentication paths for auto-reply, content generation, and intelligent conversation workflows.',
    'settings.project.capability.image':
      'Manage image, video, and audio model settings in advance to prepare for broader multimodal generation and media integrations.',
    'settings.project.capability.character':
      'Maintain a fixed character profile and three-view references to improve consistency for selfies, portraits, and character-centric image tasks.',
    'settings.project.capability.expandability':
      'Extend the app with custom providers so existing gateways, self-hosted services, or business workflows can plug into the desktop agent.',
    'settings.visionApiKey': 'Vision API Key',
    'settings.visionApiKey.placeholder': 'Enter your model API key',
    'settings.visionApiKey.hint':
      'Used for layout analysis, unread detection, UI localization, and the builtin chat provider',
    'settings.visionModel': 'Vision Model',
    'settings.model.kindHint.vision':
      'Used for desktop vision, UI localization, and multimodal analysis. Prefer models with image input support.',
    'settings.model.kindHint.chat':
      'Used by the default chat reply path. When no custom chat provider is installed, this model config is used first.',
    'settings.model.kindHint.image':
      'Stores image generation models from different vendors in advance, including selfie three-view reference rules.',
    'settings.model.kindHint.video':
      'Stores video generation services and character-consistency constraints for future runtime integrations.',
    'settings.model.kindHint.audio':
      'Stores transcription, speech synthesis, or audio understanding services for future reuse.',
    'settings.model.vendor': 'Vendor / Profile Name',
    'settings.model.vendor.placeholder': 'For example: OpenAI, Ark, Claude Gateway',
    'settings.model.apiKey': 'API Key',
    'settings.model.apiKey.placeholder': 'Enter the API key for this service',
    'settings.model.apiKey.hint.chat':
      'Default chat model settings. When no custom provider is installed, the runtime uses this service directly.',
    'settings.model.apiKey.hint.image':
      'Used for image generation or reference-image processing services.',
    'settings.model.apiKey.hint.video':
      'Used for video generation, image-to-video, or character video consistency pipelines.',
    'settings.model.apiKey.hint.audio':
      'Used for speech recognition, TTS, or audio understanding services.',
    'settings.passwordVisibility.show': 'Show key',
    'settings.passwordVisibility.hide': 'Hide key',
    'settings.model.models': 'Candidate Models',
    'settings.model.models.hint':
      'Maintain request IDs and display names here. Runtime calls use the request ID, while the display name is only for UI presentation.',
    'settings.model.models.column.modelId': 'Request ID',
    'settings.model.models.column.displayName': 'Display Name',
    'settings.model.models.placeholder.modelId': 'For example gpt-4.1-mini',
    'settings.model.models.placeholder.displayName': 'For example GPT-4.1 Mini',
    'settings.model.models.add': 'Add Model',
    'settings.model.models.remove': 'Remove',
    'settings.model.defaultModel': 'Default Model',
    'settings.model.defaultModel.placeholder': 'Enter the default model for this capability',
    'settings.model.defaultModel.hint':
      'The default model is used first at runtime. It is also appended to the candidate list automatically on save.',
    'settings.model.defaultHint.vision':
      'A default example model name is prefilled and can be replaced with your actual vendor model.',
    'settings.model.baseUrl': 'Base URL',
    'settings.model.baseUrl.placeholder': 'Enter the base URL or full endpoint',
    'settings.model.baseUrl.fullEndpoint': 'Full URL',
    'settings.model.baseUrl.hint.chat':
      'Supports OpenAI-compatible, Anthropic, Gemini, and custom gateway endpoints.',
    'settings.model.baseUrl.hint.image':
      'Use the image generation gateway, editing endpoint, or another media-compatible base URL.',
    'settings.model.baseUrl.hint.video':
      'Use the video generation, image-to-video, or media orchestration endpoint.',
    'settings.model.baseUrl.hint.audio':
      'Use the transcription, speech synthesis, or audio understanding endpoint.',
    'settings.model.protocol': 'Protocol',
    'settings.model.protocol.hint.image':
      'For gpt-image-* models or OpenAI Images compatible gateways, choose OpenAI Images /images instead of /chat/completions.',
    'settings.model.protocol.hint.video':
      'Stores common video-generation or media-gateway protocols for later runtime reuse.',
    'settings.model.protocol.hint.audio':
      'Stores audio protocols now for later voice capability integrations.',
    'settings.model.protocol.option.openaiImages': 'OpenAI Images',
    'settings.model.protocol.option.openaiAudioTranscriptions': 'OpenAI Audio Transcriptions',
    'settings.model.protocol.option.openaiAudioSpeech': 'OpenAI Audio Speech',
    'settings.model.protocol.option.customMedia': 'Custom Media HTTP API',
    'settings.model.authMode': 'Auth Mode',
    'settings.model.save': 'Save Model Config',
    'settings.model.saved': 'Model config saved',
    'settings.model.futureHint':
      'This release wires Vision and Chat into the runtime now; Image, Video, and Audio configs are saved for upcoming capability integrations.',
    'settings.model.futureTitle': 'Integration Note',
    'settings.model.test.hint':
      'Online testing currently supports text protocols and OpenAI Images. Save unsupported media protocols first.',
    'settings.model.test.unsupported':
      'This protocol does not support online testing yet. Save the config first.',
    'settings.model.validation.apiKey': 'Please enter the API key first',
    'settings.model.validation.baseUrl': 'Please enter the service URL first',
    'settings.model.validation.defaultModel': 'Please enter the default model first',
    'settings.model.selfieReference.title': 'Selfie Three-View Policy',
    'settings.model.selfieReference.hint':
      'For image and video generation: when the user asks for selfies, casual portraits, or realistic close-ups, trigger character three-view references first.',
    'settings.model.selfieReference.enabled':
      'Enable automatic "selfie -> character three-view" policy',
    'settings.model.selfieReference.keywords': 'Trigger Keywords',
    'settings.model.selfieReference.keywords.placeholder':
      'One keyword per line, for example\\nselfie\\nportrait\\nphoto of me',
    'settings.model.selfieReference.instruction': 'Extra Instruction',
    'settings.model.selfieReference.instruction.placeholder':
      'Describe how character three-view references should be applied after the trigger',
    'settings.visionProtocol': 'Protocol',
    'settings.visionProtocol.hint':
      'Auto-detect by default; manually select it for custom gateways or non-OpenAI protocols',
    'settings.visionProtocol.option.auto': 'Auto Detect',
    'settings.visionProtocol.option.openai': 'OpenAI-compatible',
    'settings.visionProtocol.option.openaiResponses': 'OpenAI Responses',
    'settings.visionProtocol.option.anthropic': 'Anthropic Messages',
    'settings.visionProtocol.option.gemini': 'Gemini generateContent',
    'settings.visionBaseUrl': 'Vision Base URL',
    'settings.visionBaseUrl.hint':
      'Accepts a base URL or full endpoint; turn on "Full URL" if the value already ends with /chat/completions or /responses',
    'settings.visionAuthMode': 'Auth Mode',
    'settings.visionAuthMode.hint':
      'Auto-detect by default; Azure OpenAI often uses api-key, Anthropic uses x-api-key, and Gemini uses x-goog-api-key',
    'settings.visionAuthMode.option.auto': 'Auto Detect',
    'settings.visionAuthMode.option.bearer': 'Authorization: Bearer <key>',
    'settings.visionAuthMode.option.authorization': 'Authorization: <key>',
    'settings.visionAuthMode.option.xApiKey': 'x-api-key: <key>',
    'settings.visionAuthMode.option.apiKey': 'api-key: <key>',
    'settings.visionAuthMode.option.xGoogApiKey': 'x-goog-api-key: <key>',
    'settings.testConnection': 'Test Connection',
    'settings.testConnection.testing': 'Testing...',
    'settings.testConnection.success': 'Connection OK',
    'settings.testConnection.fail': 'Connection Failed',
    'settings.saveVision': 'Save Vision',
    'settings.saved': 'Settings saved',
    'settings.chatProvider': 'Chat Provider',
    'settings.providerManifest': 'Manifest URL',
    'settings.providerManifest.placeholder': 'Enter manifest.json URL or file:// path',
    'settings.providerManifest.required': 'Manifest URL is required',
    'settings.providerInstall': 'Install / Update Provider',
    'settings.providerInstall.installing': 'Installing...',
    'settings.providerInstall.success': 'Provider installed',
    'settings.providerInstall.failed': 'Provider install failed',
    'settings.providerInstall.required': 'Please install a chat provider first',
    'settings.providerInstalled': 'Installed Provider',
    'settings.providerBuiltin.hint':
      'The builtin chat provider is used by default and shares the chat model address, protocol, and auth mode above. To switch to a custom provider, install one from a manifest URL.',
    'settings.providerAdvanced.hint':
      'When no custom provider is installed, the app uses the chat model config above. After installation, the custom provider takes precedence at runtime.',
    'settings.providerAdvanced.empty':
      'No custom chat provider installed. You can use the default chat model config above directly.',
    'settings.provider.save': 'Save Provider Config',
    'settings.provider.saved': 'Provider config saved',
    'settings.providerField.required': 'Missing required field',
    'settings.character.hint':
      'This tab stores one fixed character profile, not per-model system prompts. Requests like "send your photo" or "selfie" use this profile together with local three-view references for image generation.',
    'settings.character.name': 'Name',
    'settings.character.gender': 'Gender',
    'settings.character.birthDate': 'Birth Date',
    'settings.character.birthDate.yearPlaceholder': 'Year',
    'settings.character.birthDate.monthPlaceholder': 'Month',
    'settings.character.skinTone': 'Skin Tone',
    'settings.character.ethnicity': 'Ethnicity',
    'settings.character.heightCm': 'Height (cm)',
    'settings.character.weightKg': 'Weight (kg)',
    'settings.character.waistCm': 'Waist (cm)',
    'settings.character.hairDescription': 'Hair Description',
    'settings.character.voiceDescription': 'Voice Description',
    'settings.character.additionalDetails': 'Additional Character Details',
    'settings.character.additionalDetails.hint':
      'Use this field for face shape, eyes, nose bridge, lips, body posture, vibe, outfits, accessories, and other traits that matter for image consistency.',
    'settings.character.placeholder.name': 'For example: Lina',
    'settings.character.placeholder.skinTone': 'For example: fair, natural, wheat, tan',
    'settings.character.placeholder.ethnicity': 'For example: East Asian, mixed, Latina',
    'settings.character.placeholder.heightCm': 'For example: 168',
    'settings.character.placeholder.weightKg': 'For example: 50',
    'settings.character.placeholder.waistCm': 'For example: 64',
    'settings.character.placeholder.hairDescription':
      'For example: long straight black hair with soft bangs',
    'settings.character.placeholder.voiceDescription':
      'For example: warm voice, medium pace, slightly husky',
    'settings.character.placeholder.additionalDetails':
      'Add face shape, makeup, proportions, favorite outfits, shoes, jewelry, hair accessories, and other stable traits.',
    'settings.character.gender.option.empty': 'Select',
    'settings.character.gender.option.female': 'Female',
    'settings.character.gender.option.male': 'Male',
    'settings.character.gender.option.nonbinary': 'Non-binary',
    'settings.character.reference.title': 'Three-View References',
    'settings.character.reference.hint':
      'Upload front, side, and back references. Files are copied into a local directory and used first for selfie-style image requests.',
    'settings.character.reference.storagePath': 'Local Storage Directory',
    'settings.character.reference.storageEmpty': 'Local directory not initialized yet',
    'settings.character.reference.openDirectory': 'Open Directory',
    'settings.character.reference.opening': 'Opening...',
    'settings.character.reference.openFailed': 'Failed to open directory',
    'settings.character.reference.single': 'Three-View Composite',
    'settings.character.reference.singleHint':
      'Upload one 16:9 composite image. Prefer equal-width front, side, and back sections from left to right.',
    'settings.character.reference.front': 'Front View',
    'settings.character.reference.side': 'Side View',
    'settings.character.reference.back': 'Back View',
    'settings.character.reference.frontHint':
      'Use a clear front-facing photo with natural lighting.',
    'settings.character.reference.sideHint':
      'Keep the side profile, hair outline, and nose bridge visible.',
    'settings.character.reference.backHint':
      'Keep the back hair shape, shoulder line, and posture visible.',
    'settings.character.reference.upload': 'Upload',
    'settings.character.reference.replace': 'Replace',
    'settings.character.reference.uploading': 'Working...',
    'settings.character.reference.clear': 'Clear',
    'settings.character.reference.reveal': 'Show File',
    'settings.character.reference.previewFailed':
      'Preview failed to load. Open the file location to inspect the original image.',
    'settings.character.reference.notUploaded': 'Not uploaded yet',
    'settings.character.reference.uploaded':
      'Reference image updated. Remember to save the character profile.',
    'settings.character.reference.uploadFailed': 'Failed to upload reference image',
    'settings.character.reference.cleared':
      'Reference image cleared. Remember to save the character profile.',
    'settings.character.reference.clearFailed': 'Failed to clear reference image',
    'settings.character.reference.revealFailed': 'Failed to show file location',
    'settings.character.save': 'Save Character Profile',
    'settings.character.saved': 'Character profile saved',
    'settings.roles.hint':
      'Role settings store system prompts for each capability. The chat role is used by the default chat model now; the others are stored for upcoming capability integrations.',
    'settings.roles.chat': 'Chat Role Prompt',
    'settings.roles.vision': 'Vision Role Prompt',
    'settings.roles.image': 'Image Role Prompt',
    'settings.roles.video': 'Video Role Prompt',
    'settings.roles.audio': 'Audio Role Prompt',
    'settings.roles.save': 'Save Role Config',
    'settings.roles.saved': 'Role config saved',
    'settings.roles.placeholder.chat':
      'For example: You are a natural, safe, anti-loop chat assistant...',
    'settings.roles.placeholder.vision':
      'For example: You are a strict desktop vision assistant focused on precise UI grounding...',
    'settings.roles.placeholder.image':
      'For example: You handle image generation with strong identity consistency and style control...',
    'settings.roles.placeholder.video':
      'For example: You handle video generation with stable identity, motion continuity, and camera logic...',
    'settings.roles.placeholder.audio':
      'For example: You handle audio understanding and speech output with clear tone and accuracy...',
    'settings.saveFailed': 'Save failed. Please try again.',

    'settings.general': 'General',
    'settings.language': 'Language',

    'toast.engineStarted': 'Engine started',
    'toast.engineStopped': 'Engine stopped',
    'toast.startFailed': 'Failed to start'
  }
} as const

type TranslationKey = keyof (typeof translations)['zh']

let currentLocale: Locale = 'zh'

export function setLocale(locale: Locale): void {
  currentLocale = locale
}

export function getLocale(): Locale {
  return currentLocale
}

export function t(key: TranslationKey): string {
  const localeValue = translations[currentLocale]?.[key]
  if (localeValue !== undefined) {
    return localeValue
  }

  const zhValue = translations.zh[key]
  if (zhValue !== undefined) {
    return zhValue
  }

  return key
}

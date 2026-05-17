# HIMind

HIMind 是一个基于 Electron 的桌面端智能对话代理项目，结合视觉语言模型（VLM）与 RPA 能力，实现“看懂聊天界面、生成回复内容、定位并执行界面操作”的完整闭环。

项目当前内置了一个默认聊天 Provider，用于处理聊天截图分析与回复生成；视觉定位能力仍由应用内置模型配置负责。两者可以共享 API Key、服务地址、协议和鉴权方式。

## 项目简介

本项目的核心思路是把聊天自动化拆成两部分：

1. **视觉理解与界面定位**：基于屏幕截图识别聊天界面和 UI 控件位置。
2. **回复生成与策略控制**：基于聊天截图、上下文和规则生成自然回复，并支持跳过、报错、思考中等事件回传。

这种拆分方式既方便快速落地，也方便后续按业务需要替换聊天模型或扩展自定义 Provider。

## 核心能力

- **聊天截图分析**：读取聊天窗口截图，识别当前对话内容。
- **智能回复生成**：调用大语言模型生成自然回复文本。
- **纯视觉 RPA 驱动**：通过模型返回的坐标执行点击等界面操作。
- **Provider 插拔扩展**：支持通过独立 `manifest.json` 和 bundle 文件接入外部聊天能力。
- **多协议兼容**：可接入 OpenAI 兼容接口，也可适配其他兼容服务。
- **防止自循环对话**：内置针对自动回复场景的基础保护逻辑。

## 典型应用场景

基于“聊天截图分析 + 文本回复生成 + 视觉定位点击”的组合能力，本项目可以在合法合规、获得授权且符合平台规则的前提下，应用于以下场景：

1. **微信智能客服**：自动识别客户咨询、售后问题、商品问询等消息内容，生成更自然的客服回复草稿，用于提升首响效率与接待一致性。
2. **角色扮演 / 人设聊天**：结合预设人设、语气风格、背景设定生成更贴合角色的回复，适用于虚拟角色互动、IP 账号运营、陪伴式对话等场景。
3. **私域运营辅助**：面向社群、朋友圈导流、老客维护等场景，对常见问题、活动通知、用户跟进话术进行半自动处理，降低重复劳动。
4. **销售线索初筛**：根据用户提问内容自动判断意向方向，生成标准化回复，并在必要时提示人工介入，帮助提升转化跟进效率。
5. **企业内部问答助手**：用于内部 IM 场景中的流程咨询、制度答疑、值班消息回复等，减少高频重复沟通成本。

如果你需要更强的行业适配能力，也可以基于自定义聊天 Provider 接入专属知识库、固定话术模板或业务工作流。

## 工作方式

项目整体流程可以概括为：

1. 捕获当前聊天窗口截图。
2. 调用视觉能力识别界面元素和聊天状态。
3. 将截图与上下文交给聊天 Provider。
4. Provider 返回 `reply_text`、`skip`、`thinking` 或 `error` 等事件。
5. 桌面端根据结果决定是否执行回复发送与后续 RPA 操作。

## AI 模型配置

本项目依赖大语言模型与视觉模型协同驱动 RPA。

### SK Key 的用途

1. **智能对话回复**：模型分析聊天界面截图并生成自然回复内容。
2. **VLM 视觉定位引导**：模型识别屏幕上的 UI 控件并返回操作坐标，用于驱动纯视觉 RPA 流程。

### 如何配置

1. 准备好要接入的模型服务 API Key。
2. 启动项目后，进入应用内的**设置（Settings）**页面。
3. 填入 API Key、模型名、服务地址。
4. 如果不是 OpenAI 兼容接口，还可以额外选择对应的协议和鉴权方式。
5. 默认 Base URL 为 `https://api.openai.com/v1`；如果接入其他兼容服务，替换为对应地址即可。

## 聊天 Provider

本项目桌面端把“截图分析并生成回复”的聊天能力抽象为独立 Provider。Provider 通过 `manifest.json` 声明配置结构，通过 bundle 入口接收聊天截图，并返回 `reply_text`、`skip`、`error` 等事件。

### 接入说明

外部接入文档见：[聊天 Provider 接入文档](./docs/provider.md)。

### 内置 Provider 示例

当前仓库内置了一个默认聊天 Provider 示例：

```text
resources/providers/bundled-chat-provider/manifest.json
resources/providers/bundled-chat-provider/provider.bundle.js
```

## 快速开始

### 1. 安装依赖

```bash
npm install
```

### 2. 本地开发运行

```bash
npm run dev
```

启动后，应用会打开主界面。首次测试前，请先在设置页填入接口密钥和模型配置。

## 常用命令

```bash
# 本地开发
npm run dev

# 类型检查
npm run typecheck

# 代码检查
npm run lint

# 构建应用
npm run build

# 构建 Windows 版本
npm run build:win

# 构建 macOS 版本
npm run build:mac

# 构建 Linux 版本
npm run build:linux
```

## 开发环境推荐配置

- [VSCode](https://code.visualstudio.com/)
- [ESLint](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint)
- [Prettier](https://marketplace.visualstudio.com/items?itemName=esbenp.prettier-vscode)

## 授权协议

本仓库采用 [`GNU Affero General Public License v3.0`](./LICENSE)（`AGPL-3.0`）。

`AGPL-3.0` 是标准 copyleft 开源协议。对复制、修改、分发以及通过网络向用户提供服务的场景，需遵守其关于保留版权与许可证声明、提供对应源码等要求。

请注意：`AGPL-3.0` 本身**不包含非商业限制**。

## 合规声明

仓库同时附带独立的 [`COMPLIANCE.md`](./COMPLIANCE.md) 作为合规声明与使用提醒。

该声明用于表达项目对诈骗、洗钱、黑灰产引流、数据窃取、恶意骚扰、未授权入侵等违法违规用途的明确反对立场，并说明项目维护者可以拒绝为此类用途提供支持。

`COMPLIANCE.md` 不替代、也不修改 `AGPL-3.0` 正文；具体许可条件仍以 `LICENSE` 为准。

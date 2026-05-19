import { RPADevice } from './rpa-device'
import type { ClickActionResult } from './device'
import { clearLayoutCache, getInputAreaFromCache, getLayoutCache } from './rpa/vision-utils'
import { ChannelContext, ChannelSession, ProviderEvent, SessionEvent } from './session-types'

export interface WeChatChannelState {
  searchInputBox: { bbox: [number, number, number, number]; coordinates: [number, number] } | null
  messageInputArea: { bbox: [number, number, number, number]; coordinates: [number, number] } | null
  chatEntranceArea: { bbox: [number, number, number, number]; coordinates: [number, number] } | null
  firstContact: { bbox: [number, number, number, number]; coordinates: [number, number] } | null
  chatMainArea: { bbox: [number, number, number, number]; coordinates: [number, number] } | null
  latestChatBaseline: number | null
  measuredAt: number | null
}

export function createInitialWeChatChannelState(): WeChatChannelState {
  return {
    searchInputBox: null,
    messageInputArea: null,
    chatEntranceArea: null,
    firstContact: null,
    chatMainArea: null,
    latestChatBaseline: null,
    measuredAt: null
  }
}

export class WeChatChannelSession implements ChannelSession<WeChatChannelState> {
  private readonly retryDelayMs = 5000
  private readonly detectFailureDelayMs = 2000
  private consecutiveUnreadFailures = 0

  constructor(private readonly device: RPADevice) {}

  async onStart(ctx: ChannelContext<WeChatChannelState>): Promise<void> {
    this.device.setAppType(ctx.appType)
    this.device.resumePendingActions()
    this.device.clearChatBaseline()
    this.consecutiveUnreadFailures = 0
    this.resetState(ctx.state)
    ctx.host.enqueue({ type: 'bootstrap' })
  }

  async onStop(ctx: ChannelContext<WeChatChannelState>): Promise<void> {
    this.device.cancelPendingActions('runtime_stop')
    this.device.clearChatBaseline()
    this.consecutiveUnreadFailures = 0
    clearLayoutCache(ctx.appType)
    this.resetState(ctx.state)
  }

  async onEvent(event: SessionEvent, ctx: ChannelContext<WeChatChannelState>): Promise<void> {
    this.device.setAppType(ctx.appType)

    switch (event.type) {
      case 'bootstrap': {
        ctx.host.log('thinking', '正在识别聊天窗口布局...')
        const result = await this.device.measureLayout()
        if (!ctx.host.isRunning()) return

        if (!result.success) {
          ctx.host.log('error', `${result.error || '界面识别失败'}，引擎无法启动`)
          await ctx.host.stopSession('bootstrap_failed')
          return
        }

        this.syncStateFromCache(ctx)
        ctx.host.log('thinking', '聊天窗口识别完成')
        ctx.host.enqueue({ type: 'observe_chat' })
        break
      }

      case 'observe_chat': {
        await this.setCurrentChatObservationBaseline(ctx)
        if (!ctx.host.isRunning()) return
        const screenshot = await this.device.screenshot()
        if (!ctx.host.isRunning()) return
        this.syncStateFromCache(ctx)
        void this.forwardProviderEvents(screenshot, ctx)
        break
      }

      case 'provider.thinking':
        ctx.host.log('thinking', event.content, 'agent')
        break

      case 'provider.reply_text':
        if (await this.hasCurrentChatChangedSinceObservation(ctx, '发送文本前')) {
          ctx.host.enqueue({ type: 'observe_chat' })
          break
        }
        if (!ctx.host.isRunning()) return
        ctx.host.log('thinking', '已生成回复，准备发送文本消息')
        try {
          await this.device.sendMessage(event.content)
          if (!ctx.host.isRunning()) return
        } catch (error: unknown) {
          if (!ctx.host.isRunning()) return
          ctx.host.log('error', `发送文本失败：${this.toErrorMessage(error)}`, 'agent')
          ctx.host.enqueue({
            type: 'wait_retry',
            reason: 'send_failed',
            delayMs: 2000
          })
          break
        }
        ctx.host.log('reply', event.content, 'agent')
        await this.setCurrentChatObservationBaseline(ctx)
        ctx.host.log('thinking', '当前会话回复完成，先等待当前窗口新消息，再处理其他未读')
        ctx.host.schedule({ type: 'check_unread' }, 900)
        break

      case 'provider.reply_image':
        if (await this.hasCurrentChatChangedSinceObservation(ctx, '发送图片前')) {
          ctx.host.enqueue({ type: 'observe_chat' })
          break
        }
        if (!ctx.host.isRunning()) return
        try {
          await this.device.sendImage(event.imagePath, event.caption)
          if (!ctx.host.isRunning()) return
        } catch (error: unknown) {
          if (!ctx.host.isRunning()) return
          ctx.host.log('error', `发送图片失败：${this.toErrorMessage(error)}`, 'agent')
          ctx.host.enqueue({
            type: 'wait_retry',
            reason: 'send_failed',
            delayMs: 2000
          })
          break
        }
        ctx.host.log(
          'reply',
          event.caption?.trim()
            ? `已发送图片并附带文案：${event.caption.trim()}`
            : '已发送生成图片',
          'agent'
        )
        await this.setCurrentChatObservationBaseline(ctx)
        ctx.host.log('thinking', '当前会话图片回复完成，先等待当前窗口新消息，再处理其他未读')
        ctx.host.schedule({ type: 'check_unread' }, 1200)
        break

      case 'provider.skip':
        if (await this.hasCurrentChatChangedSinceObservation(ctx, '切换其他会话前')) {
          ctx.host.enqueue({ type: 'observe_chat' })
          break
        }
        if (!ctx.host.isRunning()) return
        ctx.host.log('skip', '会话已打开，但本轮无需回复', 'agent')
        ctx.host.enqueue({ type: 'check_unread' })
        break

      case 'provider.error':
        ctx.host.log('error', `回复服务异常：${event.error}`, 'agent')
        ctx.host.enqueue({
          type: 'wait_retry',
          reason: 'provider_error',
          delayMs: this.retryDelayMs
        })
        break

      case 'check_unread': {
        // 先查左侧聊天入口红点。只要聊天气泡有未读，就必须先进入聊天列表，不能被右侧聊天区 diff 截走。
        const unreadResult = await this.device.hasUnreadMessage({
          bypassScreenshotCache: true
        })
        if (!ctx.host.isRunning()) return
        if (!unreadResult.success) {
          ctx.host.log('error', `未读检测失败：${unreadResult.error || '未知错误'}`)
          ctx.host.enqueue({
            type: 'wait_retry',
            reason: 'unread_detect_failed',
            delayMs: this.detectFailureDelayMs
          })
          break
        }

        if (!unreadResult.hasUnread) {
          const diffResult = await this.device.hasChatAreaChanged()
          if (!ctx.host.isRunning()) return
          if (diffResult.hasDiff) {
            ctx.host.log('thinking', '左侧聊天入口无未读红点，检测到当前对话有新消息')
            ctx.host.enqueue({ type: 'observe_chat' })
            break
          }

          ctx.host.enqueue({
            type: 'wait_retry',
            reason: 'no_unread',
            delayMs: this.retryDelayMs
          })
          break
        }

        if (this.resolveConfiguredChatEntranceCoords()) {
          ctx.host.log('thinking', '检测到未读消息，准备按配置聊天坐标切换到聊天列表')
        } else {
          ctx.host.log('thinking', '检测到未读消息，但未配置聊天坐标，本轮暂不切换聊天列表')
        }

        const openResult = await this.tryOpenUnreadConversation(ctx)
        if (!ctx.host.isRunning()) return
        if (openResult === 'opened') {
          ctx.host.log('thinking', '未读会话打开成功，进入会话观察')
          ctx.host.enqueue({ type: 'observe_chat' })
          break
        }

        if (openResult === 'open_failed') {
          ctx.host.log('skip', '点击未读联系人后未检测到会话切换，等待下一轮')
        }

        ctx.host.enqueue({
          type: 'wait_retry',
          reason: openResult,
          delayMs: this.retryDelayMs
        })
        break
      }

      case 'wait_retry':
        if (!ctx.host.isRunning()) return
        ctx.host.log('skip', '等待下一轮未读检测')
        ctx.host.schedule(
          event.reason === 'provider_error' || event.reason === 'send_failed'
            ? { type: 'observe_chat' }
            : { type: 'check_unread' },
          event.delayMs ?? this.retryDelayMs
        )
        break
    }
  }

  private async forwardProviderEvents(
    screenshot: string,
    ctx: ChannelContext<WeChatChannelState>
  ): Promise<void> {
    try {
      for await (const event of ctx.host.runProvider({
        screenshot,
        appType: ctx.appType
      })) {
        if (!ctx.host.isRunning()) break

        const sessionEvent = this.mapProviderEvent(event)
        if (sessionEvent) {
          ctx.host.enqueue(sessionEvent)
        }
      }
    } catch (error: any) {
      ctx.host.enqueue({
        type: 'provider.error',
        error: error?.message || String(error)
      })
    }
  }

  private mapProviderEvent(event: ProviderEvent): SessionEvent | null {
    switch (event.type) {
      case 'thinking':
        return { type: 'provider.thinking', content: event.content }
      case 'reply_text':
        return { type: 'provider.reply_text', content: event.content }
      case 'reply_image':
        return {
          type: 'provider.reply_image',
          imagePath: event.imagePath,
          caption: event.caption
        }
      case 'skip':
        return { type: 'provider.skip' }
      case 'error':
        return { type: 'provider.error', error: event.error }
      default:
        return null
    }
  }

  private syncStateFromCache(ctx: ChannelContext<WeChatChannelState>): void {
    const cache = getLayoutCache(ctx.appType)
    ctx.state.searchInputBox = cache?.searchInputBox || null
    ctx.state.chatEntranceArea = cache?.chatEntranceArea || null
    ctx.state.firstContact = cache?.firstContact || null
    ctx.state.chatMainArea = cache?.chatMainArea || null
    ctx.state.messageInputArea = getInputAreaFromCache(ctx.appType)
    ctx.state.measuredAt = Date.now()
  }

  private resetState(state: WeChatChannelState): void {
    state.searchInputBox = null
    state.messageInputArea = null
    state.chatEntranceArea = null
    state.firstContact = null
    state.chatMainArea = null
    state.latestChatBaseline = null
    state.measuredAt = null
  }

  private async setCurrentChatObservationBaseline(
    ctx: ChannelContext<WeChatChannelState>
  ): Promise<void> {
    const baselineSet = await this.device.setChatBaseline()
    if (baselineSet) {
      ctx.state.latestChatBaseline = Date.now()
      return
    }

    ctx.state.latestChatBaseline = null
    ctx.host.log('thinking', '当前会话基线建立失败，本轮仍继续观察')
  }

  private async hasCurrentChatChangedSinceObservation(
    ctx: ChannelContext<WeChatChannelState>,
    actionLabel: string
  ): Promise<boolean> {
    const diffResult = await this.device.hasChatAreaChanged()
    if (!diffResult.hasBaseline) {
      return false
    }

    if (!diffResult.hasDiff) {
      return false
    }

    ctx.host.log('thinking', `${actionLabel}检测到当前聊天又有变化，丢弃旧规划并继续处理当前窗口`)
    return true
  }

  /**
   * 未读会话切换入口。
   * 先刷新右侧聊天区基线，避免“点击聊天入口”产生的旧 diff 被误判为联系人已切换成功。
   */
  private async tryOpenUnreadConversation(
    ctx: ChannelContext<WeChatChannelState>
  ): Promise<'opened' | 'contact_not_ready' | 'open_failed'> {
    const configuredChatCoords = this.resolveConfiguredChatEntranceCoords()
    const chatListReady = await this.activateChatListBeforeUnreadScan(ctx)
    if (!ctx.host.isRunning()) return 'contact_not_ready'
    if (!chatListReady) {
      return 'contact_not_ready'
    }

    const baselineStatus = await this.device.hasChatAreaChanged()
    ctx.host.log(
      'thinking',
      `准备打开未读会话（baseline=${baselineStatus.hasBaseline ? '已存在' : '缺失'}，hasDiff=${baselineStatus.hasDiff}，聊天坐标=${configuredChatCoords ? `${configuredChatCoords[0]},${configuredChatCoords[1]}` : '未配置'}）`
    )
    if (baselineStatus.hasDiff) {
      ctx.host.log(
        'thinking',
        '切换聊天入口后右侧区域已有变化，先刷新切换基线，避免旧 diff 误判联系人已打开'
      )
    }
    const baselineReady = await this.device.setChatBaseline()
    ctx.host.log(
      'thinking',
      baselineReady
        ? '已刷新未读切换基线，准备点击未读会话'
        : '刷新未读切换基线失败，本轮暂不切换未读会话'
    )
    if (!baselineReady) {
      ctx.host.log('skip', '右侧聊天区基线不可用，暂不点击未读会话，避免红点被清掉后无法确认切换')
      return 'contact_not_ready'
    }

    let contactResult = await this.device.isChatContactUnread({
      forceRefresh: true,
      bypassScreenshotCache: true
    })
    if (!ctx.host.isRunning()) return 'contact_not_ready'

    if (!contactResult.success) {
      ctx.host.log('error', `联系人未读检测失败：${contactResult.error || '未知错误'}`)
    }

    if (contactResult.isUnread && contactResult.firstContactCoords) {
      return await this.openUnreadConversation(ctx, contactResult.firstContactCoords)
    }

    if (!contactResult.isUnread) {
      if (configuredChatCoords) {
        ctx.host.log(
          'thinking',
          `当前列表未直接命中未读，按配置聊天坐标重新切换（${configuredChatCoords[0]},${configuredChatCoords[1]}）`
        )
        await this.clickConfiguredChatEntrance(configuredChatCoords)
        if (!ctx.host.isRunning()) return 'contact_not_ready'
        await this.sleep(550 + Math.random() * 250)
        if (!ctx.host.isRunning()) return 'contact_not_ready'
        this.device.clearUnreadCache()
      } else {
        ctx.host.log('thinking', '未配置聊天坐标，尝试刷新当前列表检测')
        await this.sleep(350)
        if (!ctx.host.isRunning()) return 'contact_not_ready'
      }

      contactResult = await this.device.isChatContactUnread({
        forceRefresh: true,
        bypassScreenshotCache: true
      })
      if (!ctx.host.isRunning()) return 'contact_not_ready'

      if (!contactResult.success) {
        ctx.host.log('error', `刷新后联系人未读检测失败：${contactResult.error || '未知错误'}`)
      }

      if (contactResult.isUnread && contactResult.firstContactCoords) {
        return await this.openUnreadConversation(ctx, contactResult.firstContactCoords)
      }
    }

    if (!contactResult.isUnread) {
      this.consecutiveUnreadFailures += 1

      if (this.consecutiveUnreadFailures >= 2) {
        ctx.host.log(
          'thinking',
          `连续 ${this.consecutiveUnreadFailures} 次检测失败，正在重置未读识别状态`
        )
        this.device.clearUnreadCache()
        await this.sleep(650)

        if (configuredChatCoords) {
          await this.clickConfiguredChatEntrance(configuredChatCoords)
          if (!ctx.host.isRunning()) return 'contact_not_ready'
          await this.sleep(500 + Math.random() * 200)
          if (!ctx.host.isRunning()) return 'contact_not_ready'
        }

        contactResult = await this.device.isChatContactUnread({
          forceRefresh: true,
          bypassScreenshotCache: true
        })
        if (!ctx.host.isRunning()) return 'contact_not_ready'

        if (contactResult.success && contactResult.isUnread && contactResult.firstContactCoords) {
          this.consecutiveUnreadFailures = 0
          return await this.openUnreadConversation(ctx, contactResult.firstContactCoords)
        }

        ctx.host.log('skip', '重置后仍未成功定位可见未读会话，等待下一轮')
        return 'contact_not_ready'
      }

      ctx.host.log(
        'skip',
        `会话切换检测失败（第 ${this.consecutiveUnreadFailures} 次），等待下一轮`
      )
      return 'contact_not_ready'
    }

    this.consecutiveUnreadFailures = 0

    if (!contactResult.firstContactCoords) {
      ctx.host.log('skip', '未找到联系人位置，等待下一轮')
      return 'contact_not_ready'
    }

    return await this.openUnreadConversation(ctx, contactResult.firstContactCoords)
  }

  /**
   * 打开未读会话前，必须先切到微信左侧“聊天”入口。
   * 第一次点击会话行会让红点消失，所以真正的补点只能发生在会话行原位置；进入聊天列表这一步必须在此之前完成。
   */
  private async activateChatListBeforeUnreadScan(
    ctx: ChannelContext<WeChatChannelState>
  ): Promise<boolean> {
    const entranceCoords = this.resolveConfiguredChatEntranceCoords()
    if (!entranceCoords) {
      ctx.host.log('skip', '未配置聊天坐标，暂不切换聊天列表，等待下一轮')
      this.device.clearUnreadCache()
      return false
    }

    ctx.host.log(
      'thinking',
      `先按配置切换到聊天列表入口（点击坐标=${entranceCoords[0]},${entranceCoords[1]}），再识别未读会话`
    )
    const clickResult = await this.clickConfiguredChatEntrance(entranceCoords)
    if (!ctx.host.isRunning()) return false

    await this.sleep(260 + Math.random() * 160)
    if (!ctx.host.isRunning()) return false

    const selectedResult = await this.device.isChatEntranceSelected(entranceCoords, {
      bypassScreenshotCache: true
    })
    if (!ctx.host.isRunning()) return false

    if (!selectedResult.success) {
      const errorMessage = selectedResult.error || '未知错误'
      ctx.host.log(
        'error',
        `聊天入口点击后选中态识别失败（坐标=${entranceCoords[0]},${entranceCoords[1]}，click=${this.formatClickActionResult(clickResult)}）：${errorMessage}，已停止引擎`
      )
      this.device.clearUnreadCache()
      await ctx.host.stopSession('chat_entrance_unverified')
      return false
    }

    if (!selectedResult.isSelected) {
      const greenText =
        selectedResult.greenPercentage === undefined
          ? 'unknown'
          : `${selectedResult.greenPercentage.toFixed(2)}%`
      ctx.host.log(
        'error',
        `聊天入口点击后未变为绿色选中态（坐标=${entranceCoords[0]},${entranceCoords[1]}，green=${greenText}，click=${this.formatClickActionResult(clickResult)}），已停止引擎`
      )
      this.device.clearUnreadCache()
      await ctx.host.stopSession('chat_entrance_unverified')
      return false
    }

    ctx.host.log(
      'thinking',
      `聊天入口已确认切换为绿色选中态（green=${(selectedResult.greenPercentage || 0).toFixed(2)}%）`
    )

    // 点击聊天入口后列表内容可能刷新，清掉旧的会话行坐标，避免直接拿旧缓存点图三区域。
    this.device.clearUnreadCache()
    return true
  }

  private resolveConfiguredChatEntranceCoords(): [number, number] | null {
    return this.device.getConfiguredChatEntranceCoords()
  }

  private async clickConfiguredChatEntrance(
    coordinates: [number, number]
  ): Promise<ClickActionResult> {
    return await this.device.clickAt(coordinates[0], coordinates[1])
  }

  private formatClickActionResult(result: ClickActionResult): string {
    const cursorText = result.actualCursor
      ? `${result.actualCursor.x},${result.actualCursor.y}`
      : 'unknown'
    const distanceText =
      result.distanceFromTarget === undefined ? 'unknown' : result.distanceFromTarget.toFixed(2)
    return `reason=${result.reason},focus=${result.focusConfirmed ? 'ok' : 'failed'},target=${result.target.x},${result.target.y},cursor=${cursorText},distance=${distanceText}`
  }

  private async openUnreadConversation(
    ctx: ChannelContext<WeChatChannelState>,
    firstContactCoords: [number, number]
  ): Promise<'opened' | 'open_failed'> {
    ctx.host.log(
      'thinking',
      `正在打开未读会话（首次点击，点击坐标=${firstContactCoords[0]},${firstContactCoords[1]}）`
    )
    await this.device.clickUnreadContact(firstContactCoords, {
      clickCount: 1
    })
    if (!ctx.host.isRunning()) return 'open_failed'

    // 首次点击后先观察右侧聊天区，只有确认右侧切换才算打开成功。
    const firstSwitchResult = await this.waitForChatPanelSwitch(ctx, 3200)
    if (!ctx.host.isRunning()) return 'open_failed'
    ctx.host.log(
      'thinking',
      `首次会话切换校验：status=${firstSwitchResult.status}，checks=${firstSwitchResult.checks}`
    )

    if (firstSwitchResult.status === 'changed') {
      return this.markUnreadConversationOpened(ctx, '会话切换已通过聊天区域变化确认')
    }

    if (firstSwitchResult.status === 'no_baseline') {
      ctx.host.log('skip', '首次点击后缺少右侧聊天区基线，不能按已打开处理')
    }

    const unreadRefresh = await this.device.isChatContactUnread({
      forceRefresh: true,
      bypassScreenshotCache: true
    })
    if (!ctx.host.isRunning()) return 'open_failed'

    // 这类情况最危险，红点可能已被清掉，但右侧仍停留在旧会话。
    const unreadVanishedAfterFirstClick =
      (unreadRefresh.success && !unreadRefresh.isUnread) ||
      (!unreadRefresh.success && this.isMissingUnreadContactAfterClick(unreadRefresh.error))

    if (!unreadRefresh.success) {
      ctx.host.log('error', `首次点击后未读复核失败：${unreadRefresh.error || '未知错误'}`)
      if (unreadVanishedAfterFirstClick) {
        ctx.host.log('skip', '首次点击后未读会话已不可见，但右侧聊天区未确认切换')
      }
    } else {
      ctx.host.log(
        'thinking',
        `首次点击后未读复核：isUnread=${unreadRefresh.isUnread}，hasFirstContact=${Boolean(unreadRefresh.firstContactCoords)}`
      )
    }

    ctx.host.log(
      'thinking',
      '首次点击后右侧聊天窗未确认打开，保持当前鼠标位置补点一次，不重新识别或移动到新坐标'
    )
    const baselineSet = await this.device.setChatBaseline()
    ctx.host.log(
      'thinking',
      baselineSet ? '补点前已重建右侧聊天区基线' : '补点前重建右侧聊天区基线失败，仍按当前位置补点'
    )
    await this.sleep(220 + Math.random() * 120)
    if (!ctx.host.isRunning()) return 'open_failed'

    await this.device.clickCurrentPosition({ clickCount: 1 })
    if (!ctx.host.isRunning()) return 'open_failed'

    // 补点后仍然只看右侧聊天窗是否切换，避免用红点消失误判成功。
    const retrySwitchResult = await this.waitForChatPanelSwitch(ctx, 2600)
    if (!ctx.host.isRunning()) return 'open_failed'
    ctx.host.log(
      'thinking',
      `当前位置补点后会话切换校验：status=${retrySwitchResult.status}，checks=${retrySwitchResult.checks}`
    )

    if (retrySwitchResult.status === 'changed') {
      return this.markUnreadConversationOpened(ctx, '当前位置补点后已通过聊天区域变化确认会话切换')
    }

    if (retrySwitchResult.status === 'no_baseline') {
      ctx.host.log('skip', '当前位置补点后仍缺少右侧聊天区基线，不能按已打开处理')
    }

    const retryUnreadRefresh = await this.device.isChatContactUnread({
      forceRefresh: true,
      bypassScreenshotCache: true
    })
    if (!ctx.host.isRunning()) return 'open_failed'
    const unreadVanishedAfterRetry =
      (retryUnreadRefresh.success && !retryUnreadRefresh.isUnread) ||
      (!retryUnreadRefresh.success &&
        this.isMissingUnreadContactAfterClick(retryUnreadRefresh.error))

    if (!retryUnreadRefresh.success) {
      ctx.host.log('error', `补点后未读复核失败：${retryUnreadRefresh.error || '未知错误'}`)
    } else {
      ctx.host.log(
        'thinking',
        `补点后未读复核：isUnread=${retryUnreadRefresh.isUnread}，hasFirstContact=${Boolean(retryUnreadRefresh.firstContactCoords)}`
      )
    }

    if (unreadVanishedAfterFirstClick || unreadVanishedAfterRetry) {
      ctx.host.log(
        'error',
        '红点已消失但右侧聊天窗仍未切换，已停止引擎避免继续寻找其他会话造成消息丢失'
      )
      await ctx.host.stopSession('switch_unconfirmed')
      return 'open_failed'
    }

    this.device.clearUnreadCache()
    ctx.host.log('skip', '未读联系人点击和当前位置补点完成，但会话未切换')
    return 'open_failed'
  }

  /**
   * 轮询右侧聊天区是否真的切换。
   * 这里不读取未读红点状态，只判断聊天面板本身是否相对 baseline 发生变化。
   */
  private async waitForChatPanelSwitch(
    ctx: ChannelContext<WeChatChannelState>,
    timeoutMs: number
  ): Promise<{ status: 'changed' | 'unchanged' | 'no_baseline'; checks: number }> {
    const startedAt = Date.now()
    let checks = 0

    while (Date.now() - startedAt < timeoutMs) {
      await this.sleep(checks === 0 ? 220 : 320)
      if (!ctx.host.isRunning()) {
        return { status: 'unchanged', checks }
      }

      const diffResult = await this.device.hasChatAreaChanged()
      checks += 1

      if (!diffResult.hasBaseline) {
        return { status: 'no_baseline', checks }
      }
      if (diffResult.hasDiff) {
        return { status: 'changed', checks }
      }
    }

    return { status: 'unchanged', checks }
  }

  private markUnreadConversationOpened(
    ctx: ChannelContext<WeChatChannelState>,
    message: string
  ): 'opened' {
    this.consecutiveUnreadFailures = 0
    this.device.clearChatBaseline()
    ctx.state.latestChatBaseline = null
    ctx.host.log('thinking', message)
    return 'opened'
  }

  private isMissingUnreadContactAfterClick(error?: string): boolean {
    return /第一个联系人区域|未读会话头像区域|firstContact|未找到联系人|未返回有效/.test(
      error || ''
    )
  }

  private toErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }
}

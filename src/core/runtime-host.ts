import {
  ChannelContext,
  ChannelSession,
  ProviderAdapter,
  ProviderInput,
  RuntimeLogEntry,
  RuntimeLogScope,
  RuntimeLogType,
  RuntimeHostControls,
  SessionEvent
} from './session-types'
import { AppType } from './rpa/types'

interface RuntimeHostOptions<TState> {
  appType: AppType
  channel: ChannelSession<TState>
  provider: ProviderAdapter
  initialState: TState
  onLog?: (entry: RuntimeLogEntry) => void
  onStateChange?: (snapshot: { appType: AppType; state: TState }) => void
  onSessionStop?: (snapshot: { appType: AppType; state: TState; reason?: string }) => void
}

export class RuntimeHost<TState> {
  private running = false
  private stopping = false
  private processingQueue = false
  private readonly queue: SessionEvent[] = []
  private readonly timers = new Set<NodeJS.Timeout>()
  private readonly context: ChannelContext<TState>
  private provider: ProviderAdapter

  constructor(private readonly options: RuntimeHostOptions<TState>) {
    this.provider = options.provider
    this.context = {
      appType: options.appType,
      state: options.initialState,
      host: this.createControls()
    }
  }

  async startSession(): Promise<void> {
    if (this.running) return

    this.running = true
    this.stopping = false
    this.log('reply', '引擎已启动')

    try {
      await this.options.channel.onStart(this.context)
      this.emitStateChange()
    } catch (error: unknown) {
      this.emitStateChange()
      this.log('error', toErrorMessage(error))
      await this.stopSession('start_failed')
      throw error
    }
  }

  async stopSession(reason?: string): Promise<void> {
    if (!this.running || this.stopping) return

    this.stopping = true
    this.running = false

    for (const timer of this.timers) {
      clearTimeout(timer)
    }
    this.timers.clear()
    this.queue.length = 0

    try {
      await this.options.channel.onStop(this.context)
    } finally {
      this.processingQueue = false
      this.stopping = false
      this.log('skip', '引擎已停止')
      this.options.onSessionStop?.({
        appType: this.context.appType,
        state: this.context.state,
        reason
      })
    }
  }

  isRunning(): boolean {
    return this.running
  }

  updateAppType(appType: AppType): void {
    this.context.appType = appType
  }

  updateProvider(provider: ProviderAdapter): void {
    this.provider = provider
  }

  private createControls(): RuntimeHostControls {
    return {
      enqueue: (event) => this.enqueue(event),
      schedule: (event, delayMs) => this.schedule(event, delayMs),
      runProvider: (input: ProviderInput) => this.provider.run(input),
      log: (type, content, scope) => this.log(type, content, scope),
      isRunning: () => this.running,
      stopSession: async (reason?: string) => this.stopSession(reason)
    }
  }

  private enqueue(event: SessionEvent): void {
    if (!this.running) return

    this.queue.push(event)
    void this.drainQueue()
  }

  private schedule(event: SessionEvent, delayMs: number): void {
    if (!this.running) return

    const timer = setTimeout(() => {
      this.timers.delete(timer)
      this.enqueue(event)
    }, delayMs)

    this.timers.add(timer)
  }

  private async drainQueue(): Promise<void> {
    if (this.processingQueue || !this.running) return

    this.processingQueue = true
    try {
      while (this.queue.length > 0 && this.running) {
        const event = this.queue.shift()
        if (!event) continue

        await this.options.channel.onEvent(event, this.context)
        this.emitStateChange()
      }
    } catch (error: unknown) {
      if (!this.running) {
        return
      }
      this.emitStateChange()
      this.log('error', toErrorMessage(error))
      await this.stopSession('runtime_error')
    } finally {
      this.processingQueue = false
    }
  }

  private emitStateChange(): void {
    this.options.onStateChange?.({
      appType: this.context.appType,
      state: this.context.state
    })
  }

  private log(type: RuntimeLogType, content: string, scope: RuntimeLogScope = 'runtime'): void {
    const entry: RuntimeLogEntry = {
      type,
      scope,
      content,
      createdAt: new Date().toISOString()
    }

    if (this.options.onLog) {
      this.options.onLog(entry)
    } else {
      console.log(`[RuntimeHost] [${entry.scope}] [${entry.type}] ${entry.content}`)
    }
  }
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

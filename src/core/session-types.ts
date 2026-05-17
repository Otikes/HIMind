import { AppType } from './rpa/types'

export interface ProviderInput {
  screenshot: string
  appType: AppType
  currentContact?: string
  ocrText?: string
}

export type RuntimeLogType = 'thinking' | 'reply' | 'skip' | 'error'
export type RuntimeLogScope = 'runtime' | 'agent'

export interface RuntimeLogEntry {
  type: RuntimeLogType
  scope: RuntimeLogScope
  content: string
  createdAt: string
}

export type ProviderEvent =
  | { type: 'thinking'; content: string }
  | { type: 'reply_text'; content: string }
  | { type: 'reply_image'; imagePath: string; caption?: string }
  | { type: 'skip' }
  | { type: 'error'; error: string }

export type SessionEvent =
  | { type: 'bootstrap' }
  | { type: 'observe_chat' }
  | { type: 'provider.thinking'; content: string }
  | { type: 'provider.reply_text'; content: string }
  | { type: 'provider.reply_image'; imagePath: string; caption?: string }
  | { type: 'provider.skip' }
  | { type: 'provider.error'; error: string }
  | { type: 'check_unread' }
  | {
      type: 'wait_retry'
      reason?:
        | 'provider_error'
        | 'send_failed'
        | 'unread_detect_failed'
        | 'no_unread'
        | 'contact_not_ready'
        | 'open_failed'
      delayMs?: number
    }

export interface ProviderAdapter {
  run(input: ProviderInput): AsyncIterable<ProviderEvent>
}

export interface RuntimeHostControls {
  enqueue(event: SessionEvent): void
  schedule(event: SessionEvent, delayMs: number): void
  runProvider(input: ProviderInput): AsyncIterable<ProviderEvent>
  log(type: RuntimeLogType, content: string, scope?: RuntimeLogScope): void
  isRunning(): boolean
  stopSession(reason?: string): Promise<void>
}

export interface ChannelContext<TState> {
  appType: AppType
  state: TState
  host: RuntimeHostControls
}

export interface ChannelSession<TState> {
  onStart(ctx: ChannelContext<TState>): Promise<void>
  onStop(ctx: ChannelContext<TState>): Promise<void>
  onEvent(event: SessionEvent, ctx: ChannelContext<TState>): Promise<void>
}

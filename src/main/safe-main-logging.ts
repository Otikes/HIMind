import electronLog from 'electron-log/main'

type ConsoleMethod = 'log' | 'info' | 'warn' | 'error' | 'debug'
type StreamName = 'stdout' | 'stderr'
type LogLevel = 'info' | 'warn' | 'error' | 'debug'

const baseLogger = electronLog
const logger = baseLogger.scope('main')
const originalConsole: Record<ConsoleMethod, (...args: unknown[]) => void> = {
  log: console.log.bind(console),
  info: console.info.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
  debug: console.debug.bind(console)
}
const methodLevelMap: Record<ConsoleMethod, LogLevel> = {
  log: 'info',
  info: 'info',
  warn: 'warn',
  error: 'error',
  debug: 'debug'
}
const methodStreamMap: Record<ConsoleMethod, StreamName> = {
  log: 'stdout',
  info: 'stdout',
  warn: 'stderr',
  error: 'stderr',
  debug: 'stdout'
}

let installed = false
let stdoutBroken = false
let stderrBroken = false

function isBrokenPipeError(error: unknown): error is NodeJS.ErrnoException {
  if (!error || typeof error !== 'object') {
    return false
  }

  const err = error as NodeJS.ErrnoException
  const message = String(err.message || '').toLowerCase()
  return err.code === 'EPIPE' || message.includes('broken pipe')
}

function writeToFile(level: LogLevel, args: unknown[]): void {
  try {
    logger[level](...args)
  } catch {
    // 文件日志兜底本身失败时不再继续抛出，避免因为日志导致主进程崩溃
  }
}

function markStreamBroken(streamName: StreamName, error: unknown): void {
  if (streamName === 'stdout') {
    stdoutBroken = true
  } else {
    stderrBroken = true
  }

  writeToFile('warn', [
    `[SafeConsole] ${streamName} unavailable, redirecting future logs to file only`,
    error
  ])
}

function isStreamBroken(streamName: StreamName): boolean {
  return streamName === 'stdout' ? stdoutBroken : stderrBroken
}

function attachStreamErrorHandler(
  stream: NodeJS.WriteStream | undefined,
  streamName: StreamName
): void {
  if (!stream || typeof stream.on !== 'function') {
    return
  }

  stream.on('error', (error) => {
    if (isBrokenPipeError(error)) {
      markStreamBroken(streamName, error)
      return
    }

    writeToFile('error', [`[SafeConsole] ${streamName} stream error`, error])
  })
}

function patchConsoleMethod(method: ConsoleMethod): void {
  const level = methodLevelMap[method]
  const streamName = methodStreamMap[method]
  const original = originalConsole[method]

  console[method] = (...args: unknown[]) => {
    writeToFile(level, args)

    if (isStreamBroken(streamName)) {
      return
    }

    try {
      original(...args)
    } catch (error) {
      if (isBrokenPipeError(error)) {
        markStreamBroken(streamName, error)
        return
      }

      writeToFile('error', [`[SafeConsole] console.${method} failed`, error])
    }
  }
}

export function installSafeMainProcessLogging(): void {
  if (installed) {
    return
  }
  installed = true

  baseLogger.transports.console.level = false
  baseLogger.transports.file.level = 'info'

  attachStreamErrorHandler(process.stdout, 'stdout')
  attachStreamErrorHandler(process.stderr, 'stderr')

  patchConsoleMethod('log')
  patchConsoleMethod('info')
  patchConsoleMethod('warn')
  patchConsoleMethod('error')
  patchConsoleMethod('debug')

  writeToFile('info', [
    '[SafeConsole] Main-process logging guard installed',
    baseLogger.transports.file.getFile().path
  ])
}

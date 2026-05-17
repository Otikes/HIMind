import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { AppType } from '../../core/rpa/types'
import { RuntimeLogEntry, RuntimeLogScope, RuntimeLogType } from '../../core/session-types'

export type RuntimeSessionStatus = 'running' | 'stopped' | 'failed'

export interface StoredRuntimeLog {
  id: number
  sessionId: string | null
  type: RuntimeLogType
  scope: RuntimeLogScope
  content: string
  createdAt: string
}

export interface StoredRuntimeSession<TState = unknown> {
  id: string
  appType: AppType
  status: RuntimeSessionStatus
  startedAt: string
  updatedAt: string
  stoppedAt: string | null
  stopReason: string | null
  state: TState
}

export class RuntimeHistoryStore {
  constructor(private readonly db: DatabaseSync) {}

  createSession<TState>(appType: AppType, initialState: TState): StoredRuntimeSession<TState> {
    const id = randomUUID()
    const timestamp = new Date().toISOString()

    this.db
      .prepare(
        `
          INSERT INTO runtime_sessions (
            id,
            app_type,
            status,
            started_at,
            updated_at,
            stopped_at,
            stop_reason,
            state_json
          )
          VALUES (?, ?, 'running', ?, ?, NULL, NULL, ?)
        `
      )
      .run(id, appType, timestamp, timestamp, JSON.stringify(initialState))

    return {
      id,
      appType,
      status: 'running',
      startedAt: timestamp,
      updatedAt: timestamp,
      stoppedAt: null,
      stopReason: null,
      state: initialState
    }
  }

  updateSessionState<TState>(sessionId: string, appType: AppType, state: TState): void {
    this.db
      .prepare(
        `
          UPDATE runtime_sessions
          SET app_type = ?, state_json = ?, updated_at = ?
          WHERE id = ?
        `
      )
      .run(appType, JSON.stringify(state), new Date().toISOString(), sessionId)
  }

  finishSession(sessionId: string, reason?: string): void {
    const timestamp = new Date().toISOString()
    const status = resolveSessionStatus(reason)

    this.db
      .prepare(
        `
          UPDATE runtime_sessions
          SET status = ?, stopped_at = ?, stop_reason = ?, updated_at = ?
          WHERE id = ?
        `
      )
      .run(status, timestamp, reason || null, timestamp, sessionId)
  }

  appendLog(sessionId: string | null, entry: RuntimeLogEntry): void {
    this.db
      .prepare(
        `
          INSERT INTO runtime_logs (session_id, type, scope, content, created_at)
          VALUES (?, ?, ?, ?, ?)
        `
      )
      .run(sessionId, entry.type, entry.scope, entry.content, entry.createdAt)
  }

  getRecentLogs(limit = 100): StoredRuntimeLog[] {
    const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.min(500, Math.trunc(limit))) : 100
    const rows = this.db
      .prepare(
        `
          SELECT id, session_id, type, scope, content, created_at
          FROM runtime_logs
          ORDER BY created_at DESC, id DESC
          LIMIT ?
        `
      )
      .all(safeLimit) as Array<{
      id: number
      session_id: string | null
      type: RuntimeLogType
      scope: RuntimeLogScope
      content: string
      created_at: string
    }>

    return rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      type: row.type,
      scope: row.scope,
      content: row.content,
      createdAt: row.created_at
    }))
  }
}

function resolveSessionStatus(reason?: string): RuntimeSessionStatus {
  switch (reason) {
    case 'bootstrap_failed':
    case 'runtime_error':
    case 'start_failed':
      return 'failed'
    default:
      return 'stopped'
  }
}

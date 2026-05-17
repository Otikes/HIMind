import path from 'node:path'
import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { AppSettings, createDefaultAppSettings, normalizeSettings } from '../app-settings'
import { AppSettingsStore } from './app-settings-store'
import { SqliteDatabase } from './database'
import { loadLegacySettings } from './legacy-settings'
import { RuntimeHistoryStore } from './runtime-history-store'
import { WindowStateStore } from './window-state-store'

const LEGACY_SQLITE_FILE_NAME = 'sightflow.sqlite'

export class AppStorage {
  readonly settings: AppSettingsStore
  readonly runtimeHistory: RuntimeHistoryStore
  readonly windowState: WindowStateStore

  constructor(private readonly sqlite: SqliteDatabase) {
    this.settings = new AppSettingsStore(sqlite.connection)
    this.runtimeHistory = new RuntimeHistoryStore(sqlite.connection)
    this.windowState = new WindowStateStore(sqlite.connection)
  }

  initialize(): void {
    hydrateLegacySqliteIfNeeded(this.sqlite.connection, this.settings, this.databasePath)
    this.settings.ensureInitialized(loadLegacySettings())
    syncConfiguredDataRoot(this.settings, this.databasePath)
  }

  close(): void {
    this.sqlite.close()
  }

  get databasePath(): string {
    return this.sqlite.databasePath
  }
}

export function createAppStorage(databaseDirectory: string): AppStorage {
  const sqlite = new SqliteDatabase(databaseDirectory)
  const storage = new AppStorage(sqlite)
  storage.initialize()
  return storage
}

function hydrateLegacySqliteIfNeeded(
  targetDb: DatabaseSync,
  settingsStore: AppSettingsStore,
  targetDatabasePath: string
): void {
  const legacyDatabasePath = path.join(path.dirname(targetDatabasePath), LEGACY_SQLITE_FILE_NAME)
  if (!existsSync(legacyDatabasePath) || samePath(legacyDatabasePath, targetDatabasePath)) {
    return
  }

  const currentSettings = settingsStore.readExisting()
  if (currentSettings && hasMeaningfulSettings(currentSettings)) {
    return
  }

  let legacyDb: DatabaseSync | null = null

  try {
    legacyDb = new DatabaseSync(legacyDatabasePath)
    const legacySettings = readSettingsFromDatabase(legacyDb)
    if (!legacySettings || !hasMeaningfulSettings(legacySettings)) {
      return
    }

    const dataRootDirectory = path.dirname(path.dirname(targetDatabasePath))
    settingsStore.replaceAll({
      ...legacySettings,
      general: {
        ...legacySettings.general,
        dataRootDirectory
      }
    })

    const targetRuntimeLogCount = countRows(targetDb, 'runtime_logs')
    const targetRuntimeSessionCount = countRows(targetDb, 'runtime_sessions')
    if (targetRuntimeLogCount === 0 && targetRuntimeSessionCount === 0) {
      importRuntimeHistory(legacyDb, targetDb)
    }

    console.log(`[Storage] 已从旧版 SQLite 自动迁移配置: ${legacyDatabasePath}`)
  } catch (error) {
    console.warn('[Storage] 自动迁移旧版 SQLite 配置失败，将继续使用当前配置。', error)
  } finally {
    legacyDb?.close()
  }
}

function syncConfiguredDataRoot(settingsStore: AppSettingsStore, targetDatabasePath: string): void {
  const current = settingsStore.readExisting()
  if (!current) {
    return
  }

  const dataRootDirectory = path.dirname(path.dirname(targetDatabasePath))
  if (current.general.dataRootDirectory === dataRootDirectory) {
    return
  }

  settingsStore.replaceAll({
    ...current,
    general: {
      ...current.general,
      dataRootDirectory
    }
  })
}

function readSettingsFromDatabase(db: DatabaseSync): AppSettings | null {
  const row = db.prepare('SELECT payload_json FROM app_settings WHERE id = 1').get() as
    | { payload_json?: string }
    | undefined

  if (!row?.payload_json) {
    return null
  }

  try {
    return normalizeSettings(JSON.parse(row.payload_json))
  } catch (error) {
    console.warn('[Storage] 读取旧版 SQLite 配置内容失败。', error)
    return null
  }
}

function hasMeaningfulSettings(settings: AppSettings): boolean {
  const normalized = normalizeSettings(settings)
  const defaults = createDefaultAppSettings()

  normalized.general.dataRootDirectory = ''
  defaults.general.dataRootDirectory = ''

  return JSON.stringify(normalized) !== JSON.stringify(defaults)
}

function importRuntimeHistory(sourceDb: DatabaseSync, targetDb: DatabaseSync): void {
  const sessions = sourceDb
    .prepare(
      'SELECT id, app_type, status, started_at, updated_at, stopped_at, stop_reason, state_json FROM runtime_sessions'
    )
    .all() as Array<{
    id: string
    app_type: string
    status: string
    started_at: string
    updated_at: string
    stopped_at: string | null
    stop_reason: string | null
    state_json: string
  }>

  const logs = sourceDb
    .prepare('SELECT id, session_id, type, scope, content, created_at FROM runtime_logs')
    .all() as Array<{
    id: number
    session_id: string | null
    type: string
    scope: string
    content: string
    created_at: string
  }>

  targetDb.exec('BEGIN')

  try {
    targetDb.prepare('DELETE FROM runtime_logs').run()
    targetDb.prepare('DELETE FROM runtime_sessions').run()

    const insertSession = targetDb.prepare(`
      INSERT INTO runtime_sessions (
        id, app_type, status, started_at, updated_at, stopped_at, stop_reason, state_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    for (const session of sessions) {
      insertSession.run(
        session.id,
        session.app_type,
        session.status,
        session.started_at,
        session.updated_at,
        session.stopped_at,
        session.stop_reason,
        session.state_json
      )
    }

    const insertLog = targetDb.prepare(`
      INSERT INTO runtime_logs (id, session_id, type, scope, content, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    for (const log of logs) {
      insertLog.run(log.id, log.session_id, log.type, log.scope, log.content, log.created_at)
    }

    targetDb.exec('COMMIT')
  } catch (error) {
    targetDb.exec('ROLLBACK')
    throw error
  }
}

function countRows(db: DatabaseSync, tableName: 'runtime_logs' | 'runtime_sessions'): number {
  const row = db.prepare(`SELECT COUNT(*) as count FROM ${tableName}`).get() as
    | { count?: number }
    | undefined
  return Number(row?.count || 0)
}

function samePath(left: string, right: string): boolean {
  return path.resolve(left) === path.resolve(right)
}

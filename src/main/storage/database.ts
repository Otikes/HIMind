import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const CURRENT_SCHEMA_VERSION = 3
const DATABASE_FILE_NAME = 'himind.sqlite'

export class SqliteDatabase {
  readonly databasePath: string
  readonly connection: DatabaseSync

  constructor(rootDir: string) {
    mkdirSync(rootDir, { recursive: true })
    this.databasePath = path.join(rootDir, DATABASE_FILE_NAME)
    this.connection = new DatabaseSync(this.databasePath)

    this.configure()
    this.migrate()
  }

  close(): void {
    this.connection.close()
  }

  private configure(): void {
    this.connection.exec('PRAGMA foreign_keys = ON')
    this.connection.exec('PRAGMA journal_mode = WAL')
    this.connection.exec('PRAGMA synchronous = NORMAL')
    this.connection.exec('PRAGMA busy_timeout = 5000')
  }

  private migrate(): void {
    const row = this.connection.prepare('PRAGMA user_version').get() as
      | { user_version?: number }
      | undefined
    const currentVersion = Number(row?.user_version || 0)

    if (currentVersion >= CURRENT_SCHEMA_VERSION) {
      return
    }

    if (currentVersion < 1) {
      this.connection.exec(`
        CREATE TABLE IF NOT EXISTS app_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          payload_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS runtime_sessions (
          id TEXT PRIMARY KEY,
          app_type TEXT NOT NULL,
          status TEXT NOT NULL,
          started_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          stopped_at TEXT,
          stop_reason TEXT,
          state_json TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS runtime_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          session_id TEXT,
          type TEXT NOT NULL,
          scope TEXT NOT NULL DEFAULT 'runtime',
          content TEXT NOT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY (session_id) REFERENCES runtime_sessions(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS window_state (
          window_key TEXT PRIMARY KEY,
          bounds_json TEXT NOT NULL,
          is_maximized INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_runtime_logs_session_created_at
          ON runtime_logs(session_id, created_at DESC);

        CREATE INDEX IF NOT EXISTS idx_runtime_logs_created_at
          ON runtime_logs(created_at DESC);

        CREATE INDEX IF NOT EXISTS idx_runtime_sessions_started_at
          ON runtime_sessions(started_at DESC);
      `)
    }

    if (currentVersion >= 1 && currentVersion < 2) {
      if (!this.columnExists('runtime_logs', 'scope')) {
        this.connection.exec(`
          ALTER TABLE runtime_logs
          ADD COLUMN scope TEXT NOT NULL DEFAULT 'runtime';
        `)
      }
    }

    if (currentVersion < 3) {
      this.connection.exec(`
        CREATE TABLE IF NOT EXISTS window_state (
          window_key TEXT PRIMARY KEY,
          bounds_json TEXT NOT NULL,
          is_maximized INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL
        );
      `)
    }

    this.connection.exec(`PRAGMA user_version = ${CURRENT_SCHEMA_VERSION}`)
  }

  private columnExists(tableName: string, columnName: string): boolean {
    const rows = this.connection.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{
      name?: string
    }>
    return rows.some((row) => row.name === columnName)
  }
}

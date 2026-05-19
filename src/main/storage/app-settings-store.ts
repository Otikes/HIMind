import { DatabaseSync } from 'node:sqlite'
import {
  AppSettings,
  AppSettingsPatch,
  createDefaultAppSettings,
  mergeSettings,
  normalizeSettings
} from '../app-settings'

export class AppSettingsStore {
  constructor(private readonly db: DatabaseSync) {}

  readExisting(): AppSettings | null {
    return this.readNormalizedRow().settings
  }

  ensureInitialized(seed?: unknown): AppSettings {
    const existing = this.readNormalizedRow()
    if (existing.settings) {
      if (existing.shouldRewrite) {
        return this.replaceAll(existing.settings)
      }

      return existing.settings
    }

    const initial = seed ? normalizeSettings(seed) : createDefaultAppSettings()
    this.replaceAll(initial)
    return initial
  }

  getAll(): AppSettings {
    const existing = this.readNormalizedRow()
    if (!existing.settings) {
      return this.replaceAll(createDefaultAppSettings())
    }

    if (existing.shouldRewrite) {
      return this.replaceAll(existing.settings)
    }

    return existing.settings
  }

  get<K extends keyof AppSettings>(key: K): AppSettings[K] {
    return this.getAll()[key]
  }

  set(patch: AppSettingsPatch): AppSettings {
    const next = mergeSettings(this.getAll(), patch)
    return this.replaceAll(next)
  }

  replaceAll(settings: AppSettings): AppSettings {
    const normalized = normalizeSettings(settings)
    const timestamp = new Date().toISOString()

    this.db
      .prepare(
        `
          INSERT INTO app_settings (id, payload_json, updated_at)
          VALUES (1, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            payload_json = excluded.payload_json,
            updated_at = excluded.updated_at
        `
      )
      .run(JSON.stringify(normalized), timestamp)

    return normalized
  }

  private readNormalizedRow(): { settings: AppSettings | null; shouldRewrite: boolean } {
    const row = this.db.prepare('SELECT payload_json FROM app_settings WHERE id = 1').get() as
      | { payload_json?: string }
      | undefined

    if (!row?.payload_json) {
      return { settings: null, shouldRewrite: false }
    }

    try {
      const parsed = JSON.parse(row.payload_json)
      const normalized = normalizeSettings(parsed)
      return {
        settings: normalized,
        shouldRewrite: JSON.stringify(parsed) !== JSON.stringify(normalized)
      }
    } catch (error) {
      console.error('[Storage] 读取 SQLite 配置失败，将回退默认配置。', error)
      return { settings: null, shouldRewrite: false }
    }
  }
}

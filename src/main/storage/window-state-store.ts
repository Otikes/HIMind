import { DatabaseSync } from 'node:sqlite'

export interface WindowBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface StoredWindowState {
  windowKey: string
  bounds: WindowBounds
  isMaximized: boolean
  updatedAt: string
}

export class WindowStateStore {
  constructor(private readonly db: DatabaseSync) {}

  get(windowKey: string): StoredWindowState | null {
    const row = this.db
      .prepare(
        `
          SELECT window_key, bounds_json, is_maximized, updated_at
          FROM window_state
          WHERE window_key = ?
        `
      )
      .get(windowKey) as
      | {
          window_key?: string
          bounds_json?: string
          is_maximized?: number
          updated_at?: string
        }
      | undefined

    if (!row?.window_key || !row.bounds_json || !row.updated_at) {
      return null
    }

    const bounds = parseWindowBounds(row.bounds_json)
    if (!bounds) {
      return null
    }

    return {
      windowKey: row.window_key,
      bounds,
      isMaximized: row.is_maximized === 1,
      updatedAt: row.updated_at
    }
  }

  set(windowKey: string, bounds: WindowBounds, isMaximized: boolean): StoredWindowState {
    const normalizedBounds = normalizeWindowBounds(bounds)
    const updatedAt = new Date().toISOString()

    this.db
      .prepare(
        `
          INSERT INTO window_state (window_key, bounds_json, is_maximized, updated_at)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(window_key) DO UPDATE SET
            bounds_json = excluded.bounds_json,
            is_maximized = excluded.is_maximized,
            updated_at = excluded.updated_at
        `
      )
      .run(windowKey, JSON.stringify(normalizedBounds), isMaximized ? 1 : 0, updatedAt)

    return {
      windowKey,
      bounds: normalizedBounds,
      isMaximized,
      updatedAt
    }
  }
}

function parseWindowBounds(value: string): WindowBounds | null {
  try {
    const parsed = JSON.parse(value) as Partial<WindowBounds>
    if (!isValidWindowBounds(parsed)) {
      return null
    }

    return normalizeWindowBounds(parsed as WindowBounds)
  } catch (error) {
    console.error('[Storage] 读取窗口状态失败，将忽略已保存的窗口位置。', error)
    return null
  }
}

function normalizeWindowBounds(bounds: WindowBounds): WindowBounds {
  return {
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.max(1, Math.round(bounds.width)),
    height: Math.max(1, Math.round(bounds.height))
  }
}

function isValidWindowBounds(value: Partial<WindowBounds> | null | undefined): value is WindowBounds {
  if (!value) {
    return false
  }

  return [value.x, value.y, value.width, value.height].every((entry) => Number.isFinite(entry))
}

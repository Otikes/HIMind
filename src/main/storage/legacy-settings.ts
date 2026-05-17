import Store from 'electron-store'

type LegacyStoreCtor = new (options: { name: string }) => { store: unknown }

const StoreClass = (
  typeof Store === 'function' ? Store : Reflect.get(Store, 'default')
) as LegacyStoreCtor

export function loadLegacySettings(): Record<string, unknown> | null {
  try {
    const store = new StoreClass({ name: 'settings' })
    const value = store.store

    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return null
    }

    if (Object.keys(value).length === 0) {
      return null
    }

    return value as Record<string, unknown>
  } catch (error) {
    console.warn('[Storage] 读取旧版 electron-store 配置失败，将使用 SQLite 默认配置。', error)
    return null
  }
}

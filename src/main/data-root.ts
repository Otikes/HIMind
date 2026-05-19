import { app, BrowserWindow, dialog, shell } from 'electron'
import { accessSync, constants, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cp, stat } from 'node:fs/promises'
import path from 'node:path'

interface DataRootConfig {
  dataRootDirectory: string
}

export interface DataRootInfo {
  dataRootDirectory: string
  databaseDirectory: string
  providersDirectory: string
  characterProfileDirectory: string
  characterThreeViewDirectory: string
}

export interface DataRootMigrationPreview {
  hasExistingData: boolean
  source: DataRootInfo
  target: DataRootInfo
  entries: string[]
}

const CONFIG_FILE_NAME = 'data-root.json'
const DEFAULT_DATA_ROOT_DIRECTORY_NAME = 'HIMind-data'

export function getResolvedDataRootDirectory(): string {
  const configured = readConfiguredDataRootDirectory()
  if (configured) {
    return configured
  }

  return getDefaultDataRootDirectory()
}

export function getDataRootInfo(): DataRootInfo {
  const dataRootDirectory = getResolvedDataRootDirectory()
  return buildDataRootInfo(dataRootDirectory)
}

export function setConfiguredDataRootDirectory(input: string): DataRootInfo {
  const dataRootDirectory = resolveDataRootDirectoryInput(input)
  mkdirSync(dataRootDirectory, { recursive: true })

  const configPath = getConfigFilePath()
  mkdirSync(path.dirname(configPath), { recursive: true })
  writeFileSync(
    configPath,
    `${JSON.stringify({ dataRootDirectory } satisfies DataRootConfig, null, 2)}\n`,
    'utf8'
  )

  return buildDataRootInfo(dataRootDirectory)
}

export async function pickDataRootDirectory(
  ownerWindow?: BrowserWindow | null
): Promise<{ success: boolean; canceled?: boolean; info?: DataRootInfo; error?: string }> {
  try {
    const defaultPath = getResolvedDataRootDirectory()
    const options = {
      title: '选择本地主目录',
      defaultPath,
      properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'>
    }
    const result = ownerWindow
      ? await dialog.showOpenDialog(ownerWindow, options)
      : await dialog.showOpenDialog(options)

    if (result.canceled || result.filePaths.length === 0) {
      return { success: true, canceled: true }
    }

    return {
      success: true,
      canceled: false,
      info: buildDataRootInfo(resolveDataRootDirectoryInput(result.filePaths[0]))
    }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

export async function openDataRootDirectory(): Promise<{ success: boolean; error?: string }> {
  const info = getDataRootInfo()
  mkdirSync(info.dataRootDirectory, { recursive: true })
  const error = await shell.openPath(info.dataRootDirectory)
  return error ? { success: false, error } : { success: true }
}

export async function previewDataRootMigration(
  targetDirectory: string
): Promise<DataRootMigrationPreview> {
  const source = getDataRootInfo()
  const target = buildDataRootInfo(resolveDataRootDirectoryInput(targetDirectory))

  if (samePath(source.dataRootDirectory, target.dataRootDirectory)) {
    return {
      hasExistingData: false,
      source,
      target,
      entries: []
    }
  }

  const candidates: Array<[string, string]> = [
    ['storage', source.databaseDirectory],
    ['character-profile', source.characterProfileDirectory],
    ['providers', source.providersDirectory]
  ]
  const entries: string[] = []

  for (const [label, candidatePath] of candidates) {
    if (await pathExists(candidatePath)) {
      entries.push(label)
    }
  }

  return {
    hasExistingData: entries.length > 0,
    source,
    target,
    entries
  }
}

export async function migrateDataRootContents(from: DataRootInfo, to: DataRootInfo): Promise<void> {
  const copies: Array<[string, string]> = [
    [from.databaseDirectory, to.databaseDirectory],
    [from.characterProfileDirectory, to.characterProfileDirectory],
    [from.providersDirectory, to.providersDirectory]
  ]

  mkdirSync(to.dataRootDirectory, { recursive: true })

  for (const [sourcePath, targetPath] of copies) {
    if (!(await pathExists(sourcePath))) {
      continue
    }
    if (await pathExists(targetPath)) {
      throw new Error(`目标目录已存在，无法安全迁移: ${targetPath}`)
    }

    mkdirSync(path.dirname(targetPath), { recursive: true })
    await cp(sourcePath, targetPath, {
      recursive: true,
      force: false,
      errorOnExist: true
    })
  }
}

function buildDataRootInfo(dataRootDirectory: string): DataRootInfo {
  return {
    dataRootDirectory,
    databaseDirectory: path.join(dataRootDirectory, 'storage'),
    providersDirectory: path.join(dataRootDirectory, 'providers'),
    characterProfileDirectory: path.join(dataRootDirectory, 'character-profile'),
    characterThreeViewDirectory: path.join(dataRootDirectory, 'character-profile', 'three-view')
  }
}

function resolveDataRootDirectoryInput(input: string): string {
  const trimmed = String(input || '').trim()
  if (!trimmed) {
    throw new Error('主目录不能为空')
  }

  return path.resolve(trimmed)
}

function readConfiguredDataRootDirectory(): string {
  try {
    const content = readFileSync(getConfigFilePath(), 'utf8')
    const parsed = JSON.parse(content) as Partial<DataRootConfig>
    return String(parsed.dataRootDirectory || '').trim()
  } catch {
    return ''
  }
}

function getConfigFilePath(): string {
  return path.join(app.getPath('userData'), CONFIG_FILE_NAME)
}

function getDefaultDataRootDirectory(): string {
  const preferredDirectory = path.join(
    getDefaultDataRootBaseDirectory(),
    DEFAULT_DATA_ROOT_DIRECTORY_NAME
  )

  try {
    mkdirSync(preferredDirectory, { recursive: true })
    accessSync(preferredDirectory, constants.W_OK)
    return preferredDirectory
  } catch (error) {
    const fallbackDirectory = path.join(app.getPath('userData'), 'data')
    console.warn(
      `[DataRoot] Preferred default directory is not writable, falling back to userData: ${preferredDirectory}`,
      error
    )
    return fallbackDirectory
  }
}

function getDefaultDataRootBaseDirectory(): string {
  if (app.isPackaged) {
    return path.dirname(process.execPath)
  }

  return app.getAppPath()
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await stat(targetPath)
    return true
  } catch {
    return false
  }
}

function samePath(left: string, right: string): boolean {
  return normalizePathForComparison(left) === normalizePathForComparison(right)
}

function normalizePathForComparison(targetPath: string): string {
  const resolved = path.resolve(targetPath)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

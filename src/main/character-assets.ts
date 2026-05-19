import { BrowserWindow, dialog, shell } from 'electron'
import { access, copyFile, mkdir, readFile, readdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { getDataRootInfo } from './data-root'

const IMAGE_FILTERS = [
  {
    name: 'Image Files',
    extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp']
  }
]

export interface CharacterStorageInfo {
  profileDirectory: string
  referenceDirectory: string
}

export interface CharacterThreeViewPickResult extends CharacterStorageInfo {
  canceled: boolean
  imagePath: string
}

export interface CharacterImagePreviewResult {
  success: boolean
  dataUrl?: string
  error?: string
}

export function getCharacterStorageInfo(): CharacterStorageInfo {
  const info = getDataRootInfo()
  return {
    profileDirectory: info.characterProfileDirectory,
    referenceDirectory: info.characterThreeViewDirectory
  }
}

export async function pickCharacterThreeViewImage(
  ownerWindow?: BrowserWindow | null
): Promise<CharacterThreeViewPickResult> {
  const storage = getCharacterStorageInfo()
  const options = {
    title: '选择角色三视图拼图',
    properties: ['openFile'] as Array<'openFile'>,
    filters: IMAGE_FILTERS
  }
  const result = ownerWindow
    ? await dialog.showOpenDialog(ownerWindow, options)
    : await dialog.showOpenDialog(options)

  if (result.canceled || result.filePaths.length === 0) {
    return {
      ...storage,
      canceled: true,
      imagePath: ''
    }
  }

  const sourcePath = result.filePaths[0]
  const extension = normalizeExtension(path.extname(sourcePath))

  await mkdir(storage.referenceDirectory, { recursive: true })
  await clearCharacterThreeViewImage()

  const imagePath = path.join(storage.referenceDirectory, `three-view${extension}`)
  await copyFile(sourcePath, imagePath)

  return {
    ...storage,
    canceled: false,
    imagePath
  }
}

export async function clearCharacterThreeViewImage(): Promise<void> {
  const { referenceDirectory } = getCharacterStorageInfo()
  const entries = await readdir(referenceDirectory, { withFileTypes: true }).catch(() => [])

  await Promise.all(
    entries
      .filter((entry) => entry.isFile() && path.parse(entry.name).name === 'three-view')
      .map((entry) => rm(path.join(referenceDirectory, entry.name), { force: true }))
  )
}

export async function openCharacterStorageDirectory(): Promise<{
  success: boolean
  error?: string
}> {
  const storage = getCharacterStorageInfo()
  await mkdir(storage.referenceDirectory, { recursive: true })
  const error = await shell.openPath(storage.referenceDirectory)
  return error ? { success: false, error } : { success: true }
}

export async function revealCharacterThreeViewImage(
  filePath?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const targetPath = resolveReferenceFilePath(filePath)
    await access(targetPath)
    shell.showItemInFolder(targetPath)
    return { success: true }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

export async function readCharacterThreeViewPreview(
  filePath?: string
): Promise<CharacterImagePreviewResult> {
  const targetPath = String(filePath || '').trim()
  if (!targetPath) {
    return { success: true, dataUrl: '' }
  }

  try {
    const safePath = resolveReferenceFilePath(targetPath)
    const bytes = await readFile(safePath)
    const mimeType = detectMimeType(safePath)
    return {
      success: true,
      dataUrl: `data:${mimeType};base64,${Buffer.from(bytes).toString('base64')}`
    }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

function normalizeExtension(extension: string): string {
  const normalized = String(extension || '')
    .trim()
    .toLowerCase()
  return normalized || '.png'
}

function resolveReferenceFilePath(filePath?: string): string {
  const rawPath = String(filePath || '').trim()
  if (!rawPath) {
    throw new Error('尚未上传三视图拼图')
  }

  const targetPath = path.resolve(rawPath)
  const referenceRoot = path.resolve(getCharacterStorageInfo().referenceDirectory)
  const normalizedTarget = normalizePathForComparison(targetPath)
  const normalizedRoot = normalizePathForComparison(referenceRoot)
  if (
    normalizedTarget !== normalizedRoot &&
    !normalizedTarget.startsWith(`${normalizedRoot}${path.sep}`)
  ) {
    throw new Error('三视图文件不在角色参考目录内')
  }

  return targetPath
}

function normalizePathForComparison(targetPath: string): string {
  const resolved = path.resolve(targetPath)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function detectMimeType(filePath: string): string {
  switch (path.extname(filePath).toLowerCase()) {
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg'
    case '.webp':
      return 'image/webp'
    case '.bmp':
      return 'image/bmp'
    case '.png':
    default:
      return 'image/png'
  }
}

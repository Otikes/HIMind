import { contextBridge, ipcRenderer } from 'electron'

type IpcListener = (...args: unknown[]) => void
export type ElectronHandler = {
  invoke: (channel: string, ...args: any[]) => Promise<any>
  on: (channel: string, callback: (...args: any[]) => void) => () => void
  send: (channel: string, ...args: any[]) => void
}

const electronHandler: ElectronHandler = {
  invoke: (channel: string, ...args: any[]) => ipcRenderer.invoke(channel, ...args),
  on: (channel: string, callback: IpcListener) => {
    const handler = (_event: Electron.IpcRendererEvent, ...args: unknown[]) => callback(...args)
    ipcRenderer.on(channel, handler)
    return () => {
      ipcRenderer.removeListener(channel, handler)
    }
  },
  send: (channel: string, ...args: any[]) => ipcRenderer.send(channel, ...args)
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronHandler)
    contextBridge.exposeInMainWorld('osInfo', { platform: process.platform })
  } catch (error) {
    console.error(error)
  }
} else {
  const windowWithBridge = window as Window &
    typeof globalThis & {
      electron: ElectronHandler
      osInfo: { platform: NodeJS.Platform }
    }

  windowWithBridge.electron = electronHandler
  windowWithBridge.osInfo = { platform: process.platform }
}

import { createRequire } from 'node:module'

const runtimeRequire = createRequire(import.meta.url)

export const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
export const randomDelayIn = (min: number, max: number) => delay(min + Math.random() * (max - min))

export function getRobot() {
  try {
    // We use runtime require to prevent Vite/Webpack from attempting to eagerly bundle
    // native C++ add-ons which can cause build failures or crash the main process on load.
    return runtimeRequire('@hurdlegroup/robotjs')
  } catch (err: any) {
    console.error('Failed to load @hurdlegroup/robotjs. Core RPA functions will not work.', err.message)
    return null
  }
}

import { useEffect, useState } from 'react'

type CursorPositionPayload = {
  x?: number
  y?: number
  action?: {
    x?: number
    y?: number
  }
}

export interface CursorPosition {
  x: number
  y: number
}

export function useCursorPosition(intervalMs = 100): CursorPosition {
  const [cursorPosition, setCursorPosition] = useState<CursorPosition>({ x: 0, y: 0 })

  useEffect(() => {
    let disposed = false

    const updateCursorPosition = async () => {
      const point = (await window.electron?.invoke('system:getCursorPosition')) as
        | CursorPositionPayload
        | undefined
      const actionX = typeof point?.action?.x === 'number' ? point.action.x : point?.x
      const actionY = typeof point?.action?.y === 'number' ? point.action.y : point?.y

      if (disposed || typeof actionX !== 'number' || typeof actionY !== 'number') {
        return
      }

      setCursorPosition({
        x: Math.round(actionX),
        y: Math.round(actionY)
      })
    }

    void updateCursorPosition()
    const timer = window.setInterval(() => {
      void updateCursorPosition()
    }, intervalMs)

    return () => {
      disposed = true
      window.clearInterval(timer)
    }
  }, [intervalMs])

  return cursorPosition
}

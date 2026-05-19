import type { JSX } from 'react'
import { t } from './i18n'
import type { CursorPosition } from './useCursorPosition'

export default function CursorPositionBadge({
  position,
  className = ''
}: {
  position: CursorPosition
  className?: string
}): JSX.Element {
  return (
    <div className={`cursor-position-badge ${className}`.trim()}>
      <span className="cursor-position-badge-label">{t('floatingLog.cursorPosition')}</span>
      <span className="cursor-position-badge-value">
        {position.x},{position.y}
      </span>
    </div>
  )
}

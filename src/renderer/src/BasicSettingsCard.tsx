import { createElement as h, type JSX } from 'react'
import { t } from './i18n'

export interface BasicSettingsCardDataRootInfo {
  dataRootDirectory: string
  databaseDirectory: string
  providersDirectory: string
  characterProfileDirectory: string
  characterThreeViewDirectory: string
}

interface BasicSettingsCardProps {
  dataRootInfo: BasicSettingsCardDataRootInfo | null
  dataRootDirectory: string
  pickingDataRoot: boolean
  openingDataRoot: boolean
  onPickDataRootDirectory: () => void
  onOpenDataRootDirectory: () => void
}

function renderHintTooltip(content: string, align: 'start' | 'end' = 'end') {
  return h('span', { className: `hint-tooltip hint-tooltip-${align}` }, [
    h('button', { className: 'hint-tooltip-trigger', type: 'button', 'aria-label': content, key: 'trigger' }, '?'),
    h('span', { className: 'hint-tooltip-content', role: 'tooltip', key: 'content' }, content)
  ])
}

export default function BasicSettingsCard({
  dataRootInfo,
  dataRootDirectory,
  pickingDataRoot,
  openingDataRoot,
  onPickDataRootDirectory,
  onOpenDataRootDirectory
}: BasicSettingsCardProps): JSX.Element {
  const effectiveRoot = dataRootInfo?.dataRootDirectory || dataRootDirectory || ''
  return h('div', { className: 'settings-stack' }, [
    h('div', { className: 'card', key: 'root-card' }, [
      h('div', { className: 'card-title-row', key: 'title-row' }, [
        h('div', { className: 'card-title', key: 'title' }, t('settings.basic.title')),
        renderHintTooltip(t('settings.basic.subtitle'), 'start')
      ]),
      h('div', { className: 'form-group', key: 'root-path' }, [
        h('div', { className: 'form-label', key: 'label' }, t('settings.basic.dataRoot.label')),
        h('div', { className: 'path-chip', key: 'value' }, effectiveRoot || t('settings.basic.dataRoot.empty'))
      ]),
      h('div', { className: 'settings-actions', key: 'actions' }, [
        h('button', { className: 'btn btn-primary', onClick: onPickDataRootDirectory, disabled: pickingDataRoot, key: 'pick' }, pickingDataRoot ? t('settings.basic.dataRoot.picking') : t('settings.basic.dataRoot.pick')),
        h('button', { className: 'btn btn-secondary', onClick: onOpenDataRootDirectory, disabled: openingDataRoot, key: 'open' }, openingDataRoot ? t('settings.basic.dataRoot.opening') : t('settings.basic.dataRoot.open'))
      ])
    ]),
    h('div', { className: 'card', key: 'structure-card' }, [
      h('div', { className: 'card-title-row', key: 'structure-title-row' }, [
        h('div', { className: 'card-title', key: 'structure-title' }, t('settings.basic.structure.title')),
        renderHintTooltip(t('settings.basic.structure.subtitle'), 'start')
      ]),
      h('div', { className: 'form-group', key: 'storage' }, [h('div', { className: 'form-label', key: 'storage-label' }, t('settings.basic.structure.storage')), h('div', { className: 'path-chip', key: 'storage-value' }, dataRootInfo?.databaseDirectory || '-')]),
      h('div', { className: 'form-group', key: 'character' }, [h('div', { className: 'form-label', key: 'character-label' }, t('settings.basic.structure.character')), h('div', { className: 'path-chip', key: 'character-value' }, dataRootInfo?.characterProfileDirectory || '-')]),
      h('div', { className: 'form-group', key: 'three-view' }, [h('div', { className: 'form-label', key: 'three-view-label' }, t('settings.basic.structure.threeView')), h('div', { className: 'path-chip', key: 'three-view-value' }, dataRootInfo?.characterThreeViewDirectory || '-')]),
      h('div', { className: 'form-group', key: 'providers' }, [h('div', { className: 'form-label', key: 'providers-label' }, t('settings.basic.structure.providers')), h('div', { className: 'path-chip', key: 'providers-value' }, dataRootInfo?.providersDirectory || '-')])
    ])
  ])
}

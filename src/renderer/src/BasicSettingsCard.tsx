import { type JSX } from 'react'
import type {
  CoordinateConfig,
  CoordinatePointConfig,
  CoordinateQuadConfig
} from '../../shared/app-settings'
import { createDefaultCoordinateConfig } from '../../shared/app-settings'
import { t } from './i18n'

export interface BasicSettingsCardDataRootInfo {
  dataRootDirectory: string
  databaseDirectory: string
  providersDirectory: string
  characterProfileDirectory: string
  characterThreeViewDirectory: string
}

export type BasicSettingsSubTab = 'directory' | 'coordinates'
type CoordinatePointField = keyof CoordinatePointConfig
type CoordinateQuadCorner = keyof CoordinateQuadConfig

interface BasicSettingsCardProps {
  activeSubTab: BasicSettingsSubTab
  dataRootInfo: BasicSettingsCardDataRootInfo | null
  dataRootDirectory: string
  coordinateConfig: CoordinateConfig
  onSubTabChange: (tab: BasicSettingsSubTab) => void
  onCoordinateChange: (
    key: keyof CoordinateConfig,
    value: CoordinatePointConfig | CoordinateQuadConfig
  ) => void
}

function HintTooltip({
  content,
  align = 'end'
}: {
  content: string
  align?: 'start' | 'end'
}): JSX.Element {
  return (
    <span className={`hint-tooltip hint-tooltip-${align}`}>
      <button className="hint-tooltip-trigger" type="button" aria-label={content}>
        ?
      </button>
      <span className="hint-tooltip-content" role="tooltip">
        {content}
      </span>
    </span>
  )
}

function DirectoryRow({ label, value }: { label: string; value?: string }): JSX.Element {
  return (
    <div className="form-group">
      <div className="form-label">{label}</div>
      <div className="path-chip">{value || '-'}</div>
    </div>
  )
}

function CoordinatePointFields({
  label,
  value,
  onChange
}: {
  label: string
  value: CoordinatePointConfig
  onChange: (field: CoordinatePointField, nextValue: string) => void
}): JSX.Element {
  return (
    <div className="coordinate-point-card">
      <div className="coordinate-point-card-title">{label}</div>
      <div className="coordinate-point-grid">
        <div className="form-group">
          <label className="form-label">{t('settings.basic.coordinates.field.x')}</label>
          <input
            className="form-input"
            type="number"
            value={value.x}
            onChange={(event) => onChange('x', event.target.value)}
            placeholder={t('settings.basic.coordinates.field.placeholder')}
            inputMode="numeric"
          />
        </div>
        <div className="form-group">
          <label className="form-label">{t('settings.basic.coordinates.field.y')}</label>
          <input
            className="form-input"
            type="number"
            value={value.y}
            onChange={(event) => onChange('y', event.target.value)}
            placeholder={t('settings.basic.coordinates.field.placeholder')}
            inputMode="numeric"
          />
        </div>
      </div>
    </div>
  )
}

function CoordinateQuadFields({
  value,
  onChange
}: {
  value: CoordinateQuadConfig
  onChange: (corner: CoordinateQuadCorner, field: CoordinatePointField, nextValue: string) => void
}): JSX.Element {
  const corners: Array<{ key: CoordinateQuadCorner; label: string }> = [
    { key: 'topLeft', label: t('settings.basic.coordinates.point.topLeft') },
    { key: 'topRight', label: t('settings.basic.coordinates.point.topRight') },
    { key: 'bottomRight', label: t('settings.basic.coordinates.point.bottomRight') },
    { key: 'bottomLeft', label: t('settings.basic.coordinates.point.bottomLeft') }
  ]

  return (
    <div className="coordinate-quad-grid">
      {corners.map((corner) => (
        <CoordinatePointFields
          key={corner.key}
          label={corner.label}
          value={value[corner.key]}
          onChange={(field, nextValue) => onChange(corner.key, field, nextValue)}
        />
      ))}
    </div>
  )
}

export default function BasicSettingsCard({
  activeSubTab,
  dataRootInfo,
  dataRootDirectory,
  coordinateConfig,
  onSubTabChange,
  onCoordinateChange
}: BasicSettingsCardProps): JSX.Element {
  const effectiveRoot = dataRootInfo?.dataRootDirectory || dataRootDirectory || ''
  const safeCoordinateConfig = createDefaultCoordinateConfig(coordinateConfig)

  const updatePoint = (key: 'chatCoordinate' | 'contactsCoordinate') =>
    (field: CoordinatePointField, nextValue: string) => {
      onCoordinateChange(key, {
        ...safeCoordinateConfig[key],
        [field]: nextValue
      })
    }

  const updateQuad = (key: 'chatListArea' | 'chatContentArea' | 'outputArea') =>
    (corner: CoordinateQuadCorner, field: CoordinatePointField, nextValue: string) => {
      onCoordinateChange(key, {
        ...safeCoordinateConfig[key],
        [corner]: {
          ...safeCoordinateConfig[key][corner],
          [field]: nextValue
        }
      })
    }

  return (
    <div className="settings-stack">
      <div className="card basic-settings-subtabs-card">
        <div className="settings-tabs settings-tabs-secondary basic-settings-subtabs">
          <button
            className={`settings-tab ${activeSubTab === 'directory' ? 'active' : ''}`}
            type="button"
            onClick={() => onSubTabChange('directory')}
          >
            {t('settings.basic.subTab.directory')}
          </button>
          <button
            className={`settings-tab ${activeSubTab === 'coordinates' ? 'active' : ''}`}
            type="button"
            onClick={() => onSubTabChange('coordinates')}
          >
            {t('settings.basic.subTab.coordinates')}
          </button>
        </div>
      </div>

      {activeSubTab === 'directory' ? (
        <>
          <div className="card">
            <div className="card-title-row">
              <div className="card-title">{t('settings.basic.title')}</div>
              <HintTooltip content={t('settings.basic.subtitle')} align="start" />
            </div>

            <div className="form-group">
              <div className="form-label">{t('settings.basic.dataRoot.label')}</div>
              <div className="path-chip">{effectiveRoot || t('settings.basic.dataRoot.empty')}</div>
            </div>

          </div>

          <div className="card">
            <div className="card-title-row">
              <div className="card-title">{t('settings.basic.structure.title')}</div>
              <HintTooltip content={t('settings.basic.structure.subtitle')} align="start" />
            </div>

            <DirectoryRow
              label={t('settings.basic.structure.storage')}
              value={dataRootInfo?.databaseDirectory}
            />
            <DirectoryRow
              label={t('settings.basic.structure.character')}
              value={dataRootInfo?.characterProfileDirectory}
            />
            <DirectoryRow
              label={t('settings.basic.structure.threeView')}
              value={dataRootInfo?.characterThreeViewDirectory}
            />
            <DirectoryRow
              label={t('settings.basic.structure.providers')}
              value={dataRootInfo?.providersDirectory}
            />
          </div>
        </>
      ) : (
        <>
          <div className="card">
            <div className="card-title-row">
              <div className="card-title">{t('settings.basic.coordinates.title')}</div>
              <HintTooltip content={t('settings.basic.coordinates.hint')} align="start" />
            </div>
            <div className="card-subtitle">{t('settings.basic.coordinates.subtitle')}</div>

            <div className="coordinate-section-grid">
              <div className="coordinate-section-card">
                <div className="coordinate-section-header">
                  <div className="coordinate-section-title">
                    {t('settings.basic.coordinates.sidebar.title')}
                  </div>
                  <div className="coordinate-section-note">
                    {t('settings.basic.coordinates.sidebar.subtitle')}
                  </div>
                </div>
                <CoordinatePointFields
                  label={t('settings.basic.coordinates.sidebar.chat')}
                  value={safeCoordinateConfig.chatCoordinate}
                  onChange={updatePoint('chatCoordinate')}
                />
                <CoordinatePointFields
                  label={t('settings.basic.coordinates.sidebar.contacts')}
                  value={safeCoordinateConfig.contactsCoordinate}
                  onChange={updatePoint('contactsCoordinate')}
                />
              </div>

              <div className="coordinate-section-card">
                <div className="coordinate-section-header">
                  <div className="coordinate-section-title">
                    {t('settings.basic.coordinates.chatList.title')}
                  </div>
                  <div className="coordinate-section-note">
                    {t('settings.basic.coordinates.chatList.subtitle')}
                  </div>
                </div>
                <CoordinateQuadFields
                  value={safeCoordinateConfig.chatListArea}
                  onChange={updateQuad('chatListArea')}
                />
              </div>

              <div className="coordinate-section-card">
                <div className="coordinate-section-header">
                  <div className="coordinate-section-title">
                    {t('settings.basic.coordinates.chatContent.title')}
                  </div>
                  <div className="coordinate-section-note">
                    {t('settings.basic.coordinates.chatContent.subtitle')}
                  </div>
                </div>
                <CoordinateQuadFields
                  value={safeCoordinateConfig.chatContentArea}
                  onChange={updateQuad('chatContentArea')}
                />
              </div>

              <div className="coordinate-section-card">
                <div className="coordinate-section-header">
                  <div className="coordinate-section-title">
                    {t('settings.basic.coordinates.output.title')}
                  </div>
                  <div className="coordinate-section-note">
                    {t('settings.basic.coordinates.output.subtitle')}
                  </div>
                </div>
                <CoordinateQuadFields
                  value={safeCoordinateConfig.outputArea}
                  onChange={updateQuad('outputArea')}
                />
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

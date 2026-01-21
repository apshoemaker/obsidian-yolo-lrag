import { App } from 'obsidian'
import React from 'react'

import { useLanguage } from '../../../contexts/language-context'
import SmartComposerPlugin from '../../../main'

import { ChatModelsSubSection } from './models/ChatModelsSubSection'

type ModelsSectionProps = {
  app: App
  plugin: SmartComposerPlugin
}

export function ModelsSection({ app, plugin }: ModelsSectionProps) {
  const { t } = useLanguage()

  return (
    <div className="smtcmp-settings-section">
      <div className="smtcmp-settings-header">{t('settings.models.title')}</div>
      <ChatModelsSubSection app={app} plugin={plugin} />
    </div>
  )
}

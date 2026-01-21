import { ChevronDown, ChevronRight } from 'lucide-react'
import { App, Notice } from 'obsidian'
import React, { useCallback, useEffect, useState } from 'react'

import { useLanguage } from '../../../contexts/language-context'
import { useSettings } from '../../../contexts/settings-context'
import SmartComposerPlugin from '../../../main'
import {
  DEFAULT_LIGHTRAG_ENV,
  LightRAGConfig,
  LightRAGQueryMode,
  LightRAGServerMode,
  LightRAGStatus,
} from '../../../types/lightrag.types'
import { ObsidianButton } from '../../common/ObsidianButton'
import { ObsidianDropdown } from '../../common/ObsidianDropdown'
import { ObsidianSetting } from '../../common/ObsidianSetting'
import { ObsidianTextArea } from '../../common/ObsidianTextArea'
import { ObsidianTextInput } from '../../common/ObsidianTextInput'
import { ObsidianToggle } from '../../common/ObsidianToggle'

type LightRAGSectionProps = {
  app: App
  plugin: SmartComposerPlugin
}

export function LightRAGSection({ app, plugin }: LightRAGSectionProps) {
  const { settings, setSettings } = useSettings()
  const { t } = useLanguage()
  const [isExpanded, setIsExpanded] = useState(false)
  const [status, setStatus] = useState<LightRAGStatus | null>(null)
  const [isCheckingStatus, setIsCheckingStatus] = useState(false)
  const [isIndexing, setIsIndexing] = useState(false)
  const [envContent, setEnvContent] = useState<string>(DEFAULT_LIGHTRAG_ENV)
  const [envLoaded, setEnvLoaded] = useState(false)
  const [isSavingEnv, setIsSavingEnv] = useState(false)
  const [isStartingServer, setIsStartingServer] = useState(false)
  const [isStoppingServer, setIsStoppingServer] = useState(false)
  const [serverProcessRunning, setServerProcessRunning] = useState(false)
  const [clearConfirmText, setClearConfirmText] = useState('')
  const [isClearing, setIsClearing] = useState(false)

  const lightragConfig = settings.ragOptions.lightrag ?? {
    enabled: false,
    serverMode: 'external' as LightRAGServerMode,
    serverUrl: 'http://localhost:9621',
    defaultQueryMode: 'hybrid' as LightRAGQueryMode,
  }

  const applySettingsUpdate = useCallback(
    (nextSettings: typeof settings) => {
      void (async () => {
        try {
          await setSettings(nextSettings)
        } catch (error: unknown) {
          console.error('[Smart Composer] Failed to update LightRAG settings', error)
          new Notice(t('settings.lightrag.updateFailed', 'Failed to update LightRAG settings'))
        }
      })()
    },
    [setSettings, t],
  )

  const updateLightragConfig = useCallback(
    (updates: Partial<LightRAGConfig>) => {
      applySettingsUpdate({
        ...settings,
        ragOptions: {
          ...settings.ragOptions,
          lightrag: {
            ...lightragConfig,
            ...updates,
          },
        },
      })
    },
    [applySettingsUpdate, settings, lightragConfig],
  )

  const checkStatus = useCallback(async () => {
    if (!lightragConfig.enabled) {
      setStatus({ running: false, indexedDocs: 0, error: 'LightRAG is not enabled' })
      return
    }

    setIsCheckingStatus(true)
    try {
      const coordinator = plugin.getLightragCoordinator()
      const statusResult = await coordinator.getStatus()
      setStatus(statusResult)
    } catch (error) {
      setStatus({
        running: false,
        indexedDocs: 0,
        error: error instanceof Error ? error.message : String(error),
      })
    } finally {
      setIsCheckingStatus(false)
    }
  }, [lightragConfig.enabled, plugin])

  // Check status when enabled and expanded
  useEffect(() => {
    if (lightragConfig.enabled && isExpanded) {
      void checkStatus()
    }
  }, [lightragConfig.enabled, isExpanded, checkStatus])

  // Load env file content when expanded and in auto-start mode
  useEffect(() => {
    if (
      lightragConfig.enabled &&
      isExpanded &&
      lightragConfig.serverMode === 'auto-start' &&
      !envLoaded
    ) {
      void (async () => {
        try {
          const coordinator = plugin.getLightragCoordinator()
          const content = await coordinator.readEnvFile()
          setEnvContent(content)
          setEnvLoaded(true)
        } catch (error) {
          console.error('[LightRAG] Failed to load .env file:', error)
          setEnvContent(DEFAULT_LIGHTRAG_ENV)
          setEnvLoaded(true)
        }
      })()
    }
  }, [lightragConfig.enabled, isExpanded, lightragConfig.serverMode, envLoaded, plugin])

  // Check server process status when expanded in auto-start mode
  useEffect(() => {
    if (lightragConfig.enabled && isExpanded && lightragConfig.serverMode === 'auto-start') {
      const coordinator = plugin.getLightragCoordinator()
      setServerProcessRunning(coordinator.isServerProcessRunning())
    }
  }, [lightragConfig.enabled, isExpanded, lightragConfig.serverMode, plugin])

  const handleStartServer = useCallback(async () => {
    setIsStartingServer(true)
    const notice = new Notice(t('settings.lightrag.serverStarting', 'Starting LightRAG server...'), 0)

    try {
      const coordinator = plugin.getLightragCoordinator()
      const result = await coordinator.startServer()

      notice.hide()
      if (result.success) {
        new Notice(t('settings.lightrag.serverStarted', result.message), 5000)
        setServerProcessRunning(true)
        // Refresh status after starting
        void checkStatus()
      } else {
        // Log full error details to console
        const fullError = result.error || result.message
        console.error('[LightRAG] Server start failed:', fullError)

        // Show shortened notice with hint to check console
        const shortError = fullError.split('\n')[0].slice(0, 100)
        new Notice(
          t('settings.lightrag.serverStartFailed', 'Failed to start server: ') +
            shortError +
            (fullError.length > 100 ? '\n\n(Check console for full details)' : ''),
          10000,
        )
      }
    } catch (error) {
      notice.hide()
      const errorMsg = error instanceof Error ? error.message : String(error)
      console.error('[LightRAG] Server start exception:', error)
      new Notice(
        t('settings.lightrag.serverStartFailed', 'Failed to start server: ') + errorMsg,
        8000,
      )
    } finally {
      setIsStartingServer(false)
    }
  }, [plugin, t, checkStatus])

  const handleStopServer = useCallback(() => {
    setIsStoppingServer(true)

    try {
      const coordinator = plugin.getLightragCoordinator()
      const result = coordinator.stopServer()

      if (result.success) {
        new Notice(t('settings.lightrag.serverStopped', 'Server stopped'), 3000)
        setServerProcessRunning(false)
        setStatus({ running: false, indexedDocs: 0, error: 'Server stopped' })
      } else {
        new Notice(
          t('settings.lightrag.serverStopFailed', 'Failed to stop server: ') +
            (result.error || result.message),
          5000,
        )
      }
    } catch (error) {
      new Notice(
        t('settings.lightrag.serverStopFailed', 'Failed to stop server: ') +
          (error instanceof Error ? error.message : String(error)),
        5000,
      )
    } finally {
      setIsStoppingServer(false)
    }
  }, [plugin, t])

  const handleRestartServer = useCallback(async () => {
    setIsStartingServer(true)
    const notice = new Notice(
      t('settings.lightrag.serverRestarting', 'Restarting LightRAG server...'),
      0,
    )

    try {
      const coordinator = plugin.getLightragCoordinator()
      const result = await coordinator.restartServer()

      notice.hide()
      if (result.success) {
        new Notice(t('settings.lightrag.serverRestarted', 'Server restarted: ' + result.message), 5000)
        setServerProcessRunning(true)
        // Refresh status after restarting
        void checkStatus()
      } else {
        new Notice(
          t('settings.lightrag.serverRestartFailed', 'Failed to restart server: ') +
            (result.error || result.message),
          8000,
        )
        setServerProcessRunning(coordinator.isServerProcessRunning())
      }
    } catch (error) {
      notice.hide()
      new Notice(
        t('settings.lightrag.serverRestartFailed', 'Failed to restart server: ') +
          (error instanceof Error ? error.message : String(error)),
        8000,
      )
    } finally {
      setIsStartingServer(false)
    }
  }, [plugin, t, checkStatus])

  const handleSaveEnv = useCallback(async () => {
    setIsSavingEnv(true)
    try {
      // Write to file first (pass content directly to avoid timing issue)
      const coordinator = plugin.getLightragCoordinator()
      await coordinator.writeEnvFile(envContent)
      // Then save to settings
      updateLightragConfig({ envFileContent: envContent })
      new Notice(t('settings.lightrag.envSaved', '.env file saved successfully'))
    } catch (error) {
      console.error('[LightRAG] Failed to save .env file:', error)
      new Notice(
        t('settings.lightrag.envSaveFailed', 'Failed to save .env file: ') +
          (error instanceof Error ? error.message : String(error)),
      )
    } finally {
      setIsSavingEnv(false)
    }
  }, [envContent, updateLightragConfig, plugin, t])

  const handleIndexVault = useCallback(async () => {
    if (!lightragConfig.enabled) {
      new Notice(t('settings.lightrag.enableFirst', 'Please enable LightRAG first'))
      return
    }

    setIsIndexing(true)
    const notice = new Notice(t('settings.lightrag.indexing', 'Indexing vault with LightRAG...'), 0)

    try {
      const coordinator = plugin.getLightragCoordinator()
      const files = plugin.app.vault.getMarkdownFiles()

      // Read all files and prepare documents
      notice.setMessage(
        t('settings.lightrag.indexReadingFiles', `Reading ${files.length} files...`),
      )
      const documents = await Promise.all(
        files.map(async (file) => ({
          path: file.path,
          content: await plugin.app.vault.cachedRead(file),
        })),
      )

      // Submit all documents at once to start the pipeline
      notice.setMessage(
        t('settings.lightrag.indexSubmitting', `Submitting ${documents.length} documents...`),
      )
      const { trackId } = await coordinator.indexDocuments(documents)
      console.debug('[LightRAG] Indexing started, track ID:', trackId)

      // Poll for pipeline status until complete
      let lastBatch = -1
      let pollCount = 0
      const maxPolls = 600 // 10 minutes max (at 1 second intervals)

      while (pollCount < maxPolls) {
        await new Promise((resolve) => setTimeout(resolve, 1000))
        pollCount++

        try {
          const pipelineStatus = await coordinator.getPipelineStatus()

          if (!pipelineStatus.busy) {
            // Pipeline finished processing
            notice.setMessage(t('settings.lightrag.indexComplete', 'LightRAG indexing complete'))
            break
          }

          // Update progress notice
          if (pipelineStatus.currentBatch !== lastBatch) {
            lastBatch = pipelineStatus.currentBatch
            const progressMsg = t(
              'settings.lightrag.indexPipelineProgress',
              `Processing batch ${pipelineStatus.currentBatch}/${pipelineStatus.batches} (${pipelineStatus.docs} docs)`,
            )
            notice.setMessage(progressMsg)
            console.debug('[LightRAG] Pipeline progress:', pipelineStatus)
          }
        } catch (statusError) {
          // Log but don't fail - the server might be busy
          console.debug('[LightRAG] Pipeline status check error (will retry):', statusError)
        }
      }

      if (pollCount >= maxPolls) {
        notice.setMessage(
          t('settings.lightrag.indexTimeout', 'Indexing timeout - check server status'),
        )
      }

      void checkStatus()
    } catch (error) {
      console.error('[LightRAG] Indexing error:', error)
      notice.setMessage(
        t('settings.lightrag.indexFailed', 'LightRAG indexing failed: ') +
          (error instanceof Error ? error.message : String(error)),
      )
    } finally {
      setIsIndexing(false)
      setTimeout(() => notice.hide(), 3000)
    }
  }, [lightragConfig.enabled, plugin, t, checkStatus])

  const handleClearIndex = useCallback(async () => {
    if (clearConfirmText.toLowerCase() !== 'delete') {
      return
    }

    setIsClearing(true)
    const notice = new Notice(t('settings.lightrag.clearingIndex', 'Clearing LightRAG index...'), 0)

    try {
      const coordinator = plugin.getLightragCoordinator()
      await coordinator.clearIndex()
      notice.setMessage(t('settings.lightrag.clearIndexComplete', 'LightRAG index cleared'))
      setClearConfirmText('')
      void checkStatus()
    } catch (error) {
      console.error('[LightRAG] Clear index error:', error)
      notice.setMessage(
        t('settings.lightrag.clearIndexFailed', 'Failed to clear index: ') +
          (error instanceof Error ? error.message : String(error)),
      )
    } finally {
      setIsClearing(false)
      setTimeout(() => notice.hide(), 3000)
    }
  }, [clearConfirmText, plugin, t, checkStatus])

  // Build dropdown options as Record<string, string>
  const queryModeOptions: Record<string, string> = {
    local: t('settings.lightrag.queryModeLocal', 'Local (entity-centric)'),
    global: t('settings.lightrag.queryModeGlobal', 'Global (community-based)'),
    hybrid: t('settings.lightrag.queryModeHybrid', 'Hybrid (combined)'),
    naive: t('settings.lightrag.queryModeNaive', 'Naive (basic RAG)'),
    mix: t('settings.lightrag.queryModeMix', 'Mix (all modes)'),
  }

  const serverModeOptions: Record<string, string> = {
    external: t('settings.lightrag.serverModeExternal', 'External'),
    'auto-start': t('settings.lightrag.serverModeAutoStart', 'Auto-start'),
  }

  return (
    <div className="smtcmp-settings-section">
      <div className="smtcmp-settings-header">
        {t('settings.lightrag.title', 'LightRAG Integration')}
      </div>

      <ObsidianSetting
        name={t('settings.lightrag.enableLightrag', 'Enable LightRAG')}
        desc={t(
          'settings.lightrag.enableLightragDesc',
          'Use LightRAG for knowledge graph-based retrieval alongside or instead of vector RAG.',
        )}
      >
        <ObsidianToggle
          value={lightragConfig.enabled}
          onChange={(value) => updateLightragConfig({ enabled: value })}
        />
      </ObsidianSetting>

      {lightragConfig.enabled && (
        <>
          <ObsidianSetting
            name={t('settings.lightrag.serverUrl', 'Server URL')}
            desc={t(
              'settings.lightrag.serverUrlDesc',
              'URL of the LightRAG server (default: http://localhost:9621)',
            )}
          >
            <ObsidianTextInput
              value={lightragConfig.serverUrl}
              placeholder="http://localhost:9621"
              onChange={(value) => updateLightragConfig({ serverUrl: value })}
            />
          </ObsidianSetting>

          <ObsidianSetting
            name={t('settings.lightrag.defaultQueryMode', 'Default Query Mode')}
            desc={t(
              'settings.lightrag.defaultQueryModeDesc',
              'Default mode for LightRAG queries.',
            )}
          >
            <ObsidianDropdown
              value={lightragConfig.defaultQueryMode}
              options={queryModeOptions}
              onChange={(value) =>
                updateLightragConfig({ defaultQueryMode: value as LightRAGQueryMode })
              }
            />
          </ObsidianSetting>

          {/* Collapsible Advanced Settings */}
          <div className="smtcmp-provider-section">
            <div
              className="smtcmp-provider-header smtcmp-clickable"
              onClick={() => setIsExpanded((v) => !v)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  setIsExpanded((v) => !v)
                }
              }}
            >
              <div className="smtcmp-provider-expand-btn">
                {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              </div>
              <div className="smtcmp-provider-info">
                <span className="smtcmp-provider-id">
                  {t('settings.lightrag.advancedTitle', 'Advanced & Status')}
                </span>
                <span className="smtcmp-provider-type">
                  {status?.running
                    ? t('settings.lightrag.serverRunning', 'Server running')
                    : t('settings.lightrag.serverNotRunning', 'Server not running')}
                </span>
              </div>
            </div>

            {isExpanded && (
              <div className="smtcmp-provider-models">
                <ObsidianSetting
                  name={t('settings.lightrag.serverMode', 'Server Mode')}
                  desc={t(
                    'settings.lightrag.serverModeDesc',
                    'External: connect to running server. Auto-start: start server automatically.',
                  )}
                >
                  <ObsidianDropdown
                    value={lightragConfig.serverMode}
                    options={serverModeOptions}
                    onChange={(value) =>
                      updateLightragConfig({ serverMode: value as LightRAGServerMode })
                    }
                  />
                </ObsidianSetting>

                {lightragConfig.serverMode === 'auto-start' && (
                  <>
                    <ObsidianSetting
                      name={t('settings.lightrag.serverPath', 'Server Path')}
                      desc={t(
                        'settings.lightrag.serverPathDesc',
                        'Path to the lightrag-server binary.',
                      )}
                    >
                      <ObsidianTextInput
                        value={lightragConfig.serverPath ?? ''}
                        placeholder="/path/to/lightrag-server"
                        onChange={(value) => updateLightragConfig({ serverPath: value })}
                      />
                    </ObsidianSetting>

                    <ObsidianSetting
                      name={t('settings.lightrag.workingDir', 'Working Directory')}
                      desc={t(
                        'settings.lightrag.workingDirDesc',
                        'Directory where LightRAG stores its index and knowledge graph. Defaults to .lightrag in your vault.',
                      )}
                    >
                      <ObsidianTextInput
                        value={lightragConfig.workingDir ?? ''}
                        placeholder=".lightrag (in vault)"
                        onChange={(value) =>
                          updateLightragConfig({ workingDir: value || undefined })
                        }
                      />
                    </ObsidianSetting>

                    {/* .env File Editor */}
                    <ObsidianSetting
                      name={t('settings.lightrag.envConfig', 'Server Configuration (.env)')}
                      desc={t(
                        'settings.lightrag.envConfigDesc',
                        'Configure LLM binding, embedding model, and other server settings. This file will be written to the working directory.',
                      )}
                    />
                    <div className="smtcmp-lightrag-env-editor">
                      <ObsidianTextArea
                        value={envContent}
                        placeholder={DEFAULT_LIGHTRAG_ENV}
                        onChange={setEnvContent}
                        inputClassName="smtcmp-lightrag-env-textarea"
                      />
                      <div className="smtcmp-lightrag-env-actions">
                        <ObsidianButton
                          text={t('settings.lightrag.saveEnv', 'Save .env')}
                          onClick={() => void handleSaveEnv()}
                          disabled={isSavingEnv}
                        />
                        <ObsidianButton
                          text={t('settings.lightrag.resetEnv', 'Reset to Defaults')}
                          onClick={() => setEnvContent(DEFAULT_LIGHTRAG_ENV)}
                        />
                      </div>
                    </div>

                    {/* Server Control Buttons */}
                    <ObsidianSetting
                      name={t('settings.lightrag.serverControl', 'Server Control')}
                      desc={
                        serverProcessRunning
                          ? t('settings.lightrag.serverProcessRunning', 'Server process is running')
                          : t(
                              'settings.lightrag.serverProcessStopped',
                              'Server process is not running',
                            )
                      }
                    >
                      <div className="smtcmp-lightrag-server-controls">
                        {!serverProcessRunning ? (
                          <ObsidianButton
                            text={t('settings.lightrag.startServer', 'Start Server')}
                            onClick={() => void handleStartServer()}
                            disabled={isStartingServer || !lightragConfig.serverPath}
                          />
                        ) : (
                          <>
                            <ObsidianButton
                              text={t('settings.lightrag.stopServer', 'Stop')}
                              onClick={handleStopServer}
                              disabled={isStoppingServer}
                            />
                            <ObsidianButton
                              text={t('settings.lightrag.restartServer', 'Restart')}
                              onClick={() => void handleRestartServer()}
                              disabled={isStartingServer}
                            />
                          </>
                        )}
                      </div>
                    </ObsidianSetting>
                  </>
                )}

                {/* Status Display */}
                <ObsidianSetting
                  name={t('settings.lightrag.serverStatus', 'Server Status')}
                  desc={
                    status
                      ? status.running
                        ? t(
                            'settings.lightrag.statusRunning',
                            `Running - ${status.indexedDocs} documents indexed`,
                          )
                        : t('settings.lightrag.statusNotRunning', `Not running: ${status.error}`)
                      : t('settings.lightrag.statusUnknown', 'Click refresh to check')
                  }
                >
                  <ObsidianButton
                    icon="refresh-cw"
                    tooltip={t('settings.lightrag.refreshStatus', 'Refresh status')}
                    onClick={() => void checkStatus()}
                    disabled={isCheckingStatus}
                  />
                </ObsidianSetting>

                {/* Index Vault Button */}
                <ObsidianSetting
                  name={t('settings.lightrag.indexVault', 'Index Vault')}
                  desc={t(
                    'settings.lightrag.indexVaultDesc',
                    'Index all vault documents into LightRAG knowledge graph.',
                  )}
                >
                  <ObsidianButton
                    text={t('settings.lightrag.indexVaultButton', 'Index Vault')}
                    onClick={() => void handleIndexVault()}
                    disabled={isIndexing || !status?.running}
                  />
                </ObsidianSetting>

                {/* Auto-Index Toggle */}
                <ObsidianSetting
                  name={t('settings.lightrag.autoIndex', 'Auto-Index')}
                  desc={t(
                    'settings.lightrag.autoIndexDesc',
                    'Automatically index new and modified files. Changes are batched and sent every 30 seconds.',
                  )}
                >
                  <ObsidianToggle
                    value={lightragConfig.autoIndex ?? false}
                    onChange={(value) => updateLightragConfig({ autoIndex: value })}
                  />
                </ObsidianSetting>

                {/* Clear Index */}
                <ObsidianSetting
                  name={t('settings.lightrag.clearIndex', 'Clear Index')}
                  desc={t(
                    'settings.lightrag.clearIndexDesc',
                    'Delete all documents from the LightRAG index. Type "delete" to confirm.',
                  )}
                >
                  <div className="smtcmp-lightrag-clear-controls">
                    <ObsidianTextInput
                      value={clearConfirmText}
                      placeholder={t('settings.lightrag.clearIndexPlaceholder', 'Type "delete" to confirm')}
                      onChange={setClearConfirmText}
                    />
                    <ObsidianButton
                      text={t('settings.lightrag.clearIndexButton', 'Clear')}
                      onClick={() => void handleClearIndex()}
                      disabled={isClearing || !status?.running || clearConfirmText.toLowerCase() !== 'delete'}
                      warning={true}
                    />
                  </div>
                </ObsidianSetting>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}

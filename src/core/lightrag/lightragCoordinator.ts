import { ChildProcess, spawn } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'

import { Platform, requestUrl } from 'obsidian'

import { SmartComposerSettings } from '../../settings/schema/setting.types'
import {
  DEFAULT_LIGHTRAG_CONFIG,
  DEFAULT_LIGHTRAG_ENV,
  LightRAGConfig,
  LightRAGDocument,
  LightRAGQueryMode,
  LightRAGQueryResult,
  LightRAGStatus,
} from '../../types/lightrag.types'

type LightragCoordinatorDeps = {
  getSettings: () => SmartComposerSettings
  getVaultPath: () => string
}

/**
 * Coordinates LightRAG operations including:
 * - Auto-starting the LightRAG server (if configured)
 * - Querying the knowledge graph via REST API
 * - Indexing documents via REST API
 * - Managing server lifecycle
 */
export class LightragCoordinator {
  private readonly getSettings: () => SmartComposerSettings
  private readonly getVaultPath: () => string
  private serverProcess: ChildProcess | null = null
  private isStarting = false

  constructor(deps: LightragCoordinatorDeps) {
    this.getSettings = deps.getSettings
    this.getVaultPath = deps.getVaultPath
  }

  /**
   * Get the LightRAG configuration from settings.
   */
  private getConfig(): LightRAGConfig {
    const settings = this.getSettings()
    return settings.ragOptions.lightrag ?? DEFAULT_LIGHTRAG_CONFIG
  }

  /**
   * Check if LightRAG is enabled.
   */
  isEnabled(): boolean {
    return this.getConfig().enabled
  }

  /**
   * Get the working directory for LightRAG storage.
   */
  getWorkingDir(): string {
    const config = this.getConfig()
    const vaultPath = this.getVaultPath()
    return config.workingDir || `${vaultPath}/.lightrag`
  }

  /**
   * Write the .env file to the working directory.
   * Creates the directory if it doesn't exist.
   * Uses Node.js fs for absolute paths to work outside the vault.
   * @param content Optional content to write. If not provided, uses config.envFileContent or default.
   */
  async writeEnvFile(content?: string): Promise<void> {
    const config = this.getConfig()
    const workingDir = this.getWorkingDir()
    const envContent = content ?? config.envFileContent ?? DEFAULT_LIGHTRAG_ENV
    const envPath = path.join(workingDir, '.env')

    // Use Node.js fs for file operations (works with absolute paths)
    try {
      // Ensure working directory exists
      if (!fs.existsSync(workingDir)) {
        fs.mkdirSync(workingDir, { recursive: true })
        console.debug(`[LightRAG] Created working directory: ${workingDir}`)
      }

      // Write the .env file
      fs.writeFileSync(envPath, envContent, 'utf-8')
      console.debug(`[LightRAG] Wrote .env file to ${envPath}`)
    } catch (error) {
      console.error(`[LightRAG] Failed to write .env file:`, error)
      throw error
    }
  }

  /**
   * Read the current .env file content from the working directory.
   * Returns the default content if file doesn't exist.
   * Uses Node.js fs for absolute paths to work outside the vault.
   */
  async readEnvFile(): Promise<string> {
    const workingDir = this.getWorkingDir()
    const envPath = path.join(workingDir, '.env')

    try {
      if (fs.existsSync(envPath)) {
        return fs.readFileSync(envPath, 'utf-8')
      }
    } catch (error) {
      console.error(`[LightRAG] Failed to read .env file:`, error)
    }
    return DEFAULT_LIGHTRAG_ENV
  }

  /**
   * Ensure the LightRAG server is running.
   * For auto-start mode, this will spawn the server process.
   * For external mode, this just verifies the server is reachable.
   */
  async ensureServerRunning(): Promise<void> {
    const config = this.getConfig()

    if (!config.enabled) {
      return
    }

    if (config.serverMode === 'auto-start' && !this.serverProcess) {
      await this.startServer()
    }
  }

  /**
   * Result from a server operation.
   */
  private createResult(
    success: boolean,
    message: string,
    error?: string,
  ): { success: boolean; message: string; error?: string } {
    return { success, message, error }
  }

  /**
   * Check if the server process is currently running (managed by this coordinator).
   */
  isServerProcessRunning(): boolean {
    return this.serverProcess !== null
  }

  /**
   * Check if the server is currently starting.
   */
  isServerStarting(): boolean {
    return this.isStarting
  }

  /**
   * Start the LightRAG server.
   * Returns a result object with success status and message.
   */
  async startServer(): Promise<{ success: boolean; message: string; error?: string }> {
    if (!Platform.isDesktop) {
      return this.createResult(false, 'Auto-start is not supported on mobile')
    }

    const config = this.getConfig()

    if (config.serverMode !== 'auto-start') {
      return this.createResult(
        false,
        'Server mode is set to external. Please start the server manually or switch to auto-start mode.',
      )
    }

    if (this.isStarting) {
      return this.createResult(false, 'Server is already starting...')
    }

    if (this.serverProcess) {
      return this.createResult(false, 'Server is already running')
    }

    if (!config.serverPath) {
      return this.createResult(false, 'No server path configured. Please set the server path first.')
    }

    this.isStarting = true

    // Accumulated output for error reporting
    let stdoutBuffer = ''
    let stderrBuffer = ''
    let startupError: string | null = null
    let exitCode: number | null = null

    try {
      // Parse the server URL to get host and port
      const url = new URL(config.serverUrl)
      const host = url.hostname
      const port = url.port || '9621'
      const workingDir = this.getWorkingDir()

      // Ensure working directory exists (use Node.js fs for absolute paths)
      console.debug(`[LightRAG] Checking working directory: ${workingDir}`)
      try {
        if (!fs.existsSync(workingDir)) {
          fs.mkdirSync(workingDir, { recursive: true })
          console.debug(`[LightRAG] Created working directory: ${workingDir}`)
        } else {
          console.debug(`[LightRAG] Working directory already exists: ${workingDir}`)
        }
      } catch (mkdirError) {
        console.error(`[LightRAG] Failed to create working directory: ${workingDir}`, mkdirError)
        return this.createResult(
          false,
          'Failed to create working directory',
          `Could not create ${workingDir}: ${mkdirError instanceof Error ? mkdirError.message : String(mkdirError)}`,
        )
      }

      // Ensure .env file exists in working directory
      console.debug(`[LightRAG] Writing .env file to: ${workingDir}/.env`)
      await this.writeEnvFile()

      const cmdLine = `${config.serverPath} --host ${host} --port ${port} --working-dir ${workingDir}`
      console.debug(`[LightRAG] Starting server: ${cmdLine}`)
      console.debug(`[LightRAG] Server cwd: ${workingDir}`)

      // Spawn the lightrag-server process with cwd set to working directory
      // This ensures relative paths (like lightrag.log) are created in the working directory
      this.serverProcess = spawn(config.serverPath, [
        '--host',
        host,
        '--port',
        port,
        '--working-dir',
        workingDir,
      ], {
        cwd: workingDir,
      })

      this.serverProcess.on('error', (error) => {
        console.error('[LightRAG] Server process error:', error)
        startupError = `Process error: ${error.message}`
        if ('code' in error) {
          startupError += ` (code: ${(error as NodeJS.ErrnoException).code})`
        }
        this.serverProcess = null
      })

      this.serverProcess.on('exit', (code, signal) => {
        exitCode = code
        console.debug(`[LightRAG] Server process exited with code ${code}, signal ${signal}`)
        this.serverProcess = null
      })

      // Capture stdout
      this.serverProcess.stdout?.on('data', (data) => {
        const output = data.toString()
        stdoutBuffer += output
        console.debug('[LightRAG] Server stdout:', output.trim())
      })

      // Capture stderr
      this.serverProcess.stderr?.on('data', (data) => {
        const output = data.toString()
        stderrBuffer += output
        console.debug('[LightRAG] Server stderr:', output.trim())
      })

      // Wait for the server to start
      await new Promise((resolve) => setTimeout(resolve, 2000))

      // Check if process is still running
      if (!this.serverProcess || startupError) {
        // Build detailed error message
        let errorDetail = startupError || `Process exited with code ${exitCode}`

        // Add stderr output if available (increased buffer for full tracebacks)
        if (stderrBuffer.trim()) {
          errorDetail += `\n\nStderr:\n${stderrBuffer.trim().slice(0, 2000)}`
        }

        // Add stdout output if stderr is empty and stdout has content
        if (!stderrBuffer.trim() && stdoutBuffer.trim()) {
          errorDetail += `\n\nOutput:\n${stdoutBuffer.trim().slice(0, 2000)}`
        }

        console.error('[LightRAG] Server failed to start:', errorDetail)
        return this.createResult(false, 'Server failed to start', errorDetail)
      }

      console.debug('[LightRAG] Server started successfully')
      return this.createResult(true, `Server started on ${host}:${port}`)
    } catch (error) {
      console.error('[LightRAG] Failed to start server:', error)
      this.serverProcess = null
      return this.createResult(
        false,
        'Failed to start server',
        error instanceof Error ? error.message : String(error),
      )
    } finally {
      this.isStarting = false
    }
  }

  /**
   * Stop the LightRAG server (if managed by this coordinator).
   * Returns a result object with success status and message.
   */
  stopServer(): { success: boolean; message: string; error?: string } {
    if (!this.serverProcess) {
      return this.createResult(false, 'No server process is running')
    }

    try {
      this.serverProcess.kill()
      this.serverProcess = null
      console.debug('[LightRAG] Server stopped')
      return this.createResult(true, 'Server stopped successfully')
    } catch (error) {
      console.error('[LightRAG] Error stopping server:', error)
      return this.createResult(
        false,
        'Failed to stop server',
        error instanceof Error ? error.message : String(error),
      )
    }
  }

  /**
   * Restart the LightRAG server.
   * Returns a result object with success status and message.
   */
  async restartServer(): Promise<{ success: boolean; message: string; error?: string }> {
    // Stop if running
    if (this.serverProcess) {
      const stopResult = this.stopServer()
      if (!stopResult.success) {
        return stopResult
      }
      // Give it a moment to fully stop
      await new Promise((resolve) => setTimeout(resolve, 500))
    }

    // Start the server
    return this.startServer()
  }

  /**
   * Query the LightRAG knowledge graph via REST API.
   */
  async query(
    query: string,
    mode?: LightRAGQueryMode,
    onlyContext = false,
  ): Promise<LightRAGQueryResult> {
    const config = this.getConfig()

    if (!config.enabled) {
      throw new Error('LightRAG is not enabled')
    }

    const queryMode = mode ?? config.defaultQueryMode
    const queryUrl = `${config.serverUrl}/query`

    try {
      console.debug(`[LightRAG] Querying: ${query.slice(0, 50)}... (mode: ${queryMode})`)

      const response = await requestUrl({
        url: queryUrl,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
                  },
        body: JSON.stringify({
          query,
          mode: queryMode,
          only_need_context: onlyContext,
          include_references: true,
        }),
        throw: false,
      })

      if (response.status >= 200 && response.status < 300) {
        const data = response.json
        return {
          response: data.response || data.message || JSON.stringify(data),
          mode: queryMode,
          references: data.references,
        }
      } else {
        const errorText = response.text || `HTTP ${response.status}`
        throw new Error(`Query failed: ${errorText}`)
      }
    } catch (error) {
      console.error('[LightRAG] Query error:', error)
      throw error
    }
  }

  /**
   * Index documents into LightRAG via REST API.
   * Returns the track_id for monitoring progress.
   */
  async indexDocuments(
    documents: LightRAGDocument[],
  ): Promise<{ trackId: string; message: string }> {
    const config = this.getConfig()

    if (!config.enabled) {
      throw new Error('LightRAG is not enabled')
    }

    if (documents.length === 0) {
      return { trackId: '', message: 'No documents to index' }
    }

    const indexUrl = `${config.serverUrl}/documents/texts`

    try {
      console.debug(`[LightRAG] Indexing ${documents.length} documents`)

      // Prepare the request body
      const texts = documents.map((doc) => doc.content)
      const fileSources = documents.map((doc) => doc.path)

      const response = await requestUrl({
        url: indexUrl,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
                  },
        body: JSON.stringify({
          texts,
          file_sources: fileSources,
        }),
        throw: false,
      })

      if (response.status >= 200 && response.status < 300) {
        const data = response.json
        console.debug('[LightRAG] Indexing request accepted:', data)
        return {
          trackId: data.track_id || '',
          message: data.message || 'Indexing started',
        }
      } else {
        const errorText = response.text || `HTTP ${response.status}`
        throw new Error(`Indexing failed: ${errorText}`)
      }
    } catch (error) {
      console.error('[LightRAG] Indexing error:', error)
      throw error
    }
  }

  /**
   * Get the current pipeline status.
   */
  async getPipelineStatus(): Promise<{
    busy: boolean
    jobName: string
    docs: number
    batches: number
    currentBatch: number
    latestMessage: string
  }> {
    const config = this.getConfig()
    const statusUrl = `${config.serverUrl}/documents/pipeline_status`

    try {
      const response = await requestUrl({
        url: statusUrl,
        method: 'GET',
        headers: {
                  },
        throw: false,
      })

      if (response.status >= 200 && response.status < 300) {
        const data = response.json
        return {
          busy: data.busy || false,
          jobName: data.job_name || '',
          docs: data.docs || 0,
          batches: data.batchs || 0, // Note: API uses 'batchs' (typo in API)
          currentBatch: data.cur_batch || 0,
          latestMessage: data.latest_message || '',
        }
      } else {
        throw new Error(`Pipeline status check failed: HTTP ${response.status}`)
      }
    } catch (error) {
      console.error('[LightRAG] Pipeline status error:', error)
      throw error
    }
  }

  /**
   * Get the status of documents by track ID.
   */
  async getTrackStatus(trackId: string): Promise<{
    trackId: string
    totalCount: number
    statusSummary: Record<string, number>
  }> {
    const config = this.getConfig()
    const statusUrl = `${config.serverUrl}/documents/track_status/${encodeURIComponent(trackId)}`

    try {
      const response = await requestUrl({
        url: statusUrl,
        method: 'GET',
        headers: {
                  },
        throw: false,
      })

      if (response.status >= 200 && response.status < 300) {
        const data = response.json
        return {
          trackId: data.track_id || trackId,
          totalCount: data.total_count || 0,
          statusSummary: data.status_summary || {},
        }
      } else {
        throw new Error(`Track status check failed: HTTP ${response.status}`)
      }
    } catch (error) {
      console.error('[LightRAG] Track status error:', error)
      throw error
    }
  }

  /**
   * Check if the server is reachable via HTTP.
   * This is a direct health check that doesn't require MCP.
   */
  private async checkServerHealth(): Promise<{ running: boolean; error?: string }> {
    const config = this.getConfig()
    const healthUrl = `${config.serverUrl}/health`

    try {
      const response = await requestUrl({
        url: healthUrl,
        method: 'GET',
        throw: false,
      })

      if (response.status >= 200 && response.status < 300) {
        return { running: true }
      } else {
        return { running: false, error: `HTTP ${response.status}` }
      }
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error)
      return { running: false, error: errorMsg }
    }
  }

  /**
   * Get the status of the LightRAG server.
   * First tries a direct HTTP health check, then falls back to MCP if available.
   */
  async getStatus(): Promise<LightRAGStatus> {
    const config = this.getConfig()

    if (!config.enabled) {
      return {
        running: false,
        indexedDocs: 0,
        error: 'LightRAG is not enabled',
      }
    }

    // First, try direct HTTP health check
    const healthCheck = await this.checkServerHealth()
    console.debug('[LightRAG] Health check result:', healthCheck)

    if (!healthCheck.running) {
      return {
        running: false,
        indexedDocs: 0,
        error: healthCheck.error || 'Server not reachable',
      }
    }

    // Server is running, try to get document count via REST API
    try {
      const statusUrl = `${config.serverUrl}/documents/status_counts`
      const response = await requestUrl({
        url: statusUrl,
        method: 'GET',
        headers: {
                  },
        throw: false,
      })

      if (response.status >= 200 && response.status < 300) {
        const data = response.json
        // The status_counts endpoint returns counts by status
        // Sum up all documents regardless of status
        let indexedDocs = 0
        if (typeof data === 'object' && data !== null) {
          for (const count of Object.values(data)) {
            if (typeof count === 'number') {
              indexedDocs += count
            }
          }
        }
        return {
          running: true,
          indexedDocs,
        }
      } else {
        // Status endpoint failed but health check passed
        return {
          running: true,
          indexedDocs: 0,
        }
      }
    } catch (error) {
      console.debug('[LightRAG] Status count check failed:', error)
      return {
        running: true,
        indexedDocs: 0,
      }
    }
  }

  /**
   * Clear all indexed documents via REST API.
   */
  async clearIndex(): Promise<void> {
    const config = this.getConfig()

    if (!config.enabled) {
      throw new Error('LightRAG is not enabled')
    }

    const clearUrl = `${config.serverUrl}/documents`

    try {
      console.debug('[LightRAG] Clearing all documents')

      const response = await requestUrl({
        url: clearUrl,
        method: 'DELETE',
        headers: {
                  },
        throw: false,
      })

      if (response.status >= 200 && response.status < 300) {
        console.debug('[LightRAG] Documents cleared successfully')
      } else {
        const errorText = response.text || `HTTP ${response.status}`
        throw new Error(`Clear index failed: ${errorText}`)
      }
    } catch (error) {
      console.error('[LightRAG] Clear index error:', error)
      throw error
    }
  }

  /**
   * Delete specific documents by their IDs via REST API.
   * @param docIds Array of document IDs to delete
   * @param options Optional settings for deletion
   */
  async deleteDocuments(
    docIds: string[],
    options?: { deleteFile?: boolean; deleteLlmCache?: boolean },
  ): Promise<{ status: string; message: string }> {
    const config = this.getConfig()

    if (!config.enabled) {
      throw new Error('LightRAG is not enabled')
    }

    if (docIds.length === 0) {
      return { status: 'success', message: 'No documents to delete' }
    }

    const deleteUrl = `${config.serverUrl}/documents/delete_document`

    try {
      console.debug(`[LightRAG] Deleting ${docIds.length} documents`)

      const response = await requestUrl({
        url: deleteUrl,
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
                  },
        body: JSON.stringify({
          doc_ids: docIds,
          delete_file: options?.deleteFile ?? false,
          delete_llm_cache: options?.deleteLlmCache ?? false,
        }),
        throw: false,
      })

      if (response.status >= 200 && response.status < 300) {
        const data = response.json
        console.debug('[LightRAG] Documents deleted:', data)
        return {
          status: data.status || 'success',
          message: data.message || 'Documents deleted',
        }
      } else {
        const errorText = response.text || `HTTP ${response.status}`
        throw new Error(`Delete documents failed: ${errorText}`)
      }
    } catch (error) {
      console.error('[LightRAG] Delete documents error:', error)
      throw error
    }
  }

  /**
   * Look up documents by file path to get their doc IDs.
   * @param filePaths Array of file paths to look up
   * @returns Map of file_path -> doc_id for found documents
   */
  async lookupDocumentIdsByFilePath(
    filePaths: string[],
  ): Promise<Map<string, string>> {
    const config = this.getConfig()

    if (!config.enabled) {
      throw new Error('LightRAG is not enabled')
    }

    const result = new Map<string, string>()
    if (filePaths.length === 0) {
      return result
    }

    const filePathSet = new Set(filePaths)
    const paginatedUrl = `${config.serverUrl}/documents/paginated`

    try {
      let page = 1
      const pageSize = 200
      let hasMore = true

      while (hasMore && filePathSet.size > 0) {
        const response = await requestUrl({
          url: paginatedUrl,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
                      },
          body: JSON.stringify({
            page,
            page_size: pageSize,
            sort_field: 'updated_at',
            sort_direction: 'desc',
          }),
          throw: false,
        })

        if (response.status >= 200 && response.status < 300) {
          const data = response.json
          const documents = data.documents || []

          for (const doc of documents) {
            if (filePathSet.has(doc.file_path)) {
              result.set(doc.file_path, doc.id)
              filePathSet.delete(doc.file_path)
            }
          }

          hasMore = data.pagination?.has_next ?? false
          page++
        } else {
          console.error('[LightRAG] Paginated lookup failed:', response.text)
          break
        }
      }

      return result
    } catch (error) {
      console.error('[LightRAG] Lookup documents error:', error)
      throw error
    }
  }

  /**
   * Clean up resources on plugin unload.
   */
  cleanup(): void {
    console.debug('[LightRAG] Cleanup called, serverProcess:', !!this.serverProcess)
    if (this.serverProcess) {
      const pid = this.serverProcess.pid
      this.serverProcess = null // Clear reference immediately

      if (pid) {
        try {
          console.debug(`[LightRAG] Killing server process (PID: ${pid})`)

          // Use process.kill directly with SIGTERM for graceful shutdown
          // This works even after we clear our reference
          process.kill(pid, 'SIGTERM')

          console.debug('[LightRAG] Server process SIGTERM sent')
        } catch (error) {
          // ESRCH means process doesn't exist (already dead)
          if ((error as NodeJS.ErrnoException).code !== 'ESRCH') {
            console.error('[LightRAG] Error killing server process:', error)
          }
        }
      }
    }
  }
}

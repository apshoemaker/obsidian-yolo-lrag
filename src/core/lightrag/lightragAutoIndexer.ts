import { App, Events, TAbstractFile, TFile } from 'obsidian'

import { LightragCoordinator } from './lightragCoordinator'

/** Record of an indexed document */
export interface IndexedDocRecord {
  /** Document ID from LightRAG */
  docId: string
  /** File path in the vault */
  filePath: string
  /** Timestamp when indexed */
  indexedAt: number
}

/** Persisted state for the auto-indexer */
export interface AutoIndexerState {
  /** Map of file path to indexed document record */
  indexedDocs: Record<string, IndexedDocRecord>
}

type AutoIndexerDeps = {
  app: App
  coordinator: LightragCoordinator
  getAutoIndexEnabled: () => boolean
  loadState: () => Promise<AutoIndexerState | null>
  saveState: (state: AutoIndexerState) => Promise<void>
}

type FileAction = 'index' | 'delete'

interface QueuedFile {
  path: string
  action: FileAction
}

/**
 * Automatically indexes vault files to LightRAG when they are created, modified, or deleted.
 *
 * Features:
 * - Listens to vault events (create, modify, delete, rename)
 * - Debounces rapid changes to avoid hammering the server
 * - Batches multiple file changes into single API calls
 * - Tracks indexed documents to enable deletion by doc_id
 * - Persists state across plugin reloads
 */
export class LightRAGAutoIndexer extends Events {
  private app: App
  private coordinator: LightragCoordinator
  private getAutoIndexEnabled: () => boolean
  private loadState: () => Promise<AutoIndexerState | null>
  private saveState: (state: AutoIndexerState) => Promise<void>

  private indexedDocs: Map<string, IndexedDocRecord> = new Map()
  private pendingFiles: Map<string, FileAction> = new Map()
  private debounceTimer: NodeJS.Timeout | null = null
  private isProcessing = false
  private isInitialized = false

  // Configuration
  private readonly DEBOUNCE_MS = 30000 // 30 seconds
  private readonly BATCH_SIZE = 50
  private readonly DELETE_BATCH_SIZE = 20

  constructor(deps: AutoIndexerDeps) {
    super()
    this.app = deps.app
    this.coordinator = deps.coordinator
    this.getAutoIndexEnabled = deps.getAutoIndexEnabled
    this.loadState = deps.loadState
    this.saveState = deps.saveState
  }

  /**
   * Initialize the auto-indexer and start listening to vault events.
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) return

    // Load persisted state
    const state = await this.loadState()
    if (state?.indexedDocs) {
      this.indexedDocs = new Map(Object.entries(state.indexedDocs))
      console.debug(`[LightRAG AutoIndexer] Loaded ${this.indexedDocs.size} indexed doc records`)
    }

    // Register vault event listeners
    this.app.vault.on('create', this.handleFileCreate)
    this.app.vault.on('modify', this.handleFileModify)
    this.app.vault.on('delete', this.handleFileDelete)
    this.app.vault.on('rename', this.handleFileRename)

    this.isInitialized = true
    console.debug('[LightRAG AutoIndexer] Initialized')
  }

  /**
   * Stop listening to vault events and clean up.
   */
  cleanup(): void {
    this.app.vault.off('create', this.handleFileCreate)
    this.app.vault.off('modify', this.handleFileModify)
    this.app.vault.off('delete', this.handleFileDelete)
    this.app.vault.off('rename', this.handleFileRename)

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = null
    }

    this.isInitialized = false
    console.debug('[LightRAG AutoIndexer] Cleaned up')
  }

  /**
   * Get the current number of pending files in the queue.
   */
  getPendingCount(): number {
    return this.pendingFiles.size
  }

  /**
   * Get the current number of indexed documents tracked.
   */
  getIndexedCount(): number {
    return this.indexedDocs.size
  }

  /**
   * Check if the indexer is currently processing files.
   */
  isCurrentlyProcessing(): boolean {
    return this.isProcessing
  }

  /**
   * Force an immediate flush of pending files.
   */
  async flushNow(): Promise<void> {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = null
    }
    await this.flush()
  }

  /**
   * Update the indexed docs cache after a manual "Index Vault" operation.
   * This queries LightRAG to get all doc IDs and updates our local mapping.
   */
  async syncFromServer(): Promise<void> {
    try {
      console.debug('[LightRAG AutoIndexer] Syncing indexed docs from server...')

      const allFilePaths = this.app.vault.getMarkdownFiles().map(f => f.path)
      const docIdMap = await this.coordinator.lookupDocumentIdsByFilePath(allFilePaths)

      // Update our local cache
      const now = Date.now()
      for (const [filePath, docId] of docIdMap) {
        this.indexedDocs.set(filePath, {
          docId,
          filePath,
          indexedAt: now,
        })
      }

      await this.persistState()
      console.debug(`[LightRAG AutoIndexer] Synced ${docIdMap.size} documents from server`)
    } catch (error) {
      console.error('[LightRAG AutoIndexer] Failed to sync from server:', error)
    }
  }

  /**
   * Clear the local indexed docs cache (e.g., after "Clear Index").
   */
  async clearCache(): Promise<void> {
    this.indexedDocs.clear()
    this.pendingFiles.clear()
    await this.persistState()
    console.debug('[LightRAG AutoIndexer] Cache cleared')
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Event Handlers
  // ─────────────────────────────────────────────────────────────────────────────

  private handleFileCreate = (file: TAbstractFile): void => {
    if (!this.shouldProcessFile(file)) return
    this.queueFile(file.path, 'index')
  }

  private handleFileModify = (file: TAbstractFile): void => {
    if (!this.shouldProcessFile(file)) return
    this.queueFile(file.path, 'index')
  }

  private handleFileDelete = (file: TAbstractFile): void => {
    if (!this.shouldProcessFile(file)) return
    this.queueFile(file.path, 'delete')
  }

  private handleFileRename = (file: TAbstractFile, oldPath: string): void => {
    if (!this.shouldProcessFile(file)) return
    // Delete the old path and index the new path
    this.queueFile(oldPath, 'delete')
    this.queueFile(file.path, 'index')
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Queue Management
  // ─────────────────────────────────────────────────────────────────────────────

  private shouldProcessFile(file: TAbstractFile): boolean {
    // Only process if auto-indexing is enabled
    if (!this.getAutoIndexEnabled()) return false

    // Only process markdown files
    if (!(file instanceof TFile)) return false
    if (file.extension !== 'md') return false

    return true
  }

  private queueFile(path: string, action: FileAction): void {
    // If we're queuing an index after a delete was queued, the index wins
    // If we're queuing a delete after an index was queued, the delete wins
    this.pendingFiles.set(path, action)
    this.scheduleFlush()

    console.debug(`[LightRAG AutoIndexer] Queued ${action}: ${path} (${this.pendingFiles.size} pending)`)
  }

  private scheduleFlush(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer)
    }
    this.debounceTimer = setTimeout(() => {
      void this.flush()
    }, this.DEBOUNCE_MS)
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Flush Processing
  // ─────────────────────────────────────────────────────────────────────────────

  private async flush(): Promise<void> {
    if (this.isProcessing || this.pendingFiles.size === 0) return
    if (!this.getAutoIndexEnabled()) {
      this.pendingFiles.clear()
      return
    }

    this.isProcessing = true
    this.trigger('processing-start')

    try {
      // Snapshot the pending files and clear the queue
      const batch = Array.from(this.pendingFiles.entries())
      this.pendingFiles.clear()

      // Separate into index and delete operations
      const toIndex: string[] = []
      const toDelete: string[] = []

      for (const [path, action] of batch) {
        if (action === 'index') {
          toIndex.push(path)
        } else {
          toDelete.push(path)
        }
      }

      // Process deletes first
      if (toDelete.length > 0) {
        await this.processDeletes(toDelete)
      }

      // Process indexes
      if (toIndex.length > 0) {
        await this.processIndexes(toIndex)
      }

      await this.persistState()

    } catch (error) {
      console.error('[LightRAG AutoIndexer] Flush error:', error)
    } finally {
      this.isProcessing = false
      this.trigger('processing-end')
    }
  }

  private async processDeletes(filePaths: string[]): Promise<void> {
    console.debug(`[LightRAG AutoIndexer] Processing ${filePaths.length} deletes`)

    // Find doc IDs for files we know about
    const docIdsToDelete: string[] = []
    const pathsToLookup: string[] = []

    for (const path of filePaths) {
      const record = this.indexedDocs.get(path)
      if (record) {
        docIdsToDelete.push(record.docId)
        this.indexedDocs.delete(path)
      } else {
        // We don't have a record, need to look it up
        pathsToLookup.push(path)
      }
    }

    // Look up any unknown paths
    if (pathsToLookup.length > 0) {
      try {
        const foundDocs = await this.coordinator.lookupDocumentIdsByFilePath(pathsToLookup)
        for (const [, docId] of foundDocs) {
          docIdsToDelete.push(docId)
        }
      } catch (error) {
        console.warn('[LightRAG AutoIndexer] Failed to lookup docs for deletion:', error)
      }
    }

    // Delete in batches
    if (docIdsToDelete.length > 0) {
      for (let i = 0; i < docIdsToDelete.length; i += this.DELETE_BATCH_SIZE) {
        const batch = docIdsToDelete.slice(i, i + this.DELETE_BATCH_SIZE)
        try {
          await this.coordinator.deleteDocuments(batch)
          console.debug(`[LightRAG AutoIndexer] Deleted ${batch.length} documents`)
        } catch (error) {
          console.error('[LightRAG AutoIndexer] Failed to delete documents:', error)
        }
      }
    }
  }

  private async processIndexes(filePaths: string[]): Promise<void> {
    console.debug(`[LightRAG AutoIndexer] Processing ${filePaths.length} indexes`)

    // Read file contents and prepare documents
    const documents: { path: string; content: string }[] = []

    for (const path of filePaths.slice(0, this.BATCH_SIZE)) {
      const file = this.app.vault.getAbstractFileByPath(path)
      if (file instanceof TFile) {
        try {
          const content = await this.app.vault.cachedRead(file)
          documents.push({ path, content })
        } catch (error) {
          console.warn(`[LightRAG AutoIndexer] Failed to read file ${path}:`, error)
        }
      }
    }

    if (documents.length === 0) return

    // Index the documents
    try {
      const { trackId } = await this.coordinator.indexDocuments(documents)
      console.debug(`[LightRAG AutoIndexer] Indexed ${documents.length} documents (track: ${trackId})`)

      // Update our cache with placeholder records
      // The actual doc IDs will be synced later if needed
      const now = Date.now()
      for (const doc of documents) {
        this.indexedDocs.set(doc.path, {
          docId: '', // Will be populated on sync
          filePath: doc.path,
          indexedAt: now,
        })
      }

      // If there are more files than our batch size, re-queue them
      if (filePaths.length > this.BATCH_SIZE) {
        const remaining = filePaths.slice(this.BATCH_SIZE)
        for (const path of remaining) {
          this.pendingFiles.set(path, 'index')
        }
        this.scheduleFlush()
      }

    } catch (error) {
      console.error('[LightRAG AutoIndexer] Failed to index documents:', error)
      // Re-queue failed files for retry
      for (const doc of documents) {
        this.pendingFiles.set(doc.path, 'index')
      }
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Persistence
  // ─────────────────────────────────────────────────────────────────────────────

  private async persistState(): Promise<void> {
    const state: AutoIndexerState = {
      indexedDocs: Object.fromEntries(this.indexedDocs),
    }
    await this.saveState(state)
  }
}

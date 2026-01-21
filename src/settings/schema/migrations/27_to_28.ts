/**
 * Migration from version 27 to 28.
 *
 * Removes vector RAG (PGlite/pgvector) related settings, keeping only LightRAG:
 * - Removes embeddingModels array
 * - Removes embeddingModelId
 * - Removes vector RAG fields from ragOptions (enabled, chunkSize, minSimilarity,
 *   limit, autoUpdateEnabled, autoUpdateIntervalHours, lastAutoUpdateAt, ragMode,
 *   excludePatterns, includePatterns)
 * - Keeps only thresholdTokens and lightrag in ragOptions
 */
export const migrateFrom27To28 = (
  data: Record<string, unknown>,
): Record<string, unknown> => {
  // Remove embeddingModels and embeddingModelId from top-level settings
  const { embeddingModels, embeddingModelId, ...restData } = data as Record<
    string,
    unknown
  > & {
    embeddingModels?: unknown
    embeddingModelId?: unknown
  }

  const ragOptions = restData['ragOptions'] as
    | Record<string, unknown>
    | undefined

  // If ragOptions exists, clean up vector RAG fields
  if (ragOptions && typeof ragOptions === 'object') {
    const {
      enabled,
      chunkSize,
      minSimilarity,
      limit,
      autoUpdateEnabled,
      autoUpdateIntervalHours,
      lastAutoUpdateAt,
      ragMode,
      excludePatterns,
      includePatterns,
      ...cleanedRagOptions
    } = ragOptions as Record<string, unknown> & {
      enabled?: unknown
      chunkSize?: unknown
      minSimilarity?: unknown
      limit?: unknown
      autoUpdateEnabled?: unknown
      autoUpdateIntervalHours?: unknown
      lastAutoUpdateAt?: unknown
      ragMode?: unknown
      excludePatterns?: unknown
      includePatterns?: unknown
    }

    return {
      ...restData,
      ragOptions: cleanedRagOptions,
    }
  }

  return restData
}

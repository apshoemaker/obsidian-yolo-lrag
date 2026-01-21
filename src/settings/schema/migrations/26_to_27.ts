/**
 * Migration from version 26 to 27.
 *
 * Adds LightRAG integration settings to ragOptions:
 * - ragMode: 'vector' | 'lightrag' | 'hybrid' (default: 'vector')
 * - lightrag: LightRAG configuration object (optional)
 */
export const migrateFrom26To27 = (
  data: Record<string, unknown>,
): Record<string, unknown> => {
  const ragOptions = data['ragOptions'] as Record<string, unknown> | undefined

  // If ragOptions exists, add the new fields with defaults
  if (ragOptions && typeof ragOptions === 'object') {
    return {
      ...data,
      ragOptions: {
        ...ragOptions,
        ragMode: ragOptions['ragMode'] ?? 'vector',
        lightrag: ragOptions['lightrag'] ?? undefined,
      },
    }
  }

  // If no ragOptions, the schema defaults will handle it
  return data
}

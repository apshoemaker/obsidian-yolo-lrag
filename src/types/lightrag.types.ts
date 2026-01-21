/**
 * Types for LightRAG integration.
 */

/** Query modes supported by LightRAG */
export type LightRAGQueryMode = 'local' | 'global' | 'hybrid' | 'naive' | 'mix'

/** Server modes for LightRAG */
export type LightRAGServerMode = 'external' | 'auto-start'

/** RAG mode selection */
export type RAGMode = 'vector' | 'lightrag' | 'hybrid'

/** LightRAG configuration options */
export interface LightRAGConfig {
  /** Whether LightRAG is enabled */
  enabled: boolean
  /** How the server is managed */
  serverMode: LightRAGServerMode
  /** URL of the LightRAG server */
  serverUrl: string
  /** Path to lightrag-server binary (for auto-start mode) */
  serverPath?: string
  /** Working directory for LightRAG storage (index, knowledge graph, etc.) */
  workingDir?: string
  /** Content of the .env file for server configuration */
  envFileContent?: string
  /** Default query mode */
  defaultQueryMode: LightRAGQueryMode
  /** Whether to automatically index new/modified files */
  autoIndex?: boolean
}

/** Result from a LightRAG query */
export interface LightRAGQueryResult {
  /** The response text */
  response: string
  /** The query mode used */
  mode: LightRAGQueryMode
  /** Optional references from LightRAG API (v1.4.9+) */
  references?: LightRAGReference[]
}

/** Reference from LightRAG API (v1.4.9+) */
export interface LightRAGReference {
  /** Unique reference identifier */
  reference_id: string
  /** File path of the source document */
  file_path: string
  /** Optional chunk content */
  content?: string[]
}

/** Status of the LightRAG server */
export interface LightRAGStatus {
  /** Whether the server is running */
  running: boolean
  /** Number of indexed documents */
  indexedDocs: number
  /** Error message if not running */
  error?: string
}

/** Document to be indexed */
export interface LightRAGDocument {
  /** Document path */
  path: string
  /** Document content */
  content: string
}

/** Default LightRAG configuration */
export const DEFAULT_LIGHTRAG_CONFIG: LightRAGConfig = {
  enabled: false,
  serverMode: 'external',
  serverUrl: 'http://localhost:9621',
  defaultQueryMode: 'hybrid',
  autoIndex: false,
}

/** Default .env file content for LightRAG server */
export const DEFAULT_LIGHTRAG_ENV = `# LightRAG Server Configuration
# Documentation: https://github.com/HKUDS/LightRAG

# --- Server Settings ---
HOST=127.0.0.1
PORT=9621

# --- LLM Configuration ---
# Options: ollama, openai, gemini, azure_openai, aws_bedrock
LLM_BINDING=ollama
LLM_MODEL=llama3.2

# For OpenAI:
# LLM_BINDING=openai
# LLM_MODEL=gpt-4o-mini
# OPENAI_API_KEY=your-key-here

# For Gemini:
# LLM_BINDING=gemini
# LLM_MODEL=gemini-2.0-flash
# GEMINI_API_KEY=your-key-here

# --- Embedding Configuration ---
# Options: ollama, openai, gemini, azure_openai, aws_bedrock, jina
EMBEDDING_BINDING=ollama
EMBEDDING_MODEL=nomic-embed-text
EMBEDDING_DIM=768

# For OpenAI:
# EMBEDDING_BINDING=openai
# EMBEDDING_MODEL=text-embedding-3-small
# EMBEDDING_DIM=1536

# For Gemini:
# EMBEDDING_BINDING=gemini
# EMBEDDING_MODEL=text-embedding-004
# EMBEDDING_DIM=768

# --- Performance Tuning ---
MAX_ASYNC=4
MAX_PARALLEL_INSERT=2
CHUNK_SIZE=1200
CHUNK_OVERLAP_SIZE=100

# --- Optional: Reranking ---
# Options: null, cohere, jina
RERANK_BINDING=null
`

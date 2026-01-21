# LightRAG MCP Server

This is a Model Context Protocol (MCP) server that provides tools for interacting with a [LightRAG](https://github.com/HKUDS/LightRAG) server instance.

## Prerequisites

1. **Install LightRAG server**:
   ```bash
   pip install lightrag-hku[api]
   ```

2. **Start the LightRAG server**:
   ```bash
   lightrag-server --host 127.0.0.1 --port 9621 --working-dir /path/to/your/vault
   ```

3. **Install MCP server dependencies**:
   ```bash
   pip install -r requirements.txt
   ```

## Configuration

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `LIGHTRAG_BASE_URL` | LightRAG server endpoint | `http://localhost:9621` |
| `LIGHTRAG_API_KEY` | Optional API key for authentication | None |
| `VAULT_PATH` | Obsidian vault path (for reference) | None |

### MCP Server Configuration

Add this to your Obsidian-YOLO plugin MCP settings:

```json
{
  "id": "lightrag",
  "enabled": true,
  "parameters": {
    "command": "python",
    "args": ["/path/to/scripts/lightrag-mcp-server/server.py"],
    "env": {
      "LIGHTRAG_BASE_URL": "http://localhost:9621"
    }
  }
}
```

Or if using a virtual environment:

```json
{
  "id": "lightrag",
  "enabled": true,
  "parameters": {
    "command": "/path/to/venv/bin/python",
    "args": ["/path/to/scripts/lightrag-mcp-server/server.py"],
    "env": {
      "LIGHTRAG_BASE_URL": "http://localhost:9621"
    }
  }
}
```

## Available Tools

### `lightrag_query`

Query the LightRAG knowledge graph to retrieve relevant information.

**Parameters:**
- `query` (string, required): The query string to search for
- `mode` (string, optional): Query mode - `local`, `global`, `hybrid`, `naive`, or `mix`. Default: `hybrid`
- `only_context` (boolean, optional): If true, return only retrieved context without LLM response. Default: `false`

**Query Modes:**
- **local**: Entity-centric retrieval, best for specific facts and details
- **global**: Community-based retrieval, best for broad topics and summaries
- **hybrid**: Combines local and global approaches (recommended)
- **naive**: Basic vector RAG without graph enhancement
- **mix**: Uses all modes and combines results

### `lightrag_index`

Index documents into the LightRAG knowledge graph.

**Parameters:**
- `documents` (array, required): List of documents with `path` and `content` fields

### `lightrag_status`

Get the status of the LightRAG server.

**Parameters:** None

**Returns:** Server running state and indexed document count

### `lightrag_clear`

Clear all indexed documents from the knowledge graph.

**Parameters:**
- `confirm` (boolean, required): Must be `true` to confirm clearing

## Usage Examples

### Query the knowledge graph

```
Use the lightrag_query tool to search for information about "machine learning concepts"
```

### Index a document

```
Use the lightrag_index tool to index the following document:
- path: "notes/ai-basics.md"
- content: "Machine learning is a subset of AI..."
```

### Check server status

```
Use the lightrag_status tool to check if the LightRAG server is running
```

## Troubleshooting

### Server not running

If you see "LightRAG server is not running", ensure:
1. The LightRAG server is started: `lightrag-server --host 127.0.0.1 --port 9621`
2. The `LIGHTRAG_BASE_URL` environment variable is correct
3. No firewall is blocking the connection

### Connection timeout

Increase the timeout by modifying the `LightRAGClient` initialization in `server.py`:
```python
_client = LightRAGClient(base_url=base_url, api_key=api_key, timeout=120.0)
```

## Development

To test the server locally:

```bash
cd scripts/lightrag-mcp-server
python server.py
```

The server communicates via stdio following the MCP protocol.

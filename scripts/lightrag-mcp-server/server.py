#!/usr/bin/env python3
"""
LightRAG MCP Server

This MCP server provides tools for interacting with a LightRAG server instance.
It exposes tools for querying the knowledge graph, indexing documents,
checking status, and clearing the index.

Environment Variables:
    LIGHTRAG_BASE_URL: LightRAG server endpoint (default: http://localhost:9621)
    LIGHTRAG_API_KEY: Optional API key for authentication
    VAULT_PATH: Obsidian vault path (optional, for reference)

Usage:
    python server.py

    Or via MCP configuration:
    {
        "command": "python",
        "args": ["/path/to/server.py"],
        "env": {
            "LIGHTRAG_BASE_URL": "http://localhost:9621"
        }
    }
"""

import asyncio
import os
import sys
from typing import Literal, Optional

from mcp.server import Server
from mcp.server.stdio import stdio_server
from mcp.types import Tool, TextContent

from lightrag_client import LightRAGClient, Document, QueryMode


# Initialize the MCP server
server = Server("lightrag-mcp-server")

# Global client instance
_client: Optional[LightRAGClient] = None


def get_client() -> LightRAGClient:
    """Get or create the LightRAG client."""
    global _client
    if _client is None:
        base_url = os.environ.get("LIGHTRAG_BASE_URL", "http://localhost:9621")
        api_key = os.environ.get("LIGHTRAG_API_KEY")
        _client = LightRAGClient(base_url=base_url, api_key=api_key)
    return _client


@server.list_tools()
async def list_tools() -> list[Tool]:
    """List available LightRAG tools."""
    return [
        Tool(
            name="lightrag_query",
            description=(
                "Query the LightRAG knowledge graph to retrieve relevant information. "
                "Supports multiple query modes:\n"
                "- local: Entity-centric retrieval (best for specific facts)\n"
                "- global: Community-based retrieval (best for broad topics)\n"
                "- hybrid: Combines local and global (recommended default)\n"
                "- naive: Basic vector RAG without graph enhancement\n"
                "- mix: Uses all modes and combines results"
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "The query string to search for",
                    },
                    "mode": {
                        "type": "string",
                        "enum": ["local", "global", "hybrid", "naive", "mix"],
                        "description": "Query mode (default: hybrid)",
                        "default": "hybrid",
                    },
                    "only_context": {
                        "type": "boolean",
                        "description": "If true, return only retrieved context without LLM response",
                        "default": False,
                    },
                },
                "required": ["query"],
            },
        ),
        Tool(
            name="lightrag_index",
            description=(
                "Index documents into the LightRAG knowledge graph. "
                "Documents will be processed to extract entities and relationships."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "documents": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "path": {
                                    "type": "string",
                                    "description": "Document path/identifier",
                                },
                                "content": {
                                    "type": "string",
                                    "description": "Document content to index",
                                },
                            },
                            "required": ["path", "content"],
                        },
                        "description": "List of documents to index",
                    },
                },
                "required": ["documents"],
            },
        ),
        Tool(
            name="lightrag_status",
            description="Get the status of the LightRAG server including connection state and indexed document count.",
            inputSchema={
                "type": "object",
                "properties": {},
                "required": [],
            },
        ),
        Tool(
            name="lightrag_clear",
            description="Clear all indexed documents from the LightRAG knowledge graph. Requires confirmation.",
            inputSchema={
                "type": "object",
                "properties": {
                    "confirm": {
                        "type": "boolean",
                        "description": "Must be true to confirm clearing the index",
                    },
                },
                "required": ["confirm"],
            },
        ),
    ]


@server.call_tool()
async def call_tool(name: str, arguments: dict) -> list[TextContent]:
    """Handle tool calls."""
    client = get_client()

    try:
        if name == "lightrag_query":
            query = arguments.get("query", "")
            mode: QueryMode = arguments.get("mode", "hybrid")
            only_context = arguments.get("only_context", False)

            if not query:
                return [TextContent(type="text", text="Error: query is required")]

            result = await client.query(query, mode=mode, only_context=only_context)
            return [TextContent(type="text", text=result.response)]

        elif name == "lightrag_index":
            documents = arguments.get("documents", [])

            if not documents:
                return [TextContent(type="text", text="Error: documents array is required")]

            docs = [Document(path=d["path"], content=d["content"]) for d in documents]
            result = await client.index_documents(docs)

            return [TextContent(
                type="text",
                text=f"Successfully indexed {len(docs)} document(s). Server response: {result}"
            )]

        elif name == "lightrag_status":
            status = await client.get_status()

            if status.running:
                return [TextContent(
                    type="text",
                    text=f"LightRAG server is running.\nIndexed documents: {status.indexed_docs}"
                )]
            else:
                return [TextContent(
                    type="text",
                    text=f"LightRAG server is not running.\nError: {status.error or 'Unknown'}"
                )]

        elif name == "lightrag_clear":
            confirm = arguments.get("confirm", False)

            if not confirm:
                return [TextContent(
                    type="text",
                    text="Error: You must set 'confirm' to true to clear the index"
                )]

            result = await client.clear_index()
            return [TextContent(
                type="text",
                text=f"Index cleared successfully. Server response: {result}"
            )]

        else:
            return [TextContent(type="text", text=f"Unknown tool: {name}")]

    except Exception as e:
        return [TextContent(type="text", text=f"Error: {str(e)}")]


async def main():
    """Run the MCP server."""
    async with stdio_server() as (read_stream, write_stream):
        await server.run(
            read_stream,
            write_stream,
            server.create_initialization_options(),
        )


if __name__ == "__main__":
    asyncio.run(main())

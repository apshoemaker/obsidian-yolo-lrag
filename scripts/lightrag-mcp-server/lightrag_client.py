"""
REST client for LightRAG server API.
Communicates with lightrag-server (https://github.com/HKUDS/LightRAG).
"""

import httpx
from typing import Optional, List, Literal
from pydantic import BaseModel


class Document(BaseModel):
    """A document to be indexed."""
    path: str
    content: str


class QueryResult(BaseModel):
    """Result from a LightRAG query."""
    response: str
    # Additional fields from the API response if available
    mode: Optional[str] = None


class ServerStatus(BaseModel):
    """Status of the LightRAG server."""
    running: bool
    indexed_docs: int = 0
    error: Optional[str] = None


QueryMode = Literal["local", "global", "hybrid", "naive", "mix"]


class LightRAGClient:
    """
    HTTP client for interacting with LightRAG server REST API.

    The LightRAG server exposes endpoints for:
    - /query: Query the knowledge graph
    - /documents: Index/manage documents
    - /health: Server health check
    """

    def __init__(
        self,
        base_url: str = "http://localhost:9621",
        api_key: Optional[str] = None,
        timeout: float = 60.0,
    ):
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.timeout = timeout
        self._client: Optional[httpx.AsyncClient] = None

    @property
    def headers(self) -> dict:
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        return headers

    async def _get_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(
                base_url=self.base_url,
                headers=self.headers,
                timeout=self.timeout,
            )
        return self._client

    async def close(self):
        """Close the HTTP client."""
        if self._client and not self._client.is_closed:
            await self._client.aclose()
            self._client = None

    async def query(
        self,
        query: str,
        mode: QueryMode = "hybrid",
        only_context: bool = False,
    ) -> QueryResult:
        """
        Query the LightRAG knowledge graph.

        Args:
            query: The query string
            mode: Query mode - local (entity-based), global (community-based),
                  hybrid (combined), naive (basic RAG), mix (all modes)
            only_context: If True, return only the retrieved context without LLM response

        Returns:
            QueryResult with the response
        """
        client = await self._get_client()

        payload = {
            "query": query,
            "mode": mode,
        }
        if only_context:
            payload["only_need_context"] = True

        response = await client.post("/query", json=payload)
        response.raise_for_status()

        data = response.json()

        # Handle different response formats from LightRAG server
        if isinstance(data, str):
            return QueryResult(response=data, mode=mode)
        elif isinstance(data, dict):
            return QueryResult(
                response=data.get("response", data.get("result", str(data))),
                mode=mode,
            )
        else:
            return QueryResult(response=str(data), mode=mode)

    async def index_documents(self, documents: List[Document]) -> dict:
        """
        Index documents into LightRAG.

        Args:
            documents: List of documents with path and content

        Returns:
            Response from the server
        """
        client = await self._get_client()

        # LightRAG server expects documents in a specific format
        # The exact format depends on the server version
        payload = {
            "documents": [
                {"id": doc.path, "content": doc.content}
                for doc in documents
            ]
        }

        response = await client.post("/documents/text", json=payload)
        response.raise_for_status()

        return response.json()

    async def get_status(self) -> ServerStatus:
        """
        Get the status of the LightRAG server.

        Returns:
            ServerStatus with running state and document count
        """
        client = await self._get_client()

        try:
            response = await client.get("/health")
            response.raise_for_status()

            data = response.json()
            return ServerStatus(
                running=True,
                indexed_docs=data.get("indexed_docs", data.get("doc_count", 0)),
            )
        except httpx.HTTPStatusError as e:
            return ServerStatus(
                running=False,
                error=f"HTTP error: {e.response.status_code}",
            )
        except httpx.ConnectError as e:
            return ServerStatus(
                running=False,
                error=f"Connection error: {str(e)}",
            )
        except Exception as e:
            return ServerStatus(
                running=False,
                error=str(e),
            )

    async def clear_index(self) -> dict:
        """
        Clear all indexed documents.

        Returns:
            Response from the server
        """
        client = await self._get_client()

        response = await client.delete("/documents")
        response.raise_for_status()

        return response.json()

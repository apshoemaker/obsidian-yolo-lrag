import { ChevronDown, ChevronUp, FileText } from 'lucide-react'
import { memo, useRef, useState } from 'react'

import { useApp } from '../../contexts/app-context'
import { LightRAGReference } from '../../types/lightrag.types'

export type LightRAGSourcesDisplayProps = {
  sources: LightRAGReference[]
}

const LightRAGSourcesDisplay = memo(function LightRAGSourcesDisplay({
  sources,
}: LightRAGSourcesDisplayProps) {
  const app = useApp()
  const [isExpanded, setIsExpanded] = useState(false)
  const hasUserInteracted = useRef(false)

  const handleToggle = () => {
    hasUserInteracted.current = true
    setIsExpanded(!isExpanded)
  }

  const handleSourceClick = (filePath: string) => {
    // Open the file in Obsidian
    app.workspace.openLinkText(filePath, '', false)
  }

  // Deduplicate sources by file_path
  const uniqueSources = sources.reduce<LightRAGReference[]>((acc, source) => {
    if (!acc.some((s) => s.file_path === source.file_path)) {
      acc.push(source)
    }
    return acc
  }, [])

  return (
    <div className="smtcmp-lightrag-sources">
      <div
        className="smtcmp-lightrag-sources-toggle"
        onClick={handleToggle}
      >
        <div className="smtcmp-lightrag-sources-toggle-left">
          <FileText className="smtcmp-lightrag-sources-icon" />
          <span>Sources ({uniqueSources.length})</span>
        </div>
        {isExpanded ? (
          <ChevronUp className="smtcmp-lightrag-sources-toggle-icon" />
        ) : (
          <ChevronDown className="smtcmp-lightrag-sources-toggle-icon" />
        )}
      </div>
      {isExpanded && (
        <div className="smtcmp-lightrag-sources-content">
          <div className="smtcmp-lightrag-sources-list">
            {uniqueSources.map((source, index) => (
              <div
                key={source.reference_id || `${source.file_path}-${index}`}
                className="smtcmp-lightrag-source-item"
              >
                <span
                  className="smtcmp-lightrag-source-link"
                  onClick={() => handleSourceClick(source.file_path)}
                >
                  {source.file_path}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
})

export default LightRAGSourcesDisplay

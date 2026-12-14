import { useRef } from 'react'
import { useT, type Dict } from '../i18n'
import { Press } from '../ui/Press'
import { IconScan } from '../ui/icons'
import type { ScanNote } from './scan'
import type { ScanState } from './useScan'

interface Props {
  state: ScanState
  onPhoto: (file: File) => void
  onPaste: () => void
  onCancel: () => void
}

const noteText = (t: Dict, note?: ScanNote) => (note ? (note.kind === 'unsupported' ? t.scanUnsupported(note.host) : t.scanFiscalFailed) : null)

export function ScanPanel({ state, onPhoto, onPaste, onCancel }: Props) {
  const t = useT()
  const input = useRef<HTMLInputElement>(null)

  if (state.phase === 'busy') {
    const known = state.stage === 'reading' && state.progress !== undefined
    return (
      <div className="scan-busy" role="status">
        <div className="scan-stage">{t.scanStage[state.stage]}</div>
        {state.note && <div className="muted small">{noteText(t, state.note)}</div>}
        <div className={`scan-bar ${known ? '' : 'loose'}`}>
          <span style={known ? { width: `${Math.round((state.progress ?? 0) * 100)}%` } : undefined} />
        </div>
        <Press className="btn ghost" onClick={onCancel}>
          {t.cancel}
        </Press>
      </div>
    )
  }

  return (
    <div className="scan">
      <Press className="scan-btn" onClick={() => input.current?.click()}>
        <IconScan />
        <span className="scan-text">
          <span className="scan-title">{t.scanReceipt}</span>
          <span className="muted small">{t.scanSub}</span>
        </span>
        <span className="badge beta">{t.beta}</span>
      </Press>
      <button type="button" className="scan-paste" onClick={onPaste}>
        {t.pasteLink}
      </button>
      {state.phase === 'failed' && (
        <div className="warn-card scan-failed" role="alert">
          {noteText(t, state.note) && <div>{noteText(t, state.note)}</div>}
          {t.scanFailed[state.reason]}
        </div>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) onPhoto(file)
        }}
      />
    </div>
  )
}

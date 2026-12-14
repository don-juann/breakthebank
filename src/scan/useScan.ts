import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { draftOf, scanLink, scanPhoto, ScanError, type Progress, type ScanDraft, type ScanFailure, type ScanNote } from './scan'

export type ScanState =
  | { phase: 'idle' }
  | ({ phase: 'busy' } & Progress)
  | { phase: 'failed'; reason: ScanFailure; note?: ScanNote }

export function useScan(onDone: (draft: ScanDraft) => void) {
  const [state, setState] = useState<ScanState>({ phase: 'idle' })
  const abort = useRef<AbortController | null>(null)
  const done = useRef(onDone)

  useLayoutEffect(() => {
    done.current = onDone
  })

  useEffect(() => () => abort.current?.abort(), [])

  async function run(work: (signal: AbortSignal) => Promise<Parameters<typeof draftOf>[0]>) {
    abort.current?.abort()
    const ctrl = new AbortController()
    abort.current = ctrl
    try {
      const result = await work(ctrl.signal)
      if (ctrl.signal.aborted) return
      setState({ phase: 'idle' })
      done.current(draftOf(result))
    } catch (e) {
      if (ctrl.signal.aborted) return
      if (!(e instanceof ScanError)) console.error(e)
      setState(e instanceof ScanError ? { phase: 'failed', reason: e.reason, note: e.note } : { phase: 'failed', reason: 'unreadable' })
    }
  }

  return {
    state,
    photo: (file: Blob) => {
      setState({ phase: 'busy', stage: 'qr' })
      return run((signal) => scanPhoto(file, (p) => setState({ phase: 'busy', ...p }), signal))
    },
    link: (text: string) => {
      setState({ phase: 'busy', stage: 'fiscal' })
      return run((signal) => scanLink(text, signal))
    },
    cancel: () => {
      abort.current?.abort()
      setState({ phase: 'idle' })
    },
  }
}

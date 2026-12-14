import { tenge } from '../lib/money'
import { useT } from '../i18n'
import type { ReceiptScan } from '../types'
import { fiscalLink } from './fiscal'

interface Props {
  scan: ReceiptScan
  subtotal: number
  total: number
}

export function ScanBadge({ scan, subtotal, total }: Props) {
  const t = useT()
  if (scan.kind === 'fiscal') {
    const ok = Math.abs(total - scan.total) <= Math.max(2, scan.total * 0.001)
    const original = fiscalLink(scan.link)
    return (
      <div className="scan-note">
        <span className="badge good">{t.fiscalBadge}</span>
        <span className={ok ? 'scan-ok' : 'warn-text'}>{ok ? t.matches(tenge(scan.total)) : t.receiptSays(tenge(scan.total), tenge(total))}</span>
        {original && (
          <a className="scan-link" href={original.link} target="_blank" rel="noreferrer">
            {t.viewOriginal}
          </a>
        )}
      </div>
    )
  }
  const printed = scan.subtotal
  const ok = printed !== null && Math.abs(subtotal - printed) < 1
  return (
    <div className="scan-note">
      <span className="badge warn">{t.photoBadge}</span>
      <span className={ok ? 'scan-ok' : 'warn-text'}>
        {printed === null ? t.checkPrices : ok ? t.addsUp(tenge(printed)) : t.receiptSays(tenge(printed), tenge(subtotal))}
      </span>
    </div>
  )
}

import { useCallback, useEffect, useState } from 'react'
import { primaryButton } from '../components/styles'
import { backupStatus } from '../owner/accountsApi'
import { ownerDownload } from '../owner/ownerApi'

const DAY = 24 * 60 * 60 * 1000

export default function OwnerBackupPage() {
    const [status, setStatus] = useState(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [done, setDone] = useState('')

    const load = useCallback(async () => {
        try {
            setStatus(await backupStatus())
        } catch (err) {
            setError(err.message || 'Could not check the last backup')
        }
    }, [])
    useEffect(() => {
        load()
    }, [load])

    async function download() {
        setBusy(true)
        setError('')
        setDone('')
        try {
            const { blob, filename } = await ownerDownload('/backup/download')
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = filename
            document.body.appendChild(a)
            a.click()
            a.remove()
            setTimeout(() => URL.revokeObjectURL(url), 1000)
            setDone(`Saved ${filename}. Keep a copy on a USB drive or cloud drive.`)
            await load()
        } catch (err) {
            setError(err.message || 'Could not download the backup')
        } finally {
            setBusy(false)
        }
    }

    const last = status?.lastBackupAt ? new Date(status.lastBackupAt) : null
    const old = !last || Date.now() - last.getTime() > DAY

    return (
        <section className="space-y-3 rounded-xl bg-white p-4 shadow-sm" data-testid="owner-backup">
            <h3 className="text-base font-semibold">Full backup of the shop</h3>
            <p className="text-sm text-slate-600">
                One file with all products, items with barcodes, stock history, bills, expenses, purchases, suppliers and loans.
                Logins are not inside it.
            </p>
            {status && (
                <p role="status" className={`rounded-lg p-2 text-sm ${old ? 'bg-amber-50 text-amber-800' : 'bg-green-50 text-green-800'}`}>
                    {last ? `Last backup: ${last.toLocaleString('en-IN')}${status.lastBackupBy ? ` by ${status.lastBackupBy}` : ''}.` : 'No backup has been downloaded yet.'}
                    {old ? ' Please download one today.' : ''}
                </p>
            )}
            {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
            {done && <p role="status" className="rounded-lg bg-green-50 p-2 text-sm text-green-800">{done}</p>}
            <button type="button" className={primaryButton} onClick={download} disabled={busy}>{busy ? 'Preparing…' : 'Download full backup'}</button>
        </section>
    )
}
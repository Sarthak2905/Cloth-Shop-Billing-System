import { Suspense, lazy, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { startTranslating, missing } from '../owner/translate'
import { PageSkeleton } from '../components/Skeleton'
import { loadDashboard } from '../owner/dashboardCache'
import { adminLogin, adminLogout, getAdminState, subscribe, touch } from '../owner/ownerApi'

// Each admin page is a separate file that is only downloaded when it is first opened,
// so the Admin area starts quickly.
const PAGES = {
    dashboard: lazy(() => import('./OwnerDashboardPage')),
    reports: lazy(() => import('./OwnerReportsPage')),
    purchases: lazy(() => import('./OwnerPurchasesPage')),
    suppliers: lazy(() => import('./OwnerSuppliersPage')),
    expenses: lazy(() => import('./OwnerExpensesPage')),
    oldudhari: lazy(() => import('./OwnerOldUdhariPage')),
    loans: lazy(() => import('./OwnerLoansPage')),
    assets: lazy(() => import('./OwnerAssetsPage')),
    audit: lazy(() => import('./OwnerAuditPage')),
    backup: lazy(() => import('./OwnerBackupPage')),
}

// The menu. To add a page: add it to PAGES above and to one of these groups.
const GROUPS = [
    { title: 'Overview', tabs: [['dashboard', 'Dashboard'], ['reports', 'Reports']] },
    { title: 'Buying', tabs: [['purchases', 'Purchases'], ['suppliers', 'Suppliers']] },
    {
        title: 'Money',
        tabs: [['expenses', 'Expenses'], ['oldudhari', 'Old udhari'], ['loans', 'Loans'], ['assets', 'Assets']],
    },
    { title: 'Safety', tabs: [['audit', 'History'], ['backup', 'Backup']] },
]
const ALL_TABS = GROUPS.flatMap((g) => g.tabs)

// A page left for longer than this loads fresh numbers when it is opened again.
// Quicker returns show the page exactly as it was, at once.
export const STALE_MS = 60 * 1000

const field =
    'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-blue-500'

// Only the user NAME is remembered by the app (it is not a secret). The password is never
// stored by the app: the browser's own password manager may offer to fill it.
const USER_KEY = 'pos.adminUsername'
const savedUsername = () => {
    try {
        return localStorage.getItem(USER_KEY) ?? ''
    } catch {
        return ''
    }
}
const saveUsername = (name) => {
    try {
        localStorage.setItem(USER_KEY, name)
    } catch {
        // private window or blocked storage: the form simply starts empty next time
    }
}

function AdminLogin() {
    const [username, setUsername] = useState(savedUsername)
    const [password, setPassword] = useState('')
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)

    // While the owner types the password, the dashboard code is already downloading.
    useEffect(() => {
        import('./OwnerDashboardPage')
    }, [])

    async function submit(event) {
        event.preventDefault()
        setBusy(true)
        setError('')
        try {
            await adminLogin(username.trim(), password)
            saveUsername(username.trim())
            // The password box is NOT cleared here: the browser reads it as the login page
            // closes, and only then offers "Save password". The form is removed right after.
        } catch (err) {
            setError(err.message || 'Could not sign in')
        } finally {
            setBusy(false)
        }
    }

    return (
        <form
            onSubmit={submit}
            method="post"
            action="#"
            className="mx-auto mt-6 max-w-sm space-y-4 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200"
            data-testid="admin-login"
        >
            <div>
                <h2 className="text-lg font-bold text-slate-900">Admin login</h2>
                <p className="text-sm text-slate-600">Only the owner can open this area.</p>
            </div>
            <div>
                <label htmlFor="admin-user" className="text-sm font-medium text-slate-700">
                    Admin username
                </label>
                <input
                    id="admin-user"
                    name="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoComplete="username"
                    className={field}
                />
            </div>
            <div>
                <label htmlFor="admin-pass" className="text-sm font-medium text-slate-700">
                    Admin password
                </label>
                <input
                    id="admin-pass"
                    type="password"
                    name="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    className={field}
                />
            </div>
            {error && (
                <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">
                    {error}
                </p>
            )}
            <button
                type="submit"
                disabled={busy || !username.trim() || !password}
                className="w-full rounded-lg bg-blue-600 px-4 py-2.5 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
                {busy ? 'Signing in…' : 'Open admin area'}
            </button>
        </form>
    )
}

function Menu({ tab, onSelect }) {
    return (
        <nav aria-label="Admin sections">
            {/* a phone: one scrolling row */}
            <div className="flex gap-1 overflow-x-auto pb-1 md:hidden">
                {ALL_TABS.map(([id, label]) => (
                    <button
                        key={id}
                        type="button"
                        onClick={() => onSelect(id)}
                        aria-current={tab === id ? 'page' : undefined}
                        className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium ${tab === id ? 'bg-blue-600 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200'
                            }`}
                    >
                        {label}
                    </button>
                ))}
            </div>
            {/* a laptop: a menu on the left, in groups */}
            <div className="hidden space-y-4 md:block">
                {GROUPS.map((group) => (
                    <div key={group.title}>
                        <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">{group.title}</p>
                        <ul className="space-y-0.5">
                            {group.tabs.map(([id, label]) => (
                                <li key={id}>
                                    <button
                                        type="button"
                                        onClick={() => onSelect(id)}
                                        aria-current={tab === id ? 'page' : undefined}
                                        className={`w-full rounded-lg px-3 py-2 text-left text-sm font-medium ${tab === id ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-200'
                                            }`}
                                    >
                                        {label}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </div>
                ))}
            </div>
        </nav>
    )
}

// The chosen language (English or Marathi) is remembered in this browser.
const LANG_KEY = 'pos.adminLang'
function savedLang() {
    try {
        return localStorage.getItem(LANG_KEY) === 'mr' ? 'mr' : 'en'
    } catch {
        return 'en'
    }
}

export default function AdminAreaPage() {
    const admin = useSyncExternalStore(subscribe, getAdminState)
    const [lang, setLang] = useState(savedLang)
    const rootRef = useRef(null)

    // Marathi: the words on the screen are swapped using owner/marathi.js.
    useEffect(() => {
        if (lang !== 'mr') return undefined
        window.__untranslatedMarathi = () => [...missing]
        return startTranslating(rootRef.current)
    }, [lang, !!admin.token])

    function chooseLang(next) {
        try {
            localStorage.setItem(LANG_KEY, next)
        } catch {
            /* the choice just is not remembered */
        }
        setLang(next)
    }

    const [tab, setTab] = useState('dashboard')
    // The pages opened so far stay in memory (hidden), so going back is instant and
    // anything half typed is still there. hiddenAt = when it was left.
    const [opened, setOpened] = useState({ dashboard: { key: 0, hiddenAt: null } })

    // The dashboard numbers start loading the moment the admin is signed in.
    useEffect(() => {
        if (admin.token) loadDashboard().catch(() => { })
    }, [admin.token])

    // After a logout everything is forgotten, so the next admin starts clean.
    useEffect(() => {
        if (!admin.token) {
            setOpened({ dashboard: { key: 0, hiddenAt: null } })
            setTab('dashboard')
        }
    }, [admin.token])

    // The language button floating in the corner of the screen.
    const switcher = (
        <div
            className="fixed bottom-4 right-4 z-50 inline-flex overflow-hidden rounded-full bg-white text-sm font-semibold shadow-lg ring-1 ring-slate-300 print:hidden"
            role="group"
            aria-label="Language"
        >
            <button
                type="button"
                onClick={() => chooseLang('en')}
                aria-pressed={lang === 'en'}
                className={`px-4 py-2 ${lang === 'en' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'}`}
            >
                English
            </button>
            <button
                type="button"
                onClick={() => chooseLang('mr')}
                aria-pressed={lang === 'mr'}
                className={`px-4 py-2 ${lang === 'mr' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'}`}
            >
                मराठी
            </button>
        </div>
    )

    if (!admin.token) {
        return (
            <div key={lang} ref={rootRef} lang={lang}>
                <AdminLogin />
                {switcher}
            </div>
        )
    }

    function select(id) {
        if (id === tab) return
        const now = Date.now()
        setOpened((prev) => {
            const next = { ...prev }
            if (next[tab]) next[tab] = { ...next[tab], hiddenAt: now }
            const page = next[id]
            if (!page) next[id] = { key: 0, hiddenAt: null }
            else if (page.hiddenAt && now - page.hiddenAt > STALE_MS) next[id] = { key: page.key + 1, hiddenAt: null }
            else next[id] = { ...page, hiddenAt: null }
            return next
        })
        setTab(id)
    }

    return (
        <div key={lang} ref={rootRef} lang={lang} onClick={touch} onKeyDown={touch} className="space-y-4">
            <header className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-4 py-3 shadow-sm ring-1 ring-slate-200">
                <div>
                    <h1 className="text-base font-bold text-slate-900">Admin area</h1>
                    <p className="text-xs text-slate-500">
                        Signed in as <strong>{admin.user?.displayName || admin.user?.username}</strong> · logs out after 15 minutes of no use
                    </p>
                </div>
                <button
                    type="button"
                    onClick={adminLogout}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
                >
                    Log out
                </button>
            </header>

            <div className="grid gap-4 md:grid-cols-[11rem_minmax(0,1fr)] lg:grid-cols-[12rem_minmax(0,1fr)]">
                <aside className="md:sticky md:top-2 md:self-start">
                    <Menu tab={tab} onSelect={select} />
                </aside>
                <main className="min-w-0">
                    {Object.entries(opened).map(([id, { key }]) => {
                        const Page = PAGES[id]
                        return (
                            <div key={`${id}-${key}`} hidden={id !== tab}>
                                <Suspense fallback={<PageSkeleton />}>
                                    <Page />
                                </Suspense>
                            </div>
                        )
                    })}
                </main>
            </div>
            {switcher}
        </div>
    )
}
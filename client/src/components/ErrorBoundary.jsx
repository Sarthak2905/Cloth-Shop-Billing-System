import { Component } from 'react'

// If one screen crashes, the rest of the app (menu, sync, other screens) keeps working
// and the reason is shown, instead of a blank page.
export default class ErrorBoundary extends Component {
    state = { error: null }

    static getDerivedStateFromError(error) {
        return { error }
    }

    componentDidCatch(error, info) {
        console.error('Screen crashed:', error, info?.componentStack)
    }

    render() {
        const { error } = this.state
        if (!error) return this.props.children
        return (
            <div role="alert" className="mx-auto mt-6 max-w-lg space-y-3 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
                <h2 className="text-lg font-bold text-slate-900">This screen had a problem</h2>
                <p className="text-sm text-slate-600">
                    Your data is safe. Go back and try again. If it keeps happening, send this message to your developer:
                </p>
                <pre className="overflow-x-auto rounded-lg bg-slate-100 p-3 text-xs text-red-700">{String(error?.message ?? error)}</pre>
                <div className="flex gap-2">
                    <button
                        type="button"
                        className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white"
                        onClick={() => this.setState({ error: null })}
                    >
                        Try again
                    </button>
                    <a href="/billing" className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">
                        Go to Billing
                    </a>
                </div>
            </div>
        )
    }
}
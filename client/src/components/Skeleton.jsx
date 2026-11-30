// Grey placeholder shapes shown while the numbers load, so the page does not jump.
export function SkeletonBlock({ className = 'h-4 w-full' }) {
    return <div aria-hidden="true" className={`animate-pulse rounded bg-slate-200 ${className}`} />
}

export function SkeletonTiles({ count = 4 }) {
    return (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden="true">
            {Array.from({ length: count }, (_, i) => (
                <div key={i} className="space-y-2 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
                    <SkeletonBlock className="h-3 w-20" />
                    <SkeletonBlock className="h-7 w-28" />
                    <SkeletonBlock className="h-3 w-24" />
                </div>
            ))}
        </div>
    )
}

export function PageSkeleton() {
    return (
        <div role="status" aria-label="Loading" className="space-y-4">
            <SkeletonBlock className="h-6 w-40" />
            <SkeletonTiles />
            <SkeletonTiles />
            <span className="sr-only">Loading…</span>
        </div>
    )
}
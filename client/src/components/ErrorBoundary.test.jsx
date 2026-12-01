import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import ErrorBoundary from './ErrorBoundary'

function Boom() {
    throw new Error('duePaise is not defined')
}

test('a crashing screen shows the reason instead of a blank page', () => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
    render(<ErrorBoundary><Boom /></ErrorBoundary>)
    expect(screen.getByRole('alert')).toHaveTextContent('This screen had a problem')
    expect(screen.getByRole('alert')).toHaveTextContent('duePaise is not defined')
})

test('a healthy screen is shown as it is', () => {
    render(<ErrorBoundary><p>fine</p></ErrorBoundary>)
    expect(screen.getByText('fine')).toBeInTheDocument()
})
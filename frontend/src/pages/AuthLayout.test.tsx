import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AuthLayout } from './AuthLayout'

describe('AuthLayout', () => {
  it('shows the headline, text, content and version', () => {
    render(
      <AuthLayout title="Sign in" supporting="Use your account." isBusy={false} busyLabel="Signing in">
        <p>Form here</p>
      </AuthLayout>,
    )
    expect(screen.getByRole('main', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByText('Use your account.')).toBeInTheDocument()
    expect(screen.getByText('Form here')).toBeInTheDocument()
    expect(screen.getByRole('contentinfo')).toHaveTextContent('TAOAS')
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  })

  it('shows a progress bar while busy', () => {
    render(
      <AuthLayout title="Sign in" supporting="" isBusy busyLabel="Signing in">
        <p />
      </AuthLayout>,
    )
    expect(screen.getByRole('progressbar', { name: 'Signing in' })).toBeInTheDocument()
  })
})

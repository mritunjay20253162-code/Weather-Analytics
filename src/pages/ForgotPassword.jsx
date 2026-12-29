import React, { useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import {
  CloudSunRain,
  AlertCircle,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  Compass,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Phone,
  Loader2
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { detectIdentifierType, validateIdentifier } from '../utils/authErrors'

/**
 * ForgotPassword Page — National Weather Intelligence Platform
 * Two-step password recovery flow for both email and phone accounts:
 *   Step 1: Request a 6-digit verification code (or Firebase reset email)
 *   Step 2: Enter code and choose a new password
 */
export default function ForgotPassword() {
  const { requestPasswordReset, confirmPasswordReset, continueAsGuest } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const [step, setStep] = useState(1) // 1 = request code, 2 = verify & reset, 3 = firebase email sent
  const [identifier, setIdentifier] = useState(location.state?.identifier || '')
  const [code, setCode] = useState('')
  const [devCode, setDevCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [infoMessage, setInfoMessage] = useState('')

  const identifierType = detectIdentifierType(identifier)

  const handleRequestCode = async (e) => {
    e.preventDefault()
    setError('')
    setInfoMessage('')

    const idError = validateIdentifier(identifier)
    if (idError) {
      setError(idError)
      return
    }

    try {
      setIsSubmitting(true)
      const data = await requestPasswordReset(identifier.trim())
      setInfoMessage(data.message || 'Verification code generated.')
      if (data.delivery === 'firebase') {
        setStep(3)
        return
      }
      if (data.devResetCode) {
        setDevCode(data.devResetCode)
      }
      setStep(2)
    } catch (err) {
      setError(err.message || 'Could not process password reset request.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleResetPassword = async (e) => {
    e.preventDefault()
    setError('')

    const cleanCode = code.trim()
    if (!/^\d{6}$/.test(cleanCode)) {
      setError('Please enter the 6-digit verification code.')
      return
    }

    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters long.')
      return
    }

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match. Please re-enter them.')
      return
    }

    try {
      setIsSubmitting(true)
      const data = await confirmPasswordReset({
        identifier: identifier.trim(),
        code: cleanCode,
        newPassword
      })
      navigate('/login', {
        replace: true,
        state: {
          identifier: identifier.trim(),
          message: data.message || 'Password reset successfully. Please sign in with your new password.'
        }
      })
    } catch (err) {
      setError(err.message || 'Could not reset password.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleGuestAccess = () => {
    continueAsGuest()
    navigate('/dashboard', { replace: true })
  }

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center p-4 sm:p-6 lg:p-8 relative overflow-hidden bg-slate-950">
      <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-sky-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 w-80 h-80 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />

      <div className="relative z-10 max-w-md w-full bg-slate-900/80 border border-slate-800/90 backdrop-blur-xl rounded-2xl p-6 sm:p-8 shadow-2xl shadow-slate-950/80">
        {/* Header */}
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-tr from-sky-500 to-blue-600 text-white shadow-lg shadow-sky-500/25 mb-4">
            <CloudSunRain className="w-8 h-8" />
          </div>
          <span className="text-xs uppercase font-bold tracking-widest text-sky-400 block mb-1">
            Account Recovery
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold text-heading tracking-tight">
            {step === 1 ? 'Forgot Password?' : step === 3 ? 'Check Your Email' : 'Reset Your Password'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1.5">
            {step === 1
              ? 'Enter your registered email address or phone number to receive a 6-digit verification code'
              : step === 3
              ? 'Follow the link sent to your email address to reset your password.'
              : `Enter the 6-digit code for ${identifier} and choose a new password`}
          </p>
        </div>

        {/* Error Alert */}
        {error && (
          <div className="mb-4 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed flex-1">{error}</p>
          </div>
        )}

        {/* Info / Dev Code Alert */}
        {step === 2 && infoMessage && (
          <div className="mb-4 p-3.5 rounded-xl bg-sky-500/10 border border-sky-500/30 text-sky-300 text-xs space-y-2">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">{infoMessage}</p>
            </div>
            {devCode && (
              <div className="p-2.5 rounded-lg bg-slate-950/80 border border-sky-500/30 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                    Dev Mode Reset Code
                  </span>
                  <span className="font-mono text-base font-bold tracking-widest text-heading">
                    {devCode}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setCode(devCode)}
                  className="px-2.5 py-1 rounded-md bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/30 text-[11px] font-semibold cursor-pointer"
                >
                  Auto-fill
                </button>
              </div>
            )}
          </div>
        )}

        {step === 1 && (
          <form onSubmit={handleRequestCode} className="space-y-4" noValidate>
            <div>
              <label htmlFor="reset-identifier" className="block text-xs font-medium text-slate-300 mb-1.5">
                Registered Email or Phone Number <span className="text-rose-400">*</span>
              </label>
              <div className="relative">
                {identifierType === 'phone' ? (
                  <Phone className="w-4 h-4 text-emerald-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                ) : (
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                )}
                <input
                  id="reset-identifier"
                  type="text"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="you@example.com or +91 9876543210"
                  required
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl bg-slate-950 border border-slate-800 text-heading placeholder-slate-500 focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition-colors"
                />
              </div>
            </div>

            <button
              id="request-reset-btn"
              type="submit"
              disabled={isSubmitting}
              className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white font-semibold text-sm shadow-lg shadow-sky-500/25 transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Sending code...</span>
                </>
              ) : (
                <>
                  <span>Send Verification Code</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={handleResetPassword} className="space-y-4" noValidate>
            <div>
              <label htmlFor="reset-code" className="block text-xs font-medium text-slate-300 mb-1.5">
                6-Digit Verification Code <span className="text-rose-400">*</span>
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="reset-code"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit code"
                  required
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm font-mono tracking-widest rounded-xl bg-slate-950 border border-slate-800 text-heading placeholder-slate-500 focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition-colors"
                />
              </div>
            </div>

            <div>
              <label htmlFor="reset-new-password" className="block text-xs font-medium text-slate-300 mb-1.5">
                New Password <span className="text-rose-400">*</span>
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="reset-new-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  required
                  className="w-full pl-10 pr-10 py-2.5 text-sm rounded-xl bg-slate-950 border border-slate-800 text-heading placeholder-slate-500 focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-heading cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="reset-confirm-password" className="block text-xs font-medium text-slate-300 mb-1.5">
                Confirm New Password <span className="text-rose-400">*</span>
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="reset-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your new password"
                  required
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl bg-slate-950 border border-slate-800 text-heading placeholder-slate-500 focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition-colors"
                />
              </div>
            </div>

            <button
              id="confirm-reset-btn"
              type="submit"
              disabled={isSubmitting}
              className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white font-semibold text-sm shadow-lg shadow-sky-500/25 transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Resetting password...</span>
                </>
              ) : (
                <>
                  <span>Reset Password</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setStep(1)
                setCode('')
                setDevCode('')
                setError('')
              }}
              className="w-full text-xs text-slate-400 hover:text-heading py-1 transition-colors cursor-pointer"
            >
              Request a different code
            </button>
          </form>
        )}

        {step === 3 && (
          <div className="space-y-4 text-center">
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-start gap-2.5 text-left">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <p>{infoMessage}</p>
            </div>
            <Link
              to="/login"
              className="inline-flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-semibold text-sm"
            >
              Return to Sign In
            </Link>
          </div>
        )}

        {/* Footer links */}
        <div className="mt-6 pt-5 border-t border-slate-800/80 space-y-3">
          <button
            type="button"
            onClick={handleGuestAccess}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-medium text-xs sm:text-sm transition-all cursor-pointer"
          >
            <Compass className="w-4 h-4 text-emerald-400" />
            <span>Visit as Guest</span>
          </button>

          <div className="text-center">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-sky-400 font-medium transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Sign In</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}

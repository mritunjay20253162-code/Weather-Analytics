import React, { useState, useEffect } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import {
  CloudSunRain,
  AlertCircle,
  CheckCircle2,
  Compass,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Phone,
  User,
  ArrowRight,
  Loader2
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { detectIdentifierType, validateIdentifier } from '../utils/authErrors'

/**
 * Login Page — National Weather Intelligence Platform
 * Supports:
 *   1. Full Name + Email or Phone Number + Password authentication
 *   2. Forgot Password recovery flow
 *   3. Visit as Guest (explore without signup or sign in)
 *   4. Optional Google OAuth 2.0 via Firebase (when configured)
 */
export default function Login() {
  const {
    loginWithCredentials,
    loginWithGoogle,
    currentUser,
    continueAsGuest,
    authError,
    clearAuthError,
    isConfigured,
    loading
  } = useAuth()

  const navigate = useNavigate()
  const location = useLocation()

  const [name, setName] = useState('')
  const [identifier, setIdentifier] = useState(location.state?.identifier || '')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false)
  const [localError, setLocalError] = useState('')
  const [notice, setNotice] = useState(location.state?.message || '')

  // Redirect already authenticated users
  useEffect(() => {
    if (loading) return
    if (currentUser) {
      const target = location.state?.from?.pathname
      if (target && target !== '/login' && target !== '/signup') {
        navigate(target, { replace: true })
      } else if (currentUser.role === 'admin') {
        navigate('/admin', { replace: true })
      } else {
        navigate('/dashboard', { replace: true })
      }
    }
  }, [currentUser, loading, navigate, location.state])

  const identifierType = detectIdentifierType(identifier)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLocalError('')
    setNotice('')
    clearAuthError()

    const idError = validateIdentifier(identifier)
    if (idError) {
      setLocalError(idError)
      return
    }

    if (!password) {
      setLocalError('Please enter your password.')
      return
    }

    try {
      setIsSubmitting(true)
      const user = await loginWithCredentials({
        name: name.trim(),
        identifier: identifier.trim(),
        password
      })
      if (user?.role === 'admin') {
        navigate('/admin', { replace: true })
      } else {
        const target = location.state?.from?.pathname
        navigate(target && target !== '/login' ? target : '/dashboard', { replace: true })
      }
    } catch (err) {
      setLocalError(err.message || 'Sign-in could not be completed.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleGoogleLogin = async () => {
    try {
      setLocalError('')
      setNotice('')
      clearAuthError()
      setIsGoogleSubmitting(true)
      await loginWithGoogle()
    } catch (err) {
      setLocalError(err.message || 'Google sign-in could not be completed.')
    } finally {
      setIsGoogleSubmitting(false)
    }
  }

  const handleGuestLogin = () => {
    setLocalError('')
    clearAuthError()
    continueAsGuest()
    navigate('/dashboard', { replace: true })
  }

  const activeError = localError || authError

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center p-4 sm:p-6 lg:p-8 relative overflow-hidden bg-slate-950">
      {/* Ambient background glows */}
      <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-sky-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 w-80 h-80 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />

      <div className="relative z-10 max-w-md w-full bg-slate-900/80 border border-slate-800/90 backdrop-blur-xl rounded-2xl p-6 sm:p-8 shadow-2xl shadow-slate-950/80">
        {/* Header Branding */}
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-tr from-sky-500 to-blue-600 text-white shadow-lg shadow-sky-500/25 mb-4">
            <CloudSunRain className="w-8 h-8" />
          </div>
          <span className="text-xs uppercase font-bold tracking-widest text-sky-400 block mb-1">
            National Weather Big Data Analytics Platform
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold text-heading tracking-tight">
            Sign In
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1.5">
            Access real-time weather reports, telemetry maps, and disaster intelligence
          </p>
        </div>

        {/* Success / Reset Notice */}
        {notice && (
          <div className="mb-4 p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">{notice}</p>
          </div>
        )}

        {/* Friendly Error Banner */}
        {activeError && (
          <div className="mb-4 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1">
              <span className="font-semibold block text-rose-300">Sign-in Notice</span>
              <p className="mt-0.5 leading-relaxed">{activeError}</p>
            </div>
          </div>
        )}

        {/* Main Credentials Form */}
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {/* Full Name */}
          <div>
            <label htmlFor="login-name" className="block text-xs font-medium text-slate-300 mb-1.5">
              Full Name <span className="text-slate-500 font-normal">(optional for existing users)</span>
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter your full name"
                className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl bg-slate-950 border border-slate-800 text-heading placeholder-slate-500 focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition-colors"
              />
            </div>
          </div>

          {/* Email or Phone Number */}
          <div>
            <label htmlFor="login-identifier" className="block text-xs font-medium text-slate-300 mb-1.5">
              Email Address or Phone Number <span className="text-rose-400">*</span>
            </label>
            <div className="relative">
              {identifierType === 'phone' ? (
                <Phone className="w-4 h-4 text-emerald-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              ) : (
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              )}
              <input
                id="login-identifier"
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

          {/* Password */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="login-password" className="block text-xs font-medium text-slate-300">
                Password <span className="text-rose-400">*</span>
              </label>
              <Link
                to="/forgot-password"
                state={{ identifier: identifier.trim() }}
                className="text-xs text-sky-400 hover:text-sky-300 font-medium transition-colors"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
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

          {/* Submit Button */}
          <button
            id="credentials-signin-btn"
            type="submit"
            disabled={isSubmitting}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white font-semibold text-sm shadow-lg shadow-sky-500/25 transition-all duration-200 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Signing in...</span>
              </>
            ) : (
              <>
                <span>Sign In</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        {/* Divider */}
        <div className="relative my-5">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-slate-800" />
          </div>
          <div className="relative flex justify-center text-[11px] uppercase">
            <span className="bg-slate-900 px-3 text-slate-500 font-medium tracking-wider">
              Or continue with
            </span>
          </div>
        </div>

        {/* Alternative Access Options */}
        <div className="space-y-3">
          {/* Visit as Guest */}
          <button
            id="guest-signin-btn"
            type="button"
            onClick={handleGuestLogin}
            className="w-full flex items-center justify-center gap-2.5 py-2.5 px-4 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-semibold text-sm transition-all duration-200 active:scale-[0.99] cursor-pointer"
          >
            <Compass className="w-4 h-4 text-emerald-400" />
            <span>Visit as Guest (No Sign In Required)</span>
          </button>

          {/* Optional Google Sign-In when Firebase is configured */}
          {isConfigured && (
            <button
              id="google-signin-btn"
              type="button"
              onClick={handleGoogleLogin}
              disabled={isGoogleSubmitting}
              className="w-full flex items-center justify-center gap-3 py-2.5 px-4 rounded-xl bg-white hover:bg-[#f1f5f9] text-[#0f172a] border border-slate-700 font-semibold text-sm shadow-sm transition-all duration-200 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {isGoogleSubmitting ? (
                <div className="w-4 h-4 border-2 border-[#0f172a]/30 border-t-[#0f172a] rounded-full animate-spin" />
              ) : (
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.35 24 12 24z" />
                  <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z" />
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.35 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z" />
                </svg>
              )}
              <span>{isGoogleSubmitting ? 'Connecting to Google...' : 'Continue with Google'}</span>
            </button>
          )}
        </div>

        {/* Signup Redirect Footer */}
        <div className="mt-6 pt-5 border-t border-slate-800/80 text-center">
          <p className="text-xs text-slate-400">
            Don't have an account?{' '}
            <Link
              to="/signup"
              className="text-sky-400 hover:text-sky-300 font-semibold underline underline-offset-2 transition-colors"
            >
              Create an account
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}

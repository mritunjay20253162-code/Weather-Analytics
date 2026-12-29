import React, { createContext, useContext, useState, useEffect, useCallback } from 'react'
import {
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  sendPasswordResetEmail
} from 'firebase/auth'
import { auth, googleProvider, isFirebaseConfigured } from '../services/firebase'
import { getFriendlyAuthErrorMessage } from '../utils/authErrors'
import { API_BASE_URL, safeFetchJson } from '../config/api'

const AuthContext = createContext(null)
const LOCAL_TOKEN_KEY = 'nwbdap_auth_token'

function getStoredLocalToken() {
  try {
    return localStorage.getItem(LOCAL_TOKEN_KEY) || ''
  } catch {
    return ''
  }
}

function setStoredLocalToken(token) {
  try {
    if (token) {
      localStorage.setItem(LOCAL_TOKEN_KEY, token)
    } else {
      localStorage.removeItem(LOCAL_TOKEN_KEY)
    }
  } catch {
    // ignore storage errors
  }
}

function normalizeLocalUser(user, token) {
  return {
    uid: user.id || user.firebaseUid || '',
    id: user.id || '',
    displayName: user.name || user.displayName || 'Observer',
    email: user.email || '',
    phone: user.phone || '',
    photoURL: user.photoURL || '',
    emailVerified: Boolean(user.email),
    role: user.role || 'user',
    authProvider: user.authProvider || 'local',
    authType: 'local',
    localToken: token || getStoredLocalToken()
  }
}

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}

export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null)
  const [isGuest, setIsGuest] = useState(() => {
    try {
      return sessionStorage.getItem('guestMode') === 'true'
    } catch {
      return false
    }
  })
  const [loading, setLoading] = useState(() => Boolean(getStoredLocalToken()) || isFirebaseConfigured())
  const [authError, setAuthError] = useState(null)

  const exitGuestMode = useCallback(() => {
    try {
      sessionStorage.removeItem('guestMode')
    } catch (e) {
      console.error('Failed to clear guest session', e)
    }
    setIsGuest(false)
  }, [])

  const continueAsGuest = useCallback(() => {
    try {
      sessionStorage.setItem('guestMode', 'true')
    } catch (e) {
      console.error('Failed to set guest session in sessionStorage', e)
    }
    setIsGuest(true)
    setAuthError(null)
  }, [])

  // Restore local email/phone session and/or Firebase Google session
  useEffect(() => {
    let active = true
    let unsubscribe = null

    const restoreLocalSession = async () => {
      const token = getStoredLocalToken()
      if (!token) return false

      try {
        const response = await fetch(`${API_BASE_URL}/api/auth/me`, {
          headers: {
            Authorization: `Bearer ${token}`
          }
        })
        const res = await safeFetchJson(response)
        if (!active) return true

        if (res.ok && res.data?.user) {
          exitGuestMode()
          setCurrentUser(normalizeLocalUser(res.data.user, token))
          return true
        }
        // Invalid or expired token
        setStoredLocalToken('')
        return false
      } catch (err) {
        console.warn('[AuthContext] Could not verify stored session:', err.message)
        return false
      }
    }

    const init = async () => {
      const restoredLocal = await restoreLocalSession()
      if (!active) return

      if (restoredLocal) {
        setLoading(false)
      }

      if (!isFirebaseConfigured() || !auth) {
        setLoading(false)
        return
      }

      unsubscribe = onAuthStateChanged(
        auth,
        async (user) => {
          if (!active) return
          if (user) {
            exitGuestMode()
            setStoredLocalToken('')

            const baseUserData = {
              uid: user.uid,
              displayName: user.displayName,
              email: user.email,
              phone: user.phoneNumber || '',
              photoURL: user.photoURL,
              emailVerified: user.emailVerified,
              role: 'user',
              authProvider: 'google',
              authType: 'firebase',
              firebaseUser: user
            }
            setCurrentUser(baseUserData)

            try {
              const idToken = await user.getIdToken()
              const response = await fetch(`${API_BASE_URL}/api/users/sync`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${idToken}`
                },
                body: JSON.stringify({
                  name: user.displayName,
                  email: user.email,
                  photoURL: user.photoURL
                })
              })

              const res = await safeFetchJson(response)
              if (active && res.ok && res.data?.user) {
                setCurrentUser((prev) =>
                  prev
                    ? {
                        ...prev,
                        role: res.data.user.role || 'user',
                        mongoUser: res.data.user
                      }
                    : prev
                )
              }
            } catch (syncErr) {
              console.warn('[AuthContext] Backend user sync unavailable:', syncErr.message)
            }
          } else if (!getStoredLocalToken()) {
            setCurrentUser(null)
          }
          setLoading(false)
        },
        (error) => {
          console.error('[AuthContext] onAuthStateChanged error:', error)
          if (active) {
            setAuthError(getFriendlyAuthErrorMessage(error))
            setLoading(false)
          }
        }
      )
    }

    init()

    return () => {
      active = false
      if (unsubscribe) unsubscribe()
    }
  }, [exitGuestMode])

  /**
   * Returns an active Bearer token for authenticated API calls (works for both local JWT & Firebase).
   */
  const getAuthToken = useCallback(async () => {
    if (currentUser?.firebaseUser) {
      return currentUser.firebaseUser.getIdToken()
    }
    return currentUser?.localToken || getStoredLocalToken() || ''
  }, [currentUser])

  /**
   * Registers a new account using Full Name, Email or Phone Number, and Password.
   */
  const registerWithCredentials = async ({ name, identifier, password }) => {
    setAuthError(null)
    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, identifier, password })
      })
      const res = await safeFetchJson(response)
      if (!res.ok || !res.data?.token || !res.data?.user) {
        const msg = res.error || res.data?.message || 'Unable to create account. Is the backend server running?'
        setAuthError(msg)
        throw new Error(msg)
      }

      setStoredLocalToken(res.data.token)
      exitGuestMode()
      const userObj = normalizeLocalUser(res.data.user, res.data.token)
      setCurrentUser(userObj)
      return userObj
    } catch (err) {
      const msg = err.message === 'Failed to fetch'
        ? 'Cannot reach the authentication server. Please ensure the backend is running on port 5000.'
        : (err.message || 'Registration failed.')
      setAuthError(msg)
      throw new Error(msg)
    }
  }

  /**
   * Signs in with Full Name (optional hint), Email or Phone Number, and Password.
   */
  const loginWithCredentials = async ({ name, identifier, password }) => {
    setAuthError(null)
    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, identifier, password })
      })
      const res = await safeFetchJson(response)
      if (!res.ok || !res.data?.token || !res.data?.user) {
        const msg = res.error || res.data?.message || 'Invalid credentials. Please try again.'
        setAuthError(msg)
        throw new Error(msg)
      }

      setStoredLocalToken(res.data.token)
      exitGuestMode()
      const userObj = normalizeLocalUser(res.data.user, res.data.token)
      setCurrentUser(userObj)
      return userObj
    } catch (err) {
      const msg = err.message === 'Failed to fetch'
        ? 'Cannot reach the authentication server. Please ensure the backend is running on port 5000.'
        : (err.message || 'Sign-in failed.')
      setAuthError(msg)
      throw new Error(msg)
    }
  }

  /**
   * Requests a password reset code for an email address or phone number.
   * Falls back to Firebase password reset email when configured and requested for an email.
   */
  const requestPasswordReset = async (identifier) => {
    setAuthError(null)
    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier })
      })
      const res = await safeFetchJson(response)
      if (!res.ok) {
        // Optional Firebase reset fallback for Google/Firebase email users
        if (response.status === 404 && String(identifier).includes('@') && isFirebaseConfigured() && auth) {
          try {
            await sendPasswordResetEmail(auth, String(identifier).trim())
            return {
              success: true,
              delivery: 'firebase',
              message: 'A password reset link has been sent to your email via Firebase.'
            }
          } catch {
            // fall through to backend error message
          }
        }
        const msg = res.error || res.data?.message || 'Could not start password reset.'
        throw new Error(msg)
      }
      return res.data
    } catch (err) {
      const msg = err.message === 'Failed to fetch'
        ? 'Cannot reach the authentication server. Please ensure the backend is running on port 5000.'
        : (err.message || 'Failed to request password reset.')
      throw new Error(msg)
    }
  }

  /**
   * Completes password reset with the 6-digit verification code and new password.
   */
  const confirmPasswordReset = async ({ identifier, code, newPassword }) => {
    setAuthError(null)
    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, code, newPassword })
      })
      const res = await safeFetchJson(response)
      if (!res.ok) {
        throw new Error(res.error || res.data?.message || 'Failed to reset password.')
      }
      return res.data
    } catch (err) {
      const msg = err.message === 'Failed to fetch'
        ? 'Cannot reach the authentication server. Please ensure the backend is running on port 5000.'
        : (err.message || 'Failed to reset password.')
      throw new Error(msg)
    }
  }

  /**
   * Triggers Google OAuth sign-in popup via Firebase Authentication.
   */
  const loginWithGoogle = async () => {
    setAuthError(null)

    if (!isFirebaseConfigured() || !auth || !googleProvider) {
      const errorMsg = 'Google Sign-In requires Firebase credentials in .env. You can sign in with Email/Phone & Password or visit as Guest.'
      setAuthError(errorMsg)
      throw new Error(errorMsg)
    }

    try {
      const result = await signInWithPopup(auth, googleProvider)
      setStoredLocalToken('')
      exitGuestMode()
      return result.user
    } catch (err) {
      const friendlyMessage = getFriendlyAuthErrorMessage(err)
      setAuthError(friendlyMessage)
      throw new Error(friendlyMessage)
    }
  }

  /**
   * Signs out of local session and Firebase, and clears guest mode.
   */
  const logout = async () => {
    setAuthError(null)
    setStoredLocalToken('')
    exitGuestMode()

    if (auth) {
      try {
        await signOut(auth)
      } catch (err) {
        console.warn('[AuthContext] Firebase signOut warning:', err.message)
      }
    }
    setCurrentUser(null)
  }

  const clearAuthError = () => {
    setAuthError(null)
  }

  /**
   * Updates (adds/changes or removes) the authenticated user's profile photo.
   * Pass '' to remove the photo.
   */
  const updateProfilePhoto = useCallback(async (photoURL) => {
    const token = await getAuthToken()
    if (!token) {
      throw new Error('Please sign in to update your profile photo.')
    }

    const response = await fetch(`${API_BASE_URL}/api/auth/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ photoURL: photoURL || '' })
    })

    const res = await safeFetchJson(response)
    if (!res.ok) {
      throw new Error(res.error || res.data?.message || 'Failed to update profile photo.')
    }

    const savedPhoto = res.data?.user?.photoURL ?? (photoURL || '')
    setCurrentUser((prev) => (prev ? { ...prev, photoURL: savedPhoto } : prev))
    return savedPhoto
  }, [getAuthToken])

  const value = {
    currentUser,
    isGuest,
    loading,
    authError,
    continueAsGuest,
    exitGuestMode,
    loginWithGoogle,
    loginWithCredentials,
    registerWithCredentials,
    requestPasswordReset,
    confirmPasswordReset,
    updateProfilePhoto,
    getAuthToken,
    logout,
    clearAuthError,
    isConfigured: isFirebaseConfigured()
  }

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}

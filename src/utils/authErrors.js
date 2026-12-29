/**
 * Translates Firebase Authentication error codes into human-friendly messages.
 * Prevents exposing raw, confusing technical exceptions directly to users.
 *
 * @param {Error|object} error - The error thrown by Firebase Authentication
 * @returns {string} User-friendly error message
 */
export function getFriendlyAuthErrorMessage(error) {
  if (!error) return ''

  const errorCode = error.code || ''

  switch (errorCode) {
    case 'auth/popup-closed-by-user':
      return 'The Google sign-in window was closed before completing. Please try again.'
    case 'auth/popup-blocked':
      return 'The sign-in popup was blocked by your browser. Please enable popups for this site.'
    case 'auth/cancelled-popup-request':
      return 'Sign-in was cancelled due to another popup opening. Please try again.'
    case 'auth/network-request-failed':
      return 'A network error occurred. Please check your internet connection and try again.'
    case 'auth/user-disabled':
      return 'This user account has been disabled. Please contact platform administrators.'
    case 'auth/operation-not-allowed':
      return 'This sign-in method is not enabled in the Firebase Console.'
    case 'auth/invalid-api-key':
    case 'auth/api-key-not-valid.':
      return 'Invalid Firebase API Key. Please verify your .env configuration.'
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for OAuth operations. Add localhost to Authorized Domains in Firebase Console.'
    case 'auth/invalid-credential':
      return 'Invalid email or password. Please try again.'
    case 'auth/user-not-found':
      return 'No account found with those credentials. Please sign up first.'
    case 'auth/wrong-password':
      return 'Incorrect password. Please try again or use Forgot Password.'
    case 'auth/email-already-in-use':
      return 'An account with this email address already exists. Please sign in instead.'
    case 'auth/invalid-email':
      return 'Please enter a valid email address.'
    case 'auth/weak-password':
      return 'Password is too weak. Please use at least 6 characters.'
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a moment and try again.'
    default:
      if (error.message && !error.message.includes('Firebase:')) {
        return error.message
      }
      return 'Authentication failed. Please verify your credentials and connection, then try again.'
  }
}

/**
 * Simple client-side identifier detector for UX icons & hints.
 * Returns 'email' | 'phone' | null
 */
export function detectIdentifierType(value) {
  const raw = String(value || '').trim()
  if (!raw) return null
  if (raw.includes('@')) return 'email'
  if (/^[+\d\s\-()]+$/.test(raw)) return 'phone'
  return null
}

/**
 * Validates that an identifier is either a properly formatted email or phone number.
 */
export function validateIdentifier(value) {
  const raw = String(value || '').trim()
  if (!raw) return 'Please enter your email address or phone number.'
  if (raw.includes('@')) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw)
      ? ''
      : 'Please enter a valid email address (e.g. name@example.com).'
  }
  const digits = raw.replace(/\D/g, '')
  if (/^[+\d\s\-()]+$/.test(raw) && digits.length >= 7 && digits.length <= 15) {
    return ''
  }
  return 'Please enter a valid email address or 7–15 digit phone number.'
}

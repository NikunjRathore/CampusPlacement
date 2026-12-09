const API_URL = import.meta.env.VITE_API_URL || '/api'

async function parseJsonSafely(response) {
  const text = await response.text()
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    return { message: `Server returned an unexpected response (HTTP ${response.status})` }
  }
}

function extractErrorMessage(data, fallback) {
  if (Array.isArray(data?.errors) && data.errors.length > 0) {
    const details = data.errors
      .map((item) => item?.message)
      .filter(Boolean)
    if (details.length > 0) {
      return details.join('. ')
    }
  }
  return data?.message || fallback
}

async function authRequest(path, body) {
  const response = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  const data = await parseJsonSafely(response)

  if (!response.ok) {
    throw new Error(extractErrorMessage(data, 'Authentication failed'))
  }

  return data
}

export function login(payload) {
  return authRequest('/auth/login', payload)
}

export function register(payload) {
  return authRequest('/auth/register', payload)
}

export async function getProfile(token) {
  const response = await fetch(`${API_URL}/auth/me`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })
  const data = await parseJsonSafely(response)

  if (!response.ok) {
    throw new Error(data.message || 'Could not load profile')
  }

  return data
}

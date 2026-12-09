const crypto = require('crypto')

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex')

function getSecret() {
  return process.env.TOKEN_SECRET || EPHEMERAL_FALLBACK_SECRET
}

function base64Url(input) {
  return Buffer.from(input).toString('base64url')
}

function signToken(payload, ttlSeconds = 60 * 60 * 24) {
  const secret = getSecret()
  const header = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body = base64Url(
    JSON.stringify({
      ...payload,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    }),
  )
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${header}.${body}`)
    .digest('base64url')

  return `${header}.${body}.${signature}`
}

function verifyToken(token) {
  if (typeof token !== 'string') {
    return null
  }

  const parts = token.split('.')
  if (parts.length !== 3) {
    return null
  }

  const [header, body, signature] = parts
  if (!header || !body || !signature) {
    return null
  }

  const expectedSignature = crypto
    .createHmac('sha256', getSecret())
    .update(`${header}.${body}`)
    .digest('base64url')

  const sigBuf = Buffer.from(signature, 'utf8')
  const expectedBuf = Buffer.from(expectedSignature, 'utf8')

  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null
  }

  try {
    const parsedHeader = JSON.parse(Buffer.from(header, 'base64url').toString('utf8'))
    if (parsedHeader.alg !== 'HS256') {
      return null
    }

    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) {
      return null
    }

    return payload
  } catch {
    return null
  }
}

module.exports = {
  signToken,
  verifyToken,
}


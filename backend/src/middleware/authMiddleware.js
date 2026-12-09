const User = require('../models/User')
const { verifyToken } = require('../services/tokenService')

function extractBearerToken(req, allowQuery = false) {
  const header = req.headers.authorization || ''
  if (header.startsWith('Bearer ')) {
    return header.slice(7).trim()
  }
  if (allowQuery && typeof req.query?.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim()
  }
  return null
}

async function authenticate(req, res, next, { allowQuery = false } = {}) {
  try {
    const token = extractBearerToken(req, allowQuery)

    if (!token) {
      return res.status(401).json({ message: 'Not authorized' })
    }

    const payload = verifyToken(token)

    if (!payload?.id) {
      return res.status(401).json({ message: 'Invalid or expired token' })
    }

    const user = await User.findById(payload.id)

    if (!user) {
      return res.status(401).json({ message: 'User not found' })
    }

    req.user = user
    return next()
  } catch (err) {
    return next(err)
  }
}

function protect(req, res, next) {
  return authenticate(req, res, next, { allowQuery: false })
}

function protectSse(req, res, next) {
  return authenticate(req, res, next, { allowQuery: true })
}

protect.protect = protect
protect.protectSse = protectSse

module.exports = protect


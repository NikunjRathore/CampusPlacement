const User = require('../models/User')
const { verifyToken } = require('../services/tokenService')

async function adminProtect(req, res, next) {
  try {
    const header = req.headers.authorization || ''
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null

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

    if (user.role !== 'admin') {
      return res.status(403).json({ message: 'Admin access required' })
    }

    req.user = user
    return next()
  } catch (err) {
    return next(err)
  }
}

module.exports = adminProtect


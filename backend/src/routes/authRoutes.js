const express = require('express')
const { login, me, register } = require('../controllers/authController')
const protect = require('../middleware/authMiddleware')
const { authRateLimiter } = require('../middleware/rateLimitMiddleware')
const { validate, z } = require('../middleware/validateMiddleware')

const router = express.Router()

const registerSchema = z.object({
  name: z.string().trim().min(1, 'Full name is required').max(100, 'Name must be under 100 characters'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Please enter a valid email address (e.g., you@example.com)')
    .max(160),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
})

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Please enter a valid email address (e.g., you@example.com)')
    .max(160),
  password: z.string().min(1, 'Password is required').max(128),
})

router.post('/register', authRateLimiter, validate({ body: registerSchema }), register)
router.post('/login', authRateLimiter, validate({ body: loginSchema }), login)
router.get('/me', protect, me)

module.exports = router


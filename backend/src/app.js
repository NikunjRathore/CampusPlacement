const path = require('path')
const cors = require('cors')
const express = require('express')
const { ensureDbReady, getDbStatus } = require('./config/db')
const authRoutes = require('./routes/authRoutes')
const userRoutes = require('./routes/userRoutes')
const jobRoutes = require('./routes/jobRoutes')
const companyRoutes = require('./routes/companyRoutes')
const notificationRoutes = require('./routes/notificationRoutes')
const codingProfileRoutes = require('./routes/codingProfileRoutes')
const applicationTrackerRoutes = require('./routes/applicationTrackerRoutes')
const resumeRoutes = require('./routes/resumeRoutes')
const companyDataRoutes = require('./routes/companyDataRoutes')
const readinessRoutes = require('./routes/readinessRoutes')
const placementStatsRoutes = require('./routes/placementStatsRoutes')
const interviewPrepRoutes = require('./routes/interviewPrepRoutes')

const app = express()

function isAllowedOrigin(origin) {
  if (!origin) return true

  const configured = (process.env.CLIENT_URL || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean)

  if (process.env.APP_URL) {
    configured.push(process.env.APP_URL.trim().replace(/\/+$/, ''))
  }

  const normalized = origin.replace(/\/+$/, '')
  if (configured.includes(normalized)) return true

  try {
    const parsed = new URL(origin)
    if (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname.endsWith('.run.app')
    ) {
      return true
    }
  } catch {
    return false
  }

  return configured.length === 0
}

app.use(
  cors({
    origin: (origin, callback) => {
      if (isAllowedOrigin(origin)) {
        return callback(null, true)
      }
      return callback(null, false)
    },
    credentials: true,
  }),
)
app.use(express.json({ limit: '2mb' }))

app.get('/api/health', (req, res) => {
  res.json({
    message: 'CareerPlacement API is running',
    database: getDbStatus(),
  })
})

// Wait for initial DB connection (Atlas or in-memory fallback) before handling API calls
app.use('/api', async (req, res, next) => {
  if (req.path === '/health') return next()
  const ready = await ensureDbReady()
  if (!ready) {
    return res.status(503).json({
      message: 'Database is still initializing or unavailable. Please retry in a moment.',
    })
  }
  return next()
})

app.use('/api/auth', authRoutes)
app.use('/api/users', userRoutes)
app.use('/api/jobs', jobRoutes)
app.use('/api/company', companyRoutes)
app.use('/api/notifications', notificationRoutes)
app.use('/api/coding-profile', codingProfileRoutes)
app.use('/api/applications', applicationTrackerRoutes)
app.use('/api/resume', resumeRoutes)
app.use('/api/company-data', companyDataRoutes)
app.use('/api/readiness', readinessRoutes)
app.use('/api/stats', placementStatsRoutes)
app.use('/api/interview-prep', interviewPrepRoutes)

const frontendDist = path.resolve(__dirname, '../../frontend/dist')
app.use(express.static(frontendDist))

app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api')) {
    return res.sendFile(path.join(frontendDist, 'index.html'))
  }
  return next()
})

app.use((err, req, res, next) => {
  if (
    err &&
    (err.name === 'MongooseError' ||
      err.name === 'MongoNetworkError' ||
      (err.message &&
        (err.message.includes('buffering timed out') ||
          err.message.includes('Client must be connected'))))
  ) {
    console.warn('[Database] Connection error during request:', err.message)
    return res.status(503).json({ message: 'Database temporarily unavailable. Please retry shortly.' })
  }
  if (err && req.path.startsWith('/api')) {
    const status = err.statusCode || err.status || 500
    return res.status(status).json({
      message: err.message || 'Internal server error',
    })
  }
  return next(err)
})

module.exports = app

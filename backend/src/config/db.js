const mongoose = require('mongoose')

mongoose.set('bufferCommands', false)

let dbMode = 'connecting'
let connectPromise = null
let memoryServer = null

async function syncAllIndexesAndSeedIfEmpty() {
  const User = require('../models/User')
  const Company = require('../models/Company')
  const Job = require('../models/Jobs')
  const Resume = require('../models/Resume')
  const ApplicationTracker = require('../models/ApplicationTracker')
  const CodingProfile = require('../models/CodingProfile')
  const InterviewPrep = require('../models/InterviewPrep')
  const Notification = require('../models/Notification')

  await Promise.all([
    User.syncIndexes(),
    Company.syncIndexes(),
    Job.syncIndexes(),
    Resume.syncIndexes(),
    ApplicationTracker.syncIndexes(),
    CodingProfile.syncIndexes(),
    InterviewPrep.syncIndexes(),
    Notification.syncIndexes(),
  ])

  // Seed starter drives only when using ephemeral in-memory fallback and database is completely empty
  if (dbMode === 'memory') {
    const existingCompanies = await Company.countDocuments()
    if (existingCompanies === 0) {
      const companies = await Company.insertMany([
        {
          name: 'Atlassian',
          industry: 'Developer Tools',
          website: 'https://www.atlassian.com',
          description: 'Collaboration and engineering software for modern teams.',
        },
        {
          name: 'Stripe',
          industry: 'Financial Infrastructure',
          website: 'https://stripe.com',
          description: 'Global payments and financial infrastructure APIs.',
        },
        {
          name: 'Razorpay',
          industry: 'Fintech',
          website: 'https://razorpay.com',
          description: 'Full-stack payments and banking platform.',
        },
      ])

      const now = Date.now()
      await Job.insertMany([
        {
          company: companies[0]._id,
          role: 'Software Engineer Intern',
          location: ['Bengaluru', 'Remote'],
          ctc: 24,
          offerType: 'Internship',
          dept: ['CSE', 'IT', 'ECE'],
          minCgpa: 7.5,
          minGradYear: 2025,
          date: new Date(now + 14 * 86400000),
          description: 'Build high-reliability backend services and collaborative web interfaces.',
          rounds: ['Online Assessment', 'Technical Round 1', 'System Design & Values'],
        },
        {
          company: companies[1]._id,
          role: 'Backend SDE Intern',
          location: ['Bengaluru'],
          ctc: 28,
          offerType: 'Intern + PPO',
          dept: ['CSE', 'IT'],
          minCgpa: 8.0,
          minGradYear: 2025,
          date: new Date(now + 21 * 86400000),
          description: 'Work on distributed payments pipelines, idempotent APIs, and reliability tooling.',
          rounds: ['Coding Assessment', 'Debugging & Integration', 'Hiring Manager'],
        },
        {
          company: companies[2]._id,
          role: 'Full Stack Developer',
          location: ['Bengaluru', 'Hybrid'],
          ctc: 18,
          offerType: 'Full Time',
          dept: ['ALL'],
          minCgpa: 7.0,
          minGradYear: 2024,
          date: new Date(now + 30 * 86400000),
          description: 'Ship merchant-facing dashboards and scalable Node.js microservices.',
          rounds: ['Online Test', 'Machine Coding', 'Technical Interview', 'HR Round'],
        },
      ])
    }
  }
}

async function startInMemoryFallback(reason) {
  try {
    const { MongoMemoryServer } = require('mongodb-memory-server')
    memoryServer = await MongoMemoryServer.create()
    await mongoose.connect(memoryServer.getUri())
    dbMode = 'memory'
    console.warn(`[Database] Connected to local in-memory MongoDB fallback (${reason})`)
    await syncAllIndexesAndSeedIfEmpty()
  } catch (fallbackErr) {
    dbMode = 'offline'
    console.error('[Database] Failed to start in-memory MongoDB fallback:', fallbackErr.message)
  }
}

async function connectDb() {
  if (mongoose.connection.readyState === 1) {
    return true
  }
  if (connectPromise) {
    return connectPromise
  }

  connectPromise = (async () => {
    const mongoUri = (process.env.MONGO_URI || '').trim()

    if (mongoUri) {
      try {
        await mongoose.connect(mongoUri, {
          serverSelectionTimeoutMS: 6000,
        })
        dbMode = 'atlas'
        console.log('[Database] Connected to MongoDB via MONGO_URI')
        await syncAllIndexesAndSeedIfEmpty()
        return true
      } catch (error) {
        console.warn('[Database] MONGO_URI unreachable from this runtime:', error.message)
        if (process.env.DISABLE_MEMORY_DB_FALLBACK === 'true') {
          dbMode = 'offline'
          return false
        }
        await startInMemoryFallback('MONGO_URI unreachable in current environment')
        return mongoose.connection.readyState === 1
      }
    }

    await startInMemoryFallback('MONGO_URI not configured')
    return mongoose.connection.readyState === 1
  })()

  return connectPromise
}

async function ensureDbReady() {
  if (mongoose.connection.readyState === 1) return true
  if (connectPromise) {
    await connectPromise
  } else {
    await connectDb()
  }
  return mongoose.connection.readyState === 1
}

function getDbStatus() {
  return {
    mode: dbMode,
    connected: mongoose.connection.readyState === 1,
  }
}

module.exports = {
  connectDb,
  ensureDbReady,
  getDbStatus,
}

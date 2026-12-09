const { performance } = require('node:perf_hooks')
const mongoose = require('mongoose')
const { MongoMemoryServer } = require('mongodb-memory-server')

const User = require('../src/models/User')
const Company = require('../src/models/Company')
const Job = require('../src/models/Jobs')
const ApplicationTracker = require('../src/models/ApplicationTracker')

const TOTAL_JOBS = 10000
const TOTAL_APPLICATIONS = 10000
const ITERATIONS = 40
const DEPTS = ['CSE', 'IT', 'ECE', 'EEE', 'MECH', 'CIVIL']
const OFFER_TYPES = ['Full Time', 'Internship', 'Intern + PPO', 'FTE']
const STATUSES = ['applied', 'screening', 'round1', 'round2', 'interview', 'selected', 'rejected']

function percentile(sortedValues, p) {
  if (!sortedValues.length) return 0
  const idx = Math.min(sortedValues.length - 1, Math.ceil((p / 100) * sortedValues.length) - 1)
  return Number(sortedValues[idx].toFixed(2))
}

async function measureWorkload(sampleUserIds) {
  const jobLatencies = []
  const appLatencies = []

  // Warm-up pass
  await Job.find({ dept: { $in: ['CSE', 'ALL'] }, minCgpa: { $lte: 8.0 }, minGradYear: { $lte: 2026 } })
    .sort({ date: 1, _id: 1 })
    .limit(12)
    .lean()

  for (let i = 0; i < ITERATIONS; i += 1) {
    const dept = DEPTS[i % DEPTS.length]
    const cgpa = 7.0 + (i % 5) * 0.5
    const t0 = performance.now()
    await Job.find({
      dept: { $in: [dept, 'ALL'] },
      minCgpa: { $lte: cgpa },
      minGradYear: { $lte: 2026 },
    })
      .sort({ date: 1, _id: 1 })
      .limit(12)
      .lean()
    jobLatencies.push(performance.now() - t0)

    const userId = sampleUserIds[i % sampleUserIds.length]
    const t1 = performance.now()
    await ApplicationTracker.aggregate([
      { $match: { user: userId } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ])
    appLatencies.push(performance.now() - t1)
  }

  jobLatencies.sort((a, b) => a - b)
  appLatencies.sort((a, b) => a - b)

  return {
    jobs: { p50: percentile(jobLatencies, 50), p95: percentile(jobLatencies, 95) },
    applications: { p50: percentile(appLatencies, 50), p95: percentile(appLatencies, 95) },
  }
}

async function runBenchmark() {
  let mongoServer = null
  try {
    const uri = process.env.TEST_MONGO_URI
    if (uri) {
      await mongoose.connect(uri)
    } else {
      mongoServer = await MongoMemoryServer.create()
      await mongoose.connect(mongoServer.getUri())
    }

    await Promise.all([
      User.deleteMany({}),
      Company.deleteMany({}),
      Job.deleteMany({}),
      ApplicationTracker.deleteMany({}),
    ])

    // Seed sample companies & users
    const companies = await Company.insertMany(
      Array.from({ length: 20 }, (_, i) => ({
        name: `Benchmark Corp ${i + 1}`,
        industry: 'Technology',
        location: ['Bengaluru'],
        description: 'Campus recruiter',
      })),
    )

    const users = await User.insertMany(
      Array.from({ length: 200 }, (_, i) => ({
        name: `Student ${i + 1}`,
        email: `bench_student_${i + 1}@campus.edu`,
        passwordHash: 'benchmark-hash-placeholder',
        passwordSalt: 'benchmark-salt-placeholder',
        role: 'student',
        department: DEPTS[i % DEPTS.length],
        cgpa: 6.5 + (i % 35) * 0.1,
        gradYear: 2025 + (i % 3),
      })),
    )

    // Seed 10,000 Jobs
    const baseTime = new Date('2026-01-01T00:00:00Z').getTime()
    const jobDocs = Array.from({ length: TOTAL_JOBS }, (_, i) => ({
      company: companies[i % companies.length]._id,
      role: `Engineering Role ${i + 1}`,
      location: ['Bengaluru'],
      ctc: 8 + (i % 30),
      offerType: OFFER_TYPES[i % OFFER_TYPES.length],
      dept: [DEPTS[i % DEPTS.length]],
      minCgpa: Number((6.0 + (i % 40) * 0.1).toFixed(1)),
      minGradYear: 2024 + (i % 4),
      date: new Date(baseTime + i * 3600 * 1000),
      description: 'Indexed campus placement role benchmark payload.',
    }))
    const insertedJobs = await Job.insertMany(jobDocs, { ordered: false })

    // Seed 10,000 ApplicationTracker records (50 unique jobs per user across 200 users)
    const appDocs = []
    for (let u = 0; u < users.length; u += 1) {
      for (let j = 0; j < 50; j += 1) {
        const jobIdx = (u * 50 + j) % insertedJobs.length
        appDocs.push({
          user: users[u]._id,
          job: insertedJobs[jobIdx]._id,
          status: STATUSES[(u + j) % STATUSES.length],
          version: 1,
          applied_date: new Date(baseTime + (u * 50 + j) * 1000),
        })
      }
    }
    await ApplicationTracker.insertMany(appDocs, { ordered: false })

    const sampleUserIds = users.slice(0, 40).map((u) => u._id)

    // 1. Baseline WITHOUT compound indexes (drop all non-_id indexes)
    await Job.collection.dropIndexes()
    await ApplicationTracker.collection.dropIndexes()
    const unindexed = await measureWorkload(sampleUserIds)

    // 2. Rebuild production compound indexes & re-measure identical workload
    await Job.syncIndexes()
    await ApplicationTracker.syncIndexes()
    const indexed = await measureWorkload(sampleUserIds)

    const jobP95Reduction = Number(
      (((unindexed.jobs.p95 - indexed.jobs.p95) / Math.max(0.01, unindexed.jobs.p95)) * 100).toFixed(1),
    )
    const appP95Reduction = Number(
      (
        ((unindexed.applications.p95 - indexed.applications.p95) /
          Math.max(0.01, unindexed.applications.p95)) *
        100
      ).toFixed(1),
    )

    console.log('\n=== CampusPlacement 10K-Record MongoDB Benchmark ===')
    console.log(`Dataset: ${TOTAL_JOBS.toLocaleString()} Jobs + ${TOTAL_APPLICATIONS.toLocaleString()} Applications (${ITERATIONS} queries each)\n`)
    console.log('1) Multi-criteria Eligibility + Cursor Sort Query (Jobs):')
    console.log(`   Unindexed : p50 = ${unindexed.jobs.p50} ms | p95 = ${unindexed.jobs.p95} ms`)
    console.log(`   Indexed   : p50 = ${indexed.jobs.p50} ms | p95 = ${indexed.jobs.p95} ms`)
    console.log(`   p95 Latency Reduction: ${jobP95Reduction}%\n`)
    console.log('2) Per-User Status Aggregation Pipeline (ApplicationTracker):')
    console.log(`   Unindexed : p50 = ${unindexed.applications.p50} ms | p95 = ${unindexed.applications.p95} ms`)
    console.log(`   Indexed   : p50 = ${indexed.applications.p50} ms | p95 = ${indexed.applications.p95} ms`)
    console.log(`   p95 Latency Reduction: ${appP95Reduction}%\n`)
  } finally {
    await mongoose.disconnect()
    if (mongoServer) {
      await mongoServer.stop()
    }
  }
}

runBenchmark().catch((err) => {
  console.error('Benchmark failed:', err)
  process.exit(1)
})

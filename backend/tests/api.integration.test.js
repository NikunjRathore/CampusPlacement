const { describe, it, before, after, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const mongoose = require('mongoose')
const request = require('supertest')
const { MongoMemoryServer } = require('mongodb-memory-server')

process.env.JWT_SECRET = 'test-jwt-secret-for-integration-suite-32-chars'
process.env.ADMIN_SECRET_KEY = 'test-admin-secret-key'
process.env.PROFILE_SYNC_TTL_HOURS = '6'

const app = require('../src/app')
const User = require('../src/models/User')
const Company = require('../src/models/Company')
const Job = require('../src/models/Jobs')
const Resume = require('../src/models/Resume')
const ApplicationTracker = require('../src/models/ApplicationTracker')
const CodingProfile = require('../src/models/CodingProfile')
const InterviewPrep = require('../src/models/InterviewPrep')
const Notification = require('../src/models/Notification')
const { setEvaluatorOverride } = require('../src/services/geminiClient')
const { atsQueue } = require('../src/services/atsQueueService')
const { setFetcherOverride } = require('../src/services/profileSyncService')
const { resetAllRateLimiters } = require('../src/middleware/rateLimitMiddleware')

let mongoServer = null

async function waitForJobCompletion(token, jobId, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const res = await request(app)
      .get(`/api/resume/jobs/${jobId}`)
      .set('Authorization', `Bearer ${token}`)
    if (res.status === 200 && (res.body.status === 'completed' || res.body.status === 'failed')) {
      return res.body
    }
    await new Promise((r) => setTimeout(r, 40))
  }
  throw new Error(`Timed out waiting for ATS job ${jobId}`)
}

async function registerAndLogin({
  name,
  email,
  password = 'Password123!',
  role = 'student',
  department = 'CSE',
  cgpa = 8.6,
  gradYear = 2026,
}) {
  const regRes = await request(app).post('/api/auth/register').send({ name, email, password })
  assert.equal(regRes.status, 201, `Registration failed for ${email}: ${JSON.stringify(regRes.body)}`)

  if (role === 'admin') {
    await User.updateOne({ email: email.toLowerCase() }, { $set: { role: 'admin' } })
  }

  const loginRes = await request(app).post('/api/auth/login').send({ email, password })
  assert.equal(loginRes.status, 200, `Login failed for ${email}: ${JSON.stringify(loginRes.body)}`)
  const token = loginRes.body.token

  if (role === 'student') {
    const profileRes = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ department, cgpa, gradYear })
    assert.equal(profileRes.status, 200)
    return { token, user: profileRes.body.user }
  }

  return { token, user: loginRes.body.user }
}

describe('CampusPlacement Backend Engineering Integration Suite', () => {
  before(async () => {
    const externalUri = process.env.TEST_MONGO_URI
    if (externalUri) {
      await mongoose.connect(externalUri)
    } else {
      mongoServer = await MongoMemoryServer.create()
      await mongoose.connect(mongoServer.getUri())
    }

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
  })

  after(async () => {
    setEvaluatorOverride(null)
    setFetcherOverride(null)
    atsQueue.reset()
    await mongoose.disconnect()
    if (mongoServer) {
      await mongoServer.stop()
    }
  })

  beforeEach(async () => {
    resetAllRateLimiters()
    atsQueue.reset()
    atsQueue.configure({ maxConcurrency: 2, rpmLimit: 10, rpmWindowMs: 60 * 1000 })
    setEvaluatorOverride(null)
    setFetcherOverride(null)

    await Promise.all([
      User.deleteMany({}),
      Company.deleteMany({}),
      Job.deleteMany({}),
      Resume.deleteMany({}),
      ApplicationTracker.deleteMany({}),
      CodingProfile.deleteMany({}),
      InterviewPrep.deleteMany({}),
      Notification.deleteMany({}),
    ])
  })

  // ---------------------------------------------------------------------------
  // 1. Auth, Validation, Constant-Time JWT, and RBAC Hardening
  // ---------------------------------------------------------------------------
  describe('Security: Auth, Zod Validation, Constant-Time JWT & RBAC', () => {
    it('rejects malformed payloads and NoSQL operator objects via Zod validation', async () => {
      const badLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: { $ne: null }, password: { $gt: '' } })
      assert.equal(badLogin.status, 400)

      const shortPassword = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Test', email: 'test@campus.edu', password: '123' })
      assert.equal(shortPassword.status, 400)
    })

    it('rejects tampered JWT signatures, prevents role escalation on signup, and protects /api/users/profile', async () => {
      const unauth = await request(app).put('/api/users/profile').send({ cgpa: 9.9 })
      assert.equal(unauth.status, 401)

      // Attempting to self-register as admin via /api/auth/register must remain a student
      const regRes = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Alice', email: 'alice@campus.edu', password: 'Password123!', role: 'admin' })
      assert.equal(regRes.status, 201)
      assert.equal(regRes.body.user.role, 'student')

      const token = regRes.body.token
      const parts = token.split('.')
      const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -2)}AA`

      const tamperedRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${tampered}`)
      assert.equal(tamperedRes.status, 401)

      const validMe = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`)
      assert.equal(validMe.status, 200)

      const validUpdate = await request(app)
        .put('/api/users/profile')
        .set('Authorization', `Bearer ${token}`)
        .send({ department: 'IT', cgpa: 9.1, gradYear: 2026 })
      assert.equal(validUpdate.status, 200)
      assert.equal(validUpdate.body.user.department, 'IT')
      assert.equal(validUpdate.body.user.cgpa, 9.1)
    })

    it('enforces adminProtect RBAC across company, job, and notification write endpoints', async () => {
      const student = await registerAndLogin({ name: 'Bob', email: 'bob@campus.edu', role: 'student' })
      const admin = await registerAndLogin({ name: 'Admin', email: 'admin@campus.edu', role: 'admin' })

      const companyPayload = {
        name: 'Acme Systems',
        industry: 'Cloud Infrastructure',
        location: 'Bengaluru',
        description: 'Distributed systems engineering team',
      }

      const studentCompanyRes = await request(app)
        .post('/api/company/add_company')
        .set('Authorization', `Bearer ${student.token}`)
        .send(companyPayload)
      assert.equal(studentCompanyRes.status, 403)

      const adminCompanyRes = await request(app)
        .post('/api/company/add_company')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(companyPayload)
      assert.equal(adminCompanyRes.status, 201)

      const jobPayload = {
        company: adminCompanyRes.body._id,
        role: 'Backend SDE Intern',
        location: ['Bengaluru'],
        ctc: 18,
        offerType: 'Internship',
        dept: ['CSE', 'IT'],
        minCgpa: 7.5,
        minGradYear: 2025,
        date: '2026-12-20',
        description: 'Build high-throughput Node.js and MongoDB services.',
        rounds: ['OA', 'Technical 1', 'HR'],
      }

      const studentJobRes = await request(app)
        .post('/api/jobs/add_job')
        .set('Authorization', `Bearer ${student.token}`)
        .send(jobPayload)
      assert.equal(studentJobRes.status, 403)

      const adminJobRes = await request(app)
        .post('/api/jobs/add_job')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(jobPayload)
      assert.equal(adminJobRes.status, 201)

      const studentNotifRes = await request(app)
        .post('/api/notifications/add_notification')
        .set('Authorization', `Bearer ${student.token}`)
        .send({ title: 'Alert', message: 'Unauthorized push attempt' })
      assert.equal(studentNotifRes.status, 403)

      const adminNotifRes = await request(app)
        .post('/api/notifications/add_notification')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ title: 'Campus Notice', message: 'Pre-placement talk starts at 5 PM.' })
      assert.equal(adminNotifRes.status, 201)
    })
  })

  // ---------------------------------------------------------------------------
  // 2. Pillar 1: Queued, Cached, Retry-Hardened ATS Resume Pipeline
  // ---------------------------------------------------------------------------
  describe('Pillar 1: Queued, Cached & Schema-Validated ATS Resume Pipeline', () => {
    it('queues analysis, retries invalid JSON once, deduplicates via SHA-256 cache, and tracks version deltas', async () => {
      const { token } = await registerAndLogin({ name: 'Riya', email: 'riya@campus.edu' })

      let evaluatorCalls = 0
      setEvaluatorOverride(async ({ repairNote }) => {
        evaluatorCalls += 1
        if (evaluatorCalls === 1) {
          return '{ broken json without closing brace'
        }
        assert.ok(repairNote.includes('JSON schema validation'), 'Retry must pass repair note')
        return JSON.stringify({
          ats_score: 76,
          matched_keywords: ['node', 'express', 'mongodb'],
          missing_keywords: ['docker', 'redis'],
          priority_improvements: [
            {
              priority: 'High',
              issue: 'Missing containerization keywords',
              solution: 'Add Docker deployment metrics to project bullets.',
            },
          ],
          final_recommendation: 'Strong backend foundation; add Docker and Redis metrics.',
        })
      })

      const resumeV1 =
        'Riya Sharma - Computer Science student. Skills: Node.js, Express, MongoDB, JavaScript, REST APIs. Experience: Built campus portal backend.'
      const jd =
        'Hiring Backend SDE Intern with strong Node.js, Express, MongoDB, Docker, and Redis experience.'

      const submitV1 = await request(app)
        .post('/api/resume/analyze')
        .set('Authorization', `Bearer ${token}`)
        .send({ job_title: 'Backend Intern', job_description: jd, resume_text: resumeV1 })

      assert.equal(submitV1.status, 202)
      assert.equal(submitV1.body.cacheHit, false)
      assert.ok(submitV1.body.localKeywordMatch.score >= 0)
      assert.ok(submitV1.body.localKeywordMatch.matched_keywords.length > 0)

      const completedV1 = await waitForJobCompletion(token, submitV1.body.jobId)
      assert.equal(completedV1.status, 'completed')
      assert.equal(completedV1.analysis.score, 76)
      assert.equal(completedV1.analysis.version, 1)
      assert.equal(completedV1.analysis.attempts, 2)
      assert.equal(evaluatorCalls, 2)

      // Exact repeat submission -> instant HTTP 200 SHA-256 cache hit with ZERO extra evaluator calls
      const repeatHit = await request(app)
        .post('/api/resume/analyze')
        .set('Authorization', `Bearer ${token}`)
        .send({ job_title: 'Backend Intern', job_description: jd, resume_text: resumeV1 })

      assert.equal(repeatHit.status, 200)
      assert.equal(repeatHit.body.cacheHit, true)
      assert.equal(evaluatorCalls, 2, 'Cache hit must not invoke Gemini evaluator')

      // Improved V2 resume -> increments version and calculates positive scoreDelta
      setEvaluatorOverride(async () => {
        evaluatorCalls += 1
        return JSON.stringify({
          ats_score: 90,
          matched_keywords: ['node', 'express', 'mongodb', 'docker', 'redis'],
          missing_keywords: [],
          priority_improvements: [
            {
              priority: 'Low',
              issue: 'Minor formatting polish',
              solution: 'Keep bullet length under two lines.',
            },
          ],
          final_recommendation: 'Excellent alignment with Backend SDE Intern requirements.',
        })
      })

      const resumeV2 = `${resumeV1} Deployed containerized microservices with Docker and Redis caching.`
      const submitV2 = await request(app)
        .post('/api/resume/analyze')
        .set('Authorization', `Bearer ${token}`)
        .send({ job_title: 'Backend Intern', job_description: jd, resume_text: resumeV2 })

      assert.equal(submitV2.status, 202)
      const completedV2 = await waitForJobCompletion(token, submitV2.body.jobId)
      assert.equal(completedV2.status, 'completed')
      assert.equal(completedV2.analysis.version, 2)
      assert.equal(completedV2.analysis.score, 90)
      assert.equal(completedV2.analysis.scoreDelta, 14)

      const historyRes = await request(app)
        .get('/api/resume/history')
        .set('Authorization', `Bearer ${token}`)
      assert.equal(historyRes.status, 200)
      assert.equal(historyRes.body.versions.length, 2)
      assert.equal(historyRes.body.versions[0].version, 2)
      assert.equal(historyRes.body.versions[0].scoreDelta, 14)
    })

    it('enforces bounded concurrency and per-user rate limiting (HTTP 429)', async () => {
      const { token } = await registerAndLogin({ name: 'Karan', email: 'karan@campus.edu' })
      atsQueue.configure({ maxConcurrency: 1, rpmLimit: 20, rpmWindowMs: 60 * 1000 })

      let inFlight = 0
      let maxObservedConcurrency = 0
      setEvaluatorOverride(async () => {
        inFlight += 1
        maxObservedConcurrency = Math.max(maxObservedConcurrency, inFlight)
        await new Promise((r) => setTimeout(r, 25))
        inFlight -= 1
        return JSON.stringify({
          ats_score: 82,
          matched_keywords: ['javascript'],
          missing_keywords: [],
          priority_improvements: [{ priority: 'Low', issue: 'None', solution: 'Keep concise' }],
          final_recommendation: 'Solid profile.',
        })
      })

      const jd = 'Looking for JavaScript and TypeScript full-stack engineering intern.'
      const responses = []
      // resumeRateLimiter allows 8 requests per 15-minute window; 9th must return HTTP 429
      for (let i = 1; i <= 9; i += 1) {
        const res = await request(app)
          .post('/api/resume/analyze')
          .set('Authorization', `Bearer ${token}`)
          .send({
            job_title: `Role ${i}`,
            job_description: jd,
            resume_text: `Candidate resume iteration ${i} with JavaScript, React, Node.js, and MongoDB projects.`,
          })
        responses.push(res)
      }

      assert.equal(responses.slice(0, 8).every((r) => r.status === 202), true)
      assert.equal(responses[8].status, 429)
      assert.ok(responses[8].headers['retry-after'])

      for (const r of responses.slice(0, 8)) {
        const done = await waitForJobCompletion(token, r.body.jobId)
        assert.equal(done.status, 'completed')
      }
      assert.equal(maxObservedConcurrency, 1, 'Worker queue must strictly respect maxConcurrency')
    })
  })

  // ---------------------------------------------------------------------------
  // 3. Pillar 2: FSM Application Tracker, Idempotency & Optimistic Locking
  // ---------------------------------------------------------------------------
  describe('Pillar 2: Concurrency-Safe FSM Application Pipeline', () => {
    it('blocks ineligible students, prevents duplicate concurrent applications, enforces FSM transitions and optimistic locking', async () => {
      const admin = await registerAndLogin({ name: 'TPO', email: 'tpo@campus.edu', role: 'admin' })
      const eligibleStudent = await registerAndLogin({
        name: 'Eligible',
        email: 'eligible@campus.edu',
        department: 'CSE',
        cgpa: 8.8,
        gradYear: 2026,
      })
      const ineligibleStudent = await registerAndLogin({
        name: 'Ineligible',
        email: 'ineligible@campus.edu',
        department: 'MECH',
        cgpa: 6.2,
        gradYear: 2026,
      })

      const company = await Company.create({
        name: 'Stripe Campus',
        industry: 'Fintech',
        location: ['Bengaluru'],
        description: 'Payments infrastructure',
      })
      const job = await Job.create({
        company: company._id,
        role: 'SDE Intern',
        location: ['Bengaluru'],
        ctc: 24,
        offerType: 'Internship',
        dept: ['CSE', 'IT'],
        minCgpa: 8.0,
        minGradYear: 2025,
        date: new Date('2026-12-25'),
        description: 'Build distributed payments APIs.',
        rounds: ['OA', 'Technical', 'Final'],
      })

      // Incomplete profile must be blocked by requireEligibleProfileForJob middleware before applying
      const incompleteReg = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Incomplete', email: 'incomplete@campus.edu', password: 'Password123!' })
      assert.equal(incompleteReg.status, 201)
      const incompleteRes = await request(app)
        .post('/api/applications')
        .set('Authorization', `Bearer ${incompleteReg.body.token}`)
        .send({ job_id: String(job._id) })
      assert.equal(incompleteRes.status, 403)
      assert.equal(incompleteRes.body.code, 'PROFILE_INCOMPLETE')
      assert.ok(Array.isArray(incompleteRes.body.missingFields) && incompleteRes.body.missingFields.length >= 3)

      // Server-side eligibility enforcement
      const blockedRes = await request(app)
        .post('/api/applications')
        .set('Authorization', `Bearer ${ineligibleStudent.token}`)
        .send({ job_id: String(job._id) })
      assert.equal(blockedRes.status, 403)
      assert.equal(blockedRes.body.code, 'INELIGIBLE')
      assert.ok(blockedRes.body.reasons.length >= 2)

      // Concurrent duplicate apply -> atomic unique index ensures exactly one 201 and one 409
      const [applyA, applyB] = await Promise.all([
        request(app)
          .post('/api/applications')
          .set('Authorization', `Bearer ${eligibleStudent.token}`)
          .send({ job_id: String(job._id) }),
        request(app)
          .post('/api/applications')
          .set('Authorization', `Bearer ${eligibleStudent.token}`)
          .send({ job_id: String(job._id) }),
      ])
      const statuses = [applyA.status, applyB.status].sort((a, b) => a - b)
      assert.deepEqual(statuses, [201, 409])

      const createdApp = applyA.status === 201 ? applyA.body : applyB.body
      assert.equal(createdApp.version, 1)
      assert.equal(createdApp.status, 'applied')

      // Illegal FSM jump (applied -> selected directly) rejected with 400
      const illegalJump = await request(app)
        .put(`/api/applications/${createdApp._id}`)
        .set('Authorization', `Bearer ${eligibleStudent.token}`)
        .send({ status: 'selected', expected_version: 1 })
      assert.equal(illegalJump.status, 400)
      assert.ok(Array.isArray(illegalJump.body.allowedTransitions))

      // Valid FSM step: applied -> screening -> round1 -> interview -> selected
      const step1 = await request(app)
        .put(`/api/applications/${createdApp._id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ status: 'screening', expected_version: 1, reason: 'Resume shortlisted' })
      assert.equal(step1.status, 200)
      assert.equal(step1.body.version, 2)

      // Optimistic locking: stale expected_version=1 must return 409 Conflict
      const staleUpdate = await request(app)
        .put(`/api/applications/${createdApp._id}`)
        .set('Authorization', `Bearer ${eligibleStudent.token}`)
        .send({ status: 'round1', expected_version: 1 })
      assert.equal(staleUpdate.status, 409)

      const step2 = await request(app)
        .put(`/api/applications/${createdApp._id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ status: 'round1', expected_version: 2 })
      assert.equal(step2.status, 200)

      const step3 = await request(app)
        .put(`/api/applications/${createdApp._id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ status: 'interview', expected_version: 3 })
      assert.equal(step3.status, 200)

      const step4 = await request(app)
        .put(`/api/applications/${createdApp._id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ status: 'selected', expected_version: 4, reason: 'Offer extended' })
      assert.equal(step4.status, 200)
      assert.equal(step4.body.status, 'selected')
      assert.equal(step4.body.status_history.length, 5)
      assert.deepEqual(step4.body.allowed_transitions, [])

      // Aggregation pipeline stats
      const statsRes = await request(app)
        .get('/api/applications/stats')
        .set('Authorization', `Bearer ${eligibleStudent.token}`)
      assert.equal(statsRes.status, 200)
      assert.equal(statsRes.body.total_applications, 1)
      assert.equal(statsRes.body.selected_count, 1)
      assert.equal(statsRes.body.in_progress_count, 0)
    })
  })

  // ---------------------------------------------------------------------------
  // 4. Pillar 3: Resilient Profile Sync, Indexed Cursor Pagination & Readiness
  // ---------------------------------------------------------------------------
  describe('Pillar 3: External Coding Sync, Readiness Alignment & Cursor Pagination', () => {
    it('syncs GitHub & LeetCode in parallel, serves 6h TTL cache, degrades gracefully on partial outage, and feeds readiness score', async () => {
      const { token } = await registerAndLogin({ name: 'Dev', email: 'dev@campus.edu' })

      let outboundCalls = 0
      setFetcherOverride(async (url) => {
        outboundCalls += 1
        if (url.startsWith('https://api.github.com/users/')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ public_repos: 18, followers: 30 }),
          }
        }
        if (url === 'https://leetcode.com/graphql') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: {
                matchedUser: {
                  username: 'devcoder',
                  submitStatsGlobal: {
                    acSubmissionNum: [
                      { difficulty: 'All', count: 240 },
                      { difficulty: 'Easy', count: 90 },
                      { difficulty: 'Medium', count: 120 },
                      { difficulty: 'Hard', count: 30 },
                    ],
                  },
                  tagProblemCounts: {
                    fundamental: [{ tagName: 'Array', problemsSolved: 64 }],
                    intermediate: [{ tagName: 'Tree', problemsSolved: 31 }],
                    advanced: [{ tagName: 'Dynamic Programming', problemsSolved: 22 }],
                  },
                },
                userContestRanking: { rating: 1780 },
              },
            }),
          }
        }
        throw new Error(`Unexpected URL ${url}`)
      })

      // First sync -> live fetch for both platforms including LeetCode DSA topics
      const sync1 = await request(app)
        .post('/api/coding-profile/sync')
        .set('Authorization', `Bearer ${token}`)
        .send({ githubUsername: 'devhub', leetcodeUsername: 'devcoder' })

      assert.equal(sync1.status, 200)
      assert.equal(sync1.body.syncResults.github.source, 'live')
      assert.equal(sync1.body.syncResults.leetcode.source, 'live')
      assert.equal(sync1.body.profile.github.repositories, 18)
      assert.equal(sync1.body.profile.leetcode.problems_solved, 240)
      assert.equal(sync1.body.profile.leetcode.topic_breakdown.length, 3)
      assert.equal(sync1.body.profile.leetcode.topic_breakdown[0].topic, 'Array')
      assert.ok(sync1.body.profile.overall_score > 50)
      assert.equal(outboundCalls, 2)

      // Interview Prep overview automatically exposes the synced LeetCode DSA breakdown
      const prepRes = await request(app)
        .get('/api/interview-prep')
        .set('Authorization', `Bearer ${token}`)
      assert.equal(prepRes.status, 200)
      assert.equal(prepRes.body.coding_profile_dsa.leetcode_username, 'devcoder')
      assert.equal(prepRes.body.coding_profile_dsa.topics.length, 3)
      assert.equal(prepRes.body.coding_profile_dsa.topics[0].problems_solved, 64)

      // Second sync within 6h TTL -> cache hit with ZERO outbound calls
      const sync2 = await request(app)
        .post('/api/coding-profile/sync')
        .set('Authorization', `Bearer ${token}`)
        .send({ githubUsername: 'devhub', leetcodeUsername: 'devcoder' })

      assert.equal(sync2.status, 200)
      assert.equal(sync2.body.syncResults.github.source, 'cache')
      assert.equal(sync2.body.syncResults.leetcode.source, 'cache')
      assert.equal(outboundCalls, 2)

      // Partial outage on forceRefresh -> GitHub updates, LeetCode retains prior 240 solved gracefully
      setFetcherOverride(async (url) => {
        if (url.startsWith('https://api.github.com/users/')) {
          return { ok: true, status: 200, json: async () => ({ public_repos: 20, followers: 32 }) }
        }
        return { ok: false, status: 503, json: async () => ({}) }
      })

      const sync3 = await request(app)
        .post('/api/coding-profile/sync')
        .set('Authorization', `Bearer ${token}`)
        .send({ githubUsername: 'devhub', leetcodeUsername: 'devcoder', forceRefresh: true })

      assert.equal(sync3.status, 200)
      assert.equal(sync3.body.syncResults.github.source, 'live')
      assert.equal(sync3.body.syncResults.leetcode.source, 'fallback')
      assert.equal(sync3.body.profile.github.repositories, 20)
      assert.equal(sync3.body.profile.leetcode.problems_solved, 240, 'Prior LeetCode data must be retained')

      // Readiness endpoint reads both synced coding profile and Resume.score cleanly (weighted 25%)
      const userDoc = await User.findOne({ email: 'dev@campus.edu' })
      await Resume.create({
        user: userDoc._id,
        version: 1,
        score: 88,
        job_description: 'SDE Intern',
        final_feedback: 'Strong backend resume',
      })

      const readinessRes = await request(app)
        .get('/api/readiness/score')
        .set('Authorization', `Bearer ${token}`)

      assert.equal(readinessRes.status, 200)
      assert.equal(readinessRes.body.breakdown.resume.score, 22)
      assert.ok(readinessRes.body.breakdown.coding_profile.score > 12)
    })

    it('filters eligible jobs server-side and walks cursor pagination without duplicates', async () => {
      const student = await registerAndLogin({
        name: 'Meera',
        email: 'meera@campus.edu',
        department: 'CSE',
        cgpa: 8.0,
        gradYear: 2026,
      })

      const company = await Company.create({
        name: 'CloudCorp',
        industry: 'SaaS',
        location: ['Remote'],
        description: 'Cloud platform',
      })

      const jobsToSeed = [
        { role: 'Role A', dept: ['CSE'], minCgpa: 7.0, minGradYear: 2026, date: new Date('2026-12-01') },
        { role: 'Role B', dept: ['ALL'], minCgpa: 7.5, minGradYear: 2026, date: new Date('2026-12-02') },
        { role: 'Role C', dept: ['CSE', 'IT'], minCgpa: 8.0, minGradYear: 2025, date: new Date('2026-12-03') },
        // Ineligible jobs (excluded by eligibleOnly=true)
        { role: 'Role High CGPA', dept: ['CSE'], minCgpa: 9.2, minGradYear: 2026, date: new Date('2026-12-04') },
        { role: 'Role Mech Only', dept: ['MECH'], minCgpa: 6.0, minGradYear: 2026, date: new Date('2026-12-05') },
      ]

      await Job.insertMany(
        jobsToSeed.map((j) => ({
          ...j,
          company: company._id,
          location: ['Remote'],
          ctc: 15,
          offerType: 'Full Time',
          description: 'Engineering role description',
        })),
      )

      const page1 = await request(app)
        .get('/api/jobs?paginated=true&limit=2&eligibleOnly=true')
        .set('Authorization', `Bearer ${student.token}`)

      assert.equal(page1.status, 200)
      assert.equal(page1.body.totalCount, 3)
      assert.equal(page1.body.items.length, 2)
      assert.equal(page1.body.hasMore, true)
      assert.ok(page1.body.nextCursor)

      const page2 = await request(app)
        .get(`/api/jobs?paginated=true&limit=2&eligibleOnly=true&cursor=${encodeURIComponent(page1.body.nextCursor)}`)
        .set('Authorization', `Bearer ${student.token}`)

      assert.equal(page2.status, 200)
      assert.equal(page2.body.items.length, 1)
      assert.equal(page2.body.hasMore, false)

      const collectedIds = [...page1.body.items, ...page2.body.items].map((i) => i._id)
      assert.equal(new Set(collectedIds).size, 3, 'Cursor pagination must return distinct records')
    })
  })

  // ---------------------------------------------------------------------------
  // 5. Interview Prep & Non-AI Mock Interviews (Mongoose CRUD)
  // ---------------------------------------------------------------------------
  describe('Interview Prep & Non-AI Mock Interviews CRUD', () => {
    it('persists DSA topics, peer mock sessions with average score, and community interview experiences', async () => {
      const { token } = await registerAndLogin({ name: 'Arjun', email: 'arjun@campus.edu' })

      const dsaRes = await request(app)
        .put('/api/interview-prep/dsa')
        .set('Authorization', `Bearer ${token}`)
        .send({ topic: 'Graphs', easy_count: 10, medium_count: 15, hard_count: 5, proficiency: 'advanced' })
      assert.equal(dsaRes.status, 200)
      assert.equal(dsaRes.body.total_problems_solved, 30)

      const mock1 = await request(app)
        .post('/api/interview-prep/mocks')
        .set('Authorization', `Bearer ${token}`)
        .send({
          company: 'Google',
          role: 'SDE Intern',
          duration_minutes: 45,
          performance_score: 80,
          rating: 4,
          topics_covered: ['BFS', 'DP'],
          interviewer_feedback: 'Clean time complexity analysis.',
        })
      assert.equal(mock1.status, 201)

      const mock2 = await request(app)
        .post('/api/interview-prep/mocks')
        .set('Authorization', `Bearer ${token}`)
        .send({
          company: 'Amazon',
          role: 'SDE Intern',
          duration_minutes: 60,
          performance_score: 90,
          rating: 5,
          topics_covered: ['Trees'],
        })
      assert.equal(mock2.status, 201)
      assert.equal(mock2.body.total_mock_interviews, 2)
      assert.equal(mock2.body.average_interview_score, 85)

      const expRes = await request(app)
        .post('/api/interview-prep/experiences')
        .set('Authorization', `Bearer ${token}`)
        .send({
          company: 'Microsoft',
          role: 'SWE Intern',
          difficulty: 'medium',
          result: 'selected',
          topics_asked: ['Sliding Window', 'OS'],
          experience_description: 'Two technical rounds focused on sliding window and concurrency fundamentals.',
        })
      assert.equal(expRes.status, 201)

      const overview = await request(app)
        .get('/api/interview-prep')
        .set('Authorization', `Bearer ${token}`)
      assert.equal(overview.status, 200)
      assert.equal(overview.body.dsa_topics.length, 1)
      assert.equal(overview.body.mock_interviews.length, 2)
      assert.equal(overview.body.community_experiences.length, 1)
    })
  })

  // ---------------------------------------------------------------------------
  // 6. Real-Time SSE Targeting & Input / SSRF Boundary Defenses
  // ---------------------------------------------------------------------------
  describe('Real-Time SSE Fan-Out & SSRF/Validation Boundaries', () => {
    it('routes job:published SSE events strictly to eligible connected students', async () => {
      const { realtimeBus } = require('../src/services/realtimeBus')
      const receivedEligible = []
      const receivedIneligible = []

      const makeFakeRes = (bucket) => ({
        write: (chunk) => bucket.push(chunk),
      })

      const clientEligible = realtimeBus.addClient({
        user: { _id: 'u-elig', department: 'CSE', cgpa: 8.7, gradYear: 2026, role: 'student' },
        res: makeFakeRes(receivedEligible),
      })
      const clientIneligible = realtimeBus.addClient({
        user: { _id: 'u-inelig', department: 'MECH', cgpa: 6.4, gradYear: 2026, role: 'student' },
        res: makeFakeRes(receivedIneligible),
      })

      try {
        const delivered = realtimeBus.publishToEligibleStudents(
          { dept: ['CSE', 'IT'], minCgpa: 8.0, minGradYear: 2025 },
          'job:published',
          { title: 'New Drive', message: 'SDE Intern open' },
        )
        assert.equal(delivered, 1)
        assert.equal(receivedEligible.length, 1)
        assert.equal(receivedIneligible.length, 0)
        assert.ok(receivedEligible[0].includes('event: job:published'))
      } finally {
        realtimeBus.removeClient(clientEligible)
        realtimeBus.removeClient(clientIneligible)
      }
    })

    it('blocks malformed/SSRF coding handles without making outbound fetches', async () => {
      const { token } = await registerAndLogin({ name: 'SecTester', email: 'sec@campus.edu' })
      let outboundCalled = false
      setFetcherOverride(async () => {
        outboundCalled = true
        return { ok: true, status: 200, json: async () => ({}) }
      })

      const res = await request(app)
        .post('/api/coding-profile/sync')
        .set('Authorization', `Bearer ${token}`)
        .send({ githubUsername: '../../169.254.169.254', leetcodeUsername: 'http://evil.local' })

      assert.equal(res.status, 200)
      assert.equal(res.body.syncResults.github.status, 'error')
      assert.equal(res.body.syncResults.leetcode.status, 'error')
      assert.equal(outboundCalled, false, 'Invalid usernames must fail regex allowlist before any HTTP call')
    })

    it('rejects malformed ObjectId params and invalid pagination cursors with HTTP 400', async () => {
      const { token } = await registerAndLogin({ name: 'ValTester', email: 'val@campus.edu' })

      const badIdRes = await request(app)
        .get('/api/applications/not-a-valid-object-id')
        .set('Authorization', `Bearer ${token}`)
      assert.equal(badIdRes.status, 400)

      const badCursorRes = await request(app)
        .get('/api/jobs?paginated=true&cursor=%%%invalid%%%')
        .set('Authorization', `Bearer ${token}`)
      assert.equal(badCursorRes.status, 400)
    })
  })
})

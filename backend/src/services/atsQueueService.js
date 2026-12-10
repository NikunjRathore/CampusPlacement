const crypto = require('crypto')
const { EventEmitter } = require('events')
const Resume = require('../models/Resume')
const User = require('../models/User')
const { computeContentHash, runLocalKeywordAnalysis } = require('./localAtsAnalyzer')
const { evaluateResumeWithGemini } = require('./geminiClient')

class AtsQueueService {
  constructor({ maxConcurrency = 2, rpmLimit = 10, rpmWindowMs = 60 * 1000 } = {}) {
    this.maxConcurrency = maxConcurrency
    this.rpmLimit = rpmLimit
    this.rpmWindowMs = rpmWindowMs

    this.queue = []
    this.activeCount = 0
    this.recentCallTimestamps = []
    this.jobs = new Map()
    this.emitter = new EventEmitter()
    this.emitter.setMaxListeners(200)
    this.drainTimer = null
  }

  configure({ maxConcurrency, rpmLimit, rpmWindowMs } = {}) {
    if (maxConcurrency !== undefined) this.maxConcurrency = maxConcurrency
    if (rpmLimit !== undefined) this.rpmLimit = rpmLimit
    if (rpmWindowMs !== undefined) this.rpmWindowMs = rpmWindowMs
  }

  reset() {
    if (this.drainTimer) {
      clearTimeout(this.drainTimer)
      this.drainTimer = null
    }
    this.queue = []
    this.activeCount = 0
    this.recentCallTimestamps = []
    this.jobs.clear()
  }

  getStats() {
    const now = Date.now()
    this.recentCallTimestamps = this.recentCallTimestamps.filter((ts) => now - ts < this.rpmWindowMs)
    return {
      queued: this.queue.length,
      active: this.activeCount,
      maxConcurrency: this.maxConcurrency,
      rpmUsed: this.recentCallTimestamps.length,
      rpmLimit: this.rpmLimit,
    }
  }

  emitUpdate(jobId) {
    const job = this.jobs.get(jobId)
    if (!job) return
    const snapshot = this.getPublicSnapshot(job)
    this.emitter.emit(`job:${jobId}`, snapshot)
  }

  broadcastQueuePositions() {
    this.queue.forEach((item, index) => {
      const job = this.jobs.get(item.jobId)
      if (job && job.status === 'queued') {
        job.queuePosition = index + 1
        job.message = `Waiting in queue (position #${index + 1})`
        this.emitUpdate(item.jobId)
      }
    })
  }

  getPublicSnapshot(job) {
    return {
      jobId: job.jobId,
      status: job.status,
      stage: job.stage,
      queuePosition: job.queuePosition,
      cacheHit: job.cacheHit,
      message: job.message,
      localKeywordMatch: job.localKeywordMatch,
      analysis: job.analysis || null,
      error: job.error || null,
      updatedAt: job.updatedAt,
    }
  }

  getJob(jobId, userId) {
    const job = this.jobs.get(jobId)
    if (!job) return null
    if (userId && job.userId !== String(userId)) return null
    return this.getPublicSnapshot(job)
  }

  subscribe(jobId, userId, listener) {
    const job = this.jobs.get(jobId)
    if (!job || job.userId !== String(userId)) {
      return null
    }

    const eventName = `job:${jobId}`
    this.emitter.on(eventName, listener)
    // Immediate snapshot replay so client never misses completion
    listener(this.getPublicSnapshot(job))

    return () => {
      this.emitter.off(eventName, listener)
    }
  }

  async syncUserResumeLink(userId, resumeDoc) {
    await User.findByIdAndUpdate(userId, {
      $set: {
        resume: resumeDoc._id,
        has_resume: true,
        'profile_completion.resume': true,
        last_active: new Date(),
      },
    })
  }

  async getNextVersionAndPrevScore(userId) {
    const latest = await Resume.findOne({ user: userId }).sort({ version: -1, createdAt: -1 }).lean()
    return {
      nextVersion: (latest?.version || 0) + 1,
      previousScore: typeof latest?.score === 'number' ? latest.score : null,
    }
  }

  async enqueue({ userId, resumeText, jobDescription, jobTitle = 'Target Role', fileName = 'resume.pdf' }) {
    const jobId = crypto.randomUUID()
    const contentHash = computeContentHash(resumeText, jobDescription)
    const localKeywordMatch = runLocalKeywordAnalysis(resumeText, jobDescription)

    // Fast-path SHA-256 content-hash deduplication cache check (0 Gemini API calls!)
    const cachedDoc = await Resume.findOne({ content_hash: contentHash }).sort({ createdAt: -1 }).lean()

    if (cachedDoc) {
      const { nextVersion, previousScore } = await this.getNextVersionAndPrevScore(userId)
      const isSameUserLatest =
        String(cachedDoc.user) === String(userId) && cachedDoc.version === nextVersion - 1

      let savedDoc
      if (isSameUserLatest) {
        savedDoc = cachedDoc
      } else {
        const created = await Resume.create({
          user: userId,
          version: nextVersion,
          job_title: jobTitle || 'Target Role',
          file_name: fileName || 'resume.pdf',
          content_hash: contentHash,
          job_description: jobDescription,
          score: cachedDoc.score,
          matched_keywords: cachedDoc.matched_keywords || localKeywordMatch.matched_keywords,
          missing_keywords: cachedDoc.missing_keywords || localKeywordMatch.missing_keywords,
          local_keyword_match: localKeywordMatch,
          priority_improvements: cachedDoc.priority_improvements,
          final_feedback: cachedDoc.final_feedback,
          cache_hit: true,
          cached_from: cachedDoc._id,
        })
        savedDoc = created.toObject()
      }

      await this.syncUserResumeLink(userId, savedDoc)

      const scoreDelta = previousScore !== null ? savedDoc.score - previousScore : null
      const completedJob = {
        jobId,
        userId: String(userId),
        status: 'completed',
        stage: 'completed',
        queuePosition: 0,
        cacheHit: true,
        message: 'Instant SHA-256 cache hit — served without consuming Gemini API quota',
        localKeywordMatch,
        analysis: { ...savedDoc, scoreDelta },
        error: null,
        updatedAt: new Date().toISOString(),
      }
      this.jobs.set(jobId, completedJob)
      this.pruneOldJobs()
      return this.getPublicSnapshot(completedJob)
    }

    const queuePosition = this.queue.length + 1
    const jobState = {
      jobId,
      userId: String(userId),
      status: 'queued',
      stage: 'queued',
      queuePosition,
      cacheHit: false,
      message: `Queued for AI ATS evaluation (position #${queuePosition})`,
      localKeywordMatch,
      analysis: null,
      error: null,
      updatedAt: new Date().toISOString(),
    }
    this.jobs.set(jobId, jobState)
    this.pruneOldJobs()

    this.queue.push({
      jobId,
      userId: String(userId),
      resumeText,
      jobDescription,
      jobTitle,
      fileName,
      contentHash,
      localKeywordMatch,
    })

    // Trigger worker drain asynchronously so HTTP 202 returns immediately
    setImmediate(() => this.drain())

    return this.getPublicSnapshot(jobState)
  }

  canTakeRpmSlot() {
    const now = Date.now()
    this.recentCallTimestamps = this.recentCallTimestamps.filter((ts) => now - ts < this.rpmWindowMs)
    return this.recentCallTimestamps.length < this.rpmLimit
  }

  msUntilNextRpmSlot() {
    if (!this.recentCallTimestamps.length) return 0
    const oldest = this.recentCallTimestamps[0]
    return Math.max(50, this.rpmWindowMs - (Date.now() - oldest) + 25)
  }

  drain() {
    while (this.activeCount < this.maxConcurrency && this.queue.length > 0) {
      if (!this.canTakeRpmSlot()) {
        if (!this.drainTimer) {
          const waitMs = this.msUntilNextRpmSlot()
          this.drainTimer = setTimeout(() => {
            this.drainTimer = null
            this.drain()
          }, waitMs)
          if (this.drainTimer.unref) this.drainTimer.unref()
        }
        return
      }

      const task = this.queue.shift()
      this.activeCount += 1
      this.recentCallTimestamps.push(Date.now())
      this.broadcastQueuePositions()
      this.processTask(task).finally(() => {
        this.activeCount -= 1
        this.drain()
      })
    }
  }

  async processTask(task) {
    const job = this.jobs.get(task.jobId)
    if (!job) return

    try {
      job.status = 'processing'
      job.stage = 'evaluating_ai'
      job.queuePosition = 0
      job.message = 'Evaluating resume rubric with Gemini structured JSON schema...'
      job.updatedAt = new Date().toISOString()
      this.emitUpdate(task.jobId)

      const aiResult = await evaluateResumeWithGemini(task.resumeText, task.jobDescription, {
        onStatus: (statusMessage) => {
          job.message = statusMessage
          job.updatedAt = new Date().toISOString()
          this.emitUpdate(task.jobId)
        },
      })

      job.stage = 'saving'
      job.message = 'Saving versioned ATS analysis & updating readiness score...'
      job.updatedAt = new Date().toISOString()
      this.emitUpdate(task.jobId)

      const { nextVersion, previousScore } = await this.getNextVersionAndPrevScore(task.userId)
      const saved = await Resume.create({
        user: task.userId,
        version: nextVersion,
        job_title: task.jobTitle || 'Target Role',
        file_name: task.fileName || 'resume.pdf',
        content_hash: task.contentHash,
        job_description: task.jobDescription,
        score: aiResult.ats_score,
        matched_keywords: aiResult.matched_keywords.length
          ? aiResult.matched_keywords
          : task.localKeywordMatch.matched_keywords,
        missing_keywords: aiResult.missing_keywords.length
          ? aiResult.missing_keywords
          : task.localKeywordMatch.missing_keywords,
        local_keyword_match: task.localKeywordMatch,
        priority_improvements: aiResult.priority_improvements,
        final_feedback: aiResult.final_recommendation,
        cache_hit: false,
      })

      await this.syncUserResumeLink(task.userId, saved)

      const savedObj = saved.toObject()
      const scoreDelta = previousScore !== null ? savedObj.score - previousScore : null

      job.status = 'completed'
      job.stage = 'completed'
      job.message = 'ATS analysis complete'
      job.analysis = { ...savedObj, scoreDelta, attempts: aiResult.attempts }
      job.updatedAt = new Date().toISOString()
      this.emitUpdate(task.jobId)
    } catch (err) {
      job.status = 'failed'
      job.stage = 'failed'
      job.error = err.message || 'Resume analysis failed'
      job.message = job.error
      job.updatedAt = new Date().toISOString()
      this.emitUpdate(task.jobId)
    }
  }

  pruneOldJobs() {
    if (this.jobs.size <= 300) return
    const keys = [...this.jobs.keys()]
    for (const key of keys.slice(0, this.jobs.size - 200)) {
      const job = this.jobs.get(key)
      if (job && (job.status === 'completed' || job.status === 'failed')) {
        this.jobs.delete(key)
      }
    }
  }
}

const atsQueue = new AtsQueueService({
  maxConcurrency: Number(process.env.ATS_MAX_CONCURRENCY) || 2,
  rpmLimit: Number(process.env.GEMINI_RPM_LIMIT) || 10,
  rpmWindowMs: 60 * 1000,
})

module.exports = {
  AtsQueueService,
  atsQueue,
}

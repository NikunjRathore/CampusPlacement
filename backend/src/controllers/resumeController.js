const pdfParse = require('pdf-parse')
const Resume = require('../models/Resume')
const { atsQueue } = require('../services/atsQueueService')

async function extractResumeText(req) {
  if (req.file && req.file.buffer) {
    try {
      const pdfData = await pdfParse(req.file.buffer)
      if (pdfData?.text && pdfData.text.trim().length >= 20) {
        return { text: pdfData.text, fileName: req.file.originalname || 'resume.pdf' }
      }
    } catch {
      // Allow plain-text fallback if a text buffer was uploaded in tests or non-PDF tools
      const fallback = req.file.buffer.toString('utf8').trim()
      if (fallback.length >= 20 && !fallback.startsWith('%PDF')) {
        return { text: fallback, fileName: req.file.originalname || 'resume.txt' }
      }
      const err = new Error('Unable to parse PDF text. Please upload a text-selectable PDF resume.')
      err.statusCode = 400
      throw err
    }
  }

  if (typeof req.body?.resume_text === 'string' && req.body.resume_text.trim().length >= 20) {
    return { text: req.body.resume_text.trim(), fileName: req.body.file_name || 'pasted-resume.txt' }
  }

  const err = new Error('Please upload a PDF resume (or provide resume_text with at least 20 characters).')
  err.statusCode = 400
  throw err
}

exports.returnAnalysis = async (req, res, next) => {
  try {
    const resume = await Resume.findOne({ user: req.user._id }).sort({ version: -1, createdAt: -1 }).lean()
    if (!resume) {
      return res.status(200).json(null)
    }

    const previous = await Resume.findOne({
      user: req.user._id,
      _id: { $ne: resume._id },
    })
      .sort({ version: -1, createdAt: -1 })
      .lean()

    return res.status(200).json({
      _id: resume._id,
      version: resume.version || 1,
      job_title: resume.job_title,
      file_name: resume.file_name,
      score: resume.score,
      scoreDelta: previous ? resume.score - previous.score : null,
      matched_keywords: resume.matched_keywords || [],
      missing_keywords: resume.missing_keywords || [],
      local_keyword_match: resume.local_keyword_match || null,
      priority_improvements: resume.priority_improvements || [],
      final_feedback: resume.final_feedback,
      cache_hit: Boolean(resume.cache_hit),
      createdAt: resume.createdAt,
    })
  } catch (err) {
    return next(err)
  }
}

exports.getResumeHistory = async (req, res, next) => {
  try {
    const records = await Resume.find({ user: req.user._id })
      .sort({ version: -1, createdAt: -1 })
      .limit(20)
      .lean()

    const withDeltas = records.map((item, idx) => {
      const older = records[idx + 1]
      return {
        ...item,
        scoreDelta: older ? item.score - older.score : null,
      }
    })

    return res.json({
      versions: withDeltas,
      queueStats: atsQueue.getStats(),
    })
  } catch (err) {
    return next(err)
  }
}

exports.addResume = async (req, res, next) => {
  try {
    const jobDescription = typeof req.body?.job_description === 'string' ? req.body.job_description.trim() : ''
    const jobTitle = typeof req.body?.job_title === 'string' && req.body.job_title.trim()
      ? req.body.job_title.trim()
      : 'Target Role'

    if (jobDescription.length < 15) {
      return res.status(400).json({ message: 'Job description must be at least 15 characters.' })
    }

    const { text: resumeText, fileName } = await extractResumeText(req)

    const jobSnapshot = await atsQueue.enqueue({
      userId: req.user._id,
      resumeText,
      jobDescription,
      jobTitle,
      fileName,
    })

    const statusCode = jobSnapshot.status === 'completed' ? 200 : 202
    return res.status(statusCode).json(jobSnapshot)
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ message: err.message })
    }
    return next(err)
  }
}

exports.getJobStatus = async (req, res) => {
  const snapshot = atsQueue.getJob(req.params.jobId, req.user._id)
  if (!snapshot) {
    return res.status(404).json({ message: 'Evaluation job not found' })
  }
  return res.json(snapshot)
}

exports.streamJobProgress = (req, res) => {
  const { jobId } = req.params
  const snapshot = atsQueue.getJob(jobId, req.user._id)
  if (!snapshot) {
    return res.status(404).json({ message: 'Evaluation job not found' })
  }

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')
  res.flushHeaders?.()

  // Fast-path: job already reached a terminal state before SSE connected
  if (snapshot.status === 'completed' || snapshot.status === 'failed') {
    res.write(`event: stage\ndata: ${JSON.stringify(snapshot)}\n\n`)
    return res.end()
  }

  let closed = false
  let unsubscribe = null

  const cleanup = () => {
    if (closed) return
    closed = true
    clearInterval(heartbeat)
    if (unsubscribe) {
      const fn = unsubscribe
      unsubscribe = null
      fn()
    }
  }

  const sendEvent = (data) => {
    if (closed) return
    res.write(`event: stage\ndata: ${JSON.stringify(data)}\n\n`)
    if (data.status === 'completed' || data.status === 'failed') {
      cleanup()
      res.end()
    }
  }

  const heartbeat = setInterval(() => {
    if (!closed) {
      res.write(': keepalive\n\n')
    }
  }, 15000)

  unsubscribe = atsQueue.subscribe(jobId, req.user._id, sendEvent)

  req.on('close', () => {
    cleanup()
  })
}
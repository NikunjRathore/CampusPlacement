const express = require('express')
const mongoose = require('mongoose')
const router = express.Router()
const Job = require('../models/Jobs')
const User = require('../models/User')
const Notification = require('../models/Notification')
const adminProtect = require('../middleware/adminMiddleware')
const { verifyToken } = require('../services/tokenService')
const { validate, objectIdSchema, z } = require('../middleware/validateMiddleware')
const { realtimeBus } = require('../services/realtimeBus')

const createJobSchema = z.object({
  company: objectIdSchema,
  role: z.string().trim().min(2).max(140),
  location: z.union([z.array(z.string().trim().min(1)), z.string().trim().min(1)]).transform((v) =>
    Array.isArray(v) ? v : v.split(',').map((s) => s.trim()).filter(Boolean),
  ),
  ctc: z.coerce.number().min(0).optional(),
  offerType: z.string().trim().min(1).max(60),
  dept: z.union([z.array(z.string().trim().min(1)), z.string().trim().min(1)]).transform((v) =>
    Array.isArray(v) ? v : v.split(',').map((s) => s.trim()).filter(Boolean),
  ),
  minCgpa: z.coerce.number().min(0).max(10),
  minGradYear: z.coerce.number().int().min(2000).max(2040),
  date: z.coerce.date(),
  description: z.string().trim().min(5).max(5000),
  rounds: z.array(z.string().trim().min(1)).optional().default([]),
})

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function resolveOptionalUser(req) {
  const header = req.headers.authorization || ''
  if (!header.startsWith('Bearer ')) return null
  const payload = verifyToken(header.slice(7).trim())
  if (!payload?.id) return null
  return User.findById(payload.id).lean()
}

function encodeCursor(date, id) {
  return Buffer.from(JSON.stringify({ d: new Date(date).toISOString(), id: String(id) })).toString('base64url')
}

function decodeCursor(cursor) {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))
    if (!parsed?.d || !parsed?.id || !mongoose.Types.ObjectId.isValid(parsed.id)) return null
    const date = new Date(parsed.d)
    if (Number.isNaN(date.getTime())) return null
    return { date, id: new mongoose.Types.ObjectId(parsed.id) }
  } catch {
    return null
  }
}

// @route   GET /api/jobs
// @desc    Server-side multi-criteria eligibility filtering + cursor-based pagination
router.get('/', async (req, res, next) => {
  try {
    const { dept, minCgpa, maxCgpa, gradYear, offerType, search, eligibleOnly, cursor, limit, paginated } = req.query

    const query = {}
    let effectiveDept = typeof dept === 'string' && dept.trim() ? dept.trim() : ''
    let effectiveStudentCgpa = maxCgpa !== undefined && maxCgpa !== '' ? Number(maxCgpa) : null
    if (effectiveStudentCgpa === null && minCgpa !== undefined && minCgpa !== '') {
      effectiveStudentCgpa = Number(minCgpa)
    }
    let effectiveGradYear = gradYear !== undefined && gradYear !== '' ? Number(gradYear) : null

    if (eligibleOnly === 'true') {
      const user = await resolveOptionalUser(req)
      if (user) {
        if (!effectiveDept && user.department) effectiveDept = user.department
        if (effectiveStudentCgpa === null && typeof user.cgpa === 'number') {
          effectiveStudentCgpa = user.cgpa
        }
        if (effectiveGradYear === null && typeof user.gradYear === 'number') {
          effectiveGradYear = user.gradYear
        }
      }
    }

    if (effectiveDept) {
      query.dept = { $in: [effectiveDept, 'ALL', 'All'] }
    }
    if (effectiveStudentCgpa !== null && Number.isFinite(effectiveStudentCgpa)) {
      query.minCgpa = { $lte: effectiveStudentCgpa }
    }
    if (effectiveGradYear !== null && Number.isFinite(effectiveGradYear)) {
      query.minGradYear = { $lte: effectiveGradYear }
    }
    if (typeof offerType === 'string' && offerType.trim()) {
      query.offerType = offerType.trim()
    }
    if (typeof search === 'string' && search.trim()) {
      const rx = new RegExp(escapeRegex(search.trim()), 'i')
      query.$or = [{ role: rx }, { description: rx }, { location: rx }]
    }

    const usePagination = paginated === 'true' || limit !== undefined || cursor !== undefined

    if (!usePagination) {
      const jobs = await Job.find(query).sort({ date: 1, _id: 1 }).populate('company').lean()
      return res.json(jobs)
    }

    const pageSize = Math.min(50, Math.max(1, Number(limit) || 12))
    const totalCount = await Job.countDocuments(query)

    const pagedQuery = { ...query }
    if (typeof cursor === 'string' && cursor.trim()) {
      const decoded = decodeCursor(cursor.trim())
      if (!decoded) {
        return res.status(400).json({ message: 'Invalid pagination cursor' })
      }
      const cursorClause = {
        $or: [
          { date: { $gt: decoded.date } },
          { date: decoded.date, _id: { $gt: decoded.id } },
        ],
      }
      if (pagedQuery.$or) {
        pagedQuery.$and = [{ $or: pagedQuery.$or }, cursorClause]
        delete pagedQuery.$or
      } else {
        Object.assign(pagedQuery, cursorClause)
      }
    }

    const rows = await Job.find(pagedQuery)
      .sort({ date: 1, _id: 1 })
      .limit(pageSize + 1)
      .populate('company')
      .lean()

    const hasMore = rows.length > pageSize
    const items = hasMore ? rows.slice(0, pageSize) : rows
    const lastItem = items[items.length - 1]
    const nextCursor = hasMore && lastItem ? encodeCursor(lastItem.date, lastItem._id) : null

    return res.json({
      items,
      nextCursor,
      hasMore,
      totalCount,
      limit: pageSize,
    })
  } catch (error) {
    return next(error)
  }
})

// @route   POST /api/jobs/add_job
// @desc    Admin creates a new job opening and pushes real-time SSE alerts to eligible students
router.post('/add_job', adminProtect, validate({ body: createJobSchema }), async (req, res) => {
  try {
    const newJob = new Job(req.body)
    const savedJob = await newJob.save()
    await savedJob.populate('company')

    const companyName = savedJob.company?.name || 'New Company'
    const notifTitle = `New Campus Drive: ${companyName}`
    const notifMessage = `${companyName} is hiring for ${savedJob.role} (Min CGPA ${savedJob.minCgpa}, Depts: ${savedJob.dept.join(', ')}).`

    Notification.create({
      title: notifTitle,
      message: notifMessage,
      type: 'info',
      target_dept: savedJob.dept,
      min_cgpa: savedJob.minCgpa,
      createdBy: req.user._id,
    }).catch(() => {})

    realtimeBus.publishToEligibleStudents(
      {
        dept: savedJob.dept,
        minCgpa: savedJob.minCgpa,
        minGradYear: savedJob.minGradYear,
      },
      'job:published',
      {
        jobId: String(savedJob._id),
        company: companyName,
        role: savedJob.role,
        minCgpa: savedJob.minCgpa,
        dept: savedJob.dept,
        title: notifTitle,
        message: notifMessage,
        type: 'info',
      },
    )

    return res.status(201).json(savedJob)
  } catch (error) {
    return res.status(400).json({
      message: 'Error creating job post',
      error: error.message,
    })
  }
})

module.exports = router
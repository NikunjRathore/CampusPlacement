const express = require('express')
const router = express.Router()
const Notification = require('../models/Notification')
const protect = require('../middleware/authMiddleware')
const adminProtect = require('../middleware/adminMiddleware')
const { validate, z } = require('../middleware/validateMiddleware')
const { realtimeBus } = require('../services/realtimeBus')

const createNotificationSchema = z.object({
  title: z.string().trim().min(2, 'Title is required').max(140),
  message: z.string().trim().min(2, 'Message is required').max(1000),
  type: z.enum(['info', 'warning', 'urgent']).default('info'),
  target_dept: z.array(z.string().trim().max(40)).optional().default([]),
  min_cgpa: z.coerce.number().min(0).max(10).optional().default(0),
})

// Real-time SSE notifications stream for authenticated users
router.get('/stream', protect.protectSse, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders?.()

  const clientId = realtimeBus.addClient({ user: req.user, res })
  realtimeBus.writeSse(res, 'connected', {
    message: 'Real-time notification channel active',
    activeSubscribers: realtimeBus.getClientCount(),
  })

  const heartbeat = setInterval(() => {
    try {
      res.write(': keepalive\n\n')
    } catch {
      clearInterval(heartbeat)
      realtimeBus.removeClient(clientId)
    }
  }, 20000)

  req.on('close', () => {
    clearInterval(heartbeat)
    realtimeBus.removeClient(clientId)
  })
})

// GET: Fetch notifications (global + user-specific if authenticated)
router.get('/', async (req, res, next) => {
  try {
    const notifications = await Notification.find({ recipient_user: null })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean()
    return res.json(notifications)
  } catch (error) {
    return next(error)
  }
})

// GET: Authenticated user's personal + global feed
router.get('/feed', protect, async (req, res, next) => {
  try {
    const notifications = await Notification.find({
      $or: [{ recipient_user: null }, { recipient_user: req.user._id }],
    })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean()
    return res.json(notifications)
  } catch (error) {
    return next(error)
  }
})

// POST: Create new notification (strict admin only) + SSE fan-out
router.post(
  '/add_notification',
  adminProtect,
  validate({ body: createNotificationSchema }),
  async (req, res) => {
    try {
      const { title, message, type, target_dept, min_cgpa } = req.body

      const newNotification = new Notification({
        title,
        message,
        type,
        target_dept,
        min_cgpa,
        createdBy: req.user._id,
      })

      const savedNotification = await newNotification.save()

      const payload = {
        _id: String(savedNotification._id),
        title: savedNotification.title,
        message: savedNotification.message,
        type: savedNotification.type,
        createdAt: savedNotification.createdAt,
      }

      if ((target_dept && target_dept.length > 0) || min_cgpa > 0) {
        realtimeBus.publishToEligibleStudents(
          { dept: target_dept, minCgpa: min_cgpa },
          'notification:created',
          payload,
        )
      } else {
        realtimeBus.broadcast('notification:created', payload)
      }

      return res.status(201).json(savedNotification)
    } catch (error) {
      return res.status(400).json({
        message: error.message || 'Error adding notification',
        error: error.message,
      })
    }
  },
)

module.exports = router
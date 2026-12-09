const express = require('express')
const router = express.Router()
const protect = require('../middleware/authMiddleware')
const { resumeRateLimiter } = require('../middleware/rateLimitMiddleware')
const {
  addResume,
  returnAnalysis,
  getResumeHistory,
  getJobStatus,
  streamJobProgress,
} = require('../controllers/resumeController')
const upload = require('../utils/multerHelper')

router.post('/analyze', protect, resumeRateLimiter, upload.single('resume_pdf'), addResume)
router.post('/add', protect, resumeRateLimiter, upload.single('resume_pdf'), addResume)
router.get('/analysis', protect, returnAnalysis)
router.get('/history', protect, getResumeHistory)
router.get('/jobs/:jobId', protect, getJobStatus)
router.get('/jobs/:jobId/stream', protect.protectSse, streamJobProgress)

module.exports = router


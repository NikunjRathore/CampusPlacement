const express = require('express')
const router = express.Router()
const protect = require('../middleware/authMiddleware')
const { syncRateLimiter } = require('../middleware/rateLimitMiddleware')
const { validate, z } = require('../middleware/validateMiddleware')
const {
  getCodingProfile,
  updateCodingProfile,
  syncCodingProfiles,
  deleteCodingProfile,
} = require('../controllers/codingProfileController')

const syncSchema = z.object({
  githubUsername: z.string().trim().max(40).optional(),
  leetcodeUsername: z.string().trim().max(40).optional(),
  forceRefresh: z.boolean().optional().default(false),
})

router.use(protect)

router.get('/', getCodingProfile)
router.post('/', updateCodingProfile)
router.post('/sync', syncRateLimiter, validate({ body: syncSchema }), syncCodingProfiles)
router.delete('/', deleteCodingProfile)

module.exports = router


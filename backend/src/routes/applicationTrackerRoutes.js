const express = require('express')
const router = express.Router()
const protect = require('../middleware/authMiddleware')
const { validate, objectIdSchema, z } = require('../middleware/validateMiddleware')
const { requireEligibleProfileForJob } = require('../middleware/applicationEligibilityMiddleware')
const { ALL_STATUSES } = require('../services/applicationFsm')
const {
  getUserApplications,
  getApplication,
  createApplication,
  updateApplication,
  deleteApplication,
  getApplicationStats,
  getAllApplicationsCount,
} = require('../controllers/applicationTrackerController')

const createApplicationSchema = z.object({
  job_id: objectIdSchema,
})

const updateApplicationSchema = z.object({
  status: z.enum(ALL_STATUSES).optional(),
  current_round: z.coerce.number().int().min(0).max(20).optional(),
  expected_version: z.coerce.number().int().min(1).optional(),
  reason: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(1000).optional(),
})

const idParamSchema = z.object({
  id: objectIdSchema,
})

router.use(protect)

router.get('/', getUserApplications)
router.get('/all', getAllApplicationsCount)
router.get('/stats', getApplicationStats)
router.post(
  '/',
  validate({ body: createApplicationSchema }),
  requireEligibleProfileForJob,
  createApplication,
)
router.get('/:id', validate({ params: idParamSchema }), getApplication)
router.put('/:id', validate({ params: idParamSchema, body: updateApplicationSchema }), updateApplication)
router.delete('/:id', validate({ params: idParamSchema }), deleteApplication)

module.exports = router


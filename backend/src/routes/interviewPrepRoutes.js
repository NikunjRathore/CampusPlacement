const express = require('express')
const router = express.Router()
const protect = require('../middleware/authMiddleware')
const { validate, objectIdSchema, z } = require('../middleware/validateMiddleware')
const {
  getPrepOverview,
  syncDsaFromCodingProfile,
  upsertDsaTopic,
  deleteDsaTopic,
  addMockInterview,
  deleteMockInterview,
  addInterviewExperience,
  deleteInterviewExperience,
} = require('../controllers/interviewPrepController')

const dsaTopicSchema = z.object({
  topic: z.string().trim().min(2).max(80),
  problems_solved: z.coerce.number().int().min(0).max(5000).optional(),
  problems_attempted: z.coerce.number().int().min(0).max(5000).optional(),
  easy_count: z.coerce.number().int().min(0).max(2000).optional(),
  medium_count: z.coerce.number().int().min(0).max(2000).optional(),
  hard_count: z.coerce.number().int().min(0).max(2000).optional(),
  proficiency: z.enum(['beginner', 'intermediate', 'advanced']).optional(),
})

const mockInterviewSchema = z.object({
  company: z.string().trim().min(1).max(120),
  role: z.string().trim().min(1).max(120),
  interview_date: z.coerce.date().optional(),
  duration_minutes: z.coerce.number().int().min(10).max(240).optional(),
  rating: z.coerce.number().min(1).max(5).optional(),
  interviewer_feedback: z.string().trim().max(1500).optional().default(''),
  topics_covered: z.array(z.string().trim().min(1).max(60)).optional().default([]),
  performance_score: z.coerce.number().min(0).max(100).optional(),
})

const experienceSchema = z.object({
  company: z.string().trim().min(1).max(120),
  role: z.string().trim().min(1).max(120),
  interview_date: z.coerce.date().optional(),
  experience_description: z.string().trim().min(10).max(3000),
  difficulty: z.enum(['easy', 'medium', 'hard']),
  result: z.enum(['selected', 'rejected', 'pending']),
  topics_asked: z.array(z.string().trim().min(1).max(60)).optional().default([]),
  helpful_resources: z.array(z.string().trim().min(1).max(200)).optional().default([]),
})

router.use(protect)

router.get('/', getPrepOverview)
router.post('/sync-dsa', syncDsaFromCodingProfile)
router.put('/dsa', validate({ body: dsaTopicSchema }), upsertDsaTopic)
router.delete('/dsa/:topicId', validate({ params: z.object({ topicId: objectIdSchema }) }), deleteDsaTopic)
router.post('/mocks', validate({ body: mockInterviewSchema }), addMockInterview)
router.delete('/mocks/:mockId', validate({ params: z.object({ mockId: objectIdSchema }) }), deleteMockInterview)
router.post('/experiences', validate({ body: experienceSchema }), addInterviewExperience)
router.delete('/experiences/:expId', validate({ params: z.object({ expId: objectIdSchema }) }), deleteInterviewExperience)

module.exports = router

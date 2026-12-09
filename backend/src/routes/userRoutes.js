const express = require('express')
const router = express.Router()
const protect = require('../middleware/authMiddleware')
const { validate, z } = require('../middleware/validateMiddleware')

const profileUpdateSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  department: z.string().trim().max(40).optional(),
  gradYear: z.coerce.number().int().min(2000).max(2040).optional(),
  cgpa: z.coerce.number().min(0).max(10).optional(),
  phone: z.string().trim().max(25).optional(),
  bio: z.string().trim().max(600).optional(),
})

router.put('/profile', protect, validate({ body: profileUpdateSchema }), async (req, res, next) => {
  try {
    const user = req.user
    const { name, department, gradYear, cgpa, phone, bio } = req.body

    if (name !== undefined) user.name = name
    if (department !== undefined) user.department = department
    if (gradYear !== undefined) user.gradYear = gradYear
    if (cgpa !== undefined) user.cgpa = cgpa
    if (phone !== undefined) user.phone = phone
    if (bio !== undefined) user.bio = bio

    user.profile_completion = {
      ...(user.profile_completion || {}),
      academic_info: Boolean(user.department && user.gradYear && user.cgpa !== undefined),
    }
    user.last_active = new Date()

    const updatedUser = await user.save()
    return res.json({
      message: 'Profile updated successfully',
      user: updatedUser.toAuthJSON(),
    })
  } catch (error) {
    return next(error)
  }
})

module.exports = router
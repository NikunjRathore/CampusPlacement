const Jobs = require('../models/Jobs')
const { checkJobEligibility } = require('../services/applicationFsm')

function getMissingProfileFields(user) {
  const missing = []
  if (!user) return ['name', 'department', 'cgpa', 'gradYear']

  if (!user.name || !String(user.name).trim()) {
    missing.push('Full Name')
  }
  if (!user.department || !String(user.department).trim()) {
    missing.push('Department')
  }
  if (typeof user.cgpa !== 'number' || Number.isNaN(user.cgpa)) {
    missing.push('CGPA')
  }
  if (typeof user.gradYear !== 'number' || Number.isNaN(user.gradYear)) {
    missing.push('Graduation Year')
  }

  return missing
}

/**
 * Middleware executed BEFORE createApplication controller:
 * 1. Verifies the target job exists.
 * 2. Ensures student users have completed their required academic profile.
 * 3. Enforces job academic eligibility criteria (CGPA, Department, Graduation Year).
 */
async function requireEligibleProfileForJob(req, res, next) {
  try {
    const jobId = req.body?.job_id
    const job = await Jobs.findById(jobId).populate('company')

    if (!job) {
      return res.status(404).json({ message: 'Job not found' })
    }

    req.targetJob = job

    if (req.user?.role === 'admin') {
      return next()
    }

    const missingFields = getMissingProfileFields(req.user)
    if (missingFields.length > 0) {
      return res.status(403).json({
        code: 'PROFILE_INCOMPLETE',
        message: `Complete your profile before applying. Missing: ${missingFields.join(', ')}.`,
        missingFields,
      })
    }

    const eligibility = checkJobEligibility(req.user, job)
    if (!eligibility.eligible) {
      return res.status(403).json({
        code: 'INELIGIBLE',
        message: `You are not eligible to apply for this job: ${eligibility.reasons.join('; ')}`,
        reasons: eligibility.reasons,
      })
    }

    return next()
  } catch (err) {
    return next(err)
  }
}

module.exports = {
  getMissingProfileFields,
  requireEligibleProfileForJob,
}

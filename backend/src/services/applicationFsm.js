const TRANSITIONS = Object.freeze({
  applied: ['screening', 'round1', 'waitlist', 'rejected'],
  screening: ['round1', 'interview', 'waitlist', 'rejected'],
  round1: ['round2', 'interview', 'selected', 'waitlist', 'rejected'],
  round2: ['round3', 'interview', 'selected', 'waitlist', 'rejected'],
  round3: ['interview', 'selected', 'waitlist', 'rejected'],
  interview: ['selected', 'waitlist', 'rejected'],
  waitlist: ['interview', 'selected', 'rejected'],
  selected: [],
  rejected: [],
})

const ALL_STATUSES = Object.keys(TRANSITIONS)

function getAllowedTransitions(currentStatus) {
  return TRANSITIONS[currentStatus] ? [...TRANSITIONS[currentStatus]] : []
}

function canTransition(fromStatus, toStatus) {
  if (fromStatus === toStatus) return true
  const allowed = TRANSITIONS[fromStatus]
  if (!allowed) return false
  return allowed.includes(toStatus)
}

function checkJobEligibility(user, job) {
  const reasons = []
  if (!user || !job) {
    return { eligible: true, reasons }
  }

  if (typeof job.minCgpa === 'number' && job.minCgpa > 0) {
    if (typeof user.cgpa === 'number' && user.cgpa < job.minCgpa) {
      reasons.push(`Minimum CGPA required is ${job.minCgpa} (your CGPA: ${user.cgpa})`)
    }
  }

  if (Array.isArray(job.dept) && job.dept.length > 0 && user.department) {
    const allowedDepts = job.dept.map((d) => String(d).trim().toUpperCase())
    const userDept = String(user.department).trim().toUpperCase()
    if (!allowedDepts.includes('ALL') && !allowedDepts.includes(userDept)) {
      reasons.push(`Open to ${job.dept.join(', ')} (your department: ${user.department})`)
    }
  }

  if (typeof job.minGradYear === 'number' && job.minGradYear > 0) {
    if (typeof user.gradYear === 'number' && user.gradYear < job.minGradYear) {
      reasons.push(`Requires graduation year ${job.minGradYear}+ (yours: ${user.gradYear})`)
    }
  }

  return {
    eligible: reasons.length === 0,
    reasons,
  }
}

module.exports = {
  TRANSITIONS,
  ALL_STATUSES,
  getAllowedTransitions,
  canTransition,
  checkJobEligibility,
}

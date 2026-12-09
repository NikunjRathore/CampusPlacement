const ApplicationTracker = require('../models/ApplicationTracker')
const Jobs = require('../models/Jobs')
const Notification = require('../models/Notification')
const {
  canTransition,
  getAllowedTransitions,
  checkJobEligibility,
} = require('../services/applicationFsm')
const { realtimeBus } = require('../services/realtimeBus')

function serializeApplication(doc) {
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc
  return {
    ...obj,
    allowed_transitions: getAllowedTransitions(obj.status),
  }
}

// GET all applications for current user (or all applications for admin when ?scope=all)
exports.getUserApplications = async (req, res, next) => {
  try {
    const filter = req.user.role === 'admin' && req.query.scope === 'all' ? {} : { user: req.user._id }
    const applications = await ApplicationTracker.find(filter)
      .populate({
        path: 'job',
        populate: { path: 'company' },
      })
      .populate('user', 'name email department cgpa gradYear')
      .sort({ applied_date: -1 })

    return res.json(applications.map(serializeApplication))
  } catch (error) {
    return next(error)
  }
}

// GET single application
exports.getApplication = async (req, res, next) => {
  try {
    const application = await ApplicationTracker.findById(req.params.id).populate({
      path: 'job',
      populate: { path: 'company' },
    })

    if (!application) {
      return res.status(404).json({ message: 'Application not found' })
    }

    if (application.user.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized to view this application' })
    }

    return res.json(serializeApplication(application))
  } catch (error) {
    return next(error)
  }
}

// CREATE new application (idempotent via unique index + server-side eligibility enforcement)
exports.createApplication = async (req, res, next) => {
  try {
    const { job_id } = req.body
    const userId = req.user._id

    const job = await Jobs.findById(job_id).populate('company')
    if (!job) {
      return res.status(404).json({ message: 'Job not found' })
    }

    // Enforce academic eligibility on the server so frontend filters cannot be bypassed
    if (req.user.role !== 'admin') {
      const eligibility = checkJobEligibility(req.user, job)
      if (!eligibility.eligible) {
        return res.status(403).json({
          message: `You do not meet the eligibility criteria: ${eligibility.reasons.join('; ')}`,
          reasons: eligibility.reasons,
        })
      }
    }

    const defaultRounds = ['Online Test', 'Technical Round', 'HR Round']
    const rounds_pending = Array.isArray(job.rounds) && job.rounds.length ? job.rounds : defaultRounds

    const application = new ApplicationTracker({
      user: userId,
      job: job_id,
      status: 'applied',
      version: 1,
      current_round: 0,
      rounds_completed: [],
      rounds_pending,
      status_history: [
        {
          from: null,
          to: 'applied',
          changed_by: userId,
          changed_by_role: req.user.role || 'student',
          reason: 'Initial application submitted',
          timestamp: new Date(),
        },
      ],
    })

    await application.save()
    await application.populate({
      path: 'job',
      populate: { path: 'company' },
    })

    return res.status(201).json(serializeApplication(application))
  } catch (error) {
    // Handle unique compound index duplicate key error atomically
    if (error && error.code === 11000) {
      return res.status(409).json({ message: 'You have already applied for this job' })
    }
    return next(error)
  }
}

// UPDATE application status / round progress with FSM + Optimistic Concurrency Control
exports.updateApplication = async (req, res, next) => {
  try {
    const { status, current_round, expected_version, reason, notes } = req.body

    const application = await ApplicationTracker.findById(req.params.id).populate({
      path: 'job',
      populate: { path: 'company' },
    })

    if (!application) {
      return res.status(404).json({ message: 'Application not found' })
    }

    const isOwner = application.user.toString() === req.user._id.toString()
    const isAdmin = req.user.role === 'admin'
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ message: 'Not authorized to update this application' })
    }

    // Validate Finite State Machine transition
    const nextStatus = status || application.status
    if (!canTransition(application.status, nextStatus)) {
      return res.status(400).json({
        message: `Invalid state transition from '${application.status}' to '${nextStatus}'`,
        currentStatus: application.status,
        allowedTransitions: getAllowedTransitions(application.status),
      })
    }

    // Enforce optimistic locking when caller passes expected_version
    const currentVersion = application.version || 1
    if (expected_version !== undefined && Number(expected_version) !== currentVersion) {
      return res.status(409).json({
        message: 'Application was updated by another request. Please refresh and try again.',
        currentVersion,
        latest: serializeApplication(application),
      })
    }

    const jobRounds =
      Array.isArray(application.job?.rounds) && application.job.rounds.length
        ? application.job.rounds
        : ['Online Test', 'Technical Round', 'HR Round']

    const nextRound =
      current_round !== undefined
        ? Math.max(0, Math.min(Number(current_round), jobRounds.length))
        : application.current_round

    const rounds_completed = jobRounds.slice(0, nextRound)
    const rounds_pending = jobRounds.slice(nextRound)

    const updateOps = {
      $set: {
        status: nextStatus,
        current_round: nextRound,
        rounds_completed,
        rounds_pending,
        updated_date: new Date(),
        ...(notes !== undefined ? { notes } : {}),
      },
      $inc: { version: 1 },
    }

    if (nextStatus !== application.status || reason) {
      updateOps.$push = {
        status_history: {
          from: application.status,
          to: nextStatus,
          changed_by: req.user._id,
          changed_by_role: req.user.role || 'student',
          reason: reason || `Moved to ${nextStatus}`,
          timestamp: new Date(),
        },
      }
    }

    const updated = await ApplicationTracker.findOneAndUpdate(
      { _id: application._id, version: currentVersion },
      updateOps,
      { returnDocument: 'after' },
    ).populate({
      path: 'job',
      populate: { path: 'company' },
    })

    if (!updated) {
      return res.status(409).json({
        message: 'Concurrent update detected. Please refresh and retry.',
      })
    }

    // Push real-time SSE alert to the student when status changes
    if (nextStatus !== application.status) {
      const companyName = updated.job?.company?.name || 'Company'
      const roleName = updated.job?.role || 'Role'
      const notifPayload = {
        title: `Application status: ${nextStatus.toUpperCase()}`,
        message: `${companyName} (${roleName}) moved from ${application.status} to ${nextStatus}.`,
        type: nextStatus === 'selected' ? 'info' : nextStatus === 'rejected' ? 'warning' : 'info',
        recipient_user: updated.user,
        createdBy: req.user._id,
      }
      Notification.create(notifPayload).catch(() => {})
      realtimeBus.publishToUser(updated.user, 'application:updated', {
        applicationId: String(updated._id),
        status: nextStatus,
        version: updated.version,
        title: notifPayload.title,
        message: notifPayload.message,
        type: notifPayload.type,
      })
    }

    return res.json(serializeApplication(updated))
  } catch (error) {
    return next(error)
  }
}

// GET all applications count (admin only)
exports.getAllApplicationsCount = async (req, res, next) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({
      message: 'Getting access to all the applications is allowed to admin only.',
    })
  }
  try {
    const count = await ApplicationTracker.countDocuments()
    return res.status(200).json({ count })
  } catch (err) {
    return next(err)
  }
}

// DELETE application
exports.deleteApplication = async (req, res, next) => {
  try {
    const application = await ApplicationTracker.findById(req.params.id)

    if (!application) {
      return res.status(404).json({ message: 'Application not found' })
    }

    if (application.user.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized to delete this application' })
    }

    await ApplicationTracker.findByIdAndDelete(req.params.id)

    return res.json({ message: 'Application deleted successfully' })
  } catch (error) {
    return next(error)
  }
}

// GET application statistics for user via MongoDB Aggregation Pipeline
exports.getApplicationStats = async (req, res, next) => {
  try {
    const aggregated = await ApplicationTracker.aggregate([
      { $match: { user: req.user._id } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ])

    const by_status = {}
    let total_applications = 0

    for (const row of aggregated) {
      by_status[row._id] = row.count
      total_applications += row.count
    }

    return res.json({
      total_applications,
      by_status,
      selected_count: by_status.selected || 0,
      rejected_count: by_status.rejected || 0,
      in_progress_count:
        total_applications - (by_status.selected || 0) - (by_status.rejected || 0),
    })
  } catch (error) {
    return next(error)
  }
}


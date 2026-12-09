const mongoose = require('mongoose')

const jobSchema = new mongoose.Schema(
  {
    company: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
    },
    role: {
      type: String,
      required: true,
      trim: true,
    },
    location: {
      type: [String],
      required: true,
    },
    ctc: {
      type: Number,
    },
    offerType: {
      type: String,
      required: true,
      trim: true,
    },
    dept: {
      type: [String],
      required: true,
    },
    minCgpa: {
      type: Number,
      required: true,
    },
    minGradYear: {
      type: Number,
      required: true,
    },
    date: {
      type: Date,
      required: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    rounds: {
      type: [String],
      default: [],
    },
  },
  { timestamps: true },
)

// Compound indexes for server-side eligibility matching and cursor pagination
jobSchema.index({ dept: 1, minCgpa: 1, minGradYear: 1, date: 1, _id: 1 })
jobSchema.index({ date: 1, _id: 1 })
jobSchema.index({ offerType: 1, date: 1 })
jobSchema.index({ company: 1, date: -1 })

module.exports = mongoose.model('Jobs', jobSchema)
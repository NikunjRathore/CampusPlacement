const express = require('express')
const router = express.Router()
const Company = require('../models/Company')
const adminProtect = require('../middleware/adminMiddleware')
const { validate, z } = require('../middleware/validateMiddleware')

const createCompanySchema = z.object({
  name: z.string().trim().min(1, 'Company name is required').max(120),
  description: z.string().trim().max(1000).optional(),
  website: z.string().trim().max(300).optional(),
  industry: z.string().trim().max(120).optional(),
  location: z.string().trim().max(200).optional(),
})

router.post('/add_company', adminProtect, validate({ body: createCompanySchema }), async (req, res) => {
  try {
    const newCompany = new Company(req.body)
    const savedCompany = await newCompany.save()
    return res.status(201).json(savedCompany)
  } catch (error) {
    return res.status(400).json({
      message: error.message || 'Error adding company',
      error: error.message,
      details: error.errors || {},
    })
  }
})

router.get('/', async (req, res, next) => {
  try {
    const companies = await Company.find().sort({ name: 1 })
    return res.json(companies)
  } catch (error) {
    return next(error)
  }
})

module.exports = router
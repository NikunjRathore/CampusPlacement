const express = require('express')
const router = express.Router()
const protect = require('../middleware/authMiddleware')
const adminProtect = require('../middleware/adminMiddleware')
const {
  getCompanyData,
  getLatestCompanyData,
  getRecommendedCompanies,
  addTargetCompany,
  removeTargetCompany,
  getUserTargetCompanies,
  addCompanyData,
} = require('../controllers/companyDataController')

// GET historical data for a company (public)
router.get('/history/:company_id', getCompanyData)

// GET latest year company data (public)
router.get('/latest', getLatestCompanyData)

// Authenticated student routes
router.get('/recommended', protect, getRecommendedCompanies)
router.get('/targets', protect, getUserTargetCompanies)
router.post('/targets', protect, addTargetCompany)
router.delete('/targets/:company_id', protect, removeTargetCompany)

// ADD company historical data (admin only)
router.post('/', adminProtect, addCompanyData)

module.exports = router


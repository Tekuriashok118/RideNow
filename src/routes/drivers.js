const express = require('express');
const Driver = require('../models/Driver');
const { authenticate, authorizeRoles } = require('../middleware/auth');
const { validateIndiaLocation } = require('../utils/indiaGeo');

const router = express.Router();

// GET /api/drivers/me
router.get('/me', authenticate, authorizeRoles('driver'), async (req, res) => {
  try {
    const driver = await Driver.findOne({ userId: req.user._id });
    if (!driver) {
      return res.status(404).json({ error: 'Driver profile not found.' });
    }
    driver.syncEarningsDate();
    await driver.save();
    res.json({ driver });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch driver profile.' });
  }
});

// PUT /api/drivers/me
router.put('/me', authenticate, authorizeRoles('driver'), async (req, res) => {
  try {
    const { vehicleType, vehicleModel, vehicleNumber, licenseNumber } = req.body;
    const driver = await Driver.findOne({ userId: req.user._id });
    if (!driver) {
      return res.status(404).json({ error: 'Driver profile not found.' });
    }

    if (vehicleType) {
      if (!['car', 'bike', 'auto'].includes(vehicleType)) {
        return res.status(400).json({ error: 'Vehicle type must be car, bike, or auto.' });
      }
      driver.vehicleType = vehicleType;
    }
    if (vehicleModel) driver.vehicleModel = vehicleModel.trim();
    if (vehicleNumber) driver.vehicleNumber = vehicleNumber.trim().toUpperCase();
    if (licenseNumber) driver.licenseNumber = licenseNumber.trim().toUpperCase();

    await driver.save();
    res.json({ driver });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update driver profile.' });
  }
});

// PATCH /api/drivers/availability
router.patch('/availability', authenticate, authorizeRoles('driver'), async (req, res) => {
  try {
    const driver = await Driver.findOne({ userId: req.user._id });
    if (!driver) {
      return res.status(404).json({ error: 'Driver profile not found.' });
    }

    if (driver.approvalStatus !== 'approved') {
      return res.status(403).json({
        error: `Cannot go online while account status is "${driver.approvalStatus}". Admin approval required.`
      });
    }

    const nextState =
      typeof req.body.isAvailable === 'boolean' ? req.body.isAvailable : !driver.isAvailable;
    driver.isAvailable = nextState;
    await driver.save();

    res.json({ driver });
  } catch (err) {
    res.status(500).json({ error: 'Failed to toggle driver availability.' });
  }
});

// PATCH /api/drivers/location
router.patch('/location', authenticate, authorizeRoles('driver'), async (req, res) => {
  try {
    const { address, lat, lng } = req.body;
    const check = validateIndiaLocation({ address: address || 'India', lat, lng });
    if (!check.valid) {
      return res.status(400).json({ error: check.reason });
    }

    const driver = await Driver.findOne({ userId: req.user._id });
    if (!driver) {
      return res.status(404).json({ error: 'Driver profile not found.' });
    }

    driver.currentLocation = {
      address: check.location.address,
      lat: check.location.lat,
      lng: check.location.lng,
      updatedAt: new Date()
    };
    await driver.save();

    res.json({ driver });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update driver location.' });
  }
});

module.exports = router;

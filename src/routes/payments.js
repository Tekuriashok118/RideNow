const express = require('express');
const Ride = require('../models/Ride');
const Driver = require('../models/Driver');
const { authenticate, authorizeRoles } = require('../middleware/auth');

const router = express.Router();

// POST /api/payments/:rideId/confirm-cash (Driver confirms cash received popup -> wallet + today earnings)
router.post('/:rideId/confirm-cash', authenticate, authorizeRoles('driver'), async (req, res) => {
  try {
    const ride = await Ride.findOne({ _id: req.params.rideId, driverId: req.user._id });
    if (!ride) {
      return res.status(404).json({ error: 'Ride not found for this driver.' });
    }
    if (ride.paymentMethod !== 'cash') {
      return res.status(400).json({ error: 'This ride is not a cash payment ride.' });
    }
    if (ride.status !== 'completed') {
      return res.status(400).json({ error: 'Complete the ride before confirming cash payment.' });
    }
    if (ride.paymentStatus === 'paid') {
      return res.status(400).json({ error: 'Payment for this ride is already confirmed.' });
    }

    ride.paymentStatus = 'paid';
    ride.cashConfirmedByDriver = true;
    await ride.save();

    const driver = await Driver.findById(ride.driverProfileId);
    if (driver) {
      driver.syncEarningsDate();
      driver.walletBalance += ride.fareAmount;
      driver.todayEarnings += ride.fareAmount;
      await driver.save();
    }

    res.json({
      message: `Cash payment of ₹${ride.fareAmount} confirmed and added to today's earnings.`,
      ride,
      driver
    });
  } catch (err) {
    console.error('Confirm cash error:', err);
    res.status(500).json({ error: 'Failed to confirm cash payment.' });
  }
});

// POST /api/payments/:rideId/pay (Passenger settles UPI/Card payment)
router.post('/:rideId/pay', authenticate, authorizeRoles('passenger'), async (req, res) => {
  try {
    const ride = await Ride.findOne({ _id: req.params.rideId, passengerId: req.user._id });
    if (!ride) {
      return res.status(404).json({ error: 'Ride not found.' });
    }
    if (ride.status === 'cancelled') {
      return res.status(400).json({ error: 'Cannot pay for a cancelled ride.' });
    }
    if (ride.paymentMethod === 'cash') {
      return res.status(400).json({ error: 'Cash payments are confirmed directly by the driver.' });
    }
    if (ride.paymentStatus === 'paid') {
      return res.status(400).json({ error: 'Ride is already paid.' });
    }

    ride.paymentStatus = 'paid';
    await ride.save();

    if (ride.driverProfileId) {
      const driver = await Driver.findById(ride.driverProfileId);
      if (driver) {
        driver.syncEarningsDate();
        driver.walletBalance += ride.fareAmount;
        driver.todayEarnings += ride.fareAmount;
        await driver.save();
      }
    }

    res.json({
      message: `Payment of ₹${ride.fareAmount} via ${ride.paymentMethod.toUpperCase()} successful.`,
      ride
    });
  } catch (err) {
    res.status(500).json({ error: 'Payment processing failed.' });
  }
});

module.exports = router;

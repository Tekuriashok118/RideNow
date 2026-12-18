const express = require('express');
const User = require('../models/User');
const Driver = require('../models/Driver');
const Ride = require('../models/Ride');
const FareConfig = require('../models/FareConfig');
const { authenticate, authorizeRoles } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate, authorizeRoles('admin'));

// GET /api/admin/overview
router.get('/overview', async (req, res) => {
  try {
    const [
      totalUsers,
      totalPassengers,
      totalDrivers,
      pendingDrivers,
      approvedDrivers,
      totalRides,
      completedRides,
      activeRides,
      revenueAgg
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ role: 'passenger' }),
      Driver.countDocuments(),
      Driver.countDocuments({ approvalStatus: 'pending' }),
      Driver.countDocuments({ approvalStatus: 'approved' }),
      Ride.countDocuments(),
      Ride.countDocuments({ status: 'completed' }),
      Ride.countDocuments({ status: { $in: ['requested', 'accepted', 'arriving', 'in_progress'] } }),
      Ride.aggregate([
        { $match: { status: 'completed', paymentStatus: 'paid' } },
        { $group: { _id: null, totalRevenue: { $sum: '$fareAmount' } } }
      ])
    ]);

    res.json({
      stats: {
        totalUsers,
        totalPassengers,
        totalDrivers,
        pendingDrivers,
        approvedDrivers,
        totalRides,
        completedRides,
        activeRides,
        totalRevenue: revenueAgg[0]?.totalRevenue || 0
      }
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load admin overview.' });
  }
});

// GET /api/admin/drivers
router.get('/drivers', async (req, res) => {
  try {
    const filter = {};
    if (req.query.status && ['pending', 'approved', 'rejected', 'suspended'].includes(req.query.status)) {
      filter.approvalStatus = req.query.status;
    }

    const drivers = await Driver.find(filter)
      .populate('userId', 'name email phone isActive createdAt')
      .sort({ createdAt: -1 });

    res.json({ drivers });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load driver accounts.' });
  }
});

// PATCH /api/admin/drivers/:driverId/status
router.patch('/drivers/:driverId/status', async (req, res) => {
  try {
    const { approvalStatus } = req.body;
    if (!['pending', 'approved', 'rejected', 'suspended'].includes(approvalStatus)) {
      return res.status(400).json({ error: 'Invalid driver approval status.' });
    }

    const driver = await Driver.findById(req.params.driverId);
    if (!driver) {
      return res.status(404).json({ error: 'Driver not found.' });
    }

    driver.approvalStatus = approvalStatus;
    if (approvalStatus !== 'approved') {
      driver.isAvailable = false;
    }
    await driver.save();

    const populated = await Driver.findById(driver._id).populate('userId', 'name email phone isActive');
    res.json({ driver: populated });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update driver account status.' });
  }
});

// DELETE /api/admin/drivers/:driverId
router.delete('/drivers/:driverId', async (req, res) => {
  try {
    const driver = await Driver.findById(req.params.driverId);
    if (!driver) {
      return res.status(404).json({ error: 'Driver not found.' });
    }
    await Driver.deleteOne({ _id: driver._id });
    await User.deleteOne({ _id: driver.userId });
    res.json({ message: 'Driver account deleted.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete driver account.' });
  }
});

// GET /api/admin/users
router.get('/users', async (req, res) => {
  try {
    const users = await User.find().select('-passwordHash').sort({ createdAt: -1 });
    res.json({ users });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load users.' });
  }
});

// PATCH /api/admin/users/:userId/toggle
router.patch('/users/:userId/toggle', async (req, res) => {
  try {
    if (String(req.params.userId) === String(req.user._id)) {
      return res.status(400).json({ error: 'You cannot deactivate your own admin account.' });
    }
    const user = await User.findById(req.params.userId).select('-passwordHash');
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }
    user.isActive = !user.isActive;
    await user.save();
    res.json({ user });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update user status.' });
  }
});

// GET /api/admin/rides
router.get('/rides', async (req, res) => {
  try {
    const rides = await Ride.find()
      .populate('passengerId', 'name phone email')
      .populate('driverId', 'name phone')
      .populate('driverProfileId', 'vehicleType vehicleModel vehicleNumber')
      .sort({ createdAt: -1 });
    res.json({ rides });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load rides.' });
  }
});

// GET /api/admin/fares
router.get('/fares', async (req, res) => {
  try {
    const fares = await FareConfig.find({ vehicleType: { $in: ['car', 'bike', 'auto'] } }).sort({
      perKmRate: 1
    });
    res.json({ fares });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load fare rates.' });
  }
});

// PUT /api/admin/fares/:vehicleType
router.put('/fares/:vehicleType', async (req, res) => {
  try {
    const { vehicleType } = req.params;
    if (!['car', 'bike', 'auto'].includes(vehicleType)) {
      return res.status(400).json({ error: 'Vehicle type must be car, bike, or auto.' });
    }

    const baseFare = Number(req.body.baseFare);
    const perKmRate = Number(req.body.perKmRate);
    const minimumFare = Number(req.body.minimumFare);

    if (
      Number.isNaN(baseFare) ||
      baseFare < 0 ||
      Number.isNaN(perKmRate) ||
      perKmRate < 1 ||
      Number.isNaN(minimumFare) ||
      minimumFare < 0
    ) {
      return res.status(400).json({ error: 'Provide valid non-negative base/minimum fare and per-km rate >= 1.' });
    }

    const fare = await FareConfig.findOneAndUpdate(
      { vehicleType },
      { $set: { baseFare, perKmRate, minimumFare, updatedBy: req.user._id } },
      { new: true, upsert: true }
    );

    res.json({ fare });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update fare configuration.' });
  }
});

module.exports = router;

const express = require('express');
const Ride = require('../models/Ride');
const Driver = require('../models/Driver');
const FareConfig = require('../models/FareConfig');
const { authenticate, authorizeRoles } = require('../middleware/auth');
const { validateIndiaLocation, haversineKm } = require('../utils/indiaGeo');

const router = express.Router();

function computeFare(config, distanceKm) {
  const raw = config.baseFare + config.perKmRate * distanceKm;
  return Math.round(Math.max(raw, config.minimumFare));
}

function resolveDistanceKm(pickupLoc, dropLoc, clientDistanceKm) {
  const fallback = haversineKm(pickupLoc, dropLoc);
  const roadKm = Number(clientDistanceKm);
  if (Number.isFinite(roadKm) && roadKm >= 1 && roadKm >= fallback * 0.65 && roadKm <= Math.max(fallback * 3, 50)) {
    return Number(roadKm.toFixed(2));
  }
  return fallback;
}

// GET /api/rides/fares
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

// POST /api/rides/estimate
router.post('/estimate', authenticate, async (req, res) => {
  try {
    const { pickup, drop, distanceKm: clientDistanceKm } = req.body;
    const pickupCheck = validateIndiaLocation(pickup);
    if (!pickupCheck.valid) {
      return res.status(400).json({ rejected: true, error: `Pickup Rejected: ${pickupCheck.reason}` });
    }

    const dropCheck = validateIndiaLocation(drop);
    if (!dropCheck.valid) {
      return res.status(400).json({ rejected: true, error: `Drop Rejected: ${dropCheck.reason}` });
    }

    const distanceKm = resolveDistanceKm(pickupCheck.location, dropCheck.location, clientDistanceKm);
    const configs = await FareConfig.find({ vehicleType: { $in: ['car', 'bike', 'auto'] } });

    const estimates = configs.map((cfg) => ({
      vehicleType: cfg.vehicleType,
      baseFare: cfg.baseFare,
      perKmRate: cfg.perKmRate,
      minimumFare: cfg.minimumFare,
      distanceKm,
      estimatedFare: computeFare(cfg, distanceKm)
    }));

    res.json({
      accepted: true,
      pickup: pickupCheck.location,
      drop: dropCheck.location,
      distanceKm,
      estimates
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to calculate fare estimate.' });
  }
});

// POST /api/rides (Book a ride - passenger)
router.post('/', authenticate, authorizeRoles('passenger'), async (req, res) => {
  try {
    const { pickup, drop, vehicleType, paymentMethod = 'cash', distanceKm: clientDistanceKm } = req.body;

    if (!['car', 'bike', 'auto'].includes(vehicleType)) {
      return res.status(400).json({ error: 'Vehicle type must be car, bike, or auto.' });
    }
    if (!['cash', 'upi', 'card'].includes(paymentMethod)) {
      return res.status(400).json({ error: 'Payment method must be cash, upi, or card.' });
    }

    const pickupCheck = validateIndiaLocation(pickup);
    if (!pickupCheck.valid) {
      return res.status(400).json({
        rejected: true,
        error: `Ride Rejected — Pickup location must be in India. ${pickupCheck.reason}`
      });
    }

    const dropCheck = validateIndiaLocation(drop);
    if (!dropCheck.valid) {
      return res.status(400).json({
        rejected: true,
        error: `Ride Rejected — Drop location must be in India. ${dropCheck.reason}`
      });
    }

    const config = await FareConfig.findOne({ vehicleType });
    if (!config) {
      return res.status(400).json({ error: 'Fare configuration not found for selected vehicle.' });
    }

    const distanceKm = resolveDistanceKm(pickupCheck.location, dropCheck.location, clientDistanceKm);
    const fareAmount = computeFare(config, distanceKm);
    const otp = String(Math.floor(1000 + Math.random() * 9000));

    const ride = await Ride.create({
      passengerId: req.user._id,
      pickup: pickupCheck.location,
      drop: dropCheck.location,
      vehicleType,
      distanceKm,
      fareAmount,
      fareBreakdown: {
        baseFare: config.baseFare,
        perKmRate: config.perKmRate,
        minimumFare: config.minimumFare,
        distanceKm
      },
      status: 'requested',
      otp,
      paymentMethod,
      paymentStatus: 'pending',
      liveLocation: {
        lat: pickupCheck.location.lat,
        lng: pickupCheck.location.lng,
        label: `Waiting for ${vehicleType} near ${pickupCheck.location.city}`,
        updatedAt: new Date()
      }
    });

    res.status(201).json({ ride });
  } catch (err) {
    console.error('Create ride error:', err);
    res.status(500).json({ error: 'Failed to book ride.' });
  }
});

// GET /api/rides/available (Driver view of open ride requests)
router.get('/available', authenticate, authorizeRoles('driver'), async (req, res) => {
  try {
    const driver = await Driver.findOne({ userId: req.user._id });
    if (!driver) {
      return res.status(404).json({ error: 'Driver profile not found.' });
    }

    if (driver.approvalStatus !== 'approved') {
      return res.json({ rides: [], notice: `Account status: ${driver.approvalStatus}` });
    }

    const rides = await Ride.find({
      status: 'requested',
      vehicleType: driver.vehicleType
    })
      .populate('passengerId', 'name phone')
      .sort({ createdAt: -1 });

    res.json({ rides });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch available rides.' });
  }
});

// GET /api/rides/my (Passenger or Driver ride list + active ride with full driver details)
router.get('/my', authenticate, async (req, res) => {
  try {
    const filter =
      req.user.role === 'driver'
        ? { driverId: req.user._id }
        : req.user.role === 'passenger'
        ? { passengerId: req.user._id }
        : {};

    const rides = await Ride.find(filter)
      .populate('passengerId', 'name phone email')
      .populate('driverId', 'name phone email')
      .populate(
        'driverProfileId',
        'vehicleType vehicleModel vehicleNumber licenseNumber ratingAvg ratingCount currentLocation'
      )
      .sort({ createdAt: -1 });

    res.json({ rides });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load rides.' });
  }
});

// PATCH /api/rides/:id/accept (Driver accepts ride)
router.patch('/:id/accept', authenticate, authorizeRoles('driver'), async (req, res) => {
  try {
    const driver = await Driver.findOne({ userId: req.user._id });
    if (!driver) {
      return res.status(404).json({ error: 'Driver profile not found.' });
    }
    if (driver.approvalStatus !== 'approved') {
      return res.status(403).json({ error: 'Your driver account is not approved yet.' });
    }
    if (!driver.isAvailable) {
      return res.status(400).json({ error: 'Switch your availability toggle to Online before accepting rides.' });
    }

    const activeRide = await Ride.findOne({
      driverId: req.user._id,
      status: { $in: ['accepted', 'arriving', 'in_progress'] }
    });
    if (activeRide) {
      return res.status(400).json({ error: 'Complete or cancel your current active ride first.' });
    }

    const ride = await Ride.findOneAndUpdate(
      { _id: req.params.id, status: 'requested', vehicleType: driver.vehicleType },
      {
        $set: {
          driverId: req.user._id,
          driverProfileId: driver._id,
          status: 'accepted',
          liveLocation: {
            lat: driver.currentLocation.lat,
            lng: driver.currentLocation.lng,
            label: `${req.user.name} (${driver.vehicleModel}) accepted and is heading toward pickup`,
            updatedAt: new Date()
          }
        }
      },
      { new: true }
    )
      .populate('passengerId', 'name phone')
      .populate('driverId', 'name phone')
      .populate('driverProfileId', 'vehicleType vehicleModel vehicleNumber ratingAvg');

    if (!ride) {
      return res.status(409).json({ error: 'Ride is no longer available or does not match your vehicle.' });
    }

    res.json({ ride });
  } catch (err) {
    res.status(500).json({ error: 'Failed to accept ride.' });
  }
});

// PATCH /api/rides/:id/status (Driver transitions ride status)
router.patch('/:id/status', authenticate, authorizeRoles('driver'), async (req, res) => {
  try {
    const { status, otp } = req.body;
    const allowed = ['arriving', 'in_progress', 'completed'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ error: 'Invalid ride status transition.' });
    }

    const ride = await Ride.findOne({ _id: req.params.id, driverId: req.user._id });
    if (!ride) {
      return res.status(404).json({ error: 'Ride not found for this driver.' });
    }

    const validNext = {
      accepted: ['arriving', 'in_progress'],
      arriving: ['in_progress'],
      in_progress: ['completed']
    };

    if (!validNext[ride.status] || !validNext[ride.status].includes(status)) {
      return res.status(400).json({ error: `Cannot change status from ${ride.status} to ${status}.` });
    }

    if (status === 'in_progress' && otp && otp.trim() !== ride.otp) {
      return res.status(400).json({ error: 'Incorrect ride start OTP.' });
    }

    ride.status = status;
    if (status === 'arriving') {
      ride.liveLocation = {
        lat: ride.pickup.lat,
        lng: ride.pickup.lng,
        label: `Driver arriving at ${ride.pickup.address}`,
        updatedAt: new Date()
      };
    } else if (status === 'in_progress') {
      ride.liveLocation = {
        lat: Number(((ride.pickup.lat + ride.drop.lat) / 2).toFixed(5)),
        lng: Number(((ride.pickup.lng + ride.drop.lng) / 2).toFixed(5)),
        label: `Trip in progress toward ${ride.drop.address}`,
        updatedAt: new Date()
      };
    } else if (status === 'completed') {
      ride.liveLocation = {
        lat: ride.drop.lat,
        lng: ride.drop.lng,
        label: `Arrived at ${ride.drop.address}`,
        updatedAt: new Date()
      };
      const driver = await Driver.findById(ride.driverProfileId);
      if (driver) {
        driver.totalTrips += 1;
        await driver.save();
      }
    }

    await ride.save();
    const populated = await Ride.findById(ride._id)
      .populate('passengerId', 'name phone')
      .populate('driverId', 'name phone')
      .populate('driverProfileId', 'vehicleType vehicleModel vehicleNumber ratingAvg');

    res.json({ ride: populated });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update ride status.' });
  }
});

// PATCH /api/rides/:id/location (Driver updates live location during trip)
router.patch('/:id/location', authenticate, authorizeRoles('driver'), async (req, res) => {
  try {
    const { label, lat, lng } = req.body;
    const ride = await Ride.findOne({ _id: req.params.id, driverId: req.user._id });
    if (!ride) {
      return res.status(404).json({ error: 'Ride not found.' });
    }
    if (!['accepted', 'arriving', 'in_progress'].includes(ride.status)) {
      return res.status(400).json({ error: 'Live tracking is only available for active rides.' });
    }

    const nextLat = lat !== undefined ? Number(lat) : ride.liveLocation?.lat || ride.pickup.lat;
    const nextLng = lng !== undefined ? Number(lng) : ride.liveLocation?.lng || ride.pickup.lng;

    ride.liveLocation = {
      lat: nextLat,
      lng: nextLng,
      label: label ? label.trim() : ride.liveLocation?.label || 'En route in India',
      updatedAt: new Date()
    };
    await ride.save();

    res.json({ ride });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update live location.' });
  }
});

// PATCH /api/rides/:id/cancel
router.patch('/:id/cancel', authenticate, async (req, res) => {
  try {
    const ride = await Ride.findById(req.params.id);
    if (!ride) {
      return res.status(404).json({ error: 'Ride not found.' });
    }

    const isPassenger = String(ride.passengerId) === String(req.user._id);
    const isDriver = ride.driverId && String(ride.driverId) === String(req.user._id);
    const isAdmin = req.user.role === 'admin';

    if (!isPassenger && !isDriver && !isAdmin) {
      return res.status(403).json({ error: 'Not authorized to cancel this ride.' });
    }

    if (['completed', 'cancelled'].includes(ride.status)) {
      return res.status(400).json({ error: `Cannot cancel a ride that is already ${ride.status}.` });
    }

    ride.status = 'cancelled';
    ride.cancelledBy = req.user.role;
    ride.cancellationReason = (req.body.reason || 'Cancelled by user').trim();
    await ride.save();

    res.json({ ride });
  } catch (err) {
    res.status(500).json({ error: 'Failed to cancel ride.' });
  }
});

// POST /api/rides/:id/rate (Passenger rates completed ride)
router.post('/:id/rate', authenticate, authorizeRoles('passenger'), async (req, res) => {
  try {
    const score = Number(req.body.score);
    const review = (req.body.review || '').trim();

    if (!Number.isFinite(score) || score < 1 || score > 5) {
      return res.status(400).json({ error: 'Rating score must be between 1 and 5.' });
    }

    const ride = await Ride.findOne({ _id: req.params.id, passengerId: req.user._id });
    if (!ride) {
      return res.status(404).json({ error: 'Ride not found.' });
    }
    if (ride.status !== 'completed') {
      return res.status(400).json({ error: 'Only completed rides can be rated.' });
    }
    if (ride.rating && ride.rating.score) {
      return res.status(400).json({ error: 'You have already rated this ride.' });
    }

    ride.rating = { score, review, createdAt: new Date() };
    await ride.save();

    if (ride.driverProfileId) {
      const driver = await Driver.findById(ride.driverProfileId);
      if (driver) {
        const prevTotal = driver.ratingCount === 0 ? 0 : driver.ratingAvg * driver.ratingCount;
        driver.ratingCount += 1;
        driver.ratingAvg = Number(((prevTotal + score) / driver.ratingCount).toFixed(2));
        await driver.save();
      }
    }

    res.json({ ride });
  } catch (err) {
    res.status(500).json({ error: 'Failed to submit rating.' });
  }
});

module.exports = router;

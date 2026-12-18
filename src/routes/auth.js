const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Driver = require('../models/Driver');
const { authenticate, JWT_SECRET } = require('../middleware/auth');

const router = express.Router();

function signToken(user) {
  return jwt.sign({ userId: user._id, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
}

async function buildUserPayload(user) {
  let driverProfile = null;
  if (user.role === 'driver') {
    driverProfile = await Driver.findOne({ userId: user._id });
    if (driverProfile) {
      driverProfile.syncEarningsDate();
      await driverProfile.save();
    }
  }
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    isActive: user.isActive,
    driverProfile
  };
}

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const {
      name,
      email,
      phone,
      password,
      role = 'passenger',
      vehicleType,
      vehicleModel,
      vehicleNumber,
      licenseNumber
    } = req.body;

    if (!name || !email || !phone || !password) {
      return res.status(400).json({ error: 'Name, email, phone, and password are required.' });
    }

    if (!['passenger', 'driver'].includes(role)) {
      return res.status(400).json({ error: 'Registration role must be passenger or driver.' });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const existing = await User.findOne({ email: email.toLowerCase().trim() });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    if (role === 'driver') {
      if (!['car', 'bike', 'auto'].includes(vehicleType)) {
        return res.status(400).json({ error: 'Driver vehicleType must be car, bike, or auto.' });
      }
      if (!vehicleModel || !vehicleNumber || !licenseNumber) {
        return res.status(400).json({
          error: 'Vehicle model, vehicle number, and driving license number are required for drivers.'
        });
      }
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      phone: phone.trim(),
      passwordHash,
      role
    });

    if (role === 'driver') {
      await Driver.create({
        userId: user._id,
        vehicleType,
        vehicleModel: vehicleModel.trim(),
        vehicleNumber: vehicleNumber.trim().toUpperCase(),
        licenseNumber: licenseNumber.trim().toUpperCase(),
        approvalStatus: 'pending',
        isAvailable: false
      });
    }

    const token = signToken(user);
    const payload = await buildUserPayload(user);
    res.status(201).json({ token, user: payload });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Registration failed.' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    if (!user.isActive) {
      return res.status(403).json({ error: 'This account is deactivated. Contact support.' });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signToken(user);
    const payload = await buildUserPayload(user);
    res.json({ token, user: payload });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed.' });
  }
});

// GET /api/auth/me
router.get('/me', authenticate, async (req, res) => {
  try {
    const payload = await buildUserPayload(req.user);
    res.json({ user: payload });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load profile.' });
  }
});

module.exports = router;

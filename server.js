require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const User = require('./src/models/User');
const FareConfig = require('./src/models/FareConfig');

const authRoutes = require('./src/routes/auth');
const driverRoutes = require('./src/routes/drivers');
const rideRoutes = require('./src/routes/rides');
const paymentRoutes = require('./src/routes/payments');
const adminRoutes = require('./src/routes/admin');

const app = express();
const PORT = process.env.PORT || 5000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/ridenow';

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/drivers', driverRoutes);
app.use('/api/rides', rideRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/admin', adminRoutes);

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'RideNow API',
    region: 'India Only',
    dbState: mongoose.connection.readyState
  });
});

// SPA fallback for non-API requests
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

async function seedDefaults() {
  const defaultFares = [
    { vehicleType: 'bike', baseFare: 20, perKmRate: 8, minimumFare: 25 },
    { vehicleType: 'auto', baseFare: 30, perKmRate: 12, minimumFare: 40 },
    { vehicleType: 'car', baseFare: 50, perKmRate: 16, minimumFare: 70 }
  ];

  for (const fare of defaultFares) {
    await FareConfig.updateOne(
      { vehicleType: fare.vehicleType },
      { $setOnInsert: fare },
      { upsert: true }
    );
  }

  const adminEmail = 'admin@ridenow.in';
  const existingAdmin = await User.findOne({ email: adminEmail });
  if (!existingAdmin) {
    const passwordHash = await bcrypt.hash('Admin@123', 10);
    await User.create({
      name: 'Rajesh Admin',
      email: adminEmail,
      phone: '9876543210',
      passwordHash,
      role: 'admin',
      isActive: true
    });
    console.log('Seeded default admin: admin@ridenow.in / Admin@123');
  }
}

mongoose
  .connect(MONGODB_URI)
  .then(async () => {
    console.log('Connected to MongoDB:', MONGODB_URI);
    await seedDefaults();
    app.listen(PORT, () => {
      console.log(`RideNow server running at http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('MongoDB connection error:', err.message);
    process.exit(1);
  });

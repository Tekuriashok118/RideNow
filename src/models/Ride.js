const mongoose = require('mongoose');

const rideSchema = new mongoose.Schema(
  {
    passengerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    driverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    driverProfileId: { type: mongoose.Schema.Types.ObjectId, ref: 'Driver', default: null },
    pickup: {
      address: { type: String, required: true },
      city: { type: String, default: 'India' },
      state: { type: String, default: 'India' },
      lat: { type: Number, required: true },
      lng: { type: Number, required: true }
    },
    drop: {
      address: { type: String, required: true },
      city: { type: String, default: 'India' },
      state: { type: String, default: 'India' },
      lat: { type: Number, required: true },
      lng: { type: Number, required: true }
    },
    vehicleType: {
      type: String,
      enum: ['car', 'bike', 'auto'],
      required: true
    },
    distanceKm: { type: Number, required: true },
    fareAmount: { type: Number, required: true },
    fareBreakdown: {
      baseFare: Number,
      perKmRate: Number,
      minimumFare: Number,
      distanceKm: Number
    },
    status: {
      type: String,
      enum: ['requested', 'accepted', 'arriving', 'in_progress', 'completed', 'cancelled'],
      default: 'requested'
    },
    otp: { type: String, required: true },
    paymentMethod: {
      type: String,
      enum: ['cash', 'upi', 'card'],
      default: 'cash'
    },
    paymentStatus: {
      type: String,
      enum: ['pending', 'paid'],
      default: 'pending'
    },
    cashConfirmedByDriver: { type: Boolean, default: false },
    liveLocation: {
      lat: Number,
      lng: Number,
      label: String,
      updatedAt: Date
    },
    cancelledBy: { type: String, enum: ['passenger', 'driver', 'admin', null], default: null },
    cancellationReason: { type: String, default: '' },
    rating: {
      score: { type: Number, min: 1, max: 5 },
      review: { type: String, trim: true },
      createdAt: Date
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Ride', rideSchema);

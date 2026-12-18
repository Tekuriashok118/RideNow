const mongoose = require('mongoose');

function getTodayIST() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

const driverSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    vehicleType: {
      type: String,
      enum: ['car', 'bike', 'auto'],
      required: true
    },
    vehicleModel: { type: String, required: true, trim: true },
    vehicleNumber: { type: String, required: true, uppercase: true, trim: true },
    licenseNumber: { type: String, required: true, uppercase: true, trim: true },
    approvalStatus: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'suspended'],
      default: 'pending'
    },
    isAvailable: { type: Boolean, default: false },
    currentLocation: {
      address: { type: String, default: 'Hyderabad, Telangana, India' },
      lat: { type: Number, default: 17.385 },
      lng: { type: Number, default: 78.4867 },
      updatedAt: { type: Date, default: Date.now }
    },
    walletBalance: { type: Number, default: 0 },
    todayEarnings: { type: Number, default: 0 },
    earningsDate: { type: String, default: getTodayIST },
    totalTrips: { type: Number, default: 0 },
    ratingAvg: { type: Number, default: 5.0 },
    ratingCount: { type: Number, default: 0 }
  },
  { timestamps: true }
);

driverSchema.methods.syncEarningsDate = function () {
  const today = getTodayIST();
  if (this.earningsDate !== today) {
    this.todayEarnings = 0;
    this.earningsDate = today;
  }
};

module.exports = mongoose.model('Driver', driverSchema);

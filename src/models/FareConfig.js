const mongoose = require('mongoose');

const fareConfigSchema = new mongoose.Schema(
  {
    vehicleType: {
      type: String,
      enum: ['car', 'bike', 'auto'],
      required: true,
      unique: true
    },
    baseFare: { type: Number, required: true, min: 0 },
    perKmRate: { type: Number, required: true, min: 1 },
    minimumFare: { type: Number, required: true, min: 0 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
  },
  { timestamps: true }
);

module.exports = mongoose.model('FareConfig', fareConfigSchema);

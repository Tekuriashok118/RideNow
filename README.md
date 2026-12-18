# RideNow — India-Only Cab Booking Platform

RideNow is a full-stack cab booking platform built with **HTML, CSS, JavaScript**, **Node.js, Express**, and **MongoDB (Mongoose)**.

## Features
- **Arctic Ice Dark UI**: Styled with `#0B2A3D`, `#104E6F`, `#1E7EA0`, `#4DB6D6`, `#A9E4F7`, and `#E6F8FF` (used for text only, no white backgrounds).
- **India-Only Route Enforcement**: Both pickup and drop locations are validated to lie within India; non-Indian locations are rejected.
- **Vehicles**: Supports **Car**, **Bike**, and **Auto** only.
- **Top-Right Profile Badge**: Displays user name, vehicle/role icon & role (`🚗 Driver`, `🧑 Passenger`, `🛡️ Admin`) plus a `Logout` button.
- **Passenger Dashboard**: Pickup & drop input, India route validation, live fare estimation, ride booking, OTP verification, driver details upon acceptance, live location tracking, UPI/Card/Cash payment, ride cancellation, ratings & reviews, and ride history.
- **Driver Panel**: Availability toggle (Online/Offline), available rides feed, trip lifecycle management, cash payment confirmation popup (`Payment Done` -> adds to wallet & today's earnings), vehicle profile editor, and ride history.
- **Admin Panel**: Dashboard buttons to manage driver accounts (Approve / Reject / Suspend / Delete), configure per-km fare rates for Car/Bike/Auto, manage users, and monitor all rides.

## Setup & Run
1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables:
   Copy `.env.example` to `.env` and set `MONGODB_URI` and `JWT_SECRET`.
3. Ensure MongoDB is running locally (`mongodb://127.0.0.1:27017/ridenow`) or via MongoDB Atlas.
4. Start the server:
   ```bash
   npm start
   ```
5. Open `http://localhost:5000` in your browser.
   - Default Admin account (auto-seeded on startup): `admin@ridenow.in` / `Admin@123`

/**
 * India-only location validation and distance/fare calculation helpers.
 * RideNow operates exclusively within India.
 */

const INDIAN_CITIES = [
  { name: 'Hyderabad', state: 'Telangana', lat: 17.385, lng: 78.4867 },
  { name: 'Bengaluru', aliases: ['bangalore'], state: 'Karnataka', lat: 12.9716, lng: 77.5946 },
  { name: 'Mumbai', aliases: ['bombay'], state: 'Maharashtra', lat: 19.076, lng: 72.8777 },
  { name: 'Delhi', aliases: ['new delhi', 'ncr', 'noida', 'gurgaon', 'gurugram'], state: 'Delhi', lat: 28.6139, lng: 77.209 },
  { name: 'Chennai', aliases: ['madras'], state: 'Tamil Nadu', lat: 13.0827, lng: 80.2707 },
  { name: 'Kolkata', aliases: ['calcutta'], state: 'West Bengal', lat: 22.5726, lng: 88.3639 },
  { name: 'Pune', state: 'Maharashtra', lat: 18.5204, lng: 73.8567 },
  { name: 'Ahmedabad', state: 'Gujarat', lat: 23.0225, lng: 72.5714 },
  { name: 'Jaipur', state: 'Rajasthan', lat: 26.9124, lng: 75.7873 },
  { name: 'Surat', state: 'Gujarat', lat: 21.1702, lng: 72.8311 },
  { name: 'Lucknow', state: 'Uttar Pradesh', lat: 26.8467, lng: 80.9462 },
  { name: 'Kochi', aliases: ['cochin'], state: 'Kerala', lat: 9.9312, lng: 76.2673 },
  { name: 'Visakhapatnam', aliases: ['vizag'], state: 'Andhra Pradesh', lat: 17.6868, lng: 83.2185 },
  { name: 'Vijayawada', state: 'Andhra Pradesh', lat: 16.5062, lng: 80.648 },
  { name: 'Chandigarh', state: 'Chandigarh', lat: 30.7333, lng: 76.7794 },
  { name: 'Indore', state: 'Madhya Pradesh', lat: 22.7196, lng: 75.8577 },
  { name: 'Bhopal', state: 'Madhya Pradesh', lat: 23.2599, lng: 77.4126 },
  { name: 'Patna', state: 'Bihar', lat: 25.5941, lng: 85.1376 },
  { name: 'Nagpur', state: 'Maharashtra', lat: 21.1458, lng: 79.0882 },
  { name: 'Coimbatore', state: 'Tamil Nadu', lat: 11.0168, lng: 76.9558 },
  { name: 'Madurai', state: 'Tamil Nadu', lat: 9.9252, lng: 78.1198 },
  { name: 'Thiruvananthapuram', aliases: ['trivandrum'], state: 'Kerala', lat: 8.5241, lng: 76.9366 },
  { name: 'Bhubaneswar', state: 'Odisha', lat: 20.2961, lng: 85.8245 },
  { name: 'Guwahati', state: 'Assam', lat: 26.1445, lng: 91.7362 },
  { name: 'Mysuru', aliases: ['mysore'], state: 'Karnataka', lat: 12.2958, lng: 76.6394 },
  { name: 'Vadodara', state: 'Gujarat', lat: 22.3072, lng: 73.1812 },
  { name: 'Varanasi', state: 'Uttar Pradesh', lat: 25.3176, lng: 82.9739 },
  { name: 'Agra', state: 'Uttar Pradesh', lat: 27.1767, lng: 78.0081 },
  { name: 'Goa', aliases: ['panaji', 'margao'], state: 'Goa', lat: 15.2993, lng: 74.124 },
  { name: 'Warangal', state: 'Telangana', lat: 17.9689, lng: 79.5941 },
  { name: 'Tirupati', state: 'Andhra Pradesh', lat: 13.6288, lng: 79.4192 },
  { name: 'Kadapa', aliases: ['cuddapah'], state: 'Andhra Pradesh', lat: 14.4673, lng: 78.8242 },
  { name: 'Rajampeta', aliases: ['rajampet'], state: 'Andhra Pradesh', lat: 14.1954, lng: 79.1586 },
  { name: 'Rayachoty', aliases: ['rayachoti'], state: 'Andhra Pradesh', lat: 14.0537, lng: 78.7513 },
  { name: 'Nellore', state: 'Andhra Pradesh', lat: 14.4426, lng: 79.9865 },
  { name: 'Boyanapalli', state: 'Andhra Pradesh', lat: 14.2145, lng: 79.138 },
  { name: 'Kurnool', state: 'Andhra Pradesh', lat: 15.8281, lng: 78.0373 },
  { name: 'Anantapur', state: 'Andhra Pradesh', lat: 14.6819, lng: 77.6006 },
  { name: 'Guntur', state: 'Andhra Pradesh', lat: 16.3067, lng: 80.4365 },
  { name: 'Ongole', state: 'Andhra Pradesh', lat: 15.5057, lng: 80.0499 },
  { name: 'Rajahmundry', state: 'Andhra Pradesh', lat: 17.0005, lng: 81.804 },
  { name: 'Kakinada', state: 'Andhra Pradesh', lat: 16.9891, lng: 82.2475 }
];

const INDIAN_STATES = [
  'andhra pradesh', 'arunachal pradesh', 'assam', 'bihar', 'chhattisgarh',
  'goa', 'gujarat', 'haryana', 'himachal pradesh', 'jharkhand', 'karnataka',
  'kerala', 'madhya pradesh', 'maharashtra', 'manipur', 'meghalaya', 'mizoram',
  'nagaland', 'odisha', 'punjab', 'rajasthan', 'sikkim', 'tamil nadu',
  'telangana', 'tripura', 'uttar pradesh', 'uttarakhand', 'west bengal',
  'delhi', 'chandigarh', 'puducherry', 'jammu', 'kashmir', 'ladakh'
];

const FOREIGN_TERMS = [
  'usa', 'united states', 'uk', 'united kingdom', 'london', 'new york',
  'los angeles', 'chicago', 'san francisco', 'texas', 'california',
  'dubai', 'uae', 'abu dhabi', 'singapore', 'tokyo', 'japan', 'paris',
  'france', 'germany', 'berlin', 'canada', 'toronto', 'sydney', 'australia',
  'pakistan', 'lahore', 'karachi', 'dhaka', 'bangladesh', 'nepal', 'kathmandu',
  'sri lanka', 'colombo', 'china', 'beijing', 'shanghai', 'russia', 'moscow'
];

function isWithinIndiaBounds(lat, lng) {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    !Number.isNaN(lat) &&
    !Number.isNaN(lng) &&
    lat >= 6.4 &&
    lat <= 37.6 &&
    lng >= 68.1 &&
    lng <= 97.4
  );
}

function validateIndiaLocation(input) {
  if (!input || typeof input.address !== 'string' || !input.address.trim()) {
    return { valid: false, reason: 'Location address is required.' };
  }

  const raw = input.address.trim();
  const lower = raw.toLowerCase();

  for (const foreign of FOREIGN_TERMS) {
    const regex = new RegExp(`\\b${foreign}\\b`, 'i');
    if (regex.test(lower)) {
      return {
        valid: false,
        reason: `Location "${raw}" is outside India. RideNow serves locations within India only.`
      };
    }
  }

  // If coordinates are supplied, enforce India bounding box and accept map-selected / geocoded Indian points
  const hasCoords =
    input.lat !== undefined &&
    input.lng !== undefined &&
    input.lat !== null &&
    input.lng !== null &&
    input.lat !== '' &&
    input.lng !== '';

  if (hasCoords) {
    const lat = Number(input.lat);
    const lng = Number(input.lng);
    if (!isWithinIndiaBounds(lat, lng)) {
      return {
        valid: false,
        reason: `Coordinates for "${raw}" fall outside India.`
      };
    }
    return {
      valid: true,
      location: {
        address: raw,
        city: input.city || raw.split(',')[0].trim(),
        state: input.state || 'India',
        lat: Number(lat.toFixed(5)),
        lng: Number(lng.toFixed(5))
      }
    };
  }

  // Match known Indian city
  for (const city of INDIAN_CITIES) {
    const candidates = [city.name.toLowerCase(), ...(city.aliases || [])];
    if (candidates.some((c) => lower.includes(c))) {
      // Slight deterministic offset based on address string so two points in same city have distance
      const hash = Array.from(lower).reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
      const latOffset = ((hash % 15) - 7) * 0.008;
      const lngOffset = (((hash >> 2) % 15) - 7) * 0.008;
      return {
        valid: true,
        location: {
          address: raw,
          city: city.name,
          state: city.state,
          lat: Number(input.lat) || Number((city.lat + latOffset).toFixed(5)),
          lng: Number(input.lng) || Number((city.lng + lngOffset).toFixed(5))
        }
      };
    }
  }

  // Match Indian state, explicit "india", or 6-digit Indian PIN code (1xxxxx - 8xxxxx)
  const hasState = INDIAN_STATES.some((s) => lower.includes(s));
  const hasIndiaKeyword = /\bindia\b/i.test(lower);
  const hasIndianPin = /\b[1-8]\d{5}\b/.test(lower);

  if (hasState || hasIndiaKeyword || hasIndianPin) {
    const hash = Array.from(lower).reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    const lat = Number(input.lat) || Number((17.385 + ((hash % 40) - 20) * 0.01).toFixed(5));
    const lng = Number(input.lng) || Number((78.4867 + (((hash >> 1) % 40) - 20) * 0.01).toFixed(5));
    if (!isWithinIndiaBounds(lat, lng)) {
      return { valid: false, reason: `Coordinates for "${raw}" fall outside India.` };
    }
    return {
      valid: true,
      location: {
        address: raw,
        city: 'India',
        state: 'India',
        lat,
        lng
      }
    };
  }

  return {
    valid: false,
    reason: `"${raw}" could not be verified as an Indian location. Include an Indian city, state, PIN code, or ", India" (e.g., "Hitech City, Hyderabad, India").`
  };
}

function haversineKm(locA, locB) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(locB.lat - locA.lat);
  const dLng = toRad(locB.lng - locA.lng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(locA.lat)) *
      Math.cos(toRad(locB.lat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const rawKm = R * c;
  // Minimum realistic ride distance 2.5 km if same locality/city string differs
  return Number(Math.max(rawKm * 1.22, 2.5).toFixed(2));
}

module.exports = {
  INDIAN_CITIES,
  validateIndiaLocation,
  isWithinIndiaBounds,
  haversineKm
};

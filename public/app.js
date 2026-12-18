
const API_BASE = '/api';

const state = {
  token: localStorage.getItem('ridenow_token') || '',
  user: null,
  fares: [],
  pollTimer: null,
  adminTab: 'drivers',
  driverFilter: 'all',
  pendingCashRideId: null,
  promptedCashRides: new Set(),
  pinMode: 'pickup',
  pickupPoint: null,
  dropPoint: null,
  routeDistanceKm: null,
  maps: {
    booking: null,
    tracking: null,
    driver: null
  },
  activeRouteCoords: []
};

const INDIA_CENTER = [20.5937, 78.9629];
const INDIA_BOUNDS = [
  [6.0, 67.5],
  [37.8, 97.6]
];

const VEHICLE_ICONS = {
  car: '🚗',
  bike: '🏍️',
  auto: '🛺'
};

function isPointInIndia(lat, lng) {
  return lat >= 6.4 && lat <= 37.6 && lng >= 68.1 && lng <= 97.4;
}

function makeNavIcon(emoji) {
  if (typeof L === 'undefined') return null;

  return L.divIcon({
    className: 'nav-div-icon',
    html: `<div class="nav-marker-icon">${emoji}</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16]
  });
}

async function geocodeIndiaAddress(query) {
  if (!query || !query.trim()) return null;

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=in&limit=1&q=${encodeURIComponent(query.trim())}`;

    const res = await fetch(url, {
      headers: { Accept: 'application/json' }
    });

    if (!res.ok) return null;

    const list = await res.json();

    if (!Array.isArray(list) || !list.length) return null;

    const hit = list[0];
    const lat = Number(hit.lat);
    const lng = Number(hit.lon);

    if (!isPointInIndia(lat, lng)) return null;

    return {
      address: query.trim(),
      city: (hit.display_name || query).split(',')[0].trim(),
      lat: Number(lat.toFixed(5)),
      lng: Number(lng.toFixed(5))
    };
  } catch (err) {
    return null;
  }
}

async function reverseGeocodeIndia(lat, lng) {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`;

    const res = await fetch(url, {
      headers: { Accept: 'application/json' }
    });

    if (!res.ok) {
      return `Pin (${lat.toFixed(4)}, ${lng.toFixed(4)}), India`;
    }

    const data = await res.json();

    if (
      data.address?.country_code &&
      data.address.country_code.toLowerCase() !== 'in'
    ) {
      return null;
    }

    return data.display_name || `Pin (${lat.toFixed(4)}, ${lng.toFixed(4)}), India`;
  } catch (err) {
    return `Pin (${lat.toFixed(4)}, ${lng.toFixed(4)}), India`;
  }
}

async function fetchOsrmRoute(fromPt, toPt) {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${fromPt.lng},${fromPt.lat};${toPt.lng},${toPt.lat}?overview=full&geometries=geojson`;

    const res = await fetch(url);

    if (!res.ok) throw new Error('OSRM error');

    const data = await res.json();
    const route = data.routes && data.routes[0];

    if (!route || !route.geometry?.coordinates?.length) {
      throw new Error('No route');
    }

    return {
      coords: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
      distanceKm: Number((route.distance / 1000).toFixed(2)),
      durationMin: Math.max(1, Math.round(route.duration / 60))
    };
  } catch (err) {
    return {
      coords: [
        [fromPt.lat, fromPt.lng],
        [toPt.lat, toPt.lng]
      ],
      distanceKm: null,
      durationMin: null
    };
  }
}

function createBaseLeafletMap(containerId, center = INDIA_CENTER, zoom = 5) {
  if (typeof L === 'undefined') return null;

  const el = document.getElementById(containerId);
  if (!el) return null;

  const map = L.map(el, {
    center,
    zoom,
    minZoom: 4,
    maxBounds: INDIA_BOUNDS,
    maxBoundsViscosity: 0.9
  });

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(map);

  return map;
}

function initBookingMap() {
  if (typeof L === 'undefined') return;

  const el = document.getElementById('passenger-booking-map');
  if (!el) return;

  if (state.maps.booking?.map) {
    setTimeout(() => state.maps.booking.map.invalidateSize(), 150);
    return;
  }

  const map = createBaseLeafletMap('passenger-booking-map', [15.9129, 79.74], 6);
  if (!map) return;

  const holder = {
    map,
    pickupMarker: null,
    dropMarker: null,
    routeLine: null
  };

  state.maps.booking = holder;

  map.on('click', async (e) => {
    const { lat, lng } = e.latlng;

    if (!isPointInIndia(lat, lng)) {
      showToast('Selected point is outside India. RideNow operates in India only.', 'error');
      return;
    }

    const label = await reverseGeocodeIndia(lat, lng);

    if (!label) {
      showToast('Selected point is outside India. Please pick a location inside India.', 'error');
      return;
    }

    const point = {
      address: label,
      city: label.split(',')[0].trim(),
      lat: Number(lat.toFixed(5)),
      lng: Number(lng.toFixed(5))
    };

    if (state.pinMode === 'pickup') {
      state.pickupPoint = point;
      document.getElementById('pickup-address').value = label;
    } else {
      state.dropPoint = point;
      document.getElementById('drop-address').value = label;
    }

    await updateBookingMapMarkersAndRoute();

    if (state.pickupPoint && state.dropPoint) {
      estimatePassengerFare();
    }
  });
}

async function updateBookingMapMarkersAndRoute() {
  const holder = state.maps.booking;

  if (!holder || !holder.map) return;

  const { map } = holder;

  if (holder.pickupMarker) {
    map.removeLayer(holder.pickupMarker);
    holder.pickupMarker = null;
  }

  if (holder.dropMarker) {
    map.removeLayer(holder.dropMarker);
    holder.dropMarker = null;
  }

  if (holder.routeLine) {
    map.removeLayer(holder.routeLine);
    holder.routeLine = null;
  }

  if (state.pickupPoint) {
    holder.pickupMarker = L.marker(
      [state.pickupPoint.lat, state.pickupPoint.lng],
      { icon: makeNavIcon('📍') }
    )
      .addTo(map)
      .bindPopup(`<b>Pickup:</b> ${state.pickupPoint.address}`);
  }

  if (state.dropPoint) {
    holder.dropMarker = L.marker(
      [state.dropPoint.lat, state.dropPoint.lng],
      { icon: makeNavIcon('🏁') }
    )
      .addTo(map)
      .bindPopup(`<b>Drop:</b> ${state.dropPoint.address}`);
  }

  if (state.pickupPoint && state.dropPoint) {
    const route = await fetchOsrmRoute(state.pickupPoint, state.dropPoint);

    state.routeDistanceKm = route.distanceKm;

    const distEl = document.getElementById('booking-distance-km');

    if (distEl && route.distanceKm) {
      distEl.value = `${route.distanceKm}`;
    }

    holder.routeLine = L.polyline(route.coords, {
      color: '#104E6F',
      weight: 5,
      opacity: 0.92
    }).addTo(map);

    map.fitBounds(holder.routeLine.getBounds(), {
      padding: [36, 36]
    });
  } else if (state.pickupPoint) {
    map.setView([state.pickupPoint.lat, state.pickupPoint.lng], 12);
  } else if (state.dropPoint) {
    map.setView([state.dropPoint.lat, state.dropPoint.lng], 12);
  }
}

async function syncLiveLeafletMap(mapKey, containerId, ride, isDriverView) {
  if (typeof L === 'undefined') return;

  const el = document.getElementById(containerId);

  if (!el || !ride?.pickup || !ride?.drop) return;

  let holder = state.maps[mapKey];

  if (!holder || holder.container !== el) {
    if (holder?.map) holder.map.remove();

    const map = createBaseLeafletMap(
      containerId,
      [ride.pickup.lat, ride.pickup.lng],
      11
    );

    if (!map) return;

    holder = {
      map,
      container: el,
      rideId: null,
      pickupMarker: null,
      dropMarker: null,
      driverMarker: null,
      routeLine: null,
      navLine: null,
      fittedKey: null
    };

    state.maps[mapKey] = holder;
  }

  const { map } = holder;

  setTimeout(() => map.invalidateSize(), 100);

  if (holder.pickupMarker) map.removeLayer(holder.pickupMarker);
  if (holder.dropMarker) map.removeLayer(holder.dropMarker);
  if (holder.driverMarker) map.removeLayer(holder.driverMarker);
  if (holder.routeLine) map.removeLayer(holder.routeLine);
  if (holder.navLine) map.removeLayer(holder.navLine);

  holder.pickupMarker = L.marker(
    [ride.pickup.lat, ride.pickup.lng],
    { icon: makeNavIcon('📍') }
  )
    .addTo(map)
    .bindPopup(`<b>Pickup:</b> ${ride.pickup.address}`);

  holder.dropMarker = L.marker(
    [ride.drop.lat, ride.drop.lng],
    { icon: makeNavIcon('🏁') }
  )
    .addTo(map)
    .bindPopup(`<b>Drop:</b> ${ride.drop.address}`);

  const tripRoute = await fetchOsrmRoute(ride.pickup, ride.drop);

  holder.routeLine = L.polyline(tripRoute.coords, {
    color: '#4DB6D6',
    weight: 4,
    opacity: 0.75
  }).addTo(map);

  const liveLat = ride.liveLocation?.lat ?? ride.pickup.lat;
  const liveLng = ride.liveLocation?.lng ?? ride.pickup.lng;
  const vehicleEmoji = VEHICLE_ICONS[ride.vehicleType] || '🚗';

  if (ride.driverId || isDriverView) {
    holder.driverMarker = L.marker(
      [liveLat, liveLng],
      { icon: makeNavIcon(vehicleEmoji) }
    )
      .addTo(map)
      .bindPopup(
        `<b>${isDriverView ? 'Your Vehicle' : ride.driverId?.name || 'Driver'}</b><br/>${ride.liveLocation?.label || ''}`
      );

    const targetPt = ['accepted', 'arriving'].includes(ride.status)
      ? ride.pickup
      : ride.drop;

    const navRoute = await fetchOsrmRoute(
      { lat: liveLat, lng: liveLng },
      targetPt
    );

    state.activeRouteCoords = navRoute.coords;

    holder.navLine = L.polyline(navRoute.coords, {
      color: '#2DD4BF',
      weight: 5,
      dashArray: '8, 8',
      opacity: 0.95
    }).addTo(map);

    const etaEl = document.getElementById(`${mapKey}-nav-eta`);

    if (etaEl) {
      const legLabel = ['accepted', 'arriving'].includes(ride.status)
        ? 'To Pickup'
        : 'To Drop';

      const distText = navRoute.distanceKm
        ? `${navRoute.distanceKm} km`
        : `${ride.distanceKm} km`;

      const etaText = navRoute.durationMin
        ? `~${navRoute.durationMin} min`
        : 'Live';

      etaEl.textContent = `🧭 ${legLabel}: ${distText} (${etaText})`;
    }
  }

  const fitSig = `${ride._id}-${ride.status}`;

  if (holder.fittedKey !== fitSig) {
    holder.fittedKey = fitSig;

    const bounds = L.latLngBounds([
      [ride.pickup.lat, ride.pickup.lng],
      [ride.drop.lat, ride.drop.lng],
      [liveLat, liveLng]
    ]);

    map.fitBounds(bounds, { padding: [32, 32] });
  }
}

function vehicleLabel(type) {
  if (!type) return '';

  return `${VEHICLE_ICONS[type] || '🚗'} ${type.charAt(0).toUpperCase() + type.slice(1)}`;
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');

  if (!container) return;

  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;

  container.appendChild(el);

  setTimeout(() => el.remove(), 4200);
}

async function apiFetch(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(data.error || 'Request failed');
  }

  return data;
}

function stopPolling() {
  if (state.pollTimer) {
    clearInterval(state.pollTimer);
    state.pollTimer = null;
  }
}

function startPolling() {
  stopPolling();

  state.pollTimer = setInterval(() => {
    if (!state.user) return;

    if (state.user.role === 'passenger') {
      loadPassengerDashboard(true);
    } else if (state.user.role === 'driver') {
      loadDriverDashboard(true);
    }
  }, 6000);
}

function updateTopbarUser() {
  const area = document.getElementById('topbar-user-area');
  const nameEl = document.getElementById('header-user-name');
  const metaEl = document.getElementById('header-user-meta');

  if (!area || !nameEl || !metaEl) return;

  if (!state.user) {
    area.classList.add('hidden');
    return;
  }

  area.classList.remove('hidden');
  nameEl.textContent = state.user.name;

  if (state.user.role === 'driver') {
    const vType = state.user.driverProfile?.vehicleType || 'car';
    metaEl.textContent = `${VEHICLE_ICONS[vType] || '🚗'} Driver`;
  } else if (state.user.role === 'admin') {
    metaEl.textContent = '🛡️ Admin';
  } else {
    metaEl.textContent = '🧑 Passenger';
  }
}

function setActiveNav(tab) {
  const views = [
    'passenger-home-view',
    'passenger-book-view',
    'passenger-rides-view',
    'driver-view',
    'admin-view'
  ];

  views.forEach((id) => {
    document.getElementById(id)?.classList.add('hidden');
  });

  document.querySelectorAll('.nav-link').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === tab);
  });

  if (tab === 'home') {
    document.getElementById('passenger-home-view')?.classList.remove('hidden');
  } else if (tab === 'book') {
    document.getElementById('passenger-book-view')?.classList.remove('hidden');
    initBookingMap();
    refreshPublicFares();
  } else if (tab === 'rides') {
    document.getElementById('passenger-rides-view')?.classList.remove('hidden');
    loadPassengerDashboard();
  } else if (tab === 'driver') {
    document.getElementById('driver-view')?.classList.remove('hidden');
    loadDriverDashboard();
  } else if (tab === 'admin') {
    document.getElementById('admin-view')?.classList.remove('hidden');
    loadAdminDashboard();
  }
}

function switchMainView() {
  document.getElementById('auth-view')?.classList.add('hidden');

  [
    'passenger-home-view',
    'passenger-book-view',
    'passenger-rides-view',
    'driver-view',
    'admin-view'
  ].forEach((id) => {
    document.getElementById(id)?.classList.add('hidden');
  });

  const mainNav = document.getElementById('main-nav');

  updateTopbarUser();

  if (!state.user) {
    stopPolling();
    mainNav?.classList.add('hidden');
    document.getElementById('auth-view')?.classList.remove('hidden');
    return;
  }

  mainNav?.classList.remove('hidden');

  document.querySelectorAll('.nav-link').forEach((btn) => {
    const nav = btn.dataset.nav;

    if (state.user.role === 'admin') {
      btn.classList.toggle(
        'hidden',
        ['home', 'book', 'rides', 'driver'].includes(nav)
      );
    } else if (state.user.role === 'driver') {
      btn.classList.toggle(
        'hidden',
        ['home', 'book', 'rides', 'admin'].includes(nav)
      );
    } else {
      btn.classList.toggle(
        'hidden',
        ['driver', 'admin'].includes(nav)
      );
    }
  });

  document.getElementById('nav-driver-btn')?.classList.toggle(
    'hidden',
    state.user.role !== 'driver'
  );

  document.getElementById('nav-admin-btn')?.classList.toggle(
    'hidden',
    state.user.role !== 'admin'
  );

  if (state.user.role === 'passenger') {
    setActiveNav('book');
    loadPassengerDashboard();
    startPolling();
  } else if (state.user.role === 'driver') {
    setActiveNav('driver');
    startPolling();
  } else if (state.user.role === 'admin') {
    stopPolling();
    setActiveNav('admin');
  }
}


function setupAuthEvents() {
  const loginTab = document.getElementById('show-login-tab');
  const registerTab = document.getElementById('show-register-tab');
  const loginForm = document.getElementById('login-form');
  const registerForm = document.getElementById('register-form');
  const roleSelect = document.getElementById('reg-role');
  const driverExtra = document.getElementById('driver-reg-fields');

  loginTab.addEventListener('click', () => {
    loginTab.classList.add('active');
    registerTab.classList.remove('active');
    loginForm.classList.remove('hidden');
    registerForm.classList.add('hidden');
  });

  registerTab.addEventListener('click', () => {
    registerTab.classList.add('active');
    loginTab.classList.remove('active');
    registerForm.classList.remove('hidden');
    loginForm.classList.add('hidden');
  });

  roleSelect.addEventListener('change', () => {
    const isDriver = roleSelect.value === 'driver';

    driverExtra.classList.toggle('hidden', !isDriver);

    ['reg-vehicle-model', 'reg-vehicle-number', 'reg-license-number'].forEach((id) => {
      document.getElementById(id).required = isDriver;
    });
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    try {
      const data = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: document.getElementById('login-email').value,
          password: document.getElementById('login-password').value
        })
      });

      state.token = data.token;
      state.user = data.user;

      localStorage.setItem('ridenow_token', data.token);

      showToast(`Welcome back, ${data.user.name}!`, 'success');
      switchMainView();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    try {
      const role = roleSelect.value;

      const payload = {
        name: document.getElementById('reg-name').value,
        email: document.getElementById('reg-email').value,
        phone: document.getElementById('reg-phone').value,
        password: document.getElementById('reg-password').value,
        role
      };

      if (role === 'driver') {
        payload.vehicleType = document.getElementById('reg-vehicle-type').value;
        payload.vehicleModel = document.getElementById('reg-vehicle-model').value;
        payload.vehicleNumber = document.getElementById('reg-vehicle-number').value;
        payload.licenseNumber = document.getElementById('reg-license-number').value;
      }

      const data = await apiFetch('/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload)
      });

      state.token = data.token;
      state.user = data.user;

      localStorage.setItem('ridenow_token', data.token);

      showToast(
        role === 'driver'
          ? 'Driver account registered! Admin approval is required before going online.'
          : 'Passenger account created!',
        'success'
      );

      switchMainView();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('logout-btn').addEventListener('click', () => {
    state.token = '';
    state.user = null;

    localStorage.removeItem('ridenow_token');

    showToast('Logged out successfully.');
    switchMainView();
  });
}

async function refreshPublicFares() {
  try {
    const data = await apiFetch('/rides/fares');
    state.fares = data.fares || [];

    const sel = document.getElementById('booking-vehicle-type');

    if (sel) {
      const currentVal = sel.value;

      const optionsHtml = [
        '<option value="">Select your vehicle type</option>'
      ];

      for (const f of state.fares) {
        optionsHtml.push(
          `<option value="${f.vehicleType}">${vehicleLabel(f.vehicleType)} (₹${f.perKmRate}/km, base ₹${f.baseFare})</option>`
        );
      }

      sel.innerHTML = optionsHtml.join('');

      if (currentVal) sel.value = currentVal;
    }
  } catch (err) {
    return;
  }
}

async function resolveLocationInput(address, cachedPoint) {
  if (cachedPoint && cachedPoint.address === address) {
    return cachedPoint;
  }

  const geo = await geocodeIndiaAddress(address);

  if (geo) return geo;

  return { address };
}

async function findLocationOnMap(kind) {
  const inputId = kind === 'pickup'
    ? 'pickup-address'
    : 'drop-address';

  const address = document.getElementById(inputId).value.trim();

  state.pinMode = kind;

  if (!address) {
    showToast(
      `Click anywhere on the India map to set ${kind === 'pickup' ? 'Pickup' : 'Destination'}, or type an Indian city/town first.`,
      'info'
    );
    return;
  }

  let point = await geocodeIndiaAddress(address);

  if (!point) {
    try {
      const est = await apiFetch('/rides/estimate', {
        method: 'POST',
        body: JSON.stringify({
          pickup: {
            address: kind === 'pickup' ? address : 'Hyderabad, India'
          },
          drop: {
            address: kind === 'drop' ? address : 'Hyderabad, India'
          }
        })
      });

      point = kind === 'pickup' ? est.pickup : est.drop;
    } catch (err) {
      showToast(err.message, 'error');
      return;
    }
  }

  if (kind === 'pickup') {
    state.pickupPoint = point;
  } else {
    state.dropPoint = point;
  }

  await updateBookingMapMarkersAndRoute();

  const routeBanner = document.getElementById('route-status-banner');

  if (state.pickupPoint && state.dropPoint) {
    await estimatePassengerFare();
  } else if (routeBanner) {
    routeBanner.textContent =
      `${kind === 'pickup' ? '📍 Pickup' : '🏁 Destination'} pinned in India: ${point.address}`;
  }
}

async function estimatePassengerFare() {
  const pickupAddress = document.getElementById('pickup-address').value.trim();
  const dropAddress = document.getElementById('drop-address').value.trim();
  const routeBanner = document.getElementById('route-status-banner');
  const estBanner = document.getElementById('estimate-banner');
  const distInput = document.getElementById('booking-distance-km');
  const selectedVehicle = document.getElementById('booking-vehicle-type').value;

  if (!pickupAddress || !dropAddress) {
    showToast('Enter or pin both pickup and drop locations in India.', 'error');
    return null;
  }

  try {
    const pickupPayload = await resolveLocationInput(
      pickupAddress,
      state.pickupPoint
    );

    const dropPayload = await resolveLocationInput(
      dropAddress,
      state.dropPoint
    );

    if (pickupPayload.lat && dropPayload.lat) {
      state.pickupPoint = pickupPayload;
      state.dropPoint = dropPayload;
      await updateBookingMapMarkersAndRoute();
    }

    const data = await apiFetch('/rides/estimate', {
      method: 'POST',
      body: JSON.stringify({
        pickup: pickupPayload,
        drop: dropPayload,
        distanceKm: state.routeDistanceKm
      })
    });

    state.pickupPoint = data.pickup;
    state.dropPoint = data.drop;

    await updateBookingMapMarkersAndRoute();

    if (distInput) {
      distInput.value = `${data.distanceKm}`;
    }

    if (routeBanner) {
      routeBanner.textContent =
        `🇮🇳 Route Verified in India: ${data.pickup.city} → ${data.drop.city} (${data.distanceKm} km)`;
    }

    if (estBanner) {
      if (selectedVehicle) {
        const match = data.estimates.find(
          (e) => e.vehicleType === selectedVehicle
        );

        if (match) {
          estBanner.textContent =
            `${vehicleLabel(match.vehicleType)} Estimated Fare: ₹${match.estimatedFare} (Base ₹${match.baseFare} + ₹${match.perKmRate}/km × ${data.distanceKm} km)`;
        }
      } else {
        const summary = data.estimates
          .map((e) => `${vehicleLabel(e.vehicleType)}: ₹${e.estimatedFare}`)
          .join('  |  ');

        estBanner.textContent =
          `Estimated Fares (${data.distanceKm} km): ${summary}`;
      }
    }

    return data;
  } catch (err) {
    if (distInput) distInput.value = '';

    if (routeBanner) routeBanner.textContent = err.message;

    if (estBanner) {
      estBanner.textContent =
        'Fare estimate unavailable until a valid India route is set.';
    }

    showToast(err.message, 'error');
    return null;
  }
}

function renderPassengerActiveRide(rides) {
  const container = document.getElementById('passenger-active-ride');

  const active = rides.find((r) =>
    ['requested', 'accepted', 'arriving', 'in_progress'].includes(r.status)
  );

  const unratedCompleted = !active
    ? rides.find((r) =>
        r.status === 'completed' && !(r.rating && r.rating.score)
      )
    : null;

  const targetRide = active || unratedCompleted;

  if (!targetRide) {
    container.innerHTML =
      '<div class="empty-state">No active ride right now. Book a ride across India to track it live here.</div>';
    return;
  }

  const steps = [
    'requested',
    'accepted',
    'arriving',
    'in_progress',
    'completed'
  ];

  const currentIdx = steps.indexOf(targetRide.status);

  const driverHtml = targetRide.driverId
    ? `
      <div class="driver-details-box">
        <h4>Assigned Driver Details</h4>
        <div class="item-row">
          <div>
            <strong>${targetRide.driverId.name}</strong> • 📞 ${targetRide.driverId.phone}<br/>
            <span class="muted-label">
              ${vehicleLabel(targetRide.driverProfileId?.vehicleType || targetRide.vehicleType)} •
              ${targetRide.driverProfileId?.vehicleModel || ''} (${targetRide.driverProfileId?.vehicleNumber || ''})
            </span>
          </div>
          <span class="pill-badge">★ ${targetRide.driverProfileId?.ratingAvg || '5.0'}</span>
        </div>
      </div>
    `
    : `<div class="info-banner">Searching for a nearby ${vehicleLabel(targetRide.vehicleType)} driver in India...</div>`;

  const paymentAction =
    targetRide.paymentMethod !== 'cash' &&
    targetRide.paymentStatus === 'pending' &&
    targetRide.status !== 'cancelled'
      ? `<button class="btn btn-success btn-sm" onclick="payRideDigital('${targetRide._id}')">Pay ₹${targetRide.fareAmount} via ${targetRide.paymentMethod.toUpperCase()}</button>`
      : '';

  const cancelAction = ['requested', 'accepted', 'arriving'].includes(targetRide.status)
    ? `<button class="btn btn-danger btn-sm" onclick="cancelRide('${targetRide._id}')">Cancel Ride</button>`
    : '';

  const ratingFormHtml =
    targetRide.status === 'completed' && !(targetRide.rating && targetRide.rating.score)
      ? `
      <div class="item-card">
        <strong>⭐ Rate Your Ride</strong>
        <div class="grid-2">
          <select id="rate-score-${targetRide._id}">
            <option value="5">5 ★ Excellent</option>
            <option value="4">4 ★ Good</option>
            <option value="3">3 ★ Average</option>
            <option value="2">2 ★ Poor</option>
            <option value="1">1 ★ Very Poor</option>
          </select>
          <input type="text" id="rate-review-${targetRide._id}" placeholder="Optional feedback..." />
        </div>
        <button class="btn btn-primary btn-sm" onclick="submitRideRating('${targetRide._id}')">Submit Rating</button>
      </div>
    `
      : '';

  container.innerHTML = `
    <div class="list-stack">
      <div class="item-row">
        <strong>${vehicleLabel(targetRide.vehicleType)} • ₹${targetRide.fareAmount} (${targetRide.distanceKm} km)</strong>
        <span class="status-pill status-${targetRide.status}">${targetRide.status.replace('_', ' ')}</span>
      </div>

      <div class="timeline-steps">
        ${steps.map((st, idx) =>
          `<div class="timeline-step ${idx <= currentIdx ? 'done' : ''}">${st.replace('_', ' ')}</div>`
        ).join('')}
      </div>

      <div class="item-card">
        <div><strong>Pickup:</strong> ${targetRide.pickup.address}</div>
        <div><strong>Drop:</strong> ${targetRide.drop.address}</div>
        <div class="item-row">
          <span><strong>Ride OTP:</strong> <code>${targetRide.otp}</code></span>
          <span><strong>Payment:</strong> ${targetRide.paymentMethod.toUpperCase()} (${targetRide.paymentStatus})</span>
        </div>
        <div class="muted-label">
          📍 Live Location: ${targetRide.liveLocation?.label || 'Tracking active'}
          (${targetRide.liveLocation?.lat}, ${targetRide.liveLocation?.lng})
        </div>
      </div>

      <div class="nav-banner">
        <span id="tracking-nav-eta">🧭 Leaflet Live Navigation Ready</span>
        <span class="muted-label">📍 Pickup • 🏁 Drop • ${VEHICLE_ICONS[targetRide.vehicleType] || '🚗'} Driver</span>
      </div>

      <div id="passenger-tracking-map" class="leaflet-map-box compact"></div>

      ${driverHtml}

      <div class="item-actions">
        ${paymentAction}
        ${cancelAction}
      </div>

      ${ratingFormHtml}
    </div>
  `;

  syncLiveLeafletMap(
    'tracking',
    'passenger-tracking-map',
    targetRide,
    false
  );
}

function renderPassengerHistory(rides) {
  const container = document.getElementById('passenger-ride-history');

  if (!rides.length) {
    container.innerHTML =
      '<div class="empty-state">No rides booked yet.</div>';
    return;
  }

  container.innerHTML = rides
    .map((r) => `
      <div class="item-card">
        <div class="item-row">
          <strong>${vehicleLabel(r.vehicleType)} • ₹${r.fareAmount} (${r.distanceKm} km)</strong>
          <span class="status-pill status-${r.status}">${r.status.replace('_', ' ')}</span>
        </div>
        <div>📍 ${r.pickup.address} → ${r.drop.address}</div>
        <div class="item-row muted-label">
          <span>Driver: ${r.driverId ? `${r.driverId.name} (${r.driverProfileId?.vehicleNumber || ''})` : 'Unassigned'}</span>
          <span>Payment: ${r.paymentMethod.toUpperCase()} (${r.paymentStatus})</span>
        </div>
        ${
          r.rating?.score
            ? `<div class="muted-label">Your Rating: ${'★'.repeat(r.rating.score)} ${r.rating.review || ''}</div>`
            : ''
        }
      </div>
    `)
    .join('');
}

async function loadPassengerDashboard(silent = false) {
  try {
    await refreshPublicFares();

    const data = await apiFetch('/rides/my');
    const rides = data.rides || [];

    renderPassengerActiveRide(rides);
    renderPassengerHistory(rides);
  } catch (err) {
    if (!silent) showToast(err.message, 'error');
  }
}

window.payRideDigital = async (rideId) => {
  try {
    const data = await apiFetch(`/payments/${rideId}/pay`, {
      method: 'POST'
    });

    showToast(data.message, 'success');
    loadPassengerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
};

window.cancelRide = async (rideId) => {
  try {
    await apiFetch(`/rides/${rideId}/cancel`, {
      method: 'PATCH',
      body: JSON.stringify({
        reason: 'Cancelled from dashboard'
      })
    });

    showToast('Ride cancelled.');

    if (state.user.role === 'passenger') {
      loadPassengerDashboard();
    } else {
      loadDriverDashboard();
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
};

window.submitRideRating = async (rideId) => {
  try {
    const score = document.getElementById(`rate-score-${rideId}`).value;
    const review = document.getElementById(`rate-review-${rideId}`).value;

    await apiFetch(`/rides/${rideId}/rate`, {
      method: 'POST',
      body: JSON.stringify({
        score: Number(score),
        review
      })
    });

    showToast('Thank you for rating your ride!', 'success');
    loadPassengerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
};

function setupPassengerEvents() {
  document.querySelectorAll('.nav-link').forEach((btn) => {
    btn.addEventListener('click', () => {
      setActiveNav(btn.dataset.nav);
    });
  });

  document.getElementById('home-go-book')?.addEventListener('click', () => {
    setActiveNav('book');
  });

  document.getElementById('home-go-rides')?.addEventListener('click', () => {
    setActiveNav('rides');
  });

  document.querySelectorAll('.preset-row .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.pickupPoint = null;
      state.dropPoint = null;
      state.routeDistanceKm = null;

      document.getElementById('pickup-address').value = btn.dataset.pickup;
      document.getElementById('drop-address').value = btn.dataset.drop;

      estimatePassengerFare();
    });
  });

  document.getElementById('find-pickup-map-btn').addEventListener('click', () => {
    findLocationOnMap('pickup');
  });

  document.getElementById('find-drop-map-btn').addEventListener('click', () => {
    findLocationOnMap('drop');
  });

  document.getElementById('booking-vehicle-type').addEventListener('change', () => {
    if (
      document.getElementById('pickup-address').value.trim() &&
      document.getElementById('drop-address').value.trim()
    ) {
      estimatePassengerFare();
    }
  });

  document.getElementById('map-locate-me').addEventListener('click', () => {
    if (!navigator.geolocation) {
      showToast('Browser geolocation is unavailable.', 'error');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const {
          latitude: lat,
          longitude: lng
        } = pos.coords;

        if (!isPointInIndia(lat, lng)) {
          showToast('Your GPS position appears outside India.', 'error');
          return;
        }

        const label =
          (await reverseGeocodeIndia(lat, lng)) ||
          `My GPS (${lat.toFixed(4)}, ${lng.toFixed(4)}), India`;

        state.pickupPoint = {
          address: label,
          city: label.split(',')[0].trim(),
          lat: Number(lat.toFixed(5)),
          lng: Number(lng.toFixed(5))
        };

        document.getElementById('pickup-address').value = label;

        await updateBookingMapMarkersAndRoute();

        if (
          state.dropPoint ||
          document.getElementById('drop-address').value.trim()
        ) {
          estimatePassengerFare();
        }
      },
      () => {
        showToast(
          'Unable to fetch device GPS. Pin a location on the India map instead.',
          'error'
        );
      }
    );
  });

  document.getElementById('estimate-btn').addEventListener(
    'click',
    estimatePassengerFare
  );

  document.getElementById('passenger-refresh-btn').addEventListener(
    'click',
    () => loadPassengerDashboard()
  );

  document.getElementById('book-ride-form').addEventListener('submit', async (e) => {
    e.preventDefault();

    const pickupAddress = document.getElementById('pickup-address').value.trim();
    const dropAddress = document.getElementById('drop-address').value.trim();
    const vehicleType = document.getElementById('booking-vehicle-type').value;
    const paymentMethod = document.getElementById('ride-payment-method').value;

    if (!vehicleType) {
      showToast('Please select your vehicle type (Bike, Auto, or Car).', 'error');
      return;
    }

    if (!pickupAddress || !dropAddress) {
      showToast('Please enter pickup and drop locations.', 'error');
      return;
    }

    try {
      const estimate = await estimatePassengerFare();

      if (!estimate) return;

      const selectedEstimate = estimate.estimates.find(
        (item) => item.vehicleType === vehicleType
      );

      if (!selectedEstimate) {
        showToast('Unable to calculate the selected vehicle fare.', 'error');
        return;
      }

      const accepted = window.confirm(
        `Estimated fare: ₹${selectedEstimate.estimatedFare}\nDistance: ${estimate.distanceKm} km\n\nDo you accept this fare and want to book the ride?`
      );

      if (!accepted) {
        showToast('Booking cancelled. You can change your locations or vehicle.');
        return;
      }

      const pickupPayload = await resolveLocationInput(
        pickupAddress,
        state.pickupPoint
      );

      const dropPayload = await resolveLocationInput(
        dropAddress,
        state.dropPoint
      );

      const data = await apiFetch('/rides', {
        method: 'POST',
        body: JSON.stringify({
          pickup: pickupPayload,
          drop: dropPayload,
          vehicleType,
          paymentMethod,
          distanceKm: estimate.distanceKm
        })
      });

      showToast(`Ride booked! OTP: ${data.ride.otp}`, 'success');

      setActiveNav('rides');
      loadPassengerDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

function openCashModal(ride) {
  state.pendingCashRideId = ride._id;

  document.getElementById('cash-modal-desc').textContent =
    `Passenger ${ride.passengerId?.name || ''} selected Cash payment for ${ride.pickup.city} → ${ride.drop.city}. Click below once cash is received.`;

  document.getElementById('cash-modal-amount').textContent =
    `₹${ride.fareAmount}`;

  document.getElementById('cash-modal').classList.remove('hidden');
}

function closeCashModal() {
  state.pendingCashRideId = null;
  document.getElementById('cash-modal').classList.add('hidden');
}

async function loadDriverDashboard(silent = false) {
  try {
    const [drvData, availData, myData] = await Promise.all([
      apiFetch('/drivers/me'),
      apiFetch('/rides/available'),
      apiFetch('/rides/my')
    ]);

    const driver = drvData.driver;

    state.user.driverProfile = driver;
    updateTopbarUser();

    document.getElementById('driver-today-income').textContent =
      `₹${driver.todayEarnings}`;

    document.getElementById('driver-wallet-balance').textContent =
      `₹${driver.walletBalance}`;

    document.getElementById('driver-total-trips').textContent =
      driver.totalTrips;

    document.getElementById('driver-rating-avg').textContent =
      `★ ${driver.ratingAvg}`;

    document.getElementById('driver-approval-text').textContent =
      `Account Status: ${driver.approvalStatus.toUpperCase()} • ${vehicleLabel(driver.vehicleType)} (${driver.vehicleNumber})`;

    document.getElementById('driver-vehicle-filter-badge').textContent =
      vehicleLabel(driver.vehicleType);

    const toggle = document.getElementById('driver-availability-toggle');
    const availLabel = document.getElementById('driver-availability-label');

    toggle.checked = driver.isAvailable;

    availLabel.textContent = driver.isAvailable ? 'Online' : 'Offline';

    availLabel.className =
      `status-pill ${driver.isAvailable ? 'status-online' : 'status-offline'}`;

    if (!silent) {
      document.getElementById('drv-vehicle-type').value = driver.vehicleType;
      document.getElementById('drv-vehicle-model').value = driver.vehicleModel;
      document.getElementById('drv-vehicle-number').value = driver.vehicleNumber;
      document.getElementById('drv-license-number').value = driver.licenseNumber;
    }

    const availList = document.getElementById('driver-available-rides');
    const openRides = availData.rides || [];

    if (driver.approvalStatus !== 'approved') {
      availList.innerHTML =
        `<div class="empty-state">Waiting for Admin approval (${driver.approvalStatus}).</div>`;
    } else if (!openRides.length) {
      availList.innerHTML =
        `<div class="empty-state">No open ${driver.vehicleType} requests right now.</div>`;
    } else {
      availList.innerHTML = openRides
        .map((r) => `
          <div class="item-card">
            <div class="item-row">
              <strong>${r.passengerId?.name || 'Passenger'} • ₹${r.fareAmount}</strong>
              <span class="pill-badge">${r.distanceKm} km • ${r.paymentMethod.toUpperCase()}</span>
            </div>
            <div>📍 ${r.pickup.address} → ${r.drop.address}</div>
            <div class="item-actions">
              <button class="btn btn-primary btn-sm" onclick="acceptDriverRide('${r._id}')">Accept Ride</button>
            </div>
          </div>
        `)
        .join('');
    }

    const myRides = myData.rides || [];

    const activeRide = myRides.find((r) =>
      ['accepted', 'arriving', 'in_progress'].includes(r.status)
    );

    const unpaidCashRide = myRides.find((r) =>
      r.status === 'completed' &&
      r.paymentMethod === 'cash' &&
      r.paymentStatus === 'pending'
    );

    if (
      unpaidCashRide &&
      !state.promptedCashRides.has(unpaidCashRide._id)
    ) {
      state.promptedCashRides.add(unpaidCashRide._id);
      openCashModal(unpaidCashRide);
    }

    const activeBox = document.getElementById('driver-active-ride');

    if (activeRide) {
      let nextBtn = '';

      if (activeRide.status === 'accepted') {
        nextBtn =
          `<button class="btn btn-primary btn-sm" onclick="updateRideStatus('${activeRide._id}', 'arriving')">Mark Arriving</button>`;
      } else if (activeRide.status === 'arriving') {
        nextBtn = `
          <input type="text" id="trip-otp-input" placeholder="Enter passenger OTP" style="max-width:150px" />
          <button class="btn btn-success btn-sm" onclick="startDriverRide('${activeRide._id}')">Start Trip</button>
        `;
      } else if (activeRide.status === 'in_progress') {
        nextBtn =
          `<button class="btn btn-success btn-sm" onclick="completeDriverRide('${activeRide._id}')">Complete Ride</button>`;
      }

      activeBox.innerHTML = `
        <div class="list-stack">
          <div class="item-row">
            <strong>${activeRide.passengerId?.name || 'Passenger'} (📞 ${activeRide.passengerId?.phone || ''})</strong>
            <span class="status-pill status-${activeRide.status}">${activeRide.status.replace('_', ' ')}</span>
          </div>

          <div class="item-card">
            <div><strong>Pickup:</strong> ${activeRide.pickup.address}</div>
            <div><strong>Drop:</strong> ${activeRide.drop.address}</div>
            <div class="item-row">
              <span><strong>Fare:</strong> ₹${activeRide.fareAmount} (${activeRide.paymentMethod.toUpperCase()})</span>
              <span><strong>OTP:</strong> <code>${activeRide.otp}</code></span>
            </div>
          </div>

          <div class="nav-banner">
            <span id="driver-nav-eta">🧭 Leaflet Navigation Active</span>
            <a
              class="chip-btn"
              target="_blank"
              rel="noopener noreferrer"
              href="https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${activeRide.liveLocation?.lat || activeRide.pickup.lat}%2C${activeRide.liveLocation?.lng || activeRide.pickup.lng}%3B${['accepted', 'arriving'].includes(activeRide.status) ? `${activeRide.pickup.lat}%2C${activeRide.pickup.lng}` : `${activeRide.drop.lat}%2C${activeRide.drop.lng}`}"
            >Open Turn-by-Turn</a>
          </div>

          <div id="driver-nav-map" class="leaflet-map-box compact"></div>

          <div class="item-actions">
            ${nextBtn}
            <button class="btn btn-secondary btn-sm" onclick="pingRideLocation('${activeRide._id}', '${activeRide.drop.city}')">📡 Navigate Step / Share GPS</button>
            <button class="btn btn-danger btn-sm" onclick="cancelRide('${activeRide._id}')">Cancel</button>
          </div>
        </div>
      `;

      syncLiveLeafletMap(
        'driver',
        'driver-nav-map',
        activeRide,
        true
      );
    } else if (unpaidCashRide) {
      activeBox.innerHTML = `
        <div class="item-card">
          <strong>Trip Completed — Pending Cash Confirmation</strong>
          <p class="muted-text">Collect ₹${unpaidCashRide.fareAmount} cash from ${unpaidCashRide.passengerId?.name || 'passenger'}.</p>
          <button class="btn btn-success" onclick='openCashModalById("${unpaidCashRide._id}", ${unpaidCashRide.fareAmount}, "${unpaidCashRide.pickup.city}", "${unpaidCashRide.drop.city}")'>
            💵 Confirm Cash Payment Done
          </button>
        </div>
      `;
    } else {
      activeBox.innerHTML =
        '<div class="empty-state">No active trip. Go Online and accept a ride request from the left panel.</div>';
    }

    const historyBox = document.getElementById('driver-ride-history');

    const historyRides = myRides.filter((r) =>
      ['completed', 'cancelled'].includes(r.status)
    );

    if (!historyRides.length) {
      historyBox.innerHTML =
        '<div class="empty-state">No completed or cancelled rides yet.</div>';
    } else {
      historyBox.innerHTML = historyRides
        .map((r) => `
          <div class="item-card">
            <div class="item-row">
              <strong>₹${r.fareAmount} • ${r.passengerId?.name || 'Passenger'}</strong>
              <span class="status-pill status-${r.status}">${r.status}</span>
            </div>
            <div>📍 ${r.pickup.address} → ${r.drop.address}</div>
            <div class="item-row muted-label">
              <span>Payment: ${r.paymentMethod.toUpperCase()} (${r.paymentStatus})</span>
              ${
                r.status === 'completed' &&
                r.paymentMethod === 'cash' &&
                r.paymentStatus === 'pending'
                  ? `<button class="btn btn-success btn-sm" onclick='openCashModalById("${r._id}", ${r.fareAmount}, "${r.pickup.city}", "${r.drop.city}")'>Confirm Cash</button>`
                  : ''
              }
            </div>
          </div>
        `)
        .join('');
    }
  } catch (err) {
    if (!silent) showToast(err.message, 'error');
  }
}

window.openCashModalById = (rideId, fareAmount, fromCity, toCity) => {
  openCashModal({
    _id: rideId,
    fareAmount,
    pickup: { city: fromCity },
    drop: { city: toCity },
    passengerId: { name: 'Passenger' }
  });
};

window.acceptDriverRide = async (rideId) => {
  try {
    await apiFetch(`/rides/${rideId}/accept`, {
      method: 'PATCH'
    });

    showToast('Ride accepted! Passenger can now see your details.', 'success');
    loadDriverDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
};

window.updateRideStatus = async (rideId, status) => {
  try {
    await apiFetch(`/rides/${rideId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status })
    });

    showToast(`Ride status updated to ${status.replace('_', ' ')}`, 'success');
    loadDriverDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
};

window.startDriverRide = async (rideId) => {
  const otp = document.getElementById('trip-otp-input')?.value || '';

  try {
    await apiFetch(`/rides/${rideId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: 'in_progress',
        otp
      })
    });

    showToast('Trip started!', 'success');
    loadDriverDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
};

window.completeDriverRide = async (rideId) => {
  try {
    const data = await apiFetch(`/rides/${rideId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: 'completed'
      })
    });

    showToast('Ride completed!', 'success');

    if (
      data.ride.paymentMethod === 'cash' &&
      data.ride.paymentStatus === 'pending'
    ) {
      state.promptedCashRides.add(data.ride._id);
      openCashModal(data.ride);
    }

    loadDriverDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
};

window.pingRideLocation = async (rideId, city) => {
  const sendCoords = async (lat, lng, note) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      throw new Error('Location unavailable. Please enable GPS or try again.');
    }

    if (!isPointInIndia(lat, lng)) {
      throw new Error('Selected location is outside India.');
    }

    await apiFetch(`/rides/${rideId}/location`, {
      method: 'PATCH',
      body: JSON.stringify({
        lat,
        lng,
        label: note || `Navigating near ${city} at ${new Date().toLocaleTimeString()}`
      })
    });

    showToast('Live Leaflet navigation location updated!', 'success');
    loadDriverDashboard(true);
  };

  const useRouteFallback = async () => {
    const coords = state.activeRouteCoords;

    const stepPt = coords.length > 2
      ? coords[Math.floor(coords.length / 3)]
      : null;

    if (!stepPt) {
      throw new Error('No route location available. Please enable GPS.');
    }

    await sendCoords(stepPt[0], stepPt[1]);
  };

  try {
    if (!navigator.geolocation) {
      await useRouteFallback();
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const {
            latitude: lat,
            longitude: lng
          } = pos.coords;

          if (isPointInIndia(lat, lng)) {
            await sendCoords(
              Number(lat.toFixed(5)),
              Number(lng.toFixed(5)),
              `Live GPS near ${city}`
            );
          } else {
            await useRouteFallback();
          }
        } catch (err) {
          showToast(err.message, 'error');
        }
      },
      async () => {
        try {
          await useRouteFallback();
        } catch (err) {
          showToast(err.message, 'error');
        }
      },
      { timeout: 3500 }
    );
  } catch (err) {
    showToast(err.message, 'error');
  }
};

function setupDriverEvents() {
  document.getElementById('driver-refresh-btn').addEventListener(
    'click',
    () => loadDriverDashboard()
  );

  document.getElementById('driver-availability-toggle').addEventListener(
    'change',
    async (e) => {
      try {
        await apiFetch('/drivers/availability', {
          method: 'PATCH',
          body: JSON.stringify({
            isAvailable: e.target.checked
          })
        });

        showToast(
          e.target.checked ? 'You are now Online!' : 'You are now Offline.',
          'success'
        );

        loadDriverDashboard();
      } catch (err) {
        e.target.checked = !e.target.checked;
        showToast(err.message, 'error');
      }
    }
  );

  document.getElementById('driver-profile-form').addEventListener(
    'submit',
    async (e) => {
      e.preventDefault();

      try {
        await apiFetch('/drivers/me', {
          method: 'PUT',
          body: JSON.stringify({
            vehicleType: document.getElementById('drv-vehicle-type').value,
            vehicleModel: document.getElementById('drv-vehicle-model').value,
            vehicleNumber: document.getElementById('drv-vehicle-number').value,
            licenseNumber: document.getElementById('drv-license-number').value
          })
        });

        showToast('Vehicle profile updated!', 'success');
        loadDriverDashboard();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  );

  document.getElementById('cash-modal-cancel').addEventListener(
    'click',
    closeCashModal
  );

  document.getElementById('cash-modal-confirm').addEventListener(
    'click',
    async () => {
      if (!state.pendingCashRideId) return;

      try {
        const data = await apiFetch(
          `/payments/${state.pendingCashRideId}/confirm-cash`,
          { method: 'POST' }
        );

        closeCashModal();
        showToast(data.message, 'success');
        loadDriverDashboard();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  );
}

async function loadAdminDashboard() {
  try {
    const [
      overviewData,
      driversData,
      faresData,
      usersData,
      ridesData
    ] = await Promise.all([
      apiFetch('/admin/overview'),
      apiFetch(`/admin/drivers${state.driverFilter !== 'all' ? `?status=${state.driverFilter}` : ''}`),
      apiFetch('/admin/fares'),
      apiFetch('/admin/users'),
      apiFetch('/admin/rides')
    ]);

    const s = overviewData.stats;

    document.getElementById('adm-total-users').textContent = s.totalUsers;
    document.getElementById('adm-total-drivers').textContent = s.totalDrivers;
    document.getElementById('adm-pending-drivers').textContent = s.pendingDrivers;
    document.getElementById('adm-total-rides').textContent = s.totalRides;
    document.getElementById('adm-total-revenue').textContent = `₹${s.totalRevenue}`;

    const driversEl = document.getElementById('admin-drivers-list');
    const drivers = driversData.drivers || [];

    if (!drivers.length) {
      driversEl.innerHTML =
        '<div class="empty-state">No driver accounts found for this filter.</div>';
    } else {
      driversEl.innerHTML = drivers
        .map((d) => `
          <div class="item-card">
            <div class="item-row">
              <div>
                <strong>${d.userId?.name || 'Driver'}</strong> (${d.userId?.email || ''})<br/>
                <span class="muted-label">${vehicleLabel(d.vehicleType)} • ${d.vehicleModel} • ${d.vehicleNumber} • License: ${d.licenseNumber}</span>
              </div>
              <span class="status-pill status-${d.approvalStatus}">${d.approvalStatus}</span>
            </div>
            <div class="item-row muted-label">
              <span>Today's Earnings: ₹${d.todayEarnings} | Wallet: ₹${d.walletBalance} | Trips: ${d.totalTrips}</span>
              <div class="item-actions">
                ${
                  d.approvalStatus !== 'approved'
                    ? `<button class="btn btn-success btn-sm" onclick="adminSetDriverStatus('${d._id}', 'approved')">Approve</button>`
                    : ''
                }
                ${
                  d.approvalStatus !== 'rejected'
                    ? `<button class="btn btn-warning btn-sm" onclick="adminSetDriverStatus('${d._id}', 'rejected')">Reject</button>`
                    : ''
                }
                ${
                  d.approvalStatus !== 'suspended'
                    ? `<button class="btn btn-secondary btn-sm" onclick="adminSetDriverStatus('${d._id}', 'suspended')">Suspend</button>`
                    : ''
                }
                <button class="btn btn-danger btn-sm" onclick="adminDeleteDriver('${d._id}')">Delete</button>
              </div>
            </div>
          </div>
        `)
        .join('');
    }

    const faresEl = document.getElementById('admin-fares-grid');

    faresEl.innerHTML = (faresData.fares || [])
      .map((f) => `
        <div class="item-card">
          <h4>${vehicleLabel(f.vehicleType)}</h4>
          <label>
            Base Fare (₹)
            <input type="number" min="0" id="fare-base-${f.vehicleType}" value="${f.baseFare}" />
          </label>
          <label>
            Rate Per Km (₹/km)
            <input type="number" min="1" id="fare-km-${f.vehicleType}" value="${f.perKmRate}" />
          </label>
          <label>
            Minimum Fare (₹)
            <input type="number" min="0" id="fare-min-${f.vehicleType}" value="${f.minimumFare}" />
          </label>
          <button class="btn btn-primary btn-sm" onclick="adminSaveFare('${f.vehicleType}')">
            Save ${f.vehicleType.toUpperCase()} Rate
          </button>
        </div>
      `)
      .join('');

    const usersEl = document.getElementById('admin-users-list');

    usersEl.innerHTML = (usersData.users || [])
      .map((u) => `
        <div class="item-card">
          <div class="item-row">
            <div>
              <strong>${u.name}</strong> (${u.email}) • 📞 ${u.phone}<br/>
              <span class="muted-label">Role: ${u.role.toUpperCase()}</span>
            </div>
            <div class="item-actions">
              <span class="status-pill ${u.isActive ? 'status-approved' : 'status-suspended'}">
                ${u.isActive ? 'Active' : 'Inactive'}
              </span>
              ${
                u.role !== 'admin'
                  ? `<button class="btn btn-secondary btn-sm" onclick="adminToggleUser('${u._id}')">${u.isActive ? 'Deactivate' : 'Activate'}</button>`
                  : ''
              }
            </div>
          </div>
        </div>
      `)
      .join('');

    const ridesEl = document.getElementById('admin-rides-list');
    const rides = ridesData.rides || [];

    ridesEl.innerHTML = rides.length
      ? rides.map((r) => `
          <div class="item-card">
            <div class="item-row">
              <strong>${vehicleLabel(r.vehicleType)} • ₹${r.fareAmount} (${r.distanceKm} km)</strong>
              <span class="status-pill status-${r.status}">${r.status.replace('_', ' ')}</span>
            </div>
            <div>📍 ${r.pickup.address} → ${r.drop.address}</div>
            <div class="item-row muted-label">
              <span>Passenger: ${r.passengerId?.name || 'N/A'} | Driver: ${r.driverId?.name || 'Pending'}</span>
              <span>Payment: ${r.paymentMethod.toUpperCase()} (${r.paymentStatus})</span>
            </div>
          </div>
        `).join('')
      : '<div class="empty-state">No rides created yet.</div>';
  } catch (err) {
    showToast(err.message, 'error');
  }
}

window.adminSetDriverStatus = async (driverId, approvalStatus) => {
  try {
    await apiFetch(`/admin/drivers/${driverId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ approvalStatus })
    });

    showToast(`Driver status updated to ${approvalStatus}.`, 'success');
    loadAdminDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
};

window.adminDeleteDriver = async (driverId) => {
  try {
    await apiFetch(`/admin/drivers/${driverId}`, {
      method: 'DELETE'
    });

    showToast('Driver account removed.');
    loadAdminDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
};

window.adminSaveFare = async (vehicleType) => {
  try {
    const baseFare = Number(
      document.getElementById(`fare-base-${vehicleType}`).value
    );

    const perKmRate = Number(
      document.getElementById(`fare-km-${vehicleType}`).value
    );

    const minimumFare = Number(
      document.getElementById(`fare-min-${vehicleType}`).value
    );

    await apiFetch(`/admin/fares/${vehicleType}`, {
      method: 'PUT',
      body: JSON.stringify({
        baseFare,
        perKmRate,
        minimumFare
      })
    });

    showToast(`Updated ${vehicleType.toUpperCase()} fare rates!`, 'success');
    loadAdminDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
};

window.adminToggleUser = async (userId) => {
  try {
    await apiFetch(`/admin/users/${userId}/toggle`, {
      method: 'PATCH'
    });

    showToast('User status updated.');
    loadAdminDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
};

function setupAdminEvents() {
  document.getElementById('admin-refresh-btn').addEventListener(
    'click',
    loadAdminDashboard
  );

  document.querySelectorAll('.admin-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.adminTab = btn.dataset.tab;

      document.querySelectorAll('.admin-tab-btn').forEach((b) => {
        b.classList.remove('active', 'btn-primary');
        b.classList.add('btn-secondary');
      });

      btn.classList.add('active', 'btn-primary');
      btn.classList.remove('btn-secondary');

      document.querySelectorAll('.admin-tab-panel').forEach((p) => {
        p.classList.add('hidden');
      });

      document.getElementById(`admin-tab-${state.adminTab}`).classList.remove('hidden');
    });
  });

  document.querySelectorAll('[data-drv-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.driverFilter = btn.dataset.drvFilter;

      document.querySelectorAll('[data-drv-filter]').forEach((b) => {
        b.classList.remove('active');
      });

      btn.classList.add('active');
      loadAdminDashboard();
    });
  });
}

async function initApp() {
  setupAuthEvents();
  setupPassengerEvents();
  setupDriverEvents();
  setupAdminEvents();

  if (state.token) {
    try {
      const data = await apiFetch('/auth/me');
      state.user = data.user;
    } catch (err) {
      state.token = '';
      state.user = null;
      localStorage.removeItem('ridenow_token');
    }
  }

  switchMainView();
}

initApp();

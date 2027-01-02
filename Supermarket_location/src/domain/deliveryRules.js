// Seed supermarket branches (replace with DB table in production)
export const BRANCHES = [
  { id: "br-01", name: "Alkapuri Fresh Mart", lat: 22.3107, lng: 73.1726, radiusKm: 5, isActive: true },
  { id: "br-02", name: "Gotri Green Market", lat: 22.3238, lng: 73.1362, radiusKm: 4, isActive: true },
  { id: "br-03", name: "Manjalpur Daily Needs", lat: 22.2752, lng: 73.1947, radiusKm: 4.5, isActive: true },
  { id: "br-04", name: "Old City (Maintenance)", lat: 22.3008, lng: 73.2043, radiusKm: 3, isActive: false }
];

export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371; // Earth radius in km
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

export function evaluateDelivery(customerLat, customerLng, branches = BRANCHES) {
  const active = branches.filter((b) => b.isActive);
  if (active.length === 0) {
    return { status: "NO_ACTIVE_BRANCHES", eligible: false, nearest: null, branches: [] };
  }

  const evaluated = active
    .map((branch) => {
      const distanceKm = haversineKm(customerLat, customerLng, branch.lat, branch.lng);
      const inRange = distanceKm <= branch.radiusKm;
      return { ...branch, distanceKm, inRange, overByKm: inRange ? 0 : Number((distanceKm - branch.radiusKm).toFixed(2)) };
    })
    .sort((a, b) => {
      // Eligible first, then shortest distance, then branch id tie-breaker
      if (a.inRange !== b.inRange) return a.inRange ? -1 : 1;
      if (a.distanceKm !== b.distanceKm) return a.distanceKm - b.distanceKm;
      return a.id.localeCompare(b.id);
    });

  const best = evaluated[0];
  return {
    status: best.inRange ? "IN_RANGE" : "OUT_OF_RANGE",
    eligible: best.inRange,
    nearest: best,
    branches: evaluated
  };
}

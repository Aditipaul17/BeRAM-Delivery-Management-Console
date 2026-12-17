const EARTH_RADIUS_KM = 6371;

function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

/**
 * Great-circle Haversine distance between two coordinates in kilometers.
 */
function haversineDistanceKm(lat1, lng1, lat2, lng2) {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Moves a rider from (currentLat, currentLng) toward (targetLat, targetLng)
 * by up to stepKm. Snaps directly to the target once within stepKm.
 */
function stepTowards(currentLat, currentLng, targetLat, targetLng, stepKm) {
  const distanceKm = haversineDistanceKm(currentLat, currentLng, targetLat, targetLng);
  if (distanceKm <= stepKm || distanceKm < 0.005) {
    return {
      lat: targetLat,
      lng: targetLng,
      arrived: true,
      remainingKm: 0,
    };
  }

  const ratio = stepKm / distanceKm;
  const nextLat = currentLat + (targetLat - currentLat) * ratio;
  const nextLng = currentLng + (targetLng - currentLng) * ratio;

  return {
    lat: Number(nextLat.toFixed(6)),
    lng: Number(nextLng.toFixed(6)),
    arrived: false,
    remainingKm: Number((distanceKm - stepKm).toFixed(3)),
  };
}

module.exports = {
  haversineDistanceKm,
  stepTowards,
};

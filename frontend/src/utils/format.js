export function formatOrderCode(id) {
  return `ORD-${String(id).padStart(4, '0')}`;
}

export function formatCurrency(amount) {
  const num = Number(amount || 0);
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export function formatTimeShort(dateStr) {
  if (!dateStr) return '--:--';
  const d = new Date(dateStr);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatElapsed(dateStr) {
  if (!dateStr) return '00:00';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${String(hrs).padStart(2, '0')}:${String(remMins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function estimateEtaMinutes(order) {
  if (!order) return null;
  if (order.status === 'delivered') return 'Delivered';
  if (order.status === 'cancelled') return 'Cancelled';
  if (order.status === 'placed' || order.status === 'accepted') return 'Awaiting rider';

  const hasRider = Number.isFinite(order.rider_lat) && Number.isFinite(order.rider_lng);
  if (!hasRider) return 'Calculating...';

  let remainingKm = 0;
  if (order.status === 'rider_assigned') {
    remainingKm =
      haversineKm(order.rider_lat, order.rider_lng, order.store_lat, order.store_lng) +
      haversineKm(order.store_lat, order.store_lng, order.customer_lat, order.customer_lng);
  } else if (order.status === 'picked_up') {
    remainingKm = haversineKm(
      order.rider_lat,
      order.rider_lng,
      order.customer_lat,
      order.customer_lng
    );
  }

  // Matches server simulation speed (~0.25 km/sec demo pace or realistic min display)
  const mins = Math.max(1, Math.round(remainingKm * 2.5));
  return `${mins} min left`;
}

export function getDisplayChip(status) {
  switch (status) {
    case 'rider_assigned':
    case 'picked_up':
      return {
        label: 'On Route',
        variant: 'green',
      };
    case 'delivered':
      return {
        label: 'Delivered',
        variant: 'green',
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        variant: 'red',
      };
    case 'placed':
    case 'accepted':
    default:
      return {
        label: 'Waiting',
        variant: 'red',
      };
  }
}

export const ORDER_STAGE_STEPS = [
  { key: 'placed', label: 'Placed' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'rider_assigned', label: 'Assigned' },
  { key: 'picked_up', label: 'Picked Up' },
  { key: 'delivered', label: 'Delivered' },
];

export const ACTIVE_ORDER_STATUSES = ['placed', 'accepted', 'rider_assigned', 'picked_up'];

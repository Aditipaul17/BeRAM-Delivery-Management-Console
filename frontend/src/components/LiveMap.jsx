import React, { useEffect, useMemo } from 'react';
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Polyline,
  useMap,
} from 'react-leaflet';
import L from 'leaflet';

const DEFAULT_CENTER = [21.1458, 79.0882]; // Nagpur city center

function createStoreIcon(label = 'S') {
  return L.divIcon({
    className: 'custom-store-marker',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:#1E203E;color:#FFFFFF;border:2.5px solid #FFFFFF;box-shadow:0 3px 10px rgba(30,32,62,0.35);font-size:11px;font-weight:700;">${label}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function createCustomerIcon() {
  return L.divIcon({
    className: 'custom-customer-marker',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:9999px;background:#10B981;color:#FFFFFF;border:2.5px solid #FFFFFF;box-shadow:0 3px 10px rgba(16,185,129,0.4);font-size:11px;font-weight:700;">C</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

function createRiderIcon(isSelected = false, isActive = false) {
  const bg = isSelected ? '#E8556D' : isActive ? '#E8556D' : '#64748B';
  const pulse = isActive || isSelected
    ? `<span class="rider-pulse-ring" style="position:absolute;inset:0;border-radius:9999px;background:${bg};opacity:0.45;"></span>`
    : '';
  return L.divIcon({
    className: 'custom-rider-marker',
    html: `<div style="position:relative;width:32px;height:32px;display:flex;align-items:center;justify-content:center;">
      ${pulse}
      <div style="position:relative;z-index:2;width:26px;height:26px;border-radius:9999px;background:${bg};color:#fff;border:2.5px solid #fff;box-shadow:0 4px 12px rgba(232,85,109,0.45);display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;">
        R
      </div>
    </div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}

function MapViewportSync({ focusKey, points }) {
  const map = useMap();

  useEffect(() => {
    if (!points || points.length === 0) return;
    if (points.length === 1) {
      map.setView(points[0], 14, { animate: true });
      return;
    }
    const bounds = L.latLngBounds(points);
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [38, 38], maxZoom: 15, animate: true });
    }
    // Only refit when selection/mode key changes so 1s ticks don't hijack pan/zoom
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, map]);

  return null;
}

/**
 * Reusable Leaflet map supporting:
 * 1) Order Route view (single order: store -> rider -> customer with coral polyline)
 * 2) Fleet Tracking view (all stores + all riders; clicking rider opens their orders)
 */
export default function LiveMap({
  order = null,
  stores = [],
  riders = [],
  selectedRiderId = null,
  onSelectRider = null,
  heightClass = 'h-72',
}) {
  const storeIcon = useMemo(() => createStoreIcon('S'), []);
  const customerIcon = useMemo(() => createCustomerIcon(), []);

  const routeCoordinates = useMemo(() => {
    if (!order) return [];
    const pts = [];
    const hasRider = Number.isFinite(order.rider_lat) && Number.isFinite(order.rider_lng);

    if (order.status === 'rider_assigned' && hasRider) {
      pts.push([order.rider_lat, order.rider_lng]);
      pts.push([order.store_lat, order.store_lng]);
      pts.push([order.customer_lat, order.customer_lng]);
    } else if (order.status === 'picked_up' && hasRider) {
      pts.push([order.rider_lat, order.rider_lng]);
      pts.push([order.customer_lat, order.customer_lng]);
    } else {
      pts.push([order.store_lat, order.store_lng]);
      pts.push([order.customer_lat, order.customer_lng]);
    }
    return pts;
  }, [order]);

  const viewportPoints = useMemo(() => {
    if (order) {
      const pts = [
        [order.store_lat, order.store_lng],
        [order.customer_lat, order.customer_lng],
      ];
      if (Number.isFinite(order.rider_lat) && Number.isFinite(order.rider_lng)) {
        pts.push([order.rider_lat, order.rider_lng]);
      }
      return pts;
    }

    const pts = [
      ...stores.map((s) => [s.lat, s.lng]),
      ...riders.map((r) => [r.lat, r.lng]),
    ];
    return pts.length > 0 ? pts : [DEFAULT_CENTER];
  }, [order, stores, riders]);

  const focusKey = order
    ? `order-${order.id}-${order.status}`
    : `fleet-${stores.length}-${riders.length}-${selectedRiderId || 'all'}`;

  return (
    <div className={`relative w-full overflow-hidden rounded-2xl border border-lavender-200 ${heightClass}`}>
      <MapContainer
        center={viewportPoints[0] || DEFAULT_CENTER}
        zoom={13}
        className="h-full w-full"
        scrollWheelZoom
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MapViewportSync focusKey={focusKey} points={viewportPoints} />

        {/* Single Order Mode */}
        {order && (
          <>
            <Marker position={[order.store_lat, order.store_lng]} icon={storeIcon}>
              <Popup>
                <div className="text-xs">
                  <p className="font-semibold">{order.store_name}</p>
                  <p className="text-slate-500">Pickup Store</p>
                </div>
              </Popup>
            </Marker>

            <Marker position={[order.customer_lat, order.customer_lng]} icon={customerIcon}>
              <Popup>
                <div className="text-xs">
                  <p className="font-semibold">Customer Drop-off</p>
                  <p className="text-slate-500">
                    {Number(order.customer_lat).toFixed(4)}, {Number(order.customer_lng).toFixed(4)}
                  </p>
                </div>
              </Popup>
            </Marker>

            {Number.isFinite(order.rider_lat) && Number.isFinite(order.rider_lng) && (
              <Marker
                position={[order.rider_lat, order.rider_lng]}
                icon={createRiderIcon(true, true)}
              >
                <Popup>
                  <div className="text-xs">
                    <p className="font-semibold">{order.rider_name || `Rider #${order.rider_id}`}</p>
                    <p className="text-slate-500">Live Rider Position</p>
                  </div>
                </Popup>
              </Marker>
            )}

            {routeCoordinates.length >= 2 && (
              <Polyline
                positions={routeCoordinates}
                pathOptions={{
                  color: '#E8556D',
                  weight: 4,
                  opacity: 0.9,
                  dashArray: order.status === 'placed' || order.status === 'accepted' ? '8 8' : undefined,
                }}
              />
            )}
          </>
        )}

        {/* Fleet Tracking Mode */}
        {!order &&
          stores.map((store) => (
            <Marker key={`store-${store.id}`} position={[store.lat, store.lng]} icon={storeIcon}>
              <Popup>
                <div className="text-xs">
                  <p className="font-semibold">{store.name}</p>
                  <p className="text-slate-500">Store Hub #{store.id}</p>
                </div>
              </Popup>
            </Marker>
          ))}

        {!order &&
          riders.map((rider) => {
            const isSelected = selectedRiderId === rider.id;
            const hasActive = (rider.active_orders_count || 0) > 0;
            return (
              <Marker
                key={`rider-${rider.id}`}
                position={[rider.lat, rider.lng]}
                icon={createRiderIcon(isSelected, hasActive)}
                eventHandlers={{
                  click: () => {
                    if (onSelectRider) onSelectRider(rider);
                  },
                }}
              >
                <Popup>
                  <div className="text-xs">
                    <p className="font-semibold">{rider.name}</p>
                    <p className="text-slate-500">
                      Active orders: {rider.active_orders_count || 0} / 2
                    </p>
                  </div>
                </Popup>
              </Marker>
            );
          })}
      </MapContainer>
    </div>
  );
}

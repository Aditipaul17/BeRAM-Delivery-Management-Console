import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Bike, LogOut, Wifi, WifiOff, RefreshCw, MapPin } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api, createSocketConnection } from '../api/client';
import OrderCard from '../components/OrderCard';
import LiveMap from '../components/LiveMap';
import { RouteChip, ExactStatusPill } from '../components/StatusBadge';
import {
  formatOrderCode,
  formatCurrency,
  estimateEtaMinutes,
  ACTIVE_ORDER_STATUSES,
} from '../utils/format';

export default function RiderDashboard() {
  const { user, token, logout } = useAuth();
  const [profile, setProfile] = useState(null);
  const [orders, setOrders] = useState([]);
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchRiderData = useCallback(async () => {
    try {
      const [profileRes, ordersRes] = await Promise.all([
        api.getRiderProfile(),
        api.getRiderOrders(),
      ]);
      setProfile(profileRes.rider);
      setOrders(ordersRes.orders || []);
      setSelectedOrderId((prev) => {
        if (prev && ordersRes.orders?.some((o) => o.id === prev)) return prev;
        const firstActive = ordersRes.orders?.find((o) =>
          ACTIVE_ORDER_STATUSES.includes(o.status)
        );
        return firstActive?.id || ordersRes.orders?.[0]?.id || null;
      });
    } catch (err) {
      if (err.status === 401) {
        logout();
      } else {
        setError(err.message || 'Failed to load rider orders');
      }
    } finally {
      setLoading(false);
    }
  }, [logout]);

  useEffect(() => {
    fetchRiderData();
  }, [fetchRiderData]);

  useEffect(() => {
    if (!token) return undefined;
    const socket = createSocketConnection(token);
    socket.on('connect', () => setSocketConnected(true));
    socket.on('disconnect', () => setSocketConnected(false));

    socket.on('order:updated', (updatedOrder) => {
      setOrders((prev) => {
        const exists = prev.some((o) => o.id === updatedOrder.id);
        if (!exists) return [updatedOrder, ...prev];
        return prev.map((o) => (o.id === updatedOrder.id ? updatedOrder : o));
      });
      api.getRiderProfile().then((res) => setProfile(res.rider)).catch(() => {});
    });

    socket.on('rider:location', (loc) => {
      setProfile((prev) =>
        prev && prev.id === loc.id
          ? {
              ...prev,
              lat: loc.lat,
              lng: loc.lng,
              is_available: loc.is_available,
              active_orders_count: loc.active_orders_count,
            }
          : prev
      );
      setOrders((prev) =>
        prev.map((o) =>
          ACTIVE_ORDER_STATUSES.includes(o.status)
            ? { ...o, rider_lat: loc.lat, rider_lng: loc.lng }
            : o
        )
      );
    });

    return () => {
      socket.disconnect();
    };
  }, [token]);

  useEffect(() => {
    const id = setInterval(fetchRiderData, socketConnected ? 15000 : 4000);
    return () => clearInterval(id);
  }, [socketConnected, fetchRiderData]);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) || null,
    [orders, selectedOrderId]
  );

  const activeOrdersCount = orders.filter((o) =>
    ['rider_assigned', 'picked_up'].includes(o.status)
  ).length;

  return (
    <div className="min-h-screen bg-[#F4F4FA] p-4 lg:p-6">
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Top Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-white p-4 shadow-soft">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-coral-500 text-white shadow-coral">
              <Bike className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold text-slate-900">
                {profile?.name || user?.name} — Rider Console
              </h1>
              <p className="text-xs text-slate-400">
                {profile
                  ? `GPS: ${Number(profile.lat).toFixed(4)}, ${Number(profile.lng).toFixed(4)}`
                  : user?.email}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-xl bg-coral-50 px-3 py-1.5 text-xs font-bold text-coral-600">
              Active Load: {activeOrdersCount} / 2
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                socketConnected
                  ? 'bg-emerald-50 text-emerald-600'
                  : 'bg-amber-50 text-amber-600'
              }`}
            >
              {socketConnected ? (
                <>
                  <Wifi className="h-3.5 w-3.5" /> Live
                </>
              ) : (
                <>
                  <WifiOff className="h-3.5 w-3.5" /> Polling
                </>
              )}
            </span>
            <button
              type="button"
              onClick={fetchRiderData}
              className="rounded-xl border border-lavender-200 p-2 text-slate-500 hover:text-coral-500"
              title="Refresh"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-lavender-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-lavender-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </header>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-600">
            {error}
          </div>
        )}

        {loading ? (
          <div className="rounded-2xl bg-white p-10 text-center text-sm text-slate-400 shadow-soft">
            Loading your assigned orders...
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left: Rider's Orders */}
            <div className="space-y-3 lg:col-span-5">
              <h2 className="font-display text-sm font-bold text-slate-800">
                My Assigned & Completed Orders ({orders.length})
              </h2>
              {orders.length === 0 ? (
                <div className="rounded-2xl bg-white p-8 text-center text-xs text-slate-400 shadow-soft">
                  You have no assigned orders yet. Stay online for automatic dispatch!
                </div>
              ) : (
                <div className="grid max-h-[640px] grid-cols-1 gap-3 overflow-y-auto pr-1">
                  {orders.map((order) => (
                    <OrderCard
                      key={order.id}
                      order={order}
                      selected={selectedOrderId === order.id}
                      onClick={() => setSelectedOrderId(order.id)}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Right: Selected Order Live Route */}
            <div className="lg:col-span-7">
              {selectedOrder ? (
                <div className="space-y-4 rounded-2xl bg-white p-5 shadow-soft">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-lavender-200 pb-3">
                    <div className="flex items-center gap-2.5">
                      <h3 className="font-display text-lg font-bold text-slate-900">
                        {formatOrderCode(selectedOrder.id)}
                      </h3>
                      <RouteChip status={selectedOrder.status} />
                      <ExactStatusPill status={selectedOrder.status} />
                    </div>
                    <span className="text-sm font-bold text-coral-600">
                      {formatCurrency(selectedOrder.amount)}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-xl bg-lavender-50 p-3">
                      <p className="text-[11px] font-medium text-slate-400">Pickup Store</p>
                      <p className="mt-0.5 text-xs font-semibold text-slate-800">
                        {selectedOrder.store_name}
                      </p>
                    </div>
                    <div className="rounded-xl bg-lavender-50 p-3">
                      <p className="text-[11px] font-medium text-slate-400">Status & ETA</p>
                      <p className="mt-0.5 text-xs font-semibold text-coral-600">
                        {estimateEtaMinutes(selectedOrder)}
                      </p>
                    </div>
                  </div>

                  <LiveMap order={selectedOrder} heightClass="h-80" />
                </div>
              ) : (
                <div className="flex h-80 flex-col items-center justify-center rounded-2xl bg-white p-8 text-center shadow-soft">
                  <MapPin className="mb-2 h-8 w-8 text-coral-400" />
                  <p className="text-sm font-semibold text-slate-700">
                    Select an order to view navigation
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

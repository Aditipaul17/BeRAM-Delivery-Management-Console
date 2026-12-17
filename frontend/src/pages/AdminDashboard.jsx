import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Search,
  Menu,
  Wifi,
  WifiOff,
  Columns3,
  LayoutGrid,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api, createSocketConnection } from '../api/client';
import Sidebar from '../components/Sidebar';
import OrderCard from '../components/OrderCard';
import OrderDetailPanel from '../components/OrderDetailPanel';
import RiderDetailPanel from '../components/RiderDetailPanel';
import OrderKanbanBoard from '../components/OrderKanbanBoard';
import LiveMap from '../components/LiveMap';
import ReportsView from '../components/ReportsView';
import CreateOrderModal from '../components/CreateOrderModal';
import { ACTIVE_ORDER_STATUSES } from '../utils/format';

export default function AdminDashboard() {
  const { user, token, logout } = useAuth();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [orders, setOrders] = useState([]);
  const [riders, setRiders] = useState([]);
  const [stores, setStores] = useState([]);
  const [stats, setStats] = useState(null);

  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [selectedRiderId, setSelectedRiderId] = useState(null);

  const [filterChip, setFilterChip] = useState('active'); // active | inactive | all
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [dashboardMode, setDashboardMode] = useState('split'); // split | kanban

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [toast, setToast] = useState(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [loading, setLoading] = useState(true);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3500);
  }, []);

  const fetchAllData = useCallback(async () => {
    try {
      const [ordersRes, ridersRes, storesRes, statsRes] = await Promise.all([
        api.getOrders(),
        api.getRiders(),
        api.getStores(),
        api.getStats(),
      ]);
      setOrders(ordersRes.orders || []);
      setRiders(ridersRes.riders || []);
      setStores(storesRes.stores || []);
      setStats(statsRes);

      setSelectedOrderId((prev) => {
        if (prev && ordersRes.orders?.some((o) => o.id === prev)) return prev;
        const firstActive = ordersRes.orders?.find((o) =>
          ACTIVE_ORDER_STATUSES.includes(o.status)
        );
        return firstActive?.id || ordersRes.orders?.[0]?.id || null;
      });

      setSelectedRiderId((prev) => {
        if (prev && ridersRes.riders?.some((r) => r.id === prev)) return prev;
        return ridersRes.riders?.[0]?.id || null;
      });
    } catch (err) {
      if (err.status === 401) {
        logout();
      } else {
        showToast(err.message || 'Failed to refresh data', 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [logout, showToast]);

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  // Real-time Socket.IO connection + polling fallback
  useEffect(() => {
    if (!token) return undefined;
    const socket = createSocketConnection(token);

    socket.on('connect', () => setSocketConnected(true));
    socket.on('disconnect', () => setSocketConnected(false));

    socket.on('order:created', (newOrder) => {
      setOrders((prev) => {
        if (prev.some((o) => o.id === newOrder.id)) return prev;
        return [newOrder, ...prev];
      });
      api.getStats().then(setStats).catch(() => {});
    });

    socket.on('order:updated', (updatedOrder) => {
      setOrders((prev) => {
        const exists = prev.some((o) => o.id === updatedOrder.id);
        if (!exists) return [updatedOrder, ...prev];
        return prev.map((o) => (o.id === updatedOrder.id ? updatedOrder : o));
      });
      api.getRiders().then((res) => setRiders(res.riders || [])).catch(() => {});
      api.getStats().then(setStats).catch(() => {});
    });

    socket.on('rider:location', (loc) => {
      setRiders((prev) =>
        prev.map((r) =>
          r.id === loc.id
            ? {
                ...r,
                lat: loc.lat,
                lng: loc.lng,
                is_available: loc.is_available,
                active_orders_count: loc.active_orders_count,
              }
            : r
        )
      );
      setOrders((prev) =>
        prev.map((o) =>
          o.rider_id === loc.id && ACTIVE_ORDER_STATUSES.includes(o.status)
            ? { ...o, rider_lat: loc.lat, rider_lng: loc.lng }
            : o
        )
      );
    });

    socket.on('rider:updated', (updatedRider) => {
      setRiders((prev) =>
        prev.map((r) => (r.id === updatedRider.id ? { ...r, ...updatedRider } : r))
      );
    });

    return () => {
      socket.disconnect();
    };
  }, [token]);

  // Polling fallback (every 5s when socket disconnected, or 15s soft sync)
  useEffect(() => {
    const intervalMs = socketConnected ? 15000 : 4000;
    const id = setInterval(() => {
      fetchAllData();
    }, intervalMs);
    return () => clearInterval(id);
  }, [socketConnected, fetchAllData]);

  // Actions
  async function handleAcceptOrder(orderId) {
    setActionLoadingId(orderId);
    try {
      const res = await api.acceptOrder(orderId);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      const msg = res.order.rider_name
        ? `Order #${orderId} accepted & assigned to ${res.order.rider_name}`
        : `Order #${orderId} accepted (queued for next free rider)`;
      showToast(msg, 'success');
      fetchAllData();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setActionLoadingId(null);
    }
  }

  async function handleCancelOrder(orderId) {
    setActionLoadingId(orderId);
    try {
      const res = await api.cancelOrder(orderId);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      showToast(`Order #${orderId} cancelled`, 'success');
      fetchAllData();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setActionLoadingId(null);
    }
  }

  async function handleCreateOrder(payload) {
    const res = await api.createOrder(payload);
    setOrders((prev) => [res.order, ...prev]);
    setSelectedOrderId(res.order.id);
    setActiveTab('orders');
    showToast(`Order #${res.order.id} placed`, 'success');
    fetchAllData();
  }

  // Computed counts and filtered lists
  const activeOrdersList = useMemo(
    () => orders.filter((o) => ACTIVE_ORDER_STATUSES.includes(o.status)),
    [orders]
  );
  const inactiveOrdersList = useMemo(
    () => orders.filter((o) => !ACTIVE_ORDER_STATUSES.includes(o.status)),
    [orders]
  );

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (filterChip === 'active' && !ACTIVE_ORDER_STATUSES.includes(o.status)) return false;
      if (filterChip === 'inactive' && ACTIVE_ORDER_STATUSES.includes(o.status)) return false;
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchId = `ord-${String(o.id).padStart(4, '0')}`.includes(q) || String(o.id).includes(q);
        const matchStore = (o.store_name || '').toLowerCase().includes(q);
        const matchRider = (o.rider_name || '').toLowerCase().includes(q);
        if (!matchId && !matchStore && !matchRider) return false;
      }
      return true;
    });
  }, [orders, filterChip, statusFilter, searchQuery]);

  const filteredRiders = useMemo(() => {
    return riders.filter((r) => {
      const hasActive = (r.active_orders_count || 0) > 0;
      if (filterChip === 'active' && !hasActive) return false;
      if (filterChip === 'inactive' && hasActive) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        if (!r.name.toLowerCase().includes(q) && !r.email.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [riders, filterChip, searchQuery]);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) || null,
    [orders, selectedOrderId]
  );

  const selectedRider = useMemo(
    () => riders.find((r) => r.id === selectedRiderId) || null,
    [riders, selectedRiderId]
  );

  const placedCount = orders.filter((o) => o.status === 'placed').length;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#F4F4FA]">
      {/* Left Sidebar */}
      <Sidebar
        user={user}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onCreateOrderClick={() => setCreateModalOpen(true)}
        onLogout={logout}
        badges={{
          orders: placedCount,
          tracking: activeOrdersList.length,
        }}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Content Area */}
      <main className="flex flex-1 flex-col overflow-hidden p-4 lg:p-6">
        {/* Top Bar (Mobile menu + live connection pill + toast) */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-xl bg-white p-2 text-slate-600 shadow-card lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <h1 className="font-display text-xl font-bold capitalize text-slate-900">
                {activeTab === 'dashboard' ? 'Operations Overview' : activeTab}
              </h1>
              <p className="text-xs text-slate-400">
                Nagpur City Fleet · {activeOrdersList.length} active deliveries ·{' '}
                {riders.filter((r) => r.is_available).length}/{riders.length} riders free
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {(activeTab === 'dashboard' || activeTab === 'orders') && (
              <div className="flex rounded-xl bg-white p-1 shadow-card">
                <button
                  type="button"
                  onClick={() => setDashboardMode('split')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    dashboardMode === 'split'
                      ? 'bg-coral-500 text-white'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  Split View
                </button>
                <button
                  type="button"
                  onClick={() => setDashboardMode('kanban')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    dashboardMode === 'kanban'
                      ? 'bg-coral-500 text-white'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Columns3 className="h-3.5 w-3.5" />
                  Kanban
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={fetchAllData}
              className="rounded-xl bg-white p-2 text-slate-500 shadow-card transition hover:text-coral-500"
              title="Refresh data"
            >
              <RefreshCw className="h-4 w-4" />
            </button>

            <span
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold shadow-card ${
                socketConnected
                  ? 'bg-white text-emerald-600'
                  : 'bg-white text-amber-600'
              }`}
            >
              {socketConnected ? (
                <>
                  <Wifi className="h-3.5 w-3.5" /> Live Socket
                </>
              ) : (
                <>
                  <WifiOff className="h-3.5 w-3.5" /> Polling
                </>
              )}
            </span>
          </div>
        </div>

        {/* Toast Banner */}
        {toast && (
          <div
            className={`mb-3 rounded-xl px-4 py-2.5 text-xs font-semibold shadow-card ${
              toast.type === 'error'
                ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
            }`}
          >
            {toast.message}
          </div>
        )}

        {/* View Content */}
        {loading ? (
          <div className="flex flex-1 items-center justify-center rounded-2xl bg-white text-sm text-slate-400 shadow-soft">
            Loading Delivery Management Console...
          </div>
        ) : activeTab === 'reports' ? (
          <div className="flex-1 overflow-y-auto pr-1">
            <ReportsView stats={stats} />
          </div>
        ) : activeTab === 'tracking' ? (
          <div className="grid flex-1 grid-cols-1 gap-5 overflow-hidden lg:grid-cols-12">
            <div className="flex flex-col rounded-2xl bg-white p-4 shadow-soft lg:col-span-7">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="font-display text-sm font-bold text-slate-900">
                    Live Fleet & Store Radar
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    Click any rider marker to view their current active orders
                  </p>
                </div>
                <span className="rounded-full bg-coral-50 px-2.5 py-1 text-[11px] font-semibold text-coral-600">
                  {riders.length} Riders · {stores.length} Stores
                </span>
              </div>
              <div className="flex-1 min-h-[360px]">
                <LiveMap
                  stores={stores}
                  riders={riders}
                  selectedRiderId={selectedRiderId}
                  onSelectRider={(r) => setSelectedRiderId(r.id)}
                  heightClass="h-full min-h-[360px]"
                />
              </div>
            </div>

            <div className="overflow-y-auto lg:col-span-5">
              <RiderDetailPanel
                rider={selectedRider}
                onSelectOrder={(order) => {
                  setSelectedOrderId(order.id);
                  setActiveTab('orders');
                }}
              />
            </div>
          </div>
        ) : (activeTab === 'dashboard' || activeTab === 'orders') && dashboardMode === 'kanban' ? (
          <div className="flex-1 overflow-y-auto">
            <OrderKanbanBoard
              orders={orders}
              selectedOrderId={selectedOrderId}
              onSelectOrder={(o) => {
                setSelectedOrderId(o.id);
                setDashboardMode('split');
              }}
              onAccept={handleAcceptOrder}
              onCancel={handleCancelOrder}
              actionLoadingId={actionLoadingId}
            />
          </div>
        ) : (
          /* Three-Column Split View: Middle Card List + Right Detail Panel */
          <div className="grid flex-1 grid-cols-1 gap-5 overflow-hidden lg:grid-cols-12">
            {/* Middle Column: Search + Filter Chips + Scrollable Cards */}
            <section className="flex flex-col overflow-hidden lg:col-span-5">
              {/* Filter Bar */}
              <div className="mb-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      {
                        id: 'active',
                        label: 'Active',
                        count:
                          activeTab === 'riders'
                            ? riders.filter((r) => (r.active_orders_count || 0) > 0).length
                            : activeOrdersList.length,
                      },
                      {
                        id: 'inactive',
                        label: 'Inactive',
                        count:
                          activeTab === 'riders'
                            ? riders.filter((r) => (r.active_orders_count || 0) === 0).length
                            : inactiveOrdersList.length,
                      },
                      {
                        id: 'all',
                        label: 'All',
                        count: activeTab === 'riders' ? riders.length : orders.length,
                      },
                    ].map((chip) => {
                      const isActive = filterChip === chip.id;
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          onClick={() => setFilterChip(chip.id)}
                          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                            isActive
                              ? 'bg-coral-500 text-white shadow-coral'
                              : 'bg-white text-slate-600 shadow-card hover:bg-lavender-50'
                          }`}
                        >
                          {chip.label}
                          <span
                            className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                              isActive
                                ? 'bg-white/25 text-white'
                                : 'bg-coral-50 text-coral-600'
                            }`}
                          >
                            {chip.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => setSearchOpen((v) => !v)}
                    className={`rounded-xl p-2 shadow-card transition ${
                      searchOpen
                        ? 'bg-coral-500 text-white'
                        : 'bg-white text-slate-500 hover:text-coral-500'
                    }`}
                    aria-label="Toggle search"
                  >
                    <Search className="h-4 w-4" />
                  </button>
                </div>

                {searchOpen && (
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      activeTab === 'riders'
                        ? 'Search rider name or email...'
                        : 'Search order ID, store, or rider...'
                    }
                    className="w-full rounded-xl border border-lavender-200 bg-white px-3.5 py-2 text-xs text-slate-800 outline-none focus:border-coral-500"
                  />
                )}

                {activeTab !== 'riders' && (
                  <div className="flex gap-1.5 overflow-x-auto pb-1">
                    {[
                      'all',
                      'placed',
                      'accepted',
                      'rider_assigned',
                      'picked_up',
                      'delivered',
                      'cancelled',
                    ].map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setStatusFilter(st)}
                        className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-medium capitalize transition ${
                          statusFilter === st
                            ? 'bg-slate-800 text-white'
                            : 'bg-white text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {st.replace('_', ' ')}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Cards List */}
              <div className="flex-1 overflow-y-auto pr-1">
                {activeTab === 'riders' ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                    {filteredRiders.map((rider) => {
                      const isSelected = selectedRiderId === rider.id;
                      const activeCnt = rider.active_orders_count || 0;
                      return (
                        <button
                          key={rider.id}
                          type="button"
                          onClick={() => setSelectedRiderId(rider.id)}
                          className={`rounded-2xl bg-white p-4 text-left shadow-card transition hover:shadow-soft ${
                            isSelected
                              ? 'ring-2 ring-coral-500'
                              : 'ring-1 ring-slate-200/70'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-display text-sm font-bold text-slate-900">
                              {rider.name}
                            </span>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                rider.is_available
                                  ? 'bg-emerald-50 text-emerald-600'
                                  : 'bg-coral-50 text-coral-500'
                              }`}
                            >
                              {rider.is_available ? 'Free' : 'Full'}
                            </span>
                          </div>
                          <p className="mt-1 truncate text-[11px] text-slate-400">
                            {rider.email}
                          </p>
                          <div className="mt-3">
                            <div className="mb-1 flex justify-between text-[11px] font-medium text-slate-600">
                              <span>Active Load</span>
                              <span>{activeCnt} / 2</span>
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-lavender-100">
                              <div
                                className="h-full rounded-full bg-coral-500"
                                style={{ width: `${(activeCnt / 2) * 100}%` }}
                              />
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                    {filteredOrders.slice(0, 60).map((order) => (
                      <OrderCard
                        key={order.id}
                        order={order}
                        selected={selectedOrderId === order.id}
                        onClick={() => setSelectedOrderId(order.id)}
                      />
                    ))}
                    {filteredOrders.length === 0 && (
                      <div className="col-span-full rounded-2xl bg-white p-8 text-center text-xs text-slate-400 shadow-card">
                        No orders match the current filter.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Right Column: Detail Panel */}
            <section className="overflow-y-auto lg:col-span-7">
              {activeTab === 'riders' ? (
                <RiderDetailPanel
                  rider={selectedRider}
                  onSelectOrder={(order) => {
                    setSelectedOrderId(order.id);
                    setActiveTab('orders');
                  }}
                />
              ) : (
                <OrderDetailPanel
                  order={selectedOrder}
                  riders={riders}
                  onAccept={handleAcceptOrder}
                  onCancel={handleCancelOrder}
                  actionLoadingId={actionLoadingId}
                />
              )}
            </section>
          </div>
        )}
      </main>

      <CreateOrderModal
        open={createModalOpen}
        stores={stores}
        onClose={() => setCreateModalOpen(false)}
        onCreate={handleCreateOrder}
      />
    </div>
  );
}

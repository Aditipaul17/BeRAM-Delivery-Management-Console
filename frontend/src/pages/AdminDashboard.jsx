import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Search,
  Menu,
  Wifi,
  WifiOff,
  Columns3,
  LayoutGrid,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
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

const PAGE_SIZE = 24;

export default function AdminDashboard() {
  const { user, token, logout } = useAuth();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [orders, setOrders] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: PAGE_SIZE, total: 0, totalPages: 1 });
  const [currentPage, setCurrentPage] = useState(1);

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
  const [coldStartNotice, setColdStartNotice] = useState(false);
  const [loadError, setLoadError] = useState('');

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4000);
  }, []);

  const buildOrdersQueryParams = useCallback(() => {
    if (dashboardMode === 'kanban') {
      return { page: 1, limit: 250 };
    }
    const params = {
      page: currentPage,
      limit: PAGE_SIZE,
    };
    if (filterChip === 'active') params.activeOnly = true;
    if (filterChip === 'inactive') params.activeOnly = false;
    if (statusFilter !== 'all') params.status = statusFilter;
    if (searchQuery.trim()) params.search = searchQuery.trim();
    return params;
  }, [dashboardMode, currentPage, filterChip, statusFilter, searchQuery]);

  const fetchAllData = useCallback(async () => {
    const slowTimer = setTimeout(() => setColdStartNotice(true), 2500);
    setLoadError('');
    try {
      const [ordersRes, ridersRes, storesRes, statsRes] = await Promise.all([
        api.getOrders(buildOrdersQueryParams()),
        api.getRiders(),
        api.getStores(),
        api.getStats(),
      ]);

      const fetchedOrders = ordersRes.orders || [];
      setOrders(fetchedOrders);
      setPagination(
        ordersRes.pagination || {
          page: 1,
          limit: PAGE_SIZE,
          total: fetchedOrders.length,
          totalPages: 1,
        }
      );
      setRiders(ridersRes.riders || []);
      setStores(storesRes.stores || []);
      setStats(statsRes);

      setSelectedOrderId((prev) => {
        if (prev && fetchedOrders.some((o) => o.id === prev)) return prev;
        const firstActive = fetchedOrders.find((o) => ACTIVE_ORDER_STATUSES.includes(o.status));
        return firstActive?.id || fetchedOrders[0]?.id || null;
      });

      setSelectedRiderId((prev) => {
        if (prev && ridersRes.riders?.some((r) => r.id === prev)) return prev;
        return ridersRes.riders?.[0]?.id || null;
      });
    } catch (err) {
      if (err.status === 401) {
        logout();
      } else {
        setLoadError(err.message || 'Failed to connect to server');
      }
    } finally {
      clearTimeout(slowTimer);
      setColdStartNotice(false);
      setLoading(false);
    }
  }, [buildOrdersQueryParams, logout]);

  // Reset page to 1 when filters/search change
  useEffect(() => {
    setCurrentPage(1);
  }, [filterChip, statusFilter, searchQuery, dashboardMode]);

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  // Primary channel: Socket.IO real-time updates (no duplicate polling while connected)
  useEffect(() => {
    if (!token) return undefined;
    const socket = createSocketConnection(token);

    socket.on('connect', () => {
      setSocketConnected(true);
    });

    socket.on('disconnect', () => {
      setSocketConnected(false);
    });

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

  // Fallback polling ONLY when Socket.IO is disconnected (every 5s)
  useEffect(() => {
    if (socketConnected) return undefined;
    const id = setInterval(() => {
      fetchAllData();
    }, 5000);
    return () => clearInterval(id);
  }, [socketConnected, fetchAllData]);

  // Actions
  async function handleAcceptOrder(orderId) {
    setActionLoadingId(orderId);
    try {
      const res = await api.acceptOrder(orderId);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      if (res.order.rider_name) {
        showToast(
          `Order #${orderId} accepted & assigned to ${res.order.rider_name}`,
          'success'
        );
      } else {
        showToast(
          `Order #${orderId} accepted — No rider available right now, queued for auto-assign`,
          'warning'
        );
      }
      fetchAllData();
    } catch (err) {
      showToast(err.message || 'Accept action failed', 'error');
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
      showToast(err.message || 'Cancel action failed', 'error');
    } finally {
      setActionLoadingId(null);
    }
  }

  async function handleCreateOrder(payload) {
    const res = await api.createOrder(payload);
    setOrders((prev) => {
      if (prev.some((o) => o.id === res.order.id)) return prev;
      return [res.order, ...prev];
    });
    setSelectedOrderId(res.order.id);
    setActiveTab('orders');
    showToast(`Order #${res.order.id} placed`, 'success');
    fetchAllData();
  }

  // Stats-backed chip counts across the full 200+ dataset
  const statusCounts = stats?.statusCounts || {};
  const totalActiveCount =
    (statusCounts.placed || 0) +
    (statusCounts.accepted || 0) +
    (statusCounts.rider_assigned || 0) +
    (statusCounts.picked_up || 0);
  const totalInactiveCount =
    (statusCounts.delivered || 0) + (statusCounts.cancelled || 0);
  const totalAllCount = stats?.summary?.total_orders ?? orders.length;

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

  return (
    <div className="flex min-h-screen w-full flex-col overflow-x-hidden bg-[#F4F4FA] lg:h-screen lg:flex-row lg:overflow-hidden">
      {/* Left Sidebar */}
      <Sidebar
        user={user}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onCreateOrderClick={() => setCreateModalOpen(true)}
        onLogout={logout}
        badges={{
          orders: statusCounts.placed || 0,
          tracking: totalActiveCount,
        }}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Content Area */}
      <main className="flex flex-1 flex-col p-4 lg:overflow-hidden lg:p-6">
        {/* Top Bar */}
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
              <h1 className="font-display text-lg font-bold capitalize text-slate-900 sm:text-xl">
                {activeTab === 'dashboard' ? 'Operations Overview' : activeTab}
              </h1>
              <p className="text-xs text-slate-400">
                Nagpur Fleet · {totalActiveCount} active ·{' '}
                {riders.filter((r) => r.is_available).length}/{riders.length} riders free
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
                  <WifiOff className="h-3.5 w-3.5" /> Polling (5s)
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
                : toast.type === 'warning'
                  ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                  : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
            }`}
          >
            {toast.message}
          </div>
        )}

        {/* Loading / Cold-start / Error States */}
        {loading ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-2xl bg-white p-8 text-center shadow-soft">
            <div className="mb-3 h-8 w-8 animate-spin rounded-full border-4 border-lavender-200 border-t-coral-500" />
            <p className="text-sm font-semibold text-slate-700">
              {coldStartNotice
                ? 'Server is waking up... (free-tier cold start can take up to 30s)'
                : 'Loading Delivery Management Console...'}
            </p>
          </div>
        ) : loadError && orders.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-2xl bg-white p-8 text-center shadow-soft">
            <AlertCircle className="mb-3 h-9 w-9 text-rose-500" />
            <p className="text-sm font-semibold text-slate-800">{loadError}</p>
            <button
              type="button"
              onClick={fetchAllData}
              className="mt-4 rounded-xl bg-coral-500 px-4 py-2 text-xs font-semibold text-white shadow-coral"
            >
              Retry Connection
            </button>
          </div>
        ) : activeTab === 'reports' ? (
          <div className="flex-1 overflow-y-auto pr-1">
            <ReportsView stats={stats} />
          </div>
        ) : activeTab === 'tracking' ? (
          <div className="grid flex-1 grid-cols-1 gap-5 lg:grid-cols-12 lg:overflow-hidden">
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
              <div className="min-h-[340px] flex-1">
                <LiveMap
                  stores={stores}
                  riders={riders}
                  selectedRiderId={selectedRiderId}
                  onSelectRider={(r) => setSelectedRiderId(r.id)}
                  heightClass="h-full min-h-[340px]"
                />
              </div>
            </div>

            <div className="lg:col-span-5 lg:overflow-y-auto">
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
          <div className="grid flex-1 grid-cols-1 gap-5 lg:grid-cols-12 lg:overflow-hidden">
            {/* Middle Column: Search + Filter Chips + Paginated Cards */}
            <section className="flex flex-col lg:col-span-5 lg:overflow-hidden">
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
                            : totalActiveCount,
                      },
                      {
                        id: 'inactive',
                        label: 'Inactive',
                        count:
                          activeTab === 'riders'
                            ? riders.filter((r) => (r.active_orders_count || 0) === 0).length
                            : totalInactiveCount,
                      },
                      {
                        id: 'all',
                        label: 'All',
                        count: activeTab === 'riders' ? riders.length : totalAllCount,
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
                    {filteredRiders.length === 0 && (
                      <div className="col-span-full rounded-2xl bg-white p-8 text-center text-xs text-slate-400 shadow-card">
                        No riders match the current filter.
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                      {orders.map((order) => (
                        <OrderCard
                          key={order.id}
                          order={order}
                          selected={selectedOrderId === order.id}
                          onClick={() => setSelectedOrderId(order.id)}
                        />
                      ))}
                      {orders.length === 0 && (
                        <div className="col-span-full rounded-2xl bg-white p-8 text-center text-xs text-slate-400 shadow-card">
                          No orders match the current filter.
                        </div>
                      )}
                    </div>

                    {/* Pagination Controls for 200+ orders */}
                    {pagination.totalPages > 1 && (
                      <div className="flex items-center justify-between rounded-xl bg-white px-3 py-2 text-xs shadow-card">
                        <span className="text-slate-500">
                          Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={currentPage <= 1}
                            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                            className="inline-flex items-center gap-1 rounded-lg border border-lavender-200 px-2.5 py-1 font-semibold text-slate-600 hover:bg-lavender-100 disabled:opacity-40"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                            Prev
                          </button>
                          <button
                            type="button"
                            disabled={currentPage >= pagination.totalPages}
                            onClick={() =>
                              setCurrentPage((p) => Math.min(pagination.totalPages, p + 1))
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-lavender-200 px-2.5 py-1 font-semibold text-slate-600 hover:bg-lavender-100 disabled:opacity-40"
                          >
                            Next
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Right Column: Detail Panel */}
            <section className="lg:col-span-7 lg:overflow-y-auto">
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
                  onPingRider={(order) =>
                    showToast(
                      `Ping sent to ${order.rider_name} for Order #${order.id}`,
                      'success'
                    )
                  }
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

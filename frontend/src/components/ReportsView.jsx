import React from 'react';
import { Clock, TrendingUp, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { formatCurrency } from '../utils/format';

const STATUS_META = [
  { key: 'placed', label: 'Placed', color: 'bg-amber-400' },
  { key: 'accepted', label: 'Accepted', color: 'bg-sky-500' },
  { key: 'rider_assigned', label: 'Rider Assigned', color: 'bg-indigo-500' },
  { key: 'picked_up', label: 'Picked Up', color: 'bg-coral-500' },
  { key: 'delivered', label: 'Delivered', color: 'bg-emerald-500' },
  { key: 'cancelled', label: 'Cancelled', color: 'bg-rose-400' },
];

export default function ReportsView({ stats }) {
  if (!stats) {
    return (
      <div className="rounded-2xl bg-white p-8 text-center text-sm text-slate-400 shadow-soft">
        Loading operational reports...
      </div>
    );
  }

  const { statusCounts = {}, ordersPerRider = [], summary = {} } = stats;
  const totalOrders = summary.total_orders || 0;
  const maxRiderOrders = Math.max(1, ...ordersPerRider.map((r) => r.total_orders || 0));

  return (
    <div className="space-y-5">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl bg-white p-4 shadow-soft">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Total Orders</span>
            <TrendingUp className="h-4 w-4 text-coral-500" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-slate-900">
            {totalOrders}
          </p>
          <p className="mt-1 text-[11px] text-emerald-600">
            {summary.delivered_orders || 0} completed
          </p>
        </div>

        <div className="rounded-2xl bg-white p-4 shadow-soft">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Avg Delivery Time</span>
            <Clock className="h-4 w-4 text-coral-500" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-slate-900">
            {summary.avg_delivery_minutes || 0} min
          </p>
          <p className="mt-1 text-[11px] text-slate-400">Created → Delivered</p>
        </div>

        <div className="rounded-2xl bg-white p-4 shadow-soft">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Cancel Rate</span>
            <AlertTriangle className="h-4 w-4 text-coral-500" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-slate-900">
            {summary.cancel_rate_percent || 0}%
          </p>
          <p className="mt-1 text-[11px] text-rose-500">
            {summary.cancelled_orders || 0} cancelled orders
          </p>
        </div>

        <div className="rounded-2xl bg-white p-4 shadow-soft">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Delivered GMV</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-slate-900">
            {formatCurrency(summary.delivered_revenue)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">Settled order value</p>
        </div>
      </div>

      {/* Status Distribution + Rider Performance */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-2xl bg-white p-5 shadow-soft">
          <h3 className="font-display text-sm font-bold text-slate-900">
            Orders by Status
          </h3>
          <div className="mt-4 space-y-3">
            {STATUS_META.map((item) => {
              const count = statusCounts[item.key] || 0;
              const pct = totalOrders > 0 ? Math.round((count / totalOrders) * 100) : 0;
              return (
                <div key={item.key}>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="font-medium text-slate-700">{item.label}</span>
                    <span className="font-semibold text-slate-900">
                      {count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-lavender-100">
                    <div
                      className={`h-full rounded-full ${item.color}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl bg-white p-5 shadow-soft">
          <h3 className="font-display text-sm font-bold text-slate-900">
            Orders per Rider
          </h3>
          <div className="mt-4 space-y-3 max-h-80 overflow-y-auto pr-1">
            {ordersPerRider.map((row) => {
              const pct = Math.round(((row.total_orders || 0) / maxRiderOrders) * 100);
              return (
                <div key={row.rider_id} className="rounded-xl bg-lavender-50 p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800">{row.rider_name}</span>
                    <span className="text-slate-500">
                      {row.delivered_orders} delivered · {row.active_orders} active ·{' '}
                      {row.avg_delivery_minutes}m avg
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white">
                    <div
                      className="h-full rounded-full bg-coral-500"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

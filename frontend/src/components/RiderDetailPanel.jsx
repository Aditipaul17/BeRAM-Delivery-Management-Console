import React from 'react';
import { Bike, MapPin, Package } from 'lucide-react';
import { ExactStatusPill } from './StatusBadge';
import { formatOrderCode, formatCurrency, estimateEtaMinutes } from '../utils/format';

export default function RiderDetailPanel({ rider, onSelectOrder }) {
  if (!rider) {
    return (
      <div className="flex h-full min-h-[380px] flex-col items-center justify-center rounded-2xl bg-white p-8 text-center shadow-soft">
        <Bike className="mb-3 h-10 w-10 text-coral-400" />
        <h3 className="font-display text-base font-semibold text-slate-800">
          Select a rider
        </h3>
        <p className="mt-1 max-w-xs text-xs text-slate-400">
          Click any rider card or map marker to inspect their live position, capacity, and current active orders.
        </p>
      </div>
    );
  }

  const activeOrders = rider.active_orders || [];
  const loadCount = rider.active_orders_count ?? activeOrders.length;
  const capacityPct = Math.min(100, Math.round((loadCount / 2) * 100));

  return (
    <div className="flex h-full flex-col rounded-2xl bg-white p-5 shadow-soft">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-lavender-200 pb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="font-display text-lg font-bold text-slate-900">{rider.name}</h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                rider.is_available
                  ? 'bg-emerald-50 text-emerald-600'
                  : 'bg-coral-50 text-coral-500'
              }`}
            >
              {rider.is_available ? 'Available' : 'At Max Load (2/2)'}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">{rider.email}</p>
        </div>

        <div className="rounded-xl bg-lavender-50 px-3 py-2 text-right">
          <p className="text-[11px] text-slate-400">Delivered</p>
          <p className="font-display text-sm font-bold text-slate-900">
            {rider.delivered_orders_count ?? 0}
          </p>
        </div>
      </div>

      {/* Capacity bar */}
      <div className="mt-4 rounded-2xl bg-lavender-50 p-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-700">
            Current Rider Capacity
          </span>
          <span className="font-display text-sm font-bold text-coral-500">
            {loadCount} / 2 Orders ({capacityPct}%)
          </span>
        </div>
        <div className="h-6 w-full overflow-hidden rounded-xl bg-white p-1">
          <div
            className="h-full rounded-lg bg-gradient-to-r from-coral-400 to-coral-500 transition-all duration-300"
            style={{ width: `${capacityPct}%` }}
          />
        </div>
        <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-slate-500">
          <MapPin className="h-3.5 w-3.5 text-coral-500" />
          Live GPS: {Number(rider.lat).toFixed(5)}, {Number(rider.lng).toFixed(5)}
        </div>
      </div>

      {/* Current Active Orders */}
      <div className="mt-5 flex-1 overflow-y-auto">
        <div className="mb-3 flex items-center justify-between">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Current Active Orders ({activeOrders.length})
          </h4>
        </div>

        {activeOrders.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-lavender-200 p-6 text-center text-xs text-slate-400">
            No active deliveries right now. Ready for nearest auto-assignment.
          </div>
        ) : (
          <div className="space-y-2.5">
            {activeOrders.map((order) => (
              <button
                key={order.id}
                type="button"
                onClick={() => onSelectOrder && onSelectOrder(order)}
                className="w-full rounded-2xl border border-lavender-200 bg-lavender-50/50 p-3.5 text-left transition hover:border-coral-400 hover:bg-white"
              >
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 font-display text-sm font-bold text-slate-900">
                    <Package className="h-4 w-4 text-coral-500" />
                    {formatOrderCode(order.id)}
                  </span>
                  <ExactStatusPill status={order.status} />
                </div>
                <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                  <span>{order.store_name}</span>
                  <span className="font-semibold text-slate-700">
                    {formatCurrency(order.amount)}
                  </span>
                </div>
                <p className="mt-1 text-[11px] font-medium text-coral-500">
                  {estimateEtaMinutes(order)}
                </p>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

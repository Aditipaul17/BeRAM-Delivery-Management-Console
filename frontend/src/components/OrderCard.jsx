import React from 'react';
import { RouteChip, ExactStatusPill } from './StatusBadge';
import {
  formatOrderCode,
  formatCurrency,
  formatElapsed,
  estimateEtaMinutes,
} from '../utils/format';

function DeliveryScooterIcon() {
  return (
    <svg
      viewBox="0 0 64 40"
      className="h-9 w-14 shrink-0 text-slate-700"
      fill="none"
      aria-hidden="true"
    >
      <rect x="8" y="8" width="20" height="14" rx="3" fill="#E8556D" opacity="0.9" />
      <path
        d="M28 16h11l6 8h5a3 3 0 0 1 3 3v3H11v-4a4 4 0 0 1 4-4h13v-6Z"
        fill="#E2E4F0"
        stroke="#475569"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M40 16l-3-6h6" stroke="#475569" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="17" cy="31" r="5" fill="#1E293B" />
      <circle cx="17" cy="31" r="2" fill="#F8FAFC" />
      <circle cx="46" cy="31" r="5" fill="#1E293B" />
      <circle cx="46" cy="31" r="2" fill="#F8FAFC" />
    </svg>
  );
}

export default function OrderCard({ order, selected, onClick }) {
  const etaLabel = estimateEtaMinutes(order);
  const elapsed = formatElapsed(order.created_at);

  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full rounded-2xl bg-white p-3.5 text-left transition-all shadow-card hover:shadow-soft ${
        selected
          ? 'ring-2 ring-coral-500'
          : 'ring-1 ring-slate-200/70 hover:ring-slate-300'
      }`}
    >
      {/* Top row: Order ID + Status Chip */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="font-display text-sm font-bold tracking-tight text-slate-900">
          {formatOrderCode(order.id)}
        </span>
        <RouteChip status={order.status} />
      </div>

      {/* Middle grid: Timer/ETA box + Vertical stops timeline */}
      <div className="mb-3 grid grid-cols-2 gap-2.5">
        <div className="flex flex-col justify-between rounded-xl bg-lavender-50 p-2.5">
          <div>
            <p className="text-xs font-bold text-slate-800">{elapsed}</p>
            <p className="text-[11px] font-medium text-slate-400">{etaLabel}</p>
          </div>
          <p className="mt-2 text-xs font-semibold text-coral-600">
            {formatCurrency(order.amount)}
          </p>
        </div>

        <div className="flex flex-col justify-center space-y-1.5 rounded-xl bg-lavender-50/60 px-2.5 py-2">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full bg-coral-500" />
            <span className="truncate text-[11px] font-medium text-slate-700">
              {order.store_name}
            </span>
          </div>
          <div className="ml-[3px] h-2.5 border-l border-dashed border-slate-300" />
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                order.rider_name ? 'bg-emerald-500' : 'bg-slate-300'
              }`}
            />
            <span className="truncate text-[11px] text-slate-500">
              {order.rider_name || 'Unassigned'}
            </span>
          </div>
          <div className="ml-[3px] h-2.5 border-l border-dashed border-slate-300" />
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full bg-slate-800" />
            <span className="truncate text-[11px] text-slate-500">
              {Number(order.customer_lat).toFixed(3)}, {Number(order.customer_lng).toFixed(3)}
            </span>
          </div>
        </div>
      </div>

      {/* Footer: Exact status pill + Scooter icon */}
      <div className="flex items-center justify-between pt-0.5">
        <ExactStatusPill status={order.status} />
        <DeliveryScooterIcon />
      </div>
    </button>
  );
}

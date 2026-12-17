import React from 'react';
import { getDisplayChip } from '../utils/format';

export function RouteChip({ status }) {
  const chip = getDisplayChip(status);
  const isGreen = chip.variant === 'green';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
        isGreen
          ? 'bg-emerald-50 text-emerald-600'
          : 'bg-coral-50 text-coral-500'
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          isGreen ? 'bg-emerald-500' : 'bg-coral-500'
        }`}
      />
      {chip.label}
    </span>
  );
}

const STATUS_STYLE_MAP = {
  placed: 'bg-amber-50 text-amber-700 border-amber-200',
  accepted: 'bg-sky-50 text-sky-700 border-sky-200',
  rider_assigned: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  picked_up: 'bg-coral-50 text-coral-600 border-coral-200',
  delivered: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  cancelled: 'bg-rose-50 text-rose-700 border-rose-200',
};

const STATUS_LABELS = {
  placed: 'Placed',
  accepted: 'Accepted',
  rider_assigned: 'Rider Assigned',
  picked_up: 'Picked Up',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export function ExactStatusPill({ status }) {
  return (
    <span
      className={`inline-flex items-center rounded-lg border px-2 py-0.5 text-[11px] font-medium ${
        STATUS_STYLE_MAP[status] || 'bg-slate-100 text-slate-600 border-slate-200'
      }`}
    >
      {STATUS_LABELS[status] || status}
    </span>
  );
}

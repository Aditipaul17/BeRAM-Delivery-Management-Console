import React from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { formatOrderCode, formatCurrency, formatElapsed } from '../utils/format';

const COLUMNS = [
  { key: 'placed', title: 'Placed', dot: 'bg-amber-400' },
  { key: 'accepted', title: 'Accepted', dot: 'bg-sky-500' },
  { key: 'rider_assigned', title: 'Rider Assigned', dot: 'bg-indigo-500' },
  { key: 'picked_up', title: 'Picked Up', dot: 'bg-coral-500' },
  { key: 'delivered', title: 'Delivered', dot: 'bg-emerald-500' },
  { key: 'cancelled', title: 'Cancelled', dot: 'bg-rose-400' },
];

export default function OrderKanbanBoard({
  orders,
  selectedOrderId,
  onSelectOrder,
  onAccept,
  onCancel,
  actionLoadingId,
}) {
  return (
    <div className="flex gap-4 overflow-x-auto pb-3">
      {COLUMNS.map((col) => {
        const colOrders = orders.filter((o) => o.status === col.key);
        return (
          <div
            key={col.key}
            className="flex w-72 shrink-0 flex-col rounded-2xl bg-white/80 p-3 shadow-card ring-1 ring-lavender-200"
          >
            <div className="mb-3 flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <span className={`h-2.5 w-2.5 rounded-full ${col.dot}`} />
                <h3 className="font-display text-xs font-bold uppercase tracking-wide text-slate-700">
                  {col.title}
                </h3>
              </div>
              <span className="rounded-full bg-lavender-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                {colOrders.length}
              </span>
            </div>

            <div className="max-h-[540px] space-y-2.5 overflow-y-auto pr-1">
              {colOrders.slice(0, 30).map((order) => {
                const isSelected = selectedOrderId === order.id;
                const canAccept = order.status === 'placed';
                const canCancel = order.status === 'placed' || order.status === 'accepted';
                const isBusy = actionLoadingId === order.id;

                return (
                  <div
                    key={order.id}
                    onClick={() => onSelectOrder(order)}
                    className={`cursor-pointer rounded-xl bg-white p-3 shadow-sm transition ${
                      isSelected
                        ? 'ring-2 ring-coral-500'
                        : 'ring-1 ring-slate-200/80 hover:ring-coral-300'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-display text-xs font-bold text-slate-900">
                        {formatOrderCode(order.id)}
                      </span>
                      <span className="text-[11px] font-semibold text-coral-600">
                        {formatCurrency(order.amount)}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs font-medium text-slate-700">
                      {order.store_name}
                    </p>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                      <span>{order.rider_name || 'No rider'}</span>
                      <span>{formatElapsed(order.created_at)}</span>
                    </div>

                    {(canAccept || canCancel) && (
                      <div
                        className="mt-2.5 flex gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {canAccept && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onAccept(order.id)}
                            className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-coral-500 px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-coral-600 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Accept
                          </button>
                        )}
                        {canCancel && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onCancel(order.id)}
                            className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-rose-50 px-2 py-1.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-100 disabled:opacity-50"
                          >
                            <XCircle className="h-3 w-3" />
                            Cancel
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {colOrders.length === 0 && (
                <div className="rounded-xl border border-dashed border-lavender-200 p-4 text-center text-[11px] text-slate-400">
                  No orders
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

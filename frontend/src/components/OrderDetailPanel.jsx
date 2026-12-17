import React, { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  Store,
  User,
  Navigation,
  MessageSquare,
} from 'lucide-react';
import { RouteChip, ExactStatusPill } from './StatusBadge';
import LiveMap from './LiveMap';
import {
  formatOrderCode,
  formatCurrency,
  formatTimeShort,
  formatElapsed,
  estimateEtaMinutes,
  ORDER_STAGE_STEPS,
} from '../utils/format';

function getProgressPercent(status) {
  switch (status) {
    case 'placed':
      return 20;
    case 'accepted':
      return 42;
    case 'rider_assigned':
      return 65;
    case 'picked_up':
      return 85;
    case 'delivered':
      return 100;
    case 'cancelled':
      return 0;
    default:
      return 0;
  }
}

export default function OrderDetailPanel({
  order,
  riders = [],
  onAccept,
  onCancel,
  onPingRider,
  actionLoadingId = null,
}) {
  const [activeTab, setActiveTab] = useState('route');

  if (!order) {
    return (
      <div className="flex h-full min-h-[420px] flex-col items-center justify-center rounded-2xl bg-white p-8 text-center shadow-soft">
        <Navigation className="mb-3 h-10 w-10 text-coral-400" />
        <h3 className="font-display text-base font-semibold text-slate-800">
          Select an order to inspect
        </h3>
        <p className="mt-1 max-w-xs text-xs text-slate-400">
          Click any order card on the left to view live rider tracking, route polyline, and dispatch actions.
        </p>
      </div>
    );
  }

  const canAccept = order.status === 'placed';
  const canCancel = order.status === 'placed' || order.status === 'accepted';
  const isBusy = actionLoadingId === order.id;
  const progress = getProgressPercent(order.status);
  const assignedRider = riders.find((r) => r.id === order.rider_id) || null;
  const riderLoad = assignedRider ? assignedRider.active_orders_count || 0 : 0;

  return (
    <div className="flex h-full flex-col rounded-2xl bg-white p-4 shadow-soft sm:p-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-lavender-200 pb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="font-display text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
            {formatOrderCode(order.id)}
          </h2>
          <RouteChip status={order.status} />
          <ExactStatusPill status={order.status} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canAccept && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onAccept(order.id)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-coral-500 px-3.5 py-2 text-xs font-semibold text-white shadow-coral transition hover:bg-coral-600 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {isBusy ? 'Accepting...' : 'Accept Order'}
            </button>
          )}
          {canCancel && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onCancel(order.id)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-100 disabled:opacity-50"
            >
              <XCircle className="h-3.5 w-3.5" />
              Cancel Order
            </button>
          )}
          {order.rider_id && (
            <button
              type="button"
              onClick={() => onPingRider && onPingRider(order)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-coral-200 bg-coral-50 px-3.5 py-2 text-xs font-semibold text-coral-600 transition hover:bg-coral-100"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Message Rider
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="mt-3 flex gap-5 overflow-x-auto border-b border-lavender-200 text-xs font-semibold">
        {[
          { id: 'route', label: 'Shipping & Route' },
          { id: 'timeline', label: 'Order Timeline' },
          { id: 'rider', label: 'Rider & Capacity' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`shrink-0 border-b-2 pb-2.5 transition ${
              activeTab === tab.id
                ? 'border-coral-500 text-slate-900'
                : 'border-transparent text-slate-400 hover:text-slate-700'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Body */}
      <div className="mt-4 flex-1 space-y-4 overflow-y-auto pr-0.5">
        {activeTab === 'route' && (
          <>
            {/* Coral Progress Bar */}
            <div className="rounded-2xl bg-lavender-50 p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Fulfillment Progress
                </span>
                <span className="font-display text-sm font-bold text-coral-500">
                  {order.status === 'cancelled' ? 'Cancelled' : `${progress}%`}
                </span>
              </div>
              <div className="h-7 w-full overflow-hidden rounded-xl bg-white p-1 shadow-inner">
                <div
                  className="flex h-full items-center justify-end rounded-lg bg-gradient-to-r from-coral-400 to-coral-500 px-2.5 text-[11px] font-bold text-white transition-all duration-500"
                  style={{
                    width: `${Math.max(progress, order.status === 'cancelled' ? 0 : 12)}%`,
                  }}
                >
                  {progress > 0 && `${progress}%`}
                </div>
              </div>
              <div className="mt-2.5 flex justify-between text-[11px] text-slate-400">
                <span>Elapsed: {formatElapsed(order.created_at)}</span>
                <span className="font-semibold text-slate-600">
                  {estimateEtaMinutes(order)}
                </span>
              </div>
            </div>

            {/* Live Map */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h4 className="text-xs font-semibold text-slate-800">
                  Live Delivery Route
                </h4>
                <span className="text-[11px] font-medium text-slate-400">
                  {order.store_name} → Customer
                </span>
              </div>
              <LiveMap order={order} heightClass="h-72" />
            </div>

            {/* Quick Summary Cards */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-lavender-200 bg-lavender-50/50 p-3">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                  <Store className="h-3.5 w-3.5 text-coral-500" />
                  Store Hub
                </div>
                <p className="mt-1 truncate text-xs font-semibold text-slate-800">
                  {order.store_name}
                </p>
              </div>
              <div className="rounded-xl border border-lavender-200 bg-lavender-50/50 p-3">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                  <User className="h-3.5 w-3.5 text-coral-500" />
                  Assigned Rider
                </div>
                <p className="mt-1 truncate text-xs font-semibold text-slate-800">
                  {order.rider_name || 'Awaiting assignment'}
                </p>
              </div>
              <div className="rounded-xl border border-lavender-200 bg-lavender-50/50 p-3">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                  <Clock className="h-3.5 w-3.5 text-coral-500" />
                  Order Amount
                </div>
                <p className="mt-1 text-xs font-bold text-slate-900">
                  {formatCurrency(order.amount)}
                </p>
              </div>
            </div>
          </>
        )}

        {activeTab === 'timeline' && (
          <div className="space-y-3 rounded-2xl bg-lavender-50 p-4">
            <h4 className="text-xs font-semibold text-slate-700">
              Strict State Machine Progression
            </h4>
            <div className="space-y-3 pt-1">
              {ORDER_STAGE_STEPS.map((stage, idx) => {
                const currentIdx = ORDER_STAGE_STEPS.findIndex((s) => s.key === order.status);
                const reached = order.status !== 'cancelled' && currentIdx >= idx;
                const timeMap = {
                  placed: order.created_at,
                  accepted: order.accepted_at,
                  rider_assigned: order.accepted_at,
                  picked_up: order.picked_up_at,
                  delivered: order.delivered_at,
                };
                return (
                  <div key={stage.key} className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span
                        className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold ${
                          reached
                            ? 'bg-coral-500 text-white'
                            : 'bg-white text-slate-400 ring-1 ring-slate-200'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          reached ? 'text-slate-900' : 'text-slate-400'
                        }`}
                      >
                        {stage.label}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500">
                      {reached && timeMap[stage.key] ? formatTimeShort(timeMap[stage.key]) : '—'}
                    </span>
                  </div>
                );
              })}

              {order.status === 'cancelled' && (
                <div className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                  Order cancelled at {formatTimeShort(order.cancelled_at)}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'rider' && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-lavender-50 p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Rider Active Load Capacity (Max 2)
                </span>
                <span className="text-sm font-bold text-coral-500">
                  {order.rider_id ? `${riderLoad} / 2` : 'No Rider'}
                </span>
              </div>
              <div className="h-6 w-full overflow-hidden rounded-xl bg-white p-1">
                <div
                  className="h-full rounded-lg bg-coral-500 transition-all duration-300"
                  style={{ width: `${(riderLoad / 2) * 100}%` }}
                />
              </div>
              {order.rider_name ? (
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-white p-3">
                    <p className="text-[11px] text-slate-400">Rider Name</p>
                    <p className="mt-0.5 font-semibold text-slate-800">{order.rider_name}</p>
                  </div>
                  <div className="rounded-xl bg-white p-3">
                    <p className="text-[11px] text-slate-400">Live Coordinates</p>
                    <p className="mt-0.5 font-semibold text-slate-800">
                      {Number(order.rider_lat).toFixed(4)}, {Number(order.rider_lng).toFixed(4)}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="mt-3 text-xs text-slate-500">
                  Nearest free rider will be auto-assigned as soon as this order is accepted and a rider slot (&lt; 2 orders) is free.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

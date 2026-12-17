import React, { useState, useEffect } from 'react';
import { X, Plus } from 'lucide-react';

const NAGPUR_ZONES = [
  { label: 'Sitabuldi', lat: 21.1498, lng: 79.0806 },
  { label: 'Dharampeth', lat: 21.1375, lng: 79.0561 },
  { label: 'Civil Lines', lat: 21.1582, lng: 79.0719 },
  { label: 'Pratap Nagar', lat: 21.1168, lng: 79.0488 },
  { label: 'Manish Nagar', lat: 21.0935, lng: 79.0692 },
];

export default function CreateOrderModal({ open, stores = [], onClose, onCreate }) {
  const [storeId, setStoreId] = useState('');
  const [customerLat, setCustomerLat] = useState('21.1498');
  const [customerLng, setCustomerLng] = useState('79.0806');
  const [amount, setAmount] = useState('420');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open && stores.length > 0 && !storeId) {
      setStoreId(String(stores[0].id));
    }
  }, [open, stores, storeId]);

  if (!open) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await onCreate({
        store_id: Number(storeId),
        customer_lat: Number(customerLat),
        customer_lng: Number(customerLng),
        amount: Number(amount),
      });
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to create order');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-lavender-200 pb-3">
          <h3 className="font-display text-lg font-bold text-slate-900">
            Create New Order
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-lavender-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-600">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Store Hub
            </label>
            <select
              value={storeId}
              onChange={(e) => setStoreId(e.target.value)}
              required
              className="w-full rounded-xl border border-lavender-200 bg-lavender-50 px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-coral-500 focus:bg-white"
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  #{s.id} — {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">
              Quick Nagpur Customer Zones
            </span>
            <div className="flex flex-wrap gap-1.5">
              {NAGPUR_ZONES.map((z) => (
                <button
                  key={z.label}
                  type="button"
                  onClick={() => {
                    setCustomerLat(String(z.lat));
                    setCustomerLng(String(z.lng));
                  }}
                  className="rounded-lg bg-lavender-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-coral-50 hover:text-coral-600"
                >
                  {z.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Customer Lat (-90..90)
              </label>
              <input
                type="number"
                step="any"
                min="-90"
                max="90"
                value={customerLat}
                onChange={(e) => setCustomerLat(e.target.value)}
                required
                className="w-full rounded-xl border border-lavender-200 bg-lavender-50 px-3 py-2 text-sm outline-none focus:border-coral-500 focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Customer Lng (-180..180)
              </label>
              <input
                type="number"
                step="any"
                min="-180"
                max="180"
                value={customerLng}
                onChange={(e) => setCustomerLng(e.target.value)}
                required
                className="w-full rounded-xl border border-lavender-200 bg-lavender-50 px-3 py-2 text-sm outline-none focus:border-coral-500 focus:bg-white"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Order Amount (₹)
            </label>
            <input
              type="number"
              step="0.01"
              min="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
              className="w-full rounded-xl border border-lavender-200 bg-lavender-50 px-3 py-2 text-sm outline-none focus:border-coral-500 focus:bg-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-lavender-200 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-lavender-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-coral-500 px-5 py-2.5 text-xs font-semibold text-white shadow-coral hover:bg-coral-600 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {submitting ? 'Creating...' : 'Create Order'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

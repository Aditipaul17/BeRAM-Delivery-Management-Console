import React, { useState, useEffect } from 'react';
import { Bike, ShieldCheck, ArrowRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('admin@beram.delivery');
  const [password, setPassword] = useState('Admin@123');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [wakingUp, setWakingUp] = useState(false);

  useEffect(() => {
    if (!loading) {
      setWakingUp(false);
      return undefined;
    }
    const timer = setTimeout(() => setWakingUp(true), 2500);
    return () => clearTimeout(timer);
  }, [loading]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email, password);
    } catch (err) {
      setError(err.message || 'Sign in failed');
    } finally {
      setLoading(false);
    }
  }

  function fillDemo(role) {
    if (role === 'ADMIN') {
      setEmail('admin@beram.delivery');
      setPassword('Admin@123');
    } else {
      setEmail('rider1@beram.delivery');
      setPassword('Rider@123');
    }
    setError('');
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F4F4FA] p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-8 shadow-soft">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-coral-500 text-white shadow-coral">
            <Bike className="h-6 w-6" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              BeRam Delivery Console
            </h1>
            <p className="text-xs text-slate-400">
              Real-time dispatch & rider fleet operations
            </p>
          </div>
        </div>

        {/* Quick Demo Credential Pills */}
        <div className="mb-5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => fillDemo('ADMIN')}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-lavender-200 bg-lavender-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-coral-400 hover:bg-coral-50 hover:text-coral-600"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-coral-500" />
            Demo Admin
          </button>
          <button
            type="button"
            onClick={() => fillDemo('RIDER')}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-lavender-200 bg-lavender-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-coral-400 hover:bg-coral-50 hover:text-coral-600"
          >
            <Bike className="h-3.5 w-3.5 text-coral-500" />
            Demo Rider #1
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-600">
            {error}
          </div>
        )}

        {wakingUp && !error && (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
            Server is waking up... (free-tier cold start can take up to 50s)
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Email Address
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="admin@beram.delivery"
              className="w-full rounded-xl border border-lavender-200 bg-lavender-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-coral-500 focus:bg-white"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              placeholder="••••••••"
              className="w-full rounded-xl border border-lavender-200 bg-lavender-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-coral-500 focus:bg-white"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-coral-500 px-4 py-3 text-sm font-semibold text-white shadow-coral transition hover:bg-coral-600 disabled:opacity-60"
          >
            {loading ? 'Signing in...' : 'Sign in to Console'}
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}

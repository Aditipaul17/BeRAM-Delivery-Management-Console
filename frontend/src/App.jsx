import React from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import LoginPage from './pages/LoginPage';
import AdminDashboard from './pages/AdminDashboard';
import RiderDashboard from './pages/RiderDashboard';

function ConsoleRouter() {
  const { user, verifying } = useAuth();

  if (verifying) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F4FA] text-sm font-medium text-slate-500">
        Verifying session...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  if (user.role === 'RIDER') {
    return <RiderDashboard />;
  }

  return <AdminDashboard />;
}

export default function App() {
  return (
    <AuthProvider>
      <ConsoleRouter />
    </AuthProvider>
  );
}

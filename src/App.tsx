import { AdminPanel } from './components/AdminPanel';
import { CustomerWidget } from './components/CustomerWidget';
import { ErrorBoundary } from './components/ErrorBoundary';

export default function App() {
  const isAdminRoute = window.location.pathname.replace(/\/+$/, '') === '/admin';

  return (
    <ErrorBoundary>
      <main className="min-h-screen w-full bg-[#f2f3f8] flex items-center justify-center sm:p-4">
        {isAdminRoute ? <AdminPanel /> : <CustomerWidget />}
      </main>
    </ErrorBoundary>
  );
}

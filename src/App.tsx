import { AdminPanel } from './components/AdminPanel';
import { CustomerWidget } from './components/CustomerWidget';
import { ErrorBoundary } from './components/ErrorBoundary';

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, '');
  const hash = window.location.hash.replace(/\/+$/, '');
  const params = new URLSearchParams(window.location.search);
  const isAdminRoute =
    path === '/admin' ||
    hash === '#admin' ||
    hash === '#/admin' ||
    params.get('admin') === '1';

  return (
    <ErrorBoundary>
      <main className="min-h-screen w-full bg-[#f2f3f8] flex items-center justify-center sm:p-4">
        {isAdminRoute ? <AdminPanel /> : <CustomerWidget />}
      </main>
    </ErrorBoundary>
  );
}

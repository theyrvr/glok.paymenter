import { Navigate, Route, Routes } from 'react-router-dom'
import { useSession } from './lib/session'
import { Spinner } from './ui'
import { Landing } from './pages/Landing'
import { Login } from './pages/Login'
import { Invite } from './pages/Invite'
import { Pay } from './pages/Pay'
import { Subscriptions, SubscriptionDetail } from './pages/app/Subscriptions'
import { Disputes } from './pages/app/Disputes'
import { Layout } from './pages/app/Layout'
import { Overview } from './pages/app/Overview'
import { Payments } from './pages/app/Payments'
import { PaymentDetail } from './pages/app/PaymentDetail'
import { Customers } from './pages/app/Customers'
import { Connections } from './pages/app/Connections'
import { Rules } from './pages/app/Rules'
import { Reconciliation } from './pages/app/Reconciliation'
import { Developers } from './pages/app/Developers'
import { Webhooks } from './pages/app/Webhooks'
import { Events } from './pages/app/Events'
import { Settings } from './pages/app/Settings'

function Protected({ children }: { children: React.ReactNode }) {
  const { status } = useSession()
  if (status === 'loading') return <div className="auth"><Spinner /></div>
  if (status === 'anonymous') return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`} replace />
  return <>{children}</>
}

export function App() {
  if (window.location.hostname.startsWith('pay.')) return <Routes>
    <Route path="/:id" element={<Pay />} />
    <Route path="/pay/:id" element={<Pay />} />
    <Route path="*" element={<Pay />} />
  </Routes>
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/convite/:token" element={<Invite />} />
      <Route path="/pay/:id" element={<Pay />} />
      <Route path="/app" element={<Protected><Layout /></Protected>}>
        <Route index element={<Overview />} />
        <Route path="payments" element={<Payments />} />
        <Route path="payments/:id" element={<PaymentDetail />} />
        <Route path="subscriptions" element={<Subscriptions />} />
        <Route path="subscriptions/:id" element={<SubscriptionDetail />} />
        <Route path="disputes" element={<Disputes />} />
        <Route path="customers" element={<Customers />} />
        <Route path="connections" element={<Connections />} />
        <Route path="rules" element={<Rules />} />
        <Route path="reconciliation" element={<Reconciliation />} />
        <Route path="developers" element={<Developers />} />
        <Route path="webhooks" element={<Webhooks />} />
        <Route path="events" element={<Events />} />
        <Route path="settings" element={<Settings />} />
        <Route path="providers" element={<Navigate to="/app/connections" replace />} />
        <Route path="routing" element={<Navigate to="/app/rules" replace />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

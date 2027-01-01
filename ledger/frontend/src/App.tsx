import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AdminGate } from './components/AdminGate'
import { ClubGate } from './components/ClubGate'
import { Toasts } from './components/Toasts'
import { CheckinPage } from './pages/CheckinPage'
import { JoinPage } from './pages/JoinPage'
import { MePage } from './pages/MePage'
import { CurrentBoardPage, SessionBoardPage } from './pages/admin/BoardPage'
import { LedgerPage } from './pages/admin/LedgerPage'
import { PeoplePage } from './pages/admin/PeoplePage'
import { SessionsPage } from './pages/admin/SessionsPage'
import { SettingsPage } from './pages/admin/SettingsPage'

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false } },
})

function Admin() {
  return (
    <AdminGate>
      <Routes>
        <Route index element={<CurrentBoardPage />} />
        <Route path="sessions" element={<SessionsPage />} />
        <Route path="sessions/:id" element={<SessionBoardPage />} />
        <Route path="people" element={<PeoplePage />} />
        <Route path="ledger" element={<LedgerPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Routes>
    </AdminGate>
  )
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Toasts>
        <BrowserRouter>
          <Routes>
            <Route path="/g/:token" element={<JoinPage />} />
            <Route
              path="/"
              element={
                <ClubGate>
                  <CheckinPage />
                </ClubGate>
              }
            />
            <Route
              path="/me"
              element={
                <ClubGate>
                  <MePage />
                </ClubGate>
              }
            />
            <Route
              path="/admin/*"
              element={
                <ClubGate>
                  <Admin />
                </ClubGate>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </Toasts>
    </QueryClientProvider>
  )
}

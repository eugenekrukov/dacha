import { Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth/AuthContext'
import { GardenProvider, useGardens } from './garden/GardenContext'
import Layout from './components/Layout'
import CookieConsentBanner from './components/CookieConsentBanner'
import LoginScreen from './screens/LoginScreen'
import PasswordResetScreen from './screens/PasswordResetScreen'
import TodayScreen from './screens/TodayScreen'
import CreateGardenScreen from './screens/CreateGardenScreen'
import OnboardingCropsScreen from './screens/OnboardingCropsScreen'
import EditGardenScreen from './screens/EditGardenScreen'
import PlantingsScreen from './screens/PlantingsScreen'
import PlantingDetailScreen from './screens/PlantingDetailScreen'
import CropsScreen from './screens/CropsScreen'
import CropDetailScreen from './screens/CropDetailScreen'
import GuideScreen from './screens/GuideScreen'
import GuideDetailScreen from './screens/GuideDetailScreen'
import ReferenceScreen from './screens/ReferenceScreen'
import CalendarScreen from './screens/CalendarScreen'
import JournalScreen from './screens/JournalScreen'
import HarvestsScreen from './screens/HarvestsScreen'
import ProfileScreen from './screens/ProfileScreen'
import SeedsScreen from './screens/SeedsScreen'
import SettingsScreen from './screens/SettingsScreen'
import PaywallScreen from './screens/PaywallScreen'
import VerifyEmailScreen from './screens/VerifyEmailScreen'

// Если у пользователя ещё нет участка — ведём на онбординг создания.
function GardenGate() {
  const { gardens, loading } = useGardens()
  if (loading) return <p className="p-6 font-bold text-muted">Загрузка…</p>
  if (gardens.length === 0) return <Navigate to="/garden/new" replace />
  return <Outlet />
}

export default function App() {
  const { isAuthed, loading } = useAuth()

  if (loading) {
    return <p className="p-6 font-bold text-muted">Загрузка…</p>
  }

  if (!isAuthed) {
    return (
      <>
        <Routes>
          <Route path="/reset-password" element={<PasswordResetScreen />} />
          {/* Тот же каркас и меню, что после входа: справочник открыт всем,
              личные вкладки показывают вход (после входа — туда же, где был). */}
          <Route element={<Layout />}>
            <Route path="/login" element={<LoginScreen />} />
            <Route path="/reference" element={<ReferenceScreen />} />
            <Route path="/crops" element={<CropsScreen />} />
            <Route path="/crops/:id" element={<CropDetailScreen />} />
            <Route path="/guide" element={<GuideScreen />} />
            <Route path="/guide/:slug" element={<GuideDetailScreen />} />
            {['/today', '/calendar', '/plantings', '/profile'].map((p) => (
              <Route key={p} path={p} element={<LoginScreen />} />
            ))}
          </Route>
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
        <CookieConsentBanner />
      </>
    )
  }

  return (
    <GardenProvider>
      <Routes>
        <Route path="/garden/new" element={<CreateGardenScreen />} />
        <Route path="/garden/crops" element={<OnboardingCropsScreen />} />
        <Route element={<GardenGate />}>
          <Route element={<Layout />}>
            <Route path="/today" element={<TodayScreen />} />
            <Route path="/profile" element={<ProfileScreen />} />
            <Route path="/garden/edit" element={<EditGardenScreen />} />
            <Route path="/plantings" element={<PlantingsScreen />} />
            <Route path="/plantings/:id" element={<PlantingDetailScreen />} />
            <Route path="/calendar" element={<CalendarScreen />} />
            <Route path="/crops" element={<CropsScreen />} />
            <Route path="/crops/:id" element={<CropDetailScreen />} />
            <Route path="/guide" element={<GuideScreen />} />
            <Route path="/guide/:slug" element={<GuideDetailScreen />} />
            <Route path="/reference" element={<ReferenceScreen />} />
            <Route path="/journal" element={<JournalScreen />} />
            <Route path="/harvests" element={<HarvestsScreen />} />
            <Route path="/seeds" element={<SeedsScreen />} />
            <Route path="/settings" element={<SettingsScreen />} />
            <Route path="/paywall" element={<PaywallScreen />} />
            <Route path="/verify-email" element={<VerifyEmailScreen />} />
            {/* Регистрация гостя (claim) — доступна и залогиненному гостю */}
            <Route path="/register" element={<LoginScreen initialMode="register" />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/today" replace />} />
      </Routes>
      <CookieConsentBanner />
    </GardenProvider>
  )
}

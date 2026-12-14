import { Navigate, Route, Routes } from 'react-router'
import { AppShell, RequireAuth } from './components'
import { BudgetPage } from './modules/budget/BudgetPage'
import { DestinationPage } from './modules/destination/DestinationPage'
import { ItineraryPage } from './modules/itinerary/ItineraryPage'
import { JournalPage } from './modules/journal/JournalPage'
import { DataSourcesPage } from './pages/DataSourcesPage'
import { DesignGalleryPage } from './pages/DesignGalleryPage'
import { LoginPage } from './pages/LoginPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { RegisterPage } from './pages/RegisterPage'
import { TripCreatePage } from './pages/TripCreatePage'
import { TripDetailPage } from './pages/TripDetailPage'
import { TripsListPage } from './pages/TripsListPage'

/**
 * All routes of the app. /login and /register are open to everyone; every other page needs a
 * signed-in user (RequireAuth) and renders inside AppShell (navigation bar and
 * content column). The four module pages are nested under a trip.
 */
export function App() {
  return (
    <Routes>
      <Route path="login" element={<LoginPage />} />
      <Route path="register" element={<RegisterPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/trips" replace />} />
          {/* Destination consultation happens before a trip exists, so it has its own page. */}
          <Route path="destination" element={<DestinationPage />} />
          <Route path="trips" element={<TripsListPage />} />
          <Route path="trips/new" element={<TripCreatePage />} />
          <Route path="trips/:tripId" element={<TripDetailPage />}>
            <Route index element={<Navigate to="destination" replace />} />
            <Route path="destination" element={<DestinationPage />} />
            <Route path="budget" element={<BudgetPage />} />
            <Route path="itinerary" element={<ItineraryPage />} />
            <Route path="journal" element={<JournalPage />} />
          </Route>
          <Route path="settings/data-sources" element={<DataSourcesPage />} />
          <Route path="design" element={<DesignGalleryPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  )
}

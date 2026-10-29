import { Navigate, Route, Routes } from 'react-router'
import { AppShell } from './components'
import { BudgetPage } from './modules/budget/BudgetPage'
import { DestinationPage } from './modules/destination/DestinationPage'
import { ItineraryPage } from './modules/itinerary/ItineraryPage'
import { JournalPage } from './modules/journal/JournalPage'
import { DataSourcesPage } from './pages/DataSourcesPage'
import { DesignGalleryPage } from './pages/DesignGalleryPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { TripCreatePage } from './pages/TripCreatePage'
import { TripDetailPage } from './pages/TripDetailPage'
import { TripsListPage } from './pages/TripsListPage'

/**
 * All routes of the app. Every page renders inside AppShell (navigation bar
 * and content column). The four module pages are nested under a trip.
 */
export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to="/trips" replace />} />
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
    </Routes>
  )
}

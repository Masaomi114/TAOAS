import { Navigate, Route, Routes } from 'react-router'
import { AppShell, RequireAuth } from './components'
import { HOME_PATH } from './components/RequireAuth/currentUser'
import { BudgetPage } from './modules/budget/BudgetPage'
import { AssistantLayout } from './modules/destination/AssistantLayout'
import { DestinationChatPage } from './modules/destination/DestinationChatPage'
import { TripDestinationPage } from './modules/destination/TripDestinationPage'
import { ItineraryPage } from './modules/itinerary/ItineraryPage'
import { MomentsPage } from './modules/journal/MomentsPage'
import { JournalPage } from './modules/journal/JournalPage'
import { DataSourcesPage } from './pages/DataSourcesPage'
import { DesignGalleryPage } from './pages/DesignGalleryPage'
import { LoginPage } from './pages/LoginPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { RegisterPage } from './pages/RegisterPage'
import { TripCreatePage } from './pages/TripCreatePage'
import { TripDraftProvider } from './pages/TripDraftProvider'
import { TripDetailPage } from './pages/TripDetailPage'
import { TripsListPage } from './pages/TripsListPage'

/**
 * All routes of the app. /login and /register are open to everyone; every other page needs a
 * signed-in user (RequireAuth) and renders inside AppShell (top app bar and
 * content area). The signed-in home is the travel assistant.
 *
 * - /destination and /trips/new share TripDraftProvider and AssistantLayout,
 *   so a trip draft (and later the chat) survives moving between them. The
 *   provider is per account and is dropped when the user leaves both pages.
 * - The four module pages are nested under a trip; TripDetailPage loads the
 *   trip once and keeps it while the user switches modules.
 */
export function App() {
  return (
    <Routes>
      <Route path="login" element={<LoginPage />} />
      <Route path="register" element={<RegisterPage />} />
      <Route element={<RequireAuth allowGuests />}>
        <Route element={<AppShell />}>
          <Route path="moments" element={<MomentsPage />} />
        </Route>
      </Route>
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to={HOME_PATH} replace />} />
          <Route
            element={
              <TripDraftProvider>
                <AssistantLayout />
              </TripDraftProvider>
            }
          >
            {/* The assistant works before a trip exists, so it has its own page. */}
            <Route path="destination" element={<DestinationChatPage />} />
            <Route path="trips/new" element={<TripCreatePage />} />
          </Route>
          <Route path="trips" element={<TripsListPage />} />
          <Route path="trips/:tripId" element={<TripDetailPage />}>
            <Route index element={<Navigate to="destination" replace />} />
            {/* Destination inside a trip: the saved trip, never a new chat or a second create. */}
            <Route path="destination" element={<TripDestinationPage />} />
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

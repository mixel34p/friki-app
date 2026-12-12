import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { ToastProvider } from './components/Toast'
import Layout from './components/Layout'
import PwaNavigation from './components/PwaNavigation'
import LoadingSpinner from './components/LoadingSpinner'
import SEO from './components/SEO'
import Login from './pages/Login'
import Register from './pages/Register'
import ForgotPassword from './pages/ForgotPassword'
import ConfirmEmail from './pages/ConfirmEmail'
import UpdatePassword from './pages/UpdatePassword'
import Home from './pages/Home'
import LegalPage from './pages/LegalPage'

import Profile from './pages/Profile'
import SavedPage from './pages/SavedPage'
import { SavedItemsProvider } from './context/SavedItemsContext'
import EditProfile from './pages/EditProfile'
import SettingsHome from './pages/SettingsHome'
import { isStandalonePwa } from './lib/pwaRouteTransition'
import Library from './pages/Library'
import WorkPage from './pages/WorkPage'
import { MessagesProvider } from './context/MessagesContext'
import MessagesPage from './pages/messages/MessagesPage'
import CompareProfiles from './pages/CompareProfiles'
import UserReviews from './pages/UserReviews'
import UserDiary from './pages/UserDiary'
import UserLibrary from './pages/UserLibrary'
import FavoritesEditor from './pages/FavoritesEditor'
import LogPage from './pages/LogPage'
import UserTierlists from './pages/UserTierlists'
import UserTemplates from './pages/UserTemplates'
import ReviewDetail from './pages/ReviewDetail'
import SharePage from './pages/SharePage'
import ProfileInvitation from './pages/ProfileInvitation'
import InvitationAttribution from './components/InvitationAttribution'
import PostDetail from './pages/PostDetail'
import Search from './pages/Search'
import DiscoverWorks from './pages/DiscoverWorks'
import DiscoverLists from './pages/DiscoverLists'
import WishlistPage from './pages/WishlistPage'
import CustomItemGroupEditor from './pages/CustomItemGroupEditor'
import CustomItemGroupDetail from './pages/CustomItemGroupDetail'
import ActivityPage from './pages/ActivityPage'
import ViewTierlist from './pages/ViewTierlist'
import './index.css'

import { useLocation } from 'react-router-dom'
import Onboarding from './pages/Onboarding'

function getPageTitle(pathname) {
  const parts = pathname.split('/').filter(Boolean)
  const [section, identifier, subpage] = parts
  const exact = {
    '/': 'GeekSphere', '/home': 'Inicio', '/activity': 'Actividad', '/saved': 'Guardados', '/spaces': 'Espacios',
    '/search': 'Busca tus aficiones', '/search/results': 'Busca tus aficiones',
    '/messages': 'Mensajes', '/templates': 'Plantillas', '/old-library': 'Biblioteca',
    '/onboarding': 'Configura tu perfil', '/lists/new': 'Crear lista', '/groups': 'Grupos', '/groups/new': 'Crear grupo', '/custom-groups': 'Grupos', '/settings': 'Ajustes', '/settings/profile': 'Perfil', '/settings/account': 'Cuenta', '/settings/blocked': 'Bloqueados y silenciados', '/share': 'Compartir',
    '/terms': 'Términos de uso', '/privacy': 'Política de privacidad', '/community-guidelines': 'Normas de la comunidad', '/invite': 'Invita a tu esfera',
  }
  if (exact[pathname]) return exact[pathname]
  if (section === 'profile') {
    const names = { reviews: 'Reseñas', diary: 'Diario', tierlists: 'Tierlists', templates: 'Plantillas', wishlist: 'Lista de deseos' }
    return subpage ? `${names[subpage] || 'Perfil'} de ${identifier || 'usuario'}` : `Perfil de ${identifier || 'usuario'}`
  }
  if (section === 'groups' && subpage === 'edit') return 'Editar grupo'
  if (section === 'groups' && identifier) return 'Grupo de elementos'
  if (['game', 'anime', 'manga'].includes(section)) return identifier && parts[2] === 'reviews' ? `Reseñas de ${section === 'game' ? 'videojuegos' : 'anime'}` : { game: 'Videojuego', anime: 'Anime', manga: 'Manga' }[section]
  if (section === 'spaces' && identifier) return 'Espacio'
  if (section === 'posts' && identifier) return 'Publicación'
  if (section === 'lists' && identifier) return parts[2] === 'edit' ? 'Editar lista' : 'Lista'
  if (section === 'templates' && identifier) return parts[2] === 'edit' ? 'Editar plantilla' : 'Plantilla'
  if (section === 'tierlist' && identifier) return 'Tierlist'
  if (section === 'compare') return 'Comparar perfiles'
  if (section === 'discover') {
    const labels = { anime: 'animes', manga: 'manga', games: 'juegos', users: 'usuarios', spaces: 'espacios', lists: 'listas' }
    return identifier === 'users' && subpage === 'all' ? 'Todos los usuarios' : `Descubrir ${labels[identifier] || ''}`.trim()
  }
  if (section === 'messages') return 'Mensajes'
  return section ? section.replace(/-/g, ' ').replace(/^./, letter => letter.toLocaleUpperCase()) : 'GeekSphere'
}

function RouteTitle() {
  const location = useLocation()
  return <SEO title={getPageTitle(location.pathname)} />
}

// Lists System imports
import TemplateGallery from './pages/lists/TemplateGallery'
import ViewTemplate from './pages/lists/ViewTemplate'
import TemplateBuilder from './pages/lists/TemplateBuilder'
import CreateList from './pages/lists/CreateList'
import ViewList from './pages/lists/ViewList'
import CustomItemGroups from './pages/CustomItemGroups'

// Spaces System imports
import SpacesExplore from './pages/spaces/SpacesExplore'
import MySpaces from './pages/spaces/MySpaces'
import SpaceLayout from './pages/spaces/SpaceLayout'
import LiveChat from './pages/spaces/LiveChat'

// Protected Route component
function ProtectedRoute({ children, requireProfile = true }) {
  const { user, profile, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div className="flex items-center justify-center" style={{ minHeight: '100vh' }}>
        <LoadingSpinner size="lg" label="Cargando" />
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace />
  }

  if (requireProfile && !profile && location.pathname !== '/onboarding') {
    return <Navigate to="/onboarding" replace />
  }
  
  if (!requireProfile && profile && location.pathname === '/onboarding') {
      return <Navigate to="/home" replace />
  }

  return children
}

function GuestOrProfileRoute({ children }) {
  const { user, profile, loading } = useAuth()
  if (loading) {
    return <div className="flex items-center justify-center" style={{ minHeight: '100vh' }}><LoadingSpinner size="lg" label="Cargando" /></div>
  }
  if (user && !profile) return <Navigate to="/onboarding" replace />
  return children
}

// Public only route (redirect if logged in)
function PublicOnlyRoute({ children }) {
  const { user, loading, accounts = [] } = useAuth()
  const location = useLocation()
  const isAddingAccount = new URLSearchParams(location.search).get('addAccount') === '1'
  const isPasswordLoginPending = location.pathname === '/login'
    && sessionStorage.getItem('geeksphere.password-login-pending') === '1'
  const savedAccountCount = new Set([...accounts.map(account => account.id), user?.id].filter(Boolean)).size

  if (loading) {
    return (
      <div className="flex items-center justify-center" style={{ minHeight: '100vh' }}>
        <LoadingSpinner size="lg" label="Cargando" />
      </div>
    )
  }

  if (user && !isAddingAccount && !isPasswordLoginPending) {
    return <Navigate to="/home" replace />
  }

  if (user && isAddingAccount && savedAccountCount >= 3) {
    return <Navigate to="/home" replace />
  }

  return children
}

// Placeholder component for pages under construction
function Placeholder({ title }) {
  return (
    <div className="container" style={{ paddingTop: '100px', textAlign: 'center', height: '100vh' }}>
      <h1 style={{ fontFamily: 'var(--font-display)', marginBottom: '1rem', fontSize: '2.5rem' }}>{title}</h1>
      <p style={{ color: 'var(--text-muted)' }}>Esta página está vacía temporalmente para el rework.</p>
    </div>
  )
}

function DiscoverCategoryPlaceholder() {
  const { category } = useParams()
  const labels = { anime: 'Animes', manga: 'Manga', games: 'Juegos', users: 'Usuarios', spaces: 'Espacios', lists: 'Listas' }
  return <Placeholder title={`Descubrir ${labels[category] || ''}`} />
}

function DiscoverCategoryRoute() {
  const { category } = useParams()
  if (['anime', 'games', 'manga'].includes(category)) return <DiscoverWorks />
  if (category === 'users') return <Navigate to="/search?filter=users" replace />
  if (category === 'spaces') return <SpacesExplore />
  if (category === 'lists') return <DiscoverLists />
  return <DiscoverCategoryPlaceholder />
}

function SpacesRootRoute() {
  const { user, profile } = useAuth()
  if (user && !profile) return <Navigate to="/onboarding" replace />
  return user ? <MySpaces /> : <SpacesExplore />
}


function SettingsRoute() {
  return isStandalonePwa() ? <SettingsHome /> : <EditProfile standalone />
}

function SettingsSectionRoute() {
  const { section } = useParams()
  const sections = { profile: 'photos', account: 'account', blocked: 'blocked' }
  if (!isStandalonePwa()) return <Navigate to="/settings" replace />
  if (!sections[section]) return <Navigate to="/settings" replace />
  return <EditProfile key={section} standalone pwaPage pwaSection={sections[section]} />
}

function WorkReviewsRedirect({ mediaType }) {
  const { id } = useParams()
  return <Navigate to={`/${mediaType}/${id}#reviews`} replace />
}

function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <BrowserRouter>
        <SavedItemsProvider>
        <MessagesProvider>
        <RouteTitle />
        <InvitationAttribution />
        <Routes>
          <Route path="/invite/:code" element={<ProfileInvitation />} />
          <Route path="/" element={<Navigate to="/home" replace />} />
          {/* Enlaces del chat antiguo */}
          <Route path="/chat/*" element={<Navigate to="/messages" replace />} />
          <Route path="/connections" element={<Navigate to="/messages" replace />} />
          <Route path="/templates/:id/edit" element={<ProtectedRoute><TemplateBuilder /></ProtectedRoute>} />

          {/* Editor Routes (No Layout) */}
          <Route path="/lists/new" element={<GuestOrProfileRoute><CreateList /></GuestOrProfileRoute>} />
          <Route path="/lists/:id/edit" element={<ProtectedRoute><CreateList /></ProtectedRoute>} />

          {/* Protected routes with Layout */}
          <Route element={<Layout />}>
            <Route path="/terms" element={<LegalPage />} />
            <Route path="/privacy" element={<LegalPage />} />
            <Route path="/community-guidelines" element={<LegalPage />} />
            <Route path="/credits" element={<LegalPage />} />
            <Route path="/onboarding" element={<ProtectedRoute requireProfile={false}><Onboarding /></ProtectedRoute>} />
            <Route path="/login" element={<PublicOnlyRoute><Login /></PublicOnlyRoute>} />
            <Route path="/register" element={<PublicOnlyRoute><Register /></PublicOnlyRoute>} />
            <Route path="/forgot-password" element={<PublicOnlyRoute><ForgotPassword /></PublicOnlyRoute>} />
            <Route path="/confirm-email" element={<ConfirmEmail />} />
            <Route path="/update-password" element={<UpdatePassword />} />
            <Route path="/home" element={<Home />} />
            <Route path="/groups/new" element={<ProtectedRoute><CustomItemGroupEditor /></ProtectedRoute>} />
            <Route path="/groups/:groupId/edit" element={<ProtectedRoute><CustomItemGroupEditor /></ProtectedRoute>} />
            <Route path="/groups/:groupId" element={<CustomItemGroupDetail />} />
            <Route path="/groups" element={<ProtectedRoute><CustomItemGroups /></ProtectedRoute>} />
            <Route path="/custom-groups" element={<Navigate to="/groups" replace />} />
            <Route path="/share" element={<ProtectedRoute><SharePage /></ProtectedRoute>} />
            <Route path="/invite" element={<ProtectedRoute><ProfileInvitation manage /></ProtectedRoute>} />
            <Route path="/posts/:postId" element={<PostDetail />} />
            <Route path="/saved" element={<ProtectedRoute><SavedPage /></ProtectedRoute>} />
            <Route path="/messages/:conversationId?" element={<ProtectedRoute><MessagesPage /></ProtectedRoute>} />
            <Route path="/activity" element={<ProtectedRoute><ActivityPage /></ProtectedRoute>} />
            <Route path="/search" element={<Search />} />
            <Route path="/search/results" element={<Search />} />
            <Route path="/profile/:username?" element={<Profile />} />
            <Route path="/profile/:username/reviews" element={<UserReviews />} />
            <Route path="/profile/:username/diary" element={<UserDiary />} />
            <Route path="/profile/:username/library/:category" element={<UserLibrary />} />
            <Route path="/favorites/edit" element={<ProtectedRoute><FavoritesEditor /></ProtectedRoute>} />
            <Route path="/log/:category?" element={<ProtectedRoute><LogPage /></ProtectedRoute>} />
            <Route path="/profile/:username/tierlists" element={<UserTierlists />} />
            <Route path="/profile/:username/templates" element={<UserTemplates />} />
            <Route path="/settings" element={<ProtectedRoute><SettingsRoute /></ProtectedRoute>} />
            <Route path="/settings/:section" element={<ProtectedRoute><SettingsSectionRoute /></ProtectedRoute>} />
            <Route path="/settings/*" element={<ProtectedRoute><SettingsSectionRoute /></ProtectedRoute>} />
            <Route path="/reviews/:reviewId" element={<ReviewDetail />} />
            <Route path="/edit-profile" element={<Navigate to="/profile?edit=true" replace />} />
            
            {/* OLD TIERLIST REDIRECTS */}
            <Route path="/create-tierlist" element={<ProtectedRoute><Navigate to="/home?createlist=true" replace /></ProtectedRoute>} />
            <Route path="/tierlist/:id" element={<ViewTierlist />} />
            <Route path="/edit-tierlist/:id" element={<Navigate to="/lists/:id/edit" replace />} />
            
            {/* NEW LISTS SYSTEM RUTAS */}
            <Route path="/templates" element={<TemplateGallery />} />
            <Route path="/templates/new" element={<ProtectedRoute><Navigate to="/templates?new=1" replace /></ProtectedRoute>} />
            <Route path="/templates/:id" element={<ViewTemplate />} />
            <Route path="/lists/:id" element={<ViewList />} />
            
            <Route path="/discover" element={<Navigate to="/search" replace />} />
            <Route path="/discover/users/all" element={<Navigate to="/search?filter=users" replace />} />
            <Route path="/discover/:category" element={<DiscoverCategoryRoute />} />
            <Route path="/library/:username?" element={<ProtectedRoute><Navigate to="/profile" replace /></ProtectedRoute>} />
            <Route path="/old-library" element={<ProtectedRoute><Placeholder title="Biblioteca" /></ProtectedRoute>} />
            
            {/* Spaces System */}
            <Route path="/spaces" element={<SpacesRootRoute />} />
            <Route path="/spaces/explore" element={<Navigate to="/discover/spaces" replace />} />
            <Route path="/spaces/:id" element={<SpaceLayout />}>
              <Route path="chat/:channelId" element={<ProtectedRoute><LiveChat /></ProtectedRoute>} />
            </Route>

            {/* Social Discovery Routes */}
            <Route path="/compare/:userId" element={<ProtectedRoute><Placeholder title="Comparar Perfiles" /></ProtectedRoute>} />

            {/* Work Page Routes */}
            <Route path="/game/:id" element={<WorkPage mediaType="game" />} />
            <Route path="/anime/:id" element={<WorkPage mediaType="anime" />} />
            <Route path="/manga/:id" element={<WorkPage mediaType="manga" />} />
            <Route path="/manga/:id/reviews" element={<WorkReviewsRedirect mediaType="manga" />} />
            <Route path="/game/:id/reviews" element={<WorkReviewsRedirect mediaType="game" />} />
            <Route path="/anime/:id/reviews" element={<WorkReviewsRedirect mediaType="anime" />} />
            <Route path="/profile/:username/wishlist" element={<WishlistPage />} />
          </Route>

          {/* Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <PwaNavigation />
        </MessagesProvider>
        </SavedItemsProvider>
        </BrowserRouter>
      </ToastProvider>
    </AuthProvider>
  )
}

export default App



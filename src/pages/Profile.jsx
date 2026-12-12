
import { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useParams, Link, useNavigate, useSearchParams, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import DefaultAvatar from '../components/DefaultAvatar'
import SendDialog from '../components/SendDialog'
import { AlignmentIcon } from '../components/AlignmentBoard'
import { listTypeLabel } from '../lib/listTypes'
import { hasCustomAvatar } from '../lib/avatar'
import { supabase } from '../lib/supabase'
import { getAccentTextColor, getProfilePalette, getVisibleAccentColor } from '../lib/colorContrast'
import { getProfileFontStack, getProfileTypography } from '../lib/profileFonts'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useToast } from '../components/Toast'
import FollowsModal from '../components/FollowsModal'
import EditProfile from './EditProfile'
import ProfileLibrary from '../components/ProfileLibrary'
import LibraryGrid from '../components/LibraryGrid'
import ListLikeButton from '../components/ListLikeButton'
import { getPinnedPosts, getPostsByUser, pinnedPostIds } from '../lib/postService'
import { entryCover, entryPath, entryTitle, formatRating, getLatestLibraryEntries } from '../lib/libraryShelfService'
import { navigateBackOrHome } from '../lib/navigation'
import { navigatePwaRoute } from '../lib/pwaRouteTransition'
import { FeedCard, PostCard } from './Home'
import { getReposts } from '../lib/repostService'

import LoadingSpinner from '../components/LoadingSpinner'
import './Profile.css'
import { SocialIcons } from '../components/SocialIcons'
import SEO from '../components/SEO'
import { findMentions } from '../lib/mentions'
import useMentionProfiles from '../hooks/useMentionProfiles'

/* ── SVG icons ── */
const IconEdit = () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
    </svg>
)

const IconUserPlus = () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <line x1="19" y1="8" x2="19" y2="14" /><line x1="22" y1="11" x2="16" y2="11" />
    </svg>
)

const IconUserCheck = () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <polyline points="16 11 18 13 22 9" />
    </svg>
)

const IconMapPin = () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
        <circle cx="12" cy="10" r="3" />
    </svg>
)

const IconGamepad = () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="6" y1="12" x2="10" y2="12"></line><line x1="8" y1="10" x2="8" y2="14"></line><line x1="15" y1="13" x2="15.01" y2="13"></line><line x1="18" y1="11" x2="18.01" y2="11"></line><rect x="2" y="6" width="20" height="12" rx="2"></rect></svg>
)

const IconTV = () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="7" width="20" height="15" rx="2" ry="2"></rect><polyline points="17 2 12 7 7 2"></polyline></svg>
)

/* ── Social link helpers ── */
const SOCIAL_ICONS_MAP = {
    twitter:   <SocialIcons.Twitter />,
    instagram: <SocialIcons.Instagram />,
    twitch:    <SocialIcons.Twitch />,
    youtube:   <SocialIcons.YouTube />,
    discord:   <SocialIcons.Discord />,
    steam:     <SocialIcons.Steam />,
    reddit:    <SocialIcons.Reddit />,
    tiktok:    <SocialIcons.TikTok />,
    github:    <SocialIcons.GitHub />,
    website:   <SocialIcons.Website />
}


const getSocialLink = (platform, handle) => {
    if (!handle) return null
    if (handle.startsWith('http://') || handle.startsWith('https://')) return handle
    const clean = handle.replace('@', '')
    switch (platform) {
        case 'twitter':   return `https://x.com/${clean}`
        case 'instagram': return `https://instagram.com/${clean}`
        case 'twitch':    return `https://twitch.tv/${clean}`
        case 'steam':     return `https://steamcommunity.com/id/${clean}`
        case 'youtube':   return `https://youtube.com/@${clean}`
        case 'reddit':    return `https://reddit.com/user/${clean}`
        case 'tiktok':    return `https://tiktok.com/@${clean}`
        case 'github':    return `https://github.com/${clean}`
        case 'discord':   return null
        default:          return handle
    }
}

function extractBannerPalette(imageUrl) {
    if (!imageUrl || typeof Image === 'undefined' || typeof document === 'undefined') return Promise.resolve(null)
    return new Promise(resolve => {
        const image = new Image()
        image.crossOrigin = 'anonymous'
        image.onload = () => {
            try {
                const canvas = document.createElement('canvas')
                const context = canvas.getContext('2d', { willReadFrequently: true })
                if (!context) return resolve(null)
                canvas.width = 36
                canvas.height = 36
                context.drawImage(image, 0, 0, canvas.width, canvas.height)
                const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
                const buckets = new Map()
                for (let i = 0; i < data.length; i += 4) {
                    if (data[i + 3] < 180) continue
                    const channels = [data[i], data[i + 1], data[i + 2]]
                    const key = channels.map(value => Math.round(value / 32)).join(',')
                    const bucket = buckets.get(key) || { count: 0, totals: [0, 0, 0] }
                    bucket.count += 1
                    channels.forEach((value, index) => { bucket.totals[index] += value })
                    buckets.set(key, bucket)
                }
                const dominant = [...buckets.values()]
                    .sort((a, b) => b.count - a.count)
                    .slice(0, 8)
                    .map(bucket => bucket.totals.map(value => Math.round(value / bucket.count)))
                const primary = dominant[0]
                const secondary = dominant.slice(1).find(color =>
                    Math.sqrt(color.reduce((distance, value, index) => distance + (value - primary[index]) ** 2, 0)) >= 42
                ) || dominant[1]
                const colors = [primary, secondary].filter(Boolean).map(channels => `#${channels.map(value => value.toString(16).padStart(2, '0')).join('')}`)
                resolve(colors.length ? colors : null)
            } catch {
                // Cross origin or unsupported image decoding: the configured accent is the fallback.
                resolve(null)
            }
        }
        image.onerror = () => resolve(null)
        image.src = imageUrl
    })
}



const LATEST_TYPE_LABEL = { anime: 'Anime', game: 'Juego', manga: 'Manga' }
const latestWhen = value => {
    const days = Math.floor((Date.now() - new Date(value).getTime()) / 86400000)
    if (!Number.isFinite(days) || days < 1) return 'Hoy'
    if (days === 1) return 'Ayer'
    if (days < 7) return `Hace ${days} días`
    if (days < 30) return `Hace ${Math.floor(days / 7)} sem.`
    return new Date(value).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
}

/** Post fijado en la cabecera: con imagen solo la imagen; sin imagen, el texto en la burbuja de color. */
function PinnedPostTile({ post }) {
    const media = Array.isArray(post.media) ? post.media : []
    const hidden = Boolean(post.contains_spoiler || post.is_sensitive)
    const accent = post.author?.theme_color || 'var(--brand-primary)'
    const eye = <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24M1 1l22 22" /></svg>
    return (
        <Link to={`/posts/${post.id}`} className={`profile-pinned-tile${media.length ? ' has-media' : ' is-text'}${hidden ? ' is-hidden' : ''}`}
            style={!media.length && !hidden ? { background: accent, color: getAccentTextColor(post.author?.theme_color) } : undefined}
            aria-label={media.length ? 'Abrir publicación fijada' : `Abrir publicación fijada: ${post.body || ''}`}>
            {media.length ? <img src={media[0].url} alt="" loading="lazy" decoding="async" /> : !hidden && <span className="profile-pinned-text">{post.body}</span>}
            {hidden && <span className="profile-pinned-veil">{eye}</span>}
        </Link>
    )
}

// La bio admite @menciones: se convierten en enlaces internos al perfil (sin notificar a nadie).
const BIO_MARKDOWN_COMPONENTS = {
    a: ({ href = '', children, ...props }) => href.startsWith('/profile/')
        ? <Link className="post-mention-link" to={href}>{children}</Link>
        : <a href={href} {...props}>{children}</a>,
}
function linkBioMentions(text, mentions) {
    const known = new Map(mentions.filter(mention => mention.profile?.username).map(mention => [mention.username.toLowerCase(), mention.profile.username]))
    let output = ''
    let cursor = 0
    for (const match of findMentions(text)) {
        const username = known.get(match.username.toLowerCase())
        if (!username) continue
        output += text.slice(cursor, match.start) + `[@${match.username}](/profile/${encodeURIComponent(username)})`
        cursor = match.end
    }
    return output + text.slice(cursor)
}

export default function Profile() {
    const { username } = useParams()
    const location = useLocation()
    const { user, profile: myProfile } = useAuth()
    const [searchParams, setSearchParams] = useSearchParams()

    const [profile, setProfile] = useState(null)
    const [bannerColors, setBannerColors] = useState(null)
    const [isFollowing, setIsFollowing] = useState(false)
    const [isFollowedBy, setIsFollowedBy] = useState(false)
    const [loading, setLoading] = useState(true)
    const [sendOpen, setSendOpen] = useState(false)
    const [followsModal, setFollowsModal] = useState({ isOpen: false, type: 'followers' })
    const [isPlaying, setIsPlaying] = useState(false)
    const audioRef = useRef(null)
    const [activeProfileTab, setActiveProfileTab] = useState('biblioteca')
    const bioMentionProfiles = useMentionProfiles(useMemo(() => [profile?.bio || ''], [profile?.bio]))
    const bioWithMentions = linkBioMentions(profile?.bio || '', bioMentionProfiles)
    // «Compartidos»: posts y reseñas de otras personas que este perfil ha reposteado (se carga al abrir la pestaña).
    const [sharedItems, setSharedItems] = useState({ userId: null, loading: false, error: '', items: [] })
    const [userLists, setUserLists] = useState([])
    const [userTemplates, setUserTemplates] = useState([])
    const [profileListsLoading, setProfileListsLoading] = useState(true)
    const [profilePosts, setProfilePosts] = useState([])
    const [profilePostsLoading, setProfilePostsLoading] = useState(false)
    const [profilePostsError, setProfilePostsError] = useState('')
    const [profilePostColumnCount, setProfilePostColumnCount] = useState(2)
    const profilePostsGridRef = useRef(null)
    const profileHeaderRef = useRef(null)
    const profileIdentityRef = useRef(null)

    const { toast } = useToast()
    const isOwnProfile = !username || username === myProfile?.username
    useLayoutEffect(() => {
        const header = profileHeaderRef.current
        const identity = profileIdentityRef.current
        if (!header || !identity) return undefined

        const updateBannerFade = () => {
            const fadeEnd = identity.getBoundingClientRect().bottom - header.getBoundingClientRect().top
            header.style.setProperty('--profile-banner-fade-end', `${fadeEnd}px`)
        }

        updateBannerFade()
        if (typeof ResizeObserver === 'undefined') return undefined

        const observer = new ResizeObserver(updateBannerFade)
        observer.observe(header, { box: 'border-box' })
        observer.observe(identity, { box: 'border-box' })
        return () => observer.disconnect()
    }, [loading, profile?.id])

    useEffect(() => {
        let active = true
        setBannerColors(null)
        if (profile?.banner_url) {
            extractBannerPalette(profile.banner_url).then(colors => {
                if (active) setBannerColors(colors)
            })
        }
        return () => { active = false }
    }, [profile?.id, profile?.banner_url])

    useEffect(() => {
        const layout = document.querySelector('.layout')
        if (!layout) return undefined
        const hasProfileColors = profile?.theme_color || profile?.banner_color || bannerColors
        const palette = hasProfileColors
            ? getProfilePalette(bannerColors || profile.banner_color || profile.theme_color, profile.theme_color || '#14b8a6')
            : null
        const background = palette?.['--profile-page-bg'] || '#080808'
        layout.style.setProperty('--profile-tail-bg', background)
        return () => layout.style.removeProperty('--profile-tail-bg')
    }, [profile?.id, profile?.theme_color, profile?.banner_color, bannerColors])

    const [pinnedPosts, setPinnedPosts] = useState([])
    // «Lo último»: la última obra registrada, en el hueco entre el botón y los fijados (solo PC).
    const [latestEntries, setLatestEntries] = useState([])
    useEffect(() => {
        let active = true
        setLatestEntries([])
        if (!profile?.id || !pinnedPostIds(profile).length) return () => { active = false }
        getLatestLibraryEntries(profile.id, 2)
            .then(entries => { if (active) setLatestEntries(entries) })
            .catch(() => {})
        return () => { active = false }
    }, [profile?.id, (profile?.pinned_post_ids || []).length > 0])
    useEffect(() => {
        let active = true
        if (!profile?.id || !pinnedPostIds(profile).length) {
            setPinnedPosts([])
            return () => { active = false }
        }
        getPinnedPosts(profile)
            .then(posts => { if (active) setPinnedPosts(posts) })
            .catch(error => {
                console.error('No se pudieron cargar los posts fijados:', error)
                if (active) setPinnedPosts([])
            })
        return () => { active = false }
    }, [profile?.id, (profile?.pinned_post_ids || []).join(',')])

    useEffect(() => {
        let active = true
        if (!profile?.id) {
            setProfilePosts([])
            return () => { active = false }
        }
        setProfilePostsLoading(true)
        setProfilePostsError('')
        getPostsByUser(profile.id)
            .then(posts => { if (active) setProfilePosts(posts) })
            .catch(error => {
                console.error('No se pudieron cargar los posts del perfil:', error)
                if (active) setProfilePostsError('No se pudieron cargar las publicaciones.')
            })
            .finally(() => { if (active) setProfilePostsLoading(false) })
        return () => { active = false }
    }, [profile?.id])

    useEffect(() => {
        let active = true
        if (!profile?.id) {
            setUserLists([])
            setUserTemplates([])
            setProfileListsLoading(false)
            return () => { active = false }
        }
        setUserLists([])
        setUserTemplates([])
        setProfileListsLoading(true)
        import('../lib/listService.js').then(({ getUserLists, getUserTemplates }) => Promise.all([
            getUserLists(profile.id),
            getUserTemplates(profile.id),
        ])).then(([lists, templates]) => {
            if (!active) return
            setUserLists(lists || [])
            setUserTemplates(templates || [])
        }).catch(error => {
            console.error('No se pudieron cargar las listas del perfil:', error)
        }).finally(() => {
            if (active) setProfileListsLoading(false)
        })
        return () => { active = false }
    }, [profile?.id])

    useEffect(() => {
        const grid = profilePostsGridRef.current
        if (!grid || typeof ResizeObserver === 'undefined') return undefined
        const updateColumns = entries => {
            const width = entries[0]?.contentRect.width || grid.clientWidth
            const gap = parseFloat(window.getComputedStyle(grid).columnGap) || 18
            const isMobile = window.matchMedia('(max-width: 768px)').matches
            const postWidth = isMobile ? 180 : 230
            const minimumColumns = isMobile ? 2 : 1
            setProfilePostColumnCount(Math.max(minimumColumns, Math.floor((width + gap) / (postWidth + gap))))
        }
        const observer = new ResizeObserver(updateColumns)
        observer.observe(grid)
        return () => observer.disconnect()
    }, [profilePosts.length, activeProfileTab, sharedItems.items.length, sharedItems.loading])

    const sharedRequested = useRef(null)
    useEffect(() => {
        // Una carga por perfil; sin depender del propio estado (si no, la carga se cancelaba a sí misma).
        if (activeProfileTab !== 'compartidos' || !profile?.id || sharedRequested.current === profile.id) return undefined
        sharedRequested.current = profile.id
        let active = true
        let finished = false
        setSharedItems({ userId: profile.id, loading: true, error: '', items: [] })
        getReposts(profile.id, { limit: 60 })
            .then(items => { finished = true; if (active) setSharedItems({ userId: profile.id, loading: false, error: '', items }) })
            .catch(error => {
                finished = true
                console.error('No se pudo cargar lo compartido:', error)
                if (active) setSharedItems({ userId: profile.id, loading: false, error: 'No se pudo cargar lo compartido.', items: [] })
            })
        return () => { active = false; if (!finished) sharedRequested.current = null }
    }, [activeProfileTab, profile?.id])
    const sharedColumns = Array.from({ length: profilePostColumnCount }, () => ({ height: 0, items: [] }))
    sharedItems.items.forEach(item => {
        const body = item.type === 'post' ? item.post.body : item.review.review_text
        const column = sharedColumns.reduce((best, current) => (current.height < best.height ? current : best), sharedColumns[0])
        column.items.push(item)
        column.height += 64 + (body ? Math.min(150, Math.ceil(body.length / 34) * 22) : 0) + (item.type === 'review' || item.post.media?.length ? 220 : 0)
    })

    // Los fijados se ven en la cabecera del perfil, no en la pestaña Posts.
    const pinnedIds = pinnedPostIds(profile)
    const visibleProfilePosts = profilePosts.filter(post => !pinnedIds.includes(post.id))
    const profilePostColumns = Array.from({ length: profilePostColumnCount }, () => ({ height: 0, posts: [] }))
    visibleProfilePosts.forEach(post => {
        const target = profilePostColumns.reduce((shortest, column, index, columns) =>
            column.height < columns[shortest].height ? index : shortest, 0)
        const estimatedHeight = 58 + (post.body ? Math.min(130, Math.ceil(post.body.length / 34) * 20) : 0) + (post.media?.length ? 150 : 0)
        profilePostColumns[target].posts.push(post)
        profilePostColumns[target].height += estimatedHeight + 10
    })

    const navigate = useNavigate()
    const [isScrolled, setIsScrolled] = useState(false)
    const isStandalonePwa = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone === true
    const isOtherProfile = Boolean(username && username !== myProfile?.username)
    const isOwnProfileFromNav = isStandalonePwa && isOwnProfile && location.state?.fromBottomNav === true
    const [isClosingPwaProfile, setIsClosingPwaProfile] = useState(false)
    const handleProfileBack = () => {
        if (!isStandalonePwa || !isOtherProfile) return navigateBackOrHome(navigate)
        setIsClosingPwaProfile(true)
        window.setTimeout(() => navigateBackOrHome(navigate), 280)
    }

    useEffect(() => {
        if (!isStandalonePwa || !isOtherProfile) return undefined
        document.body.classList.add('pwa-visited-profile-open')
        return () => document.body.classList.remove('pwa-visited-profile-open')
    }, [isStandalonePwa, isOtherProfile])

    useEffect(() => {
        document.body.classList.add('profile-no-main-header-on-mobile')

        const handleScroll = () => {
            setIsScrolled(window.scrollY > 300)
        }
        window.addEventListener('scroll', handleScroll)

        return () => {
            document.body.classList.remove('profile-no-main-header-on-mobile')
            window.removeEventListener('scroll', handleScroll)
        }
    }, [])

    useEffect(() => {
        if (audioRef.current) {
            audioRef.current.pause()
            audioRef.current = null
        }
        setIsPlaying(false)
        loadProfile()
        }, [username, myProfile])

    const getCollageImages = (content) => {
        let images = [];
        if (!content) return images;
        
        const addImg = (item) => {
            if (!item) return;
            const img = item.image_url || item.cover_url || (item.cover && item.cover.url);
            if (img && !images.includes(img)) {
                images.push(img);
            }
        };

        if (Array.isArray(content)) {
            // Ranking format
            for (const item of content) {
                addImg(item);
                if (images.length === 4) return images;
            }
        } else {
            // Tierlist or Grid format
            const priorities = ['S', '#1', 'Top', 'God Tier', 'A', '#2', 'B', '#3', 'C', '#4', 'D', '#5', 'E', 'F'];
            // Try priorities first
            for (const key of priorities) {
                if (content[key]) {
                    if (Array.isArray(content[key])) {
                        for (const item of content[key]) {
                            addImg(item);
                            if (images.length === 4) return images;
                        }
                    } else {
                        addImg(content[key]);
                        if (images.length === 4) return images;
                    }
                }
            }
            // Then any other row/cell
            for (const key in content) {
                if (!priorities.includes(key) && content[key]) {
                    if (Array.isArray(content[key])) {
                        for (const item of content[key]) {
                            addImg(item);
                            if (images.length === 4) return images;
                        }
                    } else {
                        addImg(content[key]);
                        if (images.length === 4) return images;
                    }
                }
            }
        }
        return images;
    }

    const loadProfile = async () => {
        try {
            setIsFollowing(false)
            setIsFollowedBy(false)
            let profileData, userId

            if (isOwnProfile) {
                profileData = myProfile
                userId = user?.id
            } else {
                const { data } = await supabase
                    .from('profiles').select('*')
                    .eq('username', username).single()
                profileData = data
                userId = data?.id
            }


            setProfile(profileData)

            if (!userId) { setLoading(false); return }

            if (!isOwnProfile && user) {
                const [followingResult, followedByResult] = await Promise.all([
                    supabase.from('follows').select('id')
                        .eq('follower_id', user.id).eq('following_id', userId).maybeSingle(),
                    supabase.from('follows').select('id')
                        .eq('follower_id', userId).eq('following_id', user.id).maybeSingle()
                ])
                setIsFollowing(!!followingResult.data)
                setIsFollowedBy(!!followedByResult.data)
            }
        } catch (err) {
            console.error('Error loading profile:', err)
        } finally {
            setLoading(false)
        }
    }

    const handleFollow = async () => {
        if (!user) {
            navigate('/register')
            return
        }
        if (!profile) {
            navigate('/onboarding')
            return
        }
        if (!myProfile) {
            navigate('/onboarding')
            return
        }
        try {
            if (isFollowing) {
                await supabase.from('follows').delete()
                    .eq('follower_id', user.id).eq('following_id', profile.id)
                setIsFollowing(false)
            } else {
                await supabase.from('follows').insert({ follower_id: user.id, following_id: profile.id })
                setIsFollowing(true)
            }
        } catch (err) { console.error('Follow error:', err) }
    }

    const followLabel = isFollowing
        ? isFollowedBy ? 'Amigos' : 'Siguiendo'
        : isFollowedBy ? 'Seguir también' : 'Seguir'

    useEffect(() => {
        return () => {
            if (audioRef.current) {
                audioRef.current.pause()
                audioRef.current = null
            }
        }
    }, [])

    const togglePlay = async () => {
        let songData = profile?.profile_song
        if (typeof songData === 'string') {
            try { songData = JSON.parse(songData) } catch (e) { return }
        }
        if (!songData) return

        if (!audioRef.current) {
            let finalUrl = songData.previewUrl;
            
            // Si es de Deezer y tenemos ID, pillamos la URL fresca porque la preview caduca
            if (songData.trackId && (songData.provider === 'deezer' || !songData.provider)) {
                try {
                    finalUrl = await new Promise((resolve) => {
                        const cbName = 'dzCb_' + Date.now() + Math.floor(Math.random()*1000);
                        const scriptId = 'dzScript_' + cbName;
                        window[cbName] = (data) => {
                            document.getElementById(scriptId)?.remove();
                            delete window[cbName];
                            resolve(data?.preview || songData.previewUrl);
                        };
                        const script = document.createElement('script');
                        script.id = scriptId;
                        script.src = `https://api.deezer.com/track/${songData.trackId}?output=jsonp&callback=${cbName}`;
                        document.body.appendChild(script);
                        setTimeout(() => resolve(songData.previewUrl), 3000);
                    });
                } catch(e) {}
            }

            if (!finalUrl) return;

            const audio = new Audio(finalUrl)
            audio.volume = 0.5
            
            // Sincronizar estado con eventos nativos
            audio.onplay = () => setIsPlaying(true)
            audio.onpause = () => setIsPlaying(false)
            audio.onended = () => {
                setIsPlaying(false)
                audio.currentTime = 0 // Reiniciar al acabar
                audio.volume = 0.5    // Restaurar volumen original
            }

            // Efecto de fade-out en los últimos 3 segundos para que no corte brusco
            audio.ontimeupdate = () => {
                if (!audio.duration) return
                const timeLeft = audio.duration - audio.currentTime
                if (timeLeft < 3 && timeLeft > 0) {
                    audio.volume = Math.max(0, (timeLeft / 3) * 0.5)
                }
            }

            audioRef.current = audio
        }

        if (audioRef.current.paused) {
            audioRef.current.play().catch(e => console.log('Auto-play blocked or error:', e))
        } else {
            audioRef.current.pause()
        }
    }

    const renderSongPlayer = (className) => {
        let parsedSong = null
        if (profile?.profile_song) {
            if (typeof profile.profile_song === 'object') parsedSong = profile.profile_song
            else if (typeof profile.profile_song === 'string') {
                try { parsedSong = JSON.parse(profile.profile_song) } catch (e) { /* ignore */ }
            }
        }
        if (!parsedSong?.previewUrl) return null

        return (
            <div className={`custom-song-pill ${className}`} onClick={togglePlay}>
                <div className={`song-cover-wrapper ${isPlaying ? 'playing' : ''}`}>
                    <img src={parsedSong.cover} alt="cover" className="song-cover" />
                    <div className="song-center-hole"></div>
                </div>
                <div className="song-info">
                    <div className="song-name-scroll">
                        <span>{parsedSong.name}</span>
                    </div>
                    <span className="song-artist">{parsedSong.artist}</span>
                </div>
                <button className="song-play-btn">
                    {isPlaying ? (
                        <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20">
                            <rect x="6" y="5" width="4" height="14" rx="1" />
                            <rect x="14" y="5" width="4" height="14" rx="1" />
                        </svg>
                    ) : (
                        <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20">
                            <path d="M8 5v14l11-7z" />
                        </svg>
                    )}
                </button>
            </div>
        )
    }

    if (loading) return isStandalonePwa && isOtherProfile ? null : <div className="profile-loading"><LoadingSpinner /></div>

    if (!profile) return (
        <div className="profile-error">
            <h2>Usuario no encontrado</h2>
            <Link to="/home" className="btn btn-primary">Volver al inicio</Link>
        </div>
    )

    const hasSocials = profile.social_links && Object.values(profile.social_links).some(Boolean)
    const profileAccent = profile.theme_color || '#14b8a6'
    const accentTextColor = getAccentTextColor(profileAccent)
    const visibleAccent = getVisibleAccentColor(profileAccent)
    const profileColors = profile.theme_color || profile.banner_color || bannerColors
        ? getProfilePalette(bannerColors || profile.banner_color || profile.theme_color, profileAccent)
        : {
            '--profile-accent-text': accentTextColor,
            '--profile-accent-visible': visibleAccent
        }

    return (
        <div className={`profile-page${profile.theme_color || profile.banner_color || bannerColors ? ' profile-themed' : ''}${isStandalonePwa && isOtherProfile ? ' pwa-visited-profile' : ''}${isClosingPwaProfile ? ' is-closing' : ''}`} style={{ ...profileColors, ...getProfileTypography(profile.name_font, profile.bio_font) }}>
            <SEO title={`${profile.display_name || profile.username} (@${profile.username})`} description={`Perfil de ${profile.display_name || profile.username} en GeekSphere.`} />

            <SendDialog open={sendOpen} onClose={() => setSendOpen(false)} accent={profile.theme_color || 'var(--brand-primary)'} item={{
                kind: 'profile', id: profile.id, path: `/profile/${profile.username}`, title: profile.display_name || profile.username, meta: `@${profile.username}`,
                image: hasCustomAvatar(profile.avatar_url) ? profile.avatar_url : null, shareText: `El perfil de ${profile.display_name || profile.username} en GeekSphere`,
            }} />

            {/* Mobile Topbar */}
            <div className={`profile-mobile-nav ${isScrolled ? 'scrolled' : ''}`}>
                {!isOwnProfileFromNav && <button className="profile-mobile-back" onClick={handleProfileBack}>
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="19" y1="12" x2="5" y2="12" />
                        <polyline points="12 19 5 12 12 5" />
                    </svg>
                </button>}
                <div className={`profile-mobile-mini-info ${isScrolled ? 'visible' : ''}`}>
                    <div className="profile-mobile-name-row">
                        {hasCustomAvatar(profile.avatar_url) ? (
                            <img className="profile-mobile-mini-avatar" src={profile.avatar_url} alt="" />
                        ) : (
                            <DefaultAvatar className="profile-mobile-mini-avatar profile-mobile-mini-avatar-placeholder" accent={profile.theme_color} />
                        )}
                        <span className="profile-mobile-name" style={{ fontFamily: getProfileFontStack(profile.name_font) }}>{profile.display_name}</span>
                    </div>
                    {!isOwnProfile && (
                        <button
                            className={`btn btn-primary profile-follow-button${isFollowing && isFollowedBy ? ' profile-friends-button' : ''}`}
                            style={{ padding: '4px 12px', fontSize: '0.8rem', minHeight: '28px', flexShrink: 0 }}
                            onClick={handleFollow}
                        >
                            {followLabel}
                        </button>
                    )}
                </div>
            </div>

            <div className="profile-header" ref={profileHeaderRef}>
                <div className="profile-banner">
                    {profile.banner_url && (
                        <>
                            <img src={profile.banner_url} alt="" className="profile-banner-img" />
                            <div className="profile-banner-overlay" />
                        </>
                    )}
                </div>

                <div className="profile-header-card">
                    <div className="profile-header-inner">
                        <div className={`profile-header-columns ${pinnedPosts.length ? 'has-pinned' : 'without-favorites'}`}>
                            <div className={`profile-identity ${profile.location ? 'has-location' : 'no-location'}`} ref={profileIdentityRef}>

                            <div className="profile-identity-heading">
                                <div className="profile-avatar-wrapper">
                                    {hasCustomAvatar(profile.avatar_url) ? (
                                        <img
                                            src={profile.avatar_url}
                                            alt={profile.display_name}
                                            className="profile-avatar"
                                        />
                                    ) : (
                                        <DefaultAvatar className="profile-avatar-placeholder" accent={profile.theme_color} />
                                    )}
                                </div>
                                <div className="profile-identity-copy">
                                    <div className="profile-name-row">
                                        <h1 className="profile-display-name" style={{ margin: 0, fontFamily: getProfileFontStack(profile.name_font) }}>{profile.display_name}</h1>
                                        {profile.pronouns && (
                                            <span className="profile-pronouns">{profile.pronouns}</span>
                                        )}
                                    </div>
                                    <div className="profile-identity-meta">
                                        <p className="profile-username">@{profile.username}</p>
                                        <div className="profile-actions">
                                            {isOwnProfile ? (
                                                <button onClick={() => isStandalonePwa ? navigatePwaRoute(navigate, '/settings/profile') : navigate('/settings')} className="btn btn-secondary profile-edit-button">
                                                    <IconEdit /> Editar perfil
                                                </button>
                                            ) : (
                                                <>
                                                <button
                                                    className={`btn profile-follow-button ${isFollowing ? 'btn-secondary' : 'btn-primary'}${isFollowing && isFollowedBy ? ' profile-friends-button' : ''}`}
                                                    onClick={handleFollow}
                                                >
                                                    {isFollowing
                                                        ? <><IconUserCheck /> {followLabel}</>
                                                        : <><IconUserPlus /> {followLabel}</>
                                                    }
                                                </button>
                                                {user && <button type="button" className="btn btn-secondary profile-follow-button profile-message-button" onClick={() => navigate(`/messages?to=${profile.id}`)} aria-label={`Enviar un mensaje a ${profile.display_name || profile.username}`} title="Enviar mensaje">
                                                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20.5 11.6a8.2 8.2 0 0 1-8.5 7.9 9 9 0 0 1-3.5-.7L3.5 20.5l1.6-4.2a7.5 7.5 0 0 1-1.6-4.7A8.2 8.2 0 0 1 12 3.7a8.2 8.2 0 0 1 8.5 7.9z" /></svg>
                                                </button>}
                                                </>
                                            )}
                                            <button type="button" className="btn btn-secondary profile-follow-button profile-message-button" onClick={() => setSendOpen(true)} aria-label="Enviar o compartir este perfil" title="Compartir perfil">
                                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z" /></svg>
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {profile.location && (
                                <div className="profile-additional-info" style={{ display: 'flex', gap: '16px', color: 'var(--text-muted)', fontSize: '0.9rem', marginTop: '12px', marginBottom: '4px' }}>
                                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <IconMapPin /> {profile.location}
                                    </span>
                                </div>
                            )}

                            {profile.bio && (
                                <div className="profile-bio markdown-content" style={{ fontFamily: profile.bio_font === 'inherit' ? getProfileFontStack(profile.name_font) : getProfileFontStack(profile.bio_font, 'sans') }}>
                                    <ReactMarkdown remarkPlugins={[remarkGfm]} components={BIO_MARKDOWN_COMPONENTS}>{bioWithMentions}</ReactMarkdown>
                                </div>
                            )}

                            {hasSocials && (
                                <div className="profile-socials">
                                    {Object.entries(profile.social_links).map(([platform, value]) => {
                                        if (!value) return null
                                        const href = getSocialLink(platform, value)
                                        return platform === 'discord' ? (
                                            <button
                                                key={platform}
                                                className="social-icon-btn"
                                                onClick={() => {
                                                    navigator.clipboard.writeText(value)
                                                    toast({
                                                        title: 'Discord copiado',
                                                        message: `${value} se ha copiado al portapapeles.`,
                                                        type: 'discord'
                                                    })
                                                }}
                                                title={`Discord: ${value}`}
                                            >
                                                {SOCIAL_ICONS_MAP[platform]}
                                            </button>
                                        ) : (
                                            <a
                                                key={platform}
                                                href={href}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="social-icon-btn"
                                                title={platform}
                                            >
                                                {SOCIAL_ICONS_MAP[platform]}
                                            </a>
                                        )
                                    })}
                                </div>
                            )}

                            {renderSongPlayer('profile-song-pill')}

                        </div>

                        {pinnedPosts.length > 0 && (
                            <div className="profile-header-side">
                                {latestEntries.length > 0 && (
                                    <div className="profile-latest">
                                        <span className="profile-latest-label">Lo último</span>
                                        {latestEntries.map(entry => (
                                            <Link key={entry.id} to={entryPath(entry)} className="profile-latest-item">
                                                <span className="profile-latest-cover">
                                                    {entryCover(entry) && <img src={entryCover(entry)} alt="" loading="lazy" />}
                                                </span>
                                                <span className="profile-latest-copy">
                                                    <strong>{entryTitle(entry)}</strong>
                                                    <span className="profile-latest-meta">
                                                        <span>{LATEST_TYPE_LABEL[entry.work_type] || 'Obra'}</span>
                                                        {formatRating(entry.rating) && (
                                                            <span className="profile-latest-rating">
                                                                <svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor" aria-hidden="true"><path d="m12 2.8 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.6l-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9z" /></svg>
                                                                {formatRating(entry.rating)}
                                                            </span>
                                                        )}
                                                        <span>{latestWhen(entry.created_at)}</span>
                                                    </span>
                                                </span>
                                            </Link>
                                        ))}
                                    </div>
                                )}
                                <div className="profile-pinned-posts">
                                    {pinnedPosts.map(post => <PinnedPostTile key={post.id} post={post} />)}
                                </div>
                            </div>
                        )}

                        </div>
                    </div>
                </div>
            </div>

            {/* --- PROFILE SECTION TABS --- */}
            <div className="profile-section-tabs">
                {[
                    { id: 'biblioteca', label: 'Biblioteca' },
                    { id: 'actividad', label: 'Reseñas' },
                    { id: 'posts', label: 'Posts' },
                    { id: 'compartidos', label: 'Compartidos' },
                    { id: 'tierlists', label: 'Tierlists' },
                ].map(tab => (
                    <button
                        key={tab.id}
                        className={`profile-section-tab ${activeProfileTab === tab.id ? 'active' : ''}`}
                        onClick={() => setActiveProfileTab(tab.id)}
                    >
                        {tab.label}
                    </button>
                ))}
            </div>

            <div className="profile-content">
                {activeProfileTab === 'actividad' && (
                    profile && <LibraryGrid profile={profile} userId={profile.id} username={profile.username} wishlist={profile.wishlist} />
                )}
                {activeProfileTab === 'biblioteca' && profile && (
                    <ProfileLibrary profile={profile} username={profile.username} />
                )}
                {activeProfileTab === 'posts' && (
                    <section className="profile-posts-section" aria-label={`Posts de ${profile?.display_name || profile?.username || 'este perfil'}`}>
                        {profilePostsLoading
                            ? <div className="profile-posts-grid profile-posts-grid-skeleton" aria-label="Cargando posts" aria-busy="true">
                                {[0, 1].map(column => <div className="profile-post-column" key={column}>
                                    {[0, 1, 2].map((card, index) => <article className="profile-post-skeleton" key={card} aria-hidden="true">
                                        <div className="profile-post-skeleton-header"><i className="is-avatar" /><i className="is-name" /><i className="is-time" /></div>
                                        {((column + index) % 2 === 0) && <i className="profile-post-skeleton-media" />}
                                        <span className="profile-post-skeleton-copy"><i /><i /><i /></span>
                                    </article>)}
                                </div>)}
                            </div>
                            : profilePostsError
                                ? <p className="profile-posts-state">{profilePostsError}</p>
                                : visibleProfilePosts.length
                                    ? <div className="profile-posts-grid" ref={profilePostsGridRef} style={{ '--profile-post-columns': profilePostColumnCount }}>
                                        {profilePostColumns.map((column, columnIndex) => <div className="profile-post-column" key={columnIndex}>
                                            {column.posts.map(post => <div className={`profile-post-item${post.media?.length ? '' : ' is-text-only'}`} key={post.id}>
                                                <PostCard post={post} hideAuthor useDesktopMediaSizing />
                                            </div>)}
                                        </div>)}
                                    </div>
                                    : <p className="profile-posts-state">Todavía no hay posts.</p>}
                    </section>
                )}
                {activeProfileTab === 'compartidos' && (
                    <section className="profile-posts-section" aria-label={`Compartido por ${profile?.display_name || profile?.username || 'este perfil'}`}>
                        {sharedItems.loading || sharedItems.userId !== profile?.id
                            ? <p className="profile-posts-state">Cargando…</p>
                            : sharedItems.error
                                ? <p className="profile-posts-state">{sharedItems.error}</p>
                                : sharedItems.items.length
                                    ? <div className="profile-posts-grid" ref={profilePostsGridRef} style={{ '--profile-post-columns': profilePostColumnCount }}>
                                        {sharedColumns.map((column, columnIndex) => <div className="profile-post-column" key={columnIndex}>
                                            {column.items.map(item => <div className={`profile-post-item${item.type === 'post' && !item.post.media?.length ? ' is-text-only' : ''}`} key={item.key}>
                                                <FeedCard item={item} showSharedBy={false} useDesktopMediaSizing />
                                            </div>)}
                                        </div>)}
                                    </div>
                                    : <p className="profile-posts-state">Todavía no ha compartido nada.</p>}
                    </section>
                )}
                {activeProfileTab === 'tierlists' && (
                    <div className="profile-activity-container" style={{ display: 'grid', gridTemplateColumns: 'var(--grid-cols, 5fr 3fr)', gap: 'var(--grid-gap, 3rem)', width: '100%', alignItems: 'start', marginTop: 'var(--space-lg)' }}>
                        {/* LEFT COLUMN: TIERLISTS DESTACADAS */}
                        <div className="activity-col activity-reviews" style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                            <div className="activity-col-header">
                                <h3>Tierlists Destacadas</h3>
                                {profile?.username && <Link to={`/profile/${profile.username}/tierlists`} className="activity-view-all">Ver todas</Link>}
                            </div>
                            {profileListsLoading ? <div className="profile-list-skeleton" aria-label="Cargando listas destacadas" aria-busy="true">{[0, 1, 2].map(index => <div className="profile-list-skeleton-card" key={index} aria-hidden="true"><i className="is-poster" /><span><i /><i /></span></div>)}</div> : userLists.length === 0 ? (
                                <div className="activity-empty-box">Aún no hay tierlists.</div>
                            ) : (
                                <div className="reviews-list">
                                    {(() => {
                                        let displayedLists = [];
                                        const pinnedListId = profile?.pinned_list_id;
                                        const pinnedList = pinnedListId ? userLists.find(l => l.id === pinnedListId) : null;
                                        if (pinnedList) {
                                            displayedLists.push({ ...pinnedList, isPinned: true });
                                            const others = userLists.filter(l => l.id !== pinnedListId);
                                            displayedLists.push(...others.slice(0, 3));
                                        } else {
                                            displayedLists = userLists.slice(0, 4);
                                        }

                                        return displayedLists.map(t => {
                                            const images = getCollageImages(t.content);

                                            return (
                                            <div key={t.id} className="review-card" style={{ gap: '1rem', paddingBottom: '1rem', marginBottom: '1rem', position: 'relative' }}>
                                                {t.isPinned && (
                                                    <div style={{ position: 'absolute', top: '0px', right: '0px', zIndex: 10, color: 'var(--brand-primary)' }} title="Tierlist destacada">
                                                        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 17v5"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.68V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3v4.68a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"/></svg>
                                                    </div>
                                                )}
                                                <Link to={`/lists/${t.id}`} className="review-poster-link">
                                                    {images.length > 0 ? (
                                                        <div className="review-poster" style={{ 
                                                            width: '75px',
                                                            height: '112px',
                                                            display: 'grid', 
                                                            gridTemplateColumns: images.length > 1 ? '1fr 1fr' : '1fr',
                                                            gridTemplateRows: images.length > 2 ? '1fr 1fr' : '1fr',
                                                            gap: 0, 
                                                            background: 'var(--bg-tertiary)',
                                                            overflow: 'hidden'
                                                        }}>
                                                            {images.map((img, i) => (
                                                                <div key={i} style={{ 
                                                                    backgroundImage: `url(${img})`, 
                                                                    backgroundSize: 'cover', 
                                                                    backgroundPosition: 'center',
                                                                    width: '100%',
                                                            height: '100%',
                                                            gridColumn: images.length === 3 && i === 2 ? '1 / -1' : undefined
                                                                }} />
                                                            ))}
                                                        </div>
                                                    ) : (
                                                        <div className="review-poster" style={{ width: '75px', height: '112px', background: 'var(--bg-tertiary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                            <span style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>Sin imagen</span>
                                                        </div>
                                                    )}
                                                </Link>
                                                <div className="review-content" style={{ display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'center' }}>
                                                    <div className="review-header">
                                                        <Link to={`/lists/${t.id}`} className="review-title" style={{ fontSize: '1rem' }}>
                                                            {t.title}
                                                        </Link>
                                                    </div>
                                                    <div className="review-metadata" style={{ marginTop: '6px', marginBottom: '4px' }}>
                                                        <div className="search-list-tags">
                                                            {t.list_type && (
                                                                <span className={'search-list-tag type-' + t.list_type}>
                                                                    {t.list_type === 'tierlist' && <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>}
                                                                    {t.list_type === 'ranking' && <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>}
                                                                    {t.list_type === 'alignment' && <AlignmentIcon/>}{t.list_type === 'grid' && <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>}
                                                                    {listTypeLabel(t.list_type)}
                                                                </span>
                                                            )}
                                                            {t.list_type !== 'ranking' && t.media_type && (
                                                                <span className={'search-list-tag media-' + t.media_type}>
                                                                    {t.media_type === 'game' && <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="6" width="20" height="12" rx="2" ry="2"/><path d="M6 12h4"/><path d="M8 10v4"/><line x1="15" y1="13" x2="15.01" y2="13"/><line x1="18" y1="11" x2="18.01" y2="11"/></svg>}
                                                                    {t.media_type === 'anime' && <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="7" width="20" height="15" rx="2" ry="2"/><polyline points="17 2 12 7 7 2"/></svg>}
                                                                    {t.media_type === 'game' ? 'Videojuegos' : t.media_type === 'anime' ? 'Anime' : t.media_type}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <ListLikeButton listId={t.id} />
                                                </div>
                                            </div>
                                            );
                                        })
                                    })()}
                                </div>
                            )}
                        </div>

                        {/* RIGHT COLUMN: PLANTILLAS */}
                        <div className="activity-col activity-diary" style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                            <div className="activity-col-header">
                                <h3>Plantillas</h3>
                                {profile?.username && <Link to={`/profile/${profile.username}/templates`} className="activity-view-all">Ver todas</Link>}
                            </div>
                            {profileListsLoading ? <div className="profile-template-skeleton" aria-label="Cargando plantillas" aria-busy="true">{[0, 1, 2, 3].map(index => <div className="profile-template-skeleton-row" key={index} aria-hidden="true"><i className="is-art" /><span><i /><i /></span></div>)}</div> : userTemplates.length === 0 ? (
                                <div className="activity-empty-box">Aún no hay plantillas creadas.</div>
                            ) : (
                                <div className="diary-entries" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                    {userTemplates.slice(0, 4).map(t => (
                                        <div key={t.id} className="diary-entry" style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                                            <Link to={`/templates/${t.id}`} className="diary-entry-poster">
                                                <div className="diary-micro-poster" style={{ background: 'var(--bg-tertiary)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)' }}>
                                                    {t.list_type === 'tierlist' || !t.list_type ? <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg> : null}
                                                    {t.list_type === 'ranking' && <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>}
                                                    {t.list_type === 'alignment' && <AlignmentIcon/>}{t.list_type === 'grid' && <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>}
                                                </div>
                                            </Link>
                                            <div className="diary-entry-info">
                                                <div className="diary-entry-header">
                                                    <Link to={`/templates/${t.id}`} className="diary-entry-title">
                                                        {t.title}
                                                    </Link>
                                                </div>
                                                <div className="review-metadata" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>
                                                    <span>{t.uses_count || 0}</span>
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>

            <FollowsModal
                isOpen={followsModal.isOpen}
                onClose={() => setFollowsModal(prev => ({ ...prev, isOpen: false }))}
                type={followsModal.type}
                userId={profile.id}
                themeColor={profile.theme_color}
            />

            {searchParams.get('edit') === 'true' && (
                <EditProfile onClose={() => setSearchParams({})} />
            )}
        </div>
    )
}





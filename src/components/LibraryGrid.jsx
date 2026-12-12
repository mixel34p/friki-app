import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { getUserLibrary } from '../lib/libraryService'
import { getWorkById } from '../lib/workPageService'
import { entryCover, entryPath, entryTitle } from '../lib/libraryShelfService'
import ReviewLikeButton from './ReviewLikeButton'
import SpoilerNotice from './reviews/SpoilerNotice'
import { useAuth } from '../context/AuthContext'
import './LibraryGrid.css'
import './ProfileLibrary.css'

const TYPE_META = {
    anime: { label: 'Anime', color: '#d59cff' },
    game: { label: 'Juegos', color: '#75a8ff' },
    manga: { label: 'Manga', color: '#ffc46b' },
}
const formatNumber = value => value.toLocaleString('es-ES', { maximumFractionDigits: 1 })

/** «En números»: obras, reseñas y nota media, el reparto de notas y de qué está hecha la biblioteca. */
const STAR_ICON = 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z'
const STARS = Array.from({ length: 5 }, (_, index) => <svg key={index} viewBox="0 0 24 24" aria-hidden="true"><path d={STAR_ICON} /></svg>)

function ProfileNumbers({ stats, username }) {
    const top = Math.max(...stats.buckets)
    const mode = top ? stats.buckets.indexOf(top) : -1
    const split = stats.byType.filter(item => item.count > 0)
    return (
        <section className="profile-numbers" aria-labelledby="profile-numbers-title">
            <div className="activity-col-header">
                <h3 id="profile-numbers-title">Valoraciones</h3>
                {username && <Link to={`/profile/${username}/library/anime`} className="activity-view-all">Ver biblioteca</Link>}
            </div>
            <div className="profile-numbers-card">
                {stats.average != null && (
                    <div className="profile-rating-summary">
                        <strong className="profile-rating-average">{formatNumber(stats.average)}</strong>
                        <div className="profile-rating-meta">
                            <span className="profile-rating-stars" aria-label={`Nota media: ${formatNumber(stats.average)} de 5`}>
                                <span className="profile-rating-stars-base">{STARS}</span>
                                <span className="profile-rating-stars-fill" style={{ width: `${Math.min(100, (stats.average / 5) * 100)}%` }}>{STARS}</span>
                            </span>
                            <span className="profile-rating-caption">Nota media de {stats.rated} {stats.rated === 1 ? 'obra valorada' : 'obras valoradas'}</span>
                        </div>
                    </div>
                )}

                {top > 0 && (
                    <div aria-label={`Reparto de notas. La más dada: ${formatNumber((mode + 1) / 2)} estrellas`}>
                        <div className="profile-rating-bars">
                            {stats.buckets.map((value, index) => (
                                <span key={index} className={`profile-rating-bar${index === mode ? ' is-top' : ''}`}
                                    style={{ height: `${value ? Math.max(4, (value / top) * 100) : 4}%` }}
                                    title={`${formatNumber((index + 1) / 2)} ★ · ${value}`} />
                            ))}
                        </div>
                        <div className="profile-rating-covers">
                            {stats.bucketWorks.map((logs, index) => (
                                <div key={index} className="profile-rating-cover-col">
                                    {logs.map(log => {
                                        const cover = entryCover(log)
                                        const title = entryTitle(log)
                                        return (
                                            <Link key={log.id} to={entryPath(log)} className="profile-rating-cover" title={`${title} · ${formatNumber((index + 1) / 2)} ★`} aria-label={`${title}, ${formatNumber((index + 1) / 2)} estrellas`}>
                                                {cover && <img src={cover} alt="" loading="lazy" decoding="async" />}
                                            </Link>
                                        )
                                    })}
                                </div>
                            ))}
                        </div>
                        <div className="profile-rating-axis"><span>½ ★</span><span>5 ★</span></div>
                    </div>
                )}

                {split.length > 0 && (
                    <div className="profile-numbers-split">
                        <div className="profile-numbers-bar" aria-hidden="true">
                            {split.map(item => <span key={item.type} style={{ flexGrow: item.count, background: TYPE_META[item.type].color }} />)}
                        </div>
                        <ul>
                            {split.map(item => (
                                <li key={item.type}>
                                    <Link to={`/profile/${username}/library/${item.type === 'game' ? 'games' : item.type}`}>
                                        <i style={{ background: TYPE_META[item.type].color }} />
                                        {TYPE_META[item.type].label} <b>{item.count}</b>
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}

            </div>
        </section>
    )
}

export default function LibraryGrid({ profile, userId, username, wishlist = [] }) {
    const { user, profile: myProfile, updateProfile } = useAuth()
    const [loading, setLoading] = useState(true)
    const [recentReviews, setRecentReviews] = useState([])
    const [stats, setStats] = useState(null)
    const [revealedSpoilers, setRevealedSpoilers] = useState({})
    const [expandedReviews, setExpandedReviews] = useState({})

    const isOwnProfile = user?.id === userId;

    const toggleExpand = (e, id) => {
        e.preventDefault()
        setExpandedReviews(prev => ({ ...prev, [id]: !prev[id] }))
    }

    const getWorkYear = (work, type) => {
        if (!work.release_date) return '';
        if (type === 'game') {
            if (typeof work.release_date === 'number') {
                return new Date(work.release_date * 1000).getFullYear();
            }
            return new Date(work.release_date).getFullYear();
        } else {
            return new Date(work.release_date).getFullYear();
        }
    }

    const toggleSpoiler = (id) => {
        setRevealedSpoilers(prev => ({ ...prev, [id]: true }))
    }

    useEffect(() => {
        if (!userId) return

        const fetchActivity = async () => {
            setLoading(true)
            try {
                // Fetch all logs
                const logs = await getUserLibrary(userId)
                
                // Fetch populated data
                const populatedLogs = await Promise.all(logs.map(async (log) => {
                    const workDetails = await getWorkById(log.work_type, parseInt(log.work_id))
                    return {
                        ...log,
                        work: workDetails
                    }
                }))
                
                const validLogs = populatedLogs.filter(log => log.work !== null)

                // 1. Reseñas Destacadas
                const allReviews = validLogs
                    .filter(log => log.review_text && log.review_text.trim() !== '')
                    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

                let displayedReviews = [];
                const pinnedId = isOwnProfile ? myProfile?.pinned_review_id : profile?.pinned_review_id;
                const pinnedReview = pinnedId ? allReviews.find(r => r.id === pinnedId) : null;
                
                if (pinnedReview) {
                    displayedReviews.push({ ...pinnedReview, isPinned: true });
                    const others = allReviews.filter(r => r.id !== pinnedId);
                    displayedReviews.push(...others.slice(0, 3));
                } else {
                    displayedReviews = allReviews.slice(0, 4);
                }
                
                setRecentReviews(displayedReviews)

                // 2. Números: obras registradas, reseñas, nota media y reparto de notas (½ a 5).
                const rated = validLogs.filter(log => Number(log.rating) > 0)
                const bucketOf = log => Math.round(Number(log.rating) * 2) - 1
                const buckets = Array.from({ length: 10 }, (_, index) => rated.filter(log => bucketOf(log) === index).length)
                // Las 3 últimas obras valoradas con cada nota, para enseñarlas bajo su barra.
                const newestFirst = [...rated].sort((a, b) => new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at))
                const bucketWorks = Array.from({ length: 10 }, (_, index) => newestFirst.filter(log => bucketOf(log) === index).slice(0, 3))
                const thisYear = new Date().getFullYear()
                setStats({
                    works: validLogs.length,
                    reviews: allReviews.length,
                    rated: rated.length,
                    average: rated.length ? rated.reduce((sum, log) => sum + Number(log.rating), 0) / rated.length : null,
                    buckets,
                    bucketWorks,
                    byType: ['anime', 'game', 'manga'].map(type => ({ type, count: validLogs.filter(log => log.work_type === type).length })),
                    finishedThisYear: validLogs.filter(log => log.finished_date && new Date(log.finished_date).getFullYear() === thisYear).length,
                    year: thisYear,
                })

            } catch (err) {
                console.error('Error fetching activity:', err)
            } finally {
                setLoading(false)
            }
        }
        
        fetchActivity()
    }, [userId])

    if (loading) {
        return (
            <div className="profile-activity-skeleton" aria-label="Cargando actividad del perfil" aria-busy="true">
                <section className="profile-activity-skeleton-column">
                    <span className="profile-activity-skeleton-heading" />
                    {[0, 1].map(index => <div className="profile-review-skeleton" key={index} aria-hidden="true"><i className="is-poster" /><span><i /><i /><i /><i /></span></div>)}
                </section>
                <section className="profile-activity-skeleton-column">
                    <span className="profile-activity-skeleton-heading is-short" />
                    {[0, 1, 2].map(index => <div className="profile-diary-skeleton" key={index} aria-hidden="true"><i className="is-cover" /><span><i /><i /></span></div>)}
                </section>
                <section className="profile-activity-skeleton-wishlist" aria-hidden="true"><span className="profile-activity-skeleton-heading is-short" /><div>{[0, 1, 2, 3, 4].map(index => <i key={index} />)}</div></section>
            </div>
        )
    }

    if (recentReviews.length === 0 && !stats?.works && !(wishlist && wishlist.length)) {
        return (
            <div className="activity-empty">
                <p>Todavía no hay reseñas.</p>
            </div>
        )
    }

    const renderStars = (rating) => {
        if (!rating) return null;
        const stars = [];
        for (let i = 1; i <= 5; i++) {
            let fill = "transparent";
            if (rating >= i) fill = "var(--profile-accent-visible, var(--brand-primary))";
            else if (rating === i - 0.5) fill = "url(#halfStarSmall)";
            stars.push(
                <svg key={i} viewBox="0 0 24 24" width="14" height="14">
                    <defs>
                        <linearGradient id="halfStarSmall">
                            <stop offset="50%" stopColor="var(--profile-accent-visible, var(--brand-primary))" />
                            <stop offset="50%" stopColor="transparent" stopOpacity="1" />
                        </linearGradient>
                    </defs>
                    <path 
                        d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"
                        fill={fill}
                        stroke="var(--profile-accent-visible, var(--brand-primary))"
                        strokeWidth="1.5"
                        strokeLinejoin="round"
                    />
                </svg>
            )
        }
        return <div className="activity-stars">{stars}</div>
    }

    return (
        <>
        <div className="profile-activity-container" style={{ display: 'grid', gridTemplateColumns: 'var(--grid-cols, 5fr 3fr)', gap: 'var(--grid-gap, 3rem)', width: '100%', alignItems: 'start' }}>
            {/* LEFT COLUMN: RECENT REVIEWS */}
            <div className="activity-col activity-reviews" style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <div className="activity-col-header">
                    <h3>Reseñas Destacadas</h3>
                    {username && <Link to={`/profile/${username}/reviews`} className="activity-view-all">Ver todas</Link>}
                </div>
                
                {recentReviews.length === 0 ? (
                    <div className="activity-empty-box">Aún no hay Reseñas.</div>
                ) : (
                    <div className="reviews-list">
                        {recentReviews.map(log => (
                            <div key={log.id} className="review-card" style={{ position: 'relative' }}>
                                {log.isPinned && (
                                    <div style={{ position: 'absolute', top: '8px', right: '8px', zIndex: 10, color: 'var(--profile-accent-visible, var(--brand-primary))' }} title="Reseña destacada">
                                        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 17v5"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.68V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3v4.68a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"/></svg>
                                    </div>
                                )}
                                <Link to={`/${log.work_type}/${log.work_id}`} className="review-poster-link">
                                    <div className="review-poster" style={{ backgroundImage: `url(${log.work_type === 'game' ? log.work.cover_url : log.work.image_url})` }}></div>
                                </Link>
                                <div className="review-content">
                                    <div className="review-header">
                                        <Link to={`/reviews/${log.id}`} className="review-title">
                                            {log.work_type === 'game' ? log.work.name : log.work.title}
                                        </Link>
                                        <span className="review-year">
                                            {getWorkYear(log.work, log.work_type)}
                                        </span>
                                    </div>
                                    <div className="review-metadata">
                                        {renderStars(log.rating)}
                                        {log.finished_date && (
                                            <span className="review-finished-date">
                                                Finished {new Date(log.finished_date).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
                                            </span>
                                        )}
                                    </div>
                                    <p className="review-text">
                                        {log.contains_spoiler && !revealedSpoilers[log.id] ? (
                                            <SpoilerNotice
                                                text={expandedReviews[log.id] || log.review_text.length <= 250
                                                    ? `${log.review_text}${expandedReviews[log.id] && log.review_text.length > 250 ? ' less' : ''}`
                                                    : `${log.review_text.substring(0, 250)}... more`}
                                                onReveal={() => toggleSpoiler(log.id)}
                                            />
                                        ) : (
                                            <>
                                                {expandedReviews[log.id] || log.review_text.length <= 250 
                                                    ? log.review_text 
                                                    : `${log.review_text.substring(0, 250)}... `}
                                                {log.review_text.length > 250 && (
                                                    <a href="#" className="review-more-btn" onClick={(e) => toggleExpand(e, log.id)}>
                                                        {expandedReviews[log.id] ? 'less' : 'more'}
                                                    </a>
                                                )}
                                            </>
                                        )}
                                    </p>
                                    <ReviewLikeButton entryId={log.id} />
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* COLUMNA DERECHA: números y lista de deseos (el diario está en Biblioteca) */}
            <div className="activity-col profile-reviews-side">
                {stats?.works > 0 && <ProfileNumbers stats={stats} username={username} />}

                {wishlist && wishlist.length > 0 && (
                    <div className="profile-wishlist-section">
                        <div className="activity-col-header">
                            <h3>Lista de Deseos</h3>
                            {username && <Link to={`/profile/${username}/wishlist`} className="activity-view-all">Ver más</Link>}
                        </div>
                        <div className="wishlist-poster-stack">
                            {wishlist.slice(0, 10).map(item => (
                                <Link
                                    key={`${item.type}-${item.id}`}
                                    to={`/${item.type}/${item.id}`}
                                    className="wishlist-stack-item"
                                    title={item.title}
                                >
                                    <img src={item.image_url} alt={item.title} />
                                    <div className="wishlist-stack-overlay">
                                        <span>{item.title}</span>
                                    </div>
                                </Link>
                            ))}
                            {wishlist.length > 10 && (
                                <Link to={`/profile/${username}/wishlist`} className="wishlist-stack-more">
                                    +{wishlist.length - 10} más
                                </Link>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
        </>
    )
}




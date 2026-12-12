import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import DefaultAvatar from '../components/DefaultAvatar'
import {
    compareProfiles,
    isBlocked
} from '../lib/socialDiscoveryService'
import LoadingSpinner from '../components/LoadingSpinner'
import './CompareProfiles.css'

const TIER_COLORS = {
    S: '#ff7f7f',
    A: '#ffbf7f',
    B: '#ffff7f',
    C: '#7fff7f',
    D: '#7fbfff',
    F: '#bf7fff'
}

export default function CompareProfiles() {
    const { userId } = useParams()
    const { user } = useAuth()

    const [comparison, setComparison] = useState(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState(null)
    const [blocked, setBlocked] = useState(false)

    useEffect(() => {
        if (userId && user) {
            loadComparison()
        }
    }, [userId, user])

    const loadComparison = async () => {
        try {
            setLoading(true)
            setError(null)

            if (await isBlocked(user.id, userId)) {
                setBlocked(true)
                return
            }

            // Load comparison data
            const data = await compareProfiles(user.id, userId)
            setComparison(data)
        } catch (err) {
            console.error('Error loading comparison:', err)
            setError('No se pudo cargar la comparación')
        } finally {
            setLoading(false)
        }
    }

    if (loading) {
        return (
            <div className="compare-profiles-loading">
                <LoadingSpinner />
                <p>Comparando perfiles...</p>
            </div>
        )
    }

    if (blocked) {
        return (
            <div className="compare-profiles-error">
                <h2>🚫 Perfil no disponible</h2>
                <p>No puedes ver esta comparación.</p>
                <Link to="/discover" className="btn btn-primary">Volver a Descubrir</Link>
            </div>
        )
    }

    if (error || !comparison) {
        return (
            <div className="compare-profiles-error">
                <h2>😕 Error</h2>
                <p>{error || 'No se encontró el perfil'}</p>
                <Link to="/discover" className="btn btn-primary">Volver</Link>
            </div>
        )
    }

    const { profile1, profile2, affinity, matches, commonWorks, tierlists1, tierlists2 } = comparison

    return (
        <div className="compare-profiles">
            <div className="container">
                {/* Header with both users */}
                <div className="compare-header">
                    <div className="compare-user">
                        {profile1?.avatar_url ? (
                            <img src={profile1.avatar_url} alt="" className="compare-avatar" />
                        ) : (
                            <DefaultAvatar className="compare-avatar-placeholder" accent={profile1?.theme_color} />
                        )}
                        <span className="compare-name">Tú</span>
                    </div>

                    <div className={`affinity-display affinity-${affinity >= 70 ? 'high' : affinity >= 40 ? 'medium' : 'low'}`}>
                        <div className="affinity-circle">
                            <span className="affinity-value">{affinity}%</span>
                        </div>
                        <span className="affinity-label">Afinidad</span>
                    </div>

                    <div className="compare-user">
                        {profile2?.avatar_url ? (
                            <img src={profile2.avatar_url} alt="" className="compare-avatar" />
                        ) : (
                            <DefaultAvatar className="compare-avatar-placeholder" accent={profile2?.theme_color} />
                        )}
                        <Link to={`/profile/${profile2?.username}`} className="compare-name">
                            {profile2?.display_name}
                        </Link>
                    </div>
                </div>

                <div className="compare-actions">
                    <Link to={`/messages?to=${userId}`} className="btn btn-primary">Enviar mensaje</Link>
                </div>

                {/* Matches Section */}
                {matches.length > 0 && (
                    <section className="compare-section">
                        <h2><img src="/icons/star.png" alt="✨" style={{ width: '20px', height: '20px', verticalAlign: 'middle', marginRight: '8px' }} /> Coincidencias</h2>
                        <div className="matches-grid">
                            {matches.map((match, i) => (
                                <div key={i} className="match-chip">
                                    <span className="match-icon">{match.icon === '🎮' ? <img src="/icons/videogame.png" alt="🎮" style={{ width: '20px', height: '20px' }} /> : match.icon}</span>
                                    <span className="match-value">{match.value}</span>
                                </div>
                            ))}
                        </div>
                    </section>
                )}

                {/* Common Works Section */}
                {commonWorks.length > 0 && (
                    <section className="compare-section">
                        <h2>🎮 Obras en común (Tierlists)</h2>
                        <div className="common-works-grid">
                            {commonWorks.map((work, i) => (
                                <div key={i} className={`common-work-card ${work.sameTier ? 'same-tier' : ''}`}>
                                    {work.image_url && (
                                        <img src={work.image_url} alt="" className="work-image" />
                                    )}
                                    <div className="work-info">
                                        <span className="work-name">{work.name}</span>
                                        <div className="work-tiers">
                                            <span className="tier-badge" style={{ background: TIER_COLORS[work.tier1] }}>
                                                Tú: {work.tier1}
                                            </span>
                                            <span className="tier-badge" style={{ background: TIER_COLORS[work.tier2] }}>
                                                {profile2?.display_name?.split(' ')[0]}: {work.tier2}
                                            </span>
                                        </div>
                                        {work.sameTier && <span className="same-tier-badge"><img src="/icons/recom.png" alt="🎯" style={{ width: '14px', height: '14px', verticalAlign: 'middle', marginRight: '4px' }} /> Mismo tier!</span>}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </section>
                )}

                {/* Common Library Section */}
                {comparison?.commonLibrary?.length > 0 && (
                    <section className="compare-section">
                        <h2>🎮 Juegos compartidos ({comparison.commonLibrary.length})</h2>
                        <div className="common-works-grid">
                            {comparison.commonLibrary.map((num, i) => (
                                <div key={i} className="common-work-card lib-card">
                                    {num.image_url && (
                                        <img src={num.image_url} alt="" className="work-image" />
                                    )}
                                    <div className="work-info">
                                        <span className="work-name">{num.title || num.name}</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </section>
                )}

                {/* Common Anime Library Section */}
                {comparison?.commonAnimeLibrary?.length > 0 && (
                    <section className="compare-section">
                        <h2><img src="/icons/anime.png" alt="📺" style={{ width: '24px', height: '24px', verticalAlign: '-3px', marginRight: '8px' }} /> Animes compartidos ({comparison.commonAnimeLibrary.length})</h2>
                        <div className="common-works-grid">
                            {comparison.commonAnimeLibrary.map((anime, i) => (
                                <div key={i} className="common-work-card lib-card anime-card">
                                    {anime.image_url && (
                                        <img src={anime.image_url} alt="" className="work-image" />
                                    )}
                                    <div className="work-info">
                                        <span className="work-name">{anime.title || anime.name}</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </section>
                )}

                {/* Common Anime Tags Section */}
                {comparison?.commonAnimeTags?.length > 0 && (
                    <section className="compare-section">
                        <h2>🏷️ Tags de anime en común</h2>
                        <div className="matches-grid">
                            {comparison.commonAnimeTags.map((tag, i) => (
                                <div key={i} className="match-chip">
                                    <span className="match-icon"><img src="/icons/anime.png" alt="📺" style={{ width: '20px', height: '20px' }} /></span>
                                    <span className="match-value">{tag}</span>
                                </div>
                            ))}
                        </div>
                    </section>
                )}
                <section className="compare-section tierlists-comparison">
                    <h2><img src="/icons/tierlist.png" alt="📊" style={{ width: '24px', height: '24px', verticalAlign: 'middle', marginRight: '8px' }} /> Tierlists</h2>
                    <div className="tierlists-side-by-side">
                        <div className="tierlists-column">
                            <h3>Tus Tierlists ({tierlists1.length})</h3>
                            {tierlists1.slice(0, 5).map(t => (
                                <Link key={t.id} to={`/tierlist/${t.id}`} className="tierlist-mini-card">
                                    <span className="tierlist-emoji">{t.media_type === 'anime' ? <img src="/icons/anime.png" alt="📺" style={{ width: '16px', height: '16px' }} /> : <img src="/icons/videogame.png" alt="🎮" style={{ width: '16px', height: '16px' }} />}</span>
                                    <span className="tierlist-title">{t.title}</span>
                                </Link>
                            ))}
                        </div>
                        <div className="tierlists-column">
                            <h3>{profile2?.display_name}'s Tierlists ({tierlists2.length})</h3>
                            {tierlists2.slice(0, 5).map(t => (
                                <Link key={t.id} to={`/tierlist/${t.id}`} className="tierlist-mini-card">
                                    <span className="tierlist-emoji">{t.media_type === 'anime' ? <img src="/icons/anime.png" alt="📺" style={{ width: '16px', height: '16px' }} /> : <img src="/icons/videogame.png" alt="🎮" style={{ width: '16px', height: '16px' }} />}</span>
                                    <span className="tierlist-title">{t.title}</span>
                                </Link>
                            ))}
                        </div>
                    </div>
                </section>
            </div>
        </div>
    )
}

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { parseMangaIdentity } from '../_shared/manga-contract.js'

const TWITCH_CLIENT_ID = Deno.env.get('TWITCH_CLIENT_ID')!
const TWITCH_CLIENT_SECRET = Deno.env.get('TWITCH_CLIENT_SECRET')!
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)

// Token cache for IGDB
let accessToken: string | null = null
let tokenExpiry = 0

async function getTwitchToken(): Promise<string> {
    if (accessToken && Date.now() < tokenExpiry) return accessToken
    const response = await fetch('https://id.twitch.tv/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            client_id: TWITCH_CLIENT_ID,
            client_secret: TWITCH_CLIENT_SECRET,
            grant_type: 'client_credentials'
        })
    })
    if (!response.ok) throw new Error('Failed to get Twitch token')
    const data = await response.json()
    accessToken = data.access_token
    tokenExpiry = Date.now() + (data.expires_in * 1000) - 60000
    return accessToken!
}

async function syncGames(ids: number[]) {
    if (!ids.length) return []
    const token = await getTwitchToken()
    const body = `
        fields id, name, slug, cover.url, first_release_date, rating, category, parent_game, version_parent,
               genres.name, platforms.name, summary,
               artworks.url, screenshots.url, involved_companies.company.name, involved_companies.developer;
        where id = (${ids.join(',')});
        limit ${ids.length};
    `
    const igdbRes = await fetch('https://api.igdb.com/v4/games', {
        method: 'POST',
        headers: { 'Client-ID': TWITCH_CLIENT_ID, 'Authorization': `Bearer ${token}`, 'Content-Type': 'text/plain' },
        body
    })
    if (!igdbRes.ok) throw new Error('IGDB fetch failed')
    const games = await igdbRes.json()

    const toInsert = games.map((game: any) => {
        let banner = null
        if (game.artworks && game.artworks.length > 0) {
            banner = 'https:' + game.artworks[0].url.replace('t_thumb', 't_1080p')
        } else if (game.screenshots && game.screenshots.length > 0) {
            banner = 'https:' + game.screenshots[0].url.replace('t_thumb', 't_1080p')
        }
        return {
            id: game.id,
            name: game.name,
            slug: game.slug,
            igdb_category: game.category ?? null,
            igdb_parent_game: game.parent_game ?? null,
            igdb_version_parent: game.version_parent ?? null,
            igdb_metadata_checked_at: new Date().toISOString(),
            cover_url: game.cover?.url ? 'https:' + game.cover.url.replace('t_thumb', 't_cover_big') : null,
            banner_url: banner,
            release_date: game.first_release_date ? new Date(game.first_release_date * 1000).toISOString().split('T')[0] : null,
            rating: game.rating ? Math.round(game.rating) / 10 : null,
            genres: game.genres ? game.genres.map((g: any) => g.name) : [],
            platforms: game.platforms ? game.platforms.map((p: any) => p.name) : [],
            developers: game.involved_companies ? game.involved_companies.filter((c: any) => c.developer).map((c: any) => c.company.name) : [],
            summary: game.summary || ''
        }
    })

    const { error } = await supabase.from('games').upsert(toInsert, { onConflict: 'id' })
    if (error) throw error
    return toInsert
}

async function syncAnime(ids: number[]) {
    if (!ids.length) return []
    const query = `
        query ($ids: [Int]) {
          Page (page: 1, perPage: ${ids.length}) {
            media (id_in: $ids, type: ANIME) {
              id
              title { romaji english }
              coverImage { extraLarge }
              bannerImage
              status
              episodes
              startDate { year month day }
              averageScore
              description
              genres
              studios(isMain: true) { nodes { name } }
              relations { edges { relationType(version: 2) } }
            }
          }
        }
    `
    const res = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, variables: { ids } })
    })
    if (!res.ok) throw new Error('AniList fetch failed')
    const { data } = await res.json()
    const animeList = data.Page.media

    const toInsert = animeList.map((a: any) => {
        const title = a.title.english || a.title.romaji
        return {
            id: a.id,
            title,
            image_url: a.coverImage?.extraLarge,
            banner_url: a.bannerImage || '',
            start_date: a.startDate?.year ? `${a.startDate.year}-${String(a.startDate.month || 1).padStart(2, '0')}-${String(a.startDate.day || 1).padStart(2, '0')}` : null,
            score: a.averageScore ? a.averageScore / 10 : null,
            genres: a.genres || [],
            synopsis: a.description || '',
            status: a.status || null,
            episodes: a.episodes || null,
            studios: a.studios?.nodes?.map((n: any) => n.name) || [],
            anilist_is_sequel: a.relations?.edges?.some((edge: any) => edge.relationType === 'PREQUEL') || false,
            anilist_metadata_checked_at: new Date().toISOString()
        }
    })

    const { error } = await supabase.from('anime').upsert(toInsert, { onConflict: 'id' })
    if (error) throw error
    return toInsert
}

// Personajes de AniList → tabla characters. Id corto «a123» (anime) / «m123» (manga) según su obra principal.
async function syncCharacters(ids: number[]) {
    if (!ids.length) return []
    const query = `
        query ($ids: [Int], $perPage: Int) {
          Page (page: 1, perPage: $perPage) {
            characters (id_in: $ids) {
              id
              name { full native userPreferred alternative }
              image { large medium }
              description(asHtml: false)
              favourites
              media (perPage: 1, sort: [POPULARITY_DESC]) { nodes { id type title { romaji english userPreferred } } }
            }
          }
        }
    `
    const res = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ query, variables: { ids, perPage: ids.length } })
    })
    if (!res.ok) throw new Error('AniList fetch failed')
    const { data } = await res.json()
    const list = data?.Page?.characters || []
    const now = new Date().toISOString()

    const toInsert = list.map((c: any) => {
        const media = c.media?.nodes?.[0]
        const kind = media?.type === 'MANGA' ? 'manga' : 'anime'
        return {
            id: `${kind === 'manga' ? 'm' : 'a'}${c.id}`,
            source: 'anilist',
            source_id: c.id,
            kind,
            name: c.name?.userPreferred || c.name?.full || c.name?.native || 'Personaje',
            native_name: c.name?.native || null,
            alternative_names: (c.name?.alternative || []).filter(Boolean).slice(0, 20),
            image_url: c.image?.large || c.image?.medium || null,
            description: c.description ? String(c.description).slice(0, 4000) : null,
            source_title: media?.title?.userPreferred || media?.title?.english || media?.title?.romaji || null,
            source_work_id: media?.id ? String(media.id) : null,
            favourites: c.favourites || 0,
            synced_at: now,
        }
    })

    // Si AniList cambia la obra principal, el id corto cambia: se quita la fila vieja del mismo personaje.
    if (toInsert.length) {
        const { error: cleanError } = await supabase.from('characters').delete()
            .eq('source', 'anilist').in('source_id', toInsert.map((c: any) => c.source_id))
            .not('id', 'in', `(${toInsert.map((c: any) => c.id).join(',')})`)
        if (cleanError) throw cleanError
    }
    const { error } = await supabase.from('characters').upsert(toInsert, { onConflict: 'id' })
    if (error) throw error
    return toInsert
}

// Personajes de videojuegos (IGDB) → tabla characters con id «g123».
async function syncGameCharacters(ids: number[]) {
    if (!ids.length) return []
    const token = await getTwitchToken()
    const res = await fetch('https://api.igdb.com/v4/characters', {
        method: 'POST',
        headers: { 'Client-ID': TWITCH_CLIENT_ID, 'Authorization': `Bearer ${token}`, 'Content-Type': 'text/plain' },
        body: `fields id, name, akas, description, mug_shot.url, games.id, games.name, games.total_rating_count; where id = (${ids.join(',')}); limit ${ids.length};`
    })
    if (!res.ok) throw new Error('IGDB fetch failed')
    const list = await res.json()
    const now = new Date().toISOString()

    const toInsert = list.map((c: any) => {
        const games = (c.games || []).filter((g: any) => g?.name)
        const main = [...games].sort((a: any, b: any) => (b.total_rating_count || 0) - (a.total_rating_count || 0))[0]
        return {
            id: `g${c.id}`,
            source: 'igdb',
            source_id: c.id,
            kind: 'game',
            name: c.name || 'Personaje',
            native_name: null,
            alternative_names: (c.akas || []).filter(Boolean).slice(0, 20),
            image_url: c.mug_shot?.url ? 'https:' + c.mug_shot.url.replace('t_thumb', 't_cover_big') : null,
            description: c.description ? String(c.description).slice(0, 4000) : null,
            source_title: main?.name || null,
            source_work_id: main?.id ? String(main.id) : null,
            // IGDB no tiene favoritos: popularidad = suma de valoraciones de sus juegos.
            favourites: games.reduce((sum: number, g: any) => sum + (g.total_rating_count || 0), 0),
            synced_at: now,
        }
    })

    const { error } = await supabase.from('characters').upsert(toInsert, { onConflict: 'id' })
    if (error) throw error
    return toInsert
}

serve(async (req) => {
    const corsHeaders = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
    }
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

    try {
        const authHeader = req.headers.get('Authorization')
        if (!authHeader) throw new Error('Unauthorized')
        const token = authHeader.replace('Bearer ', '')
        const { data: { user }, error: authError } = await supabase.auth.getUser(token)
        if (authError || !user) throw new Error('Unauthorized')

        const { type, ids } = await req.json()
        if (!['game', 'anime', 'manga', 'character', 'game_character'].includes(type) || !Array.isArray(ids) || !ids.length || ids.length > 50) throw new Error('Invalid body')
        if (type === 'manga') ids.forEach(parseMangaIdentity)
        else if (!ids.every((id: unknown) => typeof id === 'number' && Number.isSafeInteger(id) && id > 0)) throw new Error('Invalid IDs')
        const { data: allowed, error: quotaError } = await supabase.rpc('take_manga_quota', { bucket_key: 'secure-sync:' + user.id, max_hits: 30, window_seconds: 60 })
        if (quotaError) throw quotaError
        if (!allowed) return new Response(JSON.stringify({ error: 'Demasiadas solicitudes' }), { status: 429, headers: { ...corsHeaders, 'Retry-After': '60', 'Content-Type': 'application/json' } })

        let result = []
        if (type === 'game') result = await syncGames(ids)
        else if (type === 'anime') result = await syncAnime(ids)
        else if (type === 'character') result = await syncCharacters(ids)
        else if (type === 'game_character') result = await syncGameCharacters(ids)
        else if (type === 'manga') {
            // Manga search already imports server-verified rows. Never fetch arbitrary client metadata.
            const { data, error } = await supabase.from('manga').select('id').in('id', [...new Set(ids)])
            if (error) throw error
            if (data.length !== new Set(ids).size) throw new Error('Manga no disponible: importa la obra mediante manga-catalog')
            result = data
        }
        else throw new Error('Invalid type')

        return new Response(JSON.stringify({ success: true, count: result.length }), {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
    } catch (error: any) {
        return new Response(JSON.stringify({ error: error.message }), {
            status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
    }
})

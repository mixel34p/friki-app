// Reposts («Compartidos»): un post o una reseña de otra persona que compartes en tu perfil.
// Compartido por la web y la app nativa (mismo archivo en src/lib y native/src/lib).
// Tabla public.reposts (supabase/reposts.sql): user_id + post_id o review_id.
import { supabase } from './supabase'
import { WORK_TYPES } from './workTypes'

export const REPOST_COLUMNS = { post: 'post_id', review: 'review_id' }
const POST_FIELDS = 'id, user_id, body, media, contains_spoiler, is_sensitive, spoiler_work_title, created_at, mentions:post_mentions(username, profile:profiles!post_mentions_user_id_fkey(id, username))'
const REVIEW_FIELDS = 'id, user_id, work_type, work_id, rating, review_text, contains_spoiler, created_at'
const AUTHOR_FIELDS = 'id, username, display_name, avatar_url, theme_color'

const column = type => {
  const value = REPOST_COLUMNS[type]
  if (!value) throw new Error('Tipo de repost no válido')
  return value
}

/** ¿Has reposteado este post / reseña? */
export async function isReposted(userId, type, targetId) {
  if (!userId || !targetId) return false
  const { data, error } = await supabase.from('reposts').select('id').eq('user_id', userId).eq(column(type), targetId).maybeSingle()
  if (error) throw error
  return Boolean(data)
}

export async function repost(userId, type, targetId) {
  const { error } = await supabase.from('reposts').upsert({ user_id: userId, [column(type)]: targetId }, { onConflict: `user_id,${column(type)}`, ignoreDuplicates: true })
  if (error) throw error
}

export async function unrepost(userId, type, targetId) {
  const { error } = await supabase.from('reposts').delete().eq('user_id', userId).eq(column(type), targetId)
  if (error) throw error
}

/** Cambia el estado y devuelve el nuevo (true = reposteado). */
export async function toggleRepost(userId, type, targetId, reposted) {
  if (!userId) throw new Error('Inicia sesión para compartir')
  if (reposted) await unrepost(userId, type, targetId)
  else await repost(userId, type, targetId)
  return !reposted
}

async function profilesById(ids) {
  const unique = [...new Set(ids.filter(Boolean))]
  if (!unique.length) return new Map()
  const { data, error } = await supabase.from('profiles').select(AUTHOR_FIELDS).in('id', unique)
  if (error) throw error
  return new Map((data || []).map(profile => [profile.id, profile]))
}

async function worksFor(reviews) {
  const works = new Map()
  await Promise.all(Object.entries(WORK_TYPES).map(async ([type, descriptor]) => {
    const ids = [...new Set(reviews.filter(review => review.work_type === type).map(review => review.work_id))]
    if (!ids.length) return
    const { data, error } = await supabase.from(descriptor.table).select(`id, ${descriptor.titleField}, ${descriptor.imageField}`).in('id', ids)
    if (error) throw error
    for (const work of data || []) works.set(`${type}:${work.id}`, { id: work.id, title: work[descriptor.titleField], image_url: work[descriptor.imageField] })
  }))
  return works
}

/**
 * Reposts de unas personas (su sección «Compartidos», o los de la gente que sigues para el inicio),
 * del más reciente al más antiguo. Cada uno trae lo compartido completo y quién lo compartió:
 * { key, type: 'post' | 'review', repostedAt, reposter, post | review }
 * Lo borrado (o una reseña que ya no tiene texto) se omite.
 */
export async function getReposts(userIds, { limit = 30 } = {}) {
  const ids = (Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean)
  if (!ids.length) return []
  const { data: rows, error } = await supabase.from('reposts').select('id, user_id, post_id, review_id, created_at')
    .in('user_id', ids).order('created_at', { ascending: false }).limit(limit)
  if (error) throw error
  if (!rows?.length) return []

  const postIds = rows.map(row => row.post_id).filter(Boolean)
  const reviewIds = rows.map(row => row.review_id).filter(Boolean)
  const [postsResult, reviewsResult] = await Promise.all([
    postIds.length ? supabase.from('posts').select(POST_FIELDS).in('id', postIds) : { data: [] },
    reviewIds.length ? supabase.from('library_entries').select(REVIEW_FIELDS).in('id', reviewIds) : { data: [] },
  ])
  if (postsResult.error) throw postsResult.error
  if (reviewsResult.error) throw reviewsResult.error
  const posts = new Map((postsResult.data || []).map(post => [post.id, post]))
  const reviews = new Map((reviewsResult.data || []).filter(review => review.review_text?.trim()).map(review => [review.id, review]))

  const [people, works] = await Promise.all([
    profilesById([...rows.map(row => row.user_id), ...[...posts.values(), ...reviews.values()].map(item => item.user_id)]),
    worksFor([...reviews.values()]),
  ])

  return rows.map(row => {
    const reposter = people.get(row.user_id) || null
    if (row.post_id) {
      const post = posts.get(row.post_id)
      return post ? { key: `repost:${row.id}`, type: 'post', repostedAt: row.created_at, reposter, post: { ...post, author: people.get(post.user_id) || null } } : null
    }
    const review = reviews.get(row.review_id)
    return review ? {
      key: `repost:${row.id}`, type: 'review', repostedAt: row.created_at, reposter,
      review: { ...review, author: people.get(review.user_id) || null, work: works.get(`${review.work_type}:${review.work_id}`) || null },
    } : null
  }).filter(Boolean)
}

/**
 * Mezcla posts normales y reposts por fecha (la del post o la del repost). Si un post ya está
 * en el muro por sí mismo, no se repite como compartido.
 */
export function mergeFeed(posts, reposts, limit = 30) {
  const seen = new Set((posts || []).map(post => post.id))
  const items = [
    ...(posts || []).map(post => ({ key: `post:${post.id}`, type: 'post', post, at: post.created_at })),
    ...(reposts || []).filter(item => item.type !== 'post' || !seen.has(item.post.id)).map(item => ({ ...item, at: item.repostedAt })),
  ]
  const unique = new Map()
  for (const item of items.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0))) {
    const target = item.type === 'post' ? `post:${item.post.id}` : `review:${item.review.id}`
    if (!unique.has(target)) unique.set(target, item)
  }
  return [...unique.values()].slice(0, limit)
}

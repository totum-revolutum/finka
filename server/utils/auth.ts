import type { H3Event } from 'h3'
import { serverSupabaseClient, serverSupabaseUser } from '#supabase/server'

export async function requireAuthUser(event: H3Event) {
  let user: any = null
  try {
    user = await serverSupabaseUser(event)
  }
  catch {
    user = null
  }

  const userId = user?.id || (user as { sub?: string } | null)?.sub

  if (!user || !userId) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      message: 'Потрібна авторизація',
    })
  }

  const client = await serverSupabaseClient<any>(event)
  return { user, userId, client }
}

/**
 * Verifies that a client-supplied accountId genuinely belongs to the authenticated user (IDOR defense).
 */
export async function assertAccountOwned(client: any, userId: string, accountId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid Account ID',
      message: 'Некоректний ідентифікатор рахунку.',
    })
  }
  const { data, error } = await client
    .from('accounts')
    .select('id')
    .eq('id', accountId)
    .eq('user_id', userId)
    .maybeSingle()

  if (error || !data) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: 'Рахунок не знайдено або немає доступу.',
    })
  }
}

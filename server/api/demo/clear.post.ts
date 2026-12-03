import { requireAuthUser } from '~/server/utils/auth'

export default defineEventHandler(async (event) => {
  const { userId, client } = await requireAuthUser(event)

  await Promise.all([
    client.from('transactions').delete().eq('user_id', userId).eq('is_demo', true),
    client.from('assets').delete().eq('user_id', userId).eq('is_demo', true),
    client.from('accounts').delete().eq('user_id', userId).eq('is_demo', true),
    client.from('category_rules').delete().eq('user_id', userId).eq('source', 'demo'),
  ])

  return { ok: true }
})

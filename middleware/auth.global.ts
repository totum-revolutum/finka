const PUBLIC_ROUTES = new Set(['/login', '/confirm'])

/**
 * Global client & SSR auth guard (defense-in-depth alongside @nuxtjs/supabase redirect).
 * Blocks access to every page except /login and /confirm when not authenticated.
 */
export default defineNuxtRouteMiddleware((to) => {
  const config = useRuntimeConfig()
  if (config.public.isDemoPreview) return

  if (PUBLIC_ROUTES.has(to.path)) return

  const user = useSupabaseUser()
  const uid = user.value?.id || (user.value as { sub?: string } | null)?.sub
  if (!uid) {
    return navigateTo('/login')
  }
})

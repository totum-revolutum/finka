const hasSupabaseEnv = Boolean(
  process.env.SUPABASE_URL
  && process.env.SUPABASE_KEY
  && !process.env.SUPABASE_URL.includes('your-project-id'),
)

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-03-01',
  devtools: { enabled: false },

  modules: [
    '@nuxtjs/tailwindcss',
    '@nuxtjs/supabase',
    '@vite-pwa/nuxt',
  ],

  css: ['~/assets/css/main.css'],

  runtimeConfig: {
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-flash-lite-latest',
    public: {
      appName: 'Фінка',
      isDemoPreview: !hasSupabaseEnv,
      disablePublicSignup: process.env.DISABLE_PUBLIC_SIGNUP === 'true',
    },
  },

  routeRules: {
    '/**': {
      headers: {
        'X-Frame-Options': 'DENY',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      },
    },
  },

  app: {
    head: {
      htmlAttrs: { lang: 'uk' },
      title: 'Фінка — Особисті фінанси та інвестиції',
      meta: [
        { charset: 'utf-8' },
        {
          name: 'viewport',
          content: 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover',
        },
        {
          name: 'description',
          content: 'PWA для обліку особистих фінансів, імпорту банківських PDF-виписок, тижневої ШІ-аналітики та інвестиційного портфеля.',
        },
        { name: 'theme-color', content: '#09090b', media: '(prefers-color-scheme: dark)' },
        { name: 'theme-color', content: '#f8fafc', media: '(prefers-color-scheme: light)' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
        { name: 'apple-mobile-web-app-title', content: 'Фінка' },
        { name: 'mobile-web-app-capable', content: 'yes' },
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/icons/favicon.svg' },
        { rel: 'apple-touch-icon', sizes: '180x180', href: '/icons/apple-touch-icon.png' },
      ],
    },
  },

  supabase: {
    url: process.env.SUPABASE_URL || 'https://placeholder.supabase.co',
    key: process.env.SUPABASE_KEY || 'placeholder-anon-key',
    redirect: hasSupabaseEnv,
    redirectOptions: {
      login: '/login',
      callback: '/confirm',
      exclude: ['/login', '/confirm'],
      cookieRedirect: false,
    },
    cookieOptions: {
      maxAge: 60 * 60 * 24 * 30, // 30 days persistent mobile session
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
    },
  },

  pwa: {
    registerType: 'autoUpdate',
    strategies: 'injectManifest',
    srcDir: 'service-worker',
    filename: 'sw.ts',
    manifest: {
      name: 'Фінка — Фінанси та Інвестиції',
      short_name: 'Фінка',
      description: 'Облік особистих фінансів, імпорт PDF-виписок, тижнева ШІ-аналітика та інвестиції',
      lang: 'uk',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      orientation: 'portrait',
      theme_color: '#09090b',
      background_color: '#09090b',
      categories: ['finance', 'productivity'],
      icons: [
        {
          src: '/icons/icon-192.png',
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: '/icons/icon-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: '/icons/icon-maskable-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ],
      share_target: {
        action: '/share-target',
        method: 'POST',
        enctype: 'multipart/form-data',
        params: {
          title: 'title',
          text: 'text',
          files: [
            {
              name: 'statement',
              accept: [
                'application/pdf',
                '.pdf',
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'application/vnd.ms-excel',
                '.xlsx',
                '.xls',
                'text/csv',
                '.csv',
              ],
            },
          ],
        },
      },
    },
    injectManifest: {
      globPatterns: ['**/*.{js,css,html,png,svg,ico,woff2}'],
    },
    devOptions: {
      enabled: false,
      type: 'module',
    },
  },

  nitro: {
    preset: 'vercel',
    vercel: {
      functions: {
        maxDuration: 60,
      },
    },
  },

  vite: {
    optimizeDeps: {
      include: ['pdfjs-dist', 'xlsx'],
    },
  },

  typescript: {
    strict: true,
    typeCheck: false,
  },
})

export function useTheme() {
  const isDark = useState<boolean>('finka-theme-dark', () => true)

  function applyTheme(dark: boolean) {
    isDark.value = dark
    if (!import.meta.client) return

    const root = document.documentElement
    root.classList.toggle('dark', dark)
    localStorage.setItem('finka-theme', dark ? 'dark' : 'light')

    const meta = document.querySelector('meta[name="theme-color"]:not([media])')
      || document.querySelector('meta[name="theme-color"]')
    if (meta) {
      meta.setAttribute('content', dark ? '#09090b' : '#f8fafc')
    }
  }

  function initTheme() {
    if (!import.meta.client) return
    const saved = localStorage.getItem('finka-theme')
    if (saved === 'light' || saved === 'dark') {
      applyTheme(saved === 'dark')
    }
    else {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
      applyTheme(prefersDark)
    }
  }

  function toggleTheme() {
    applyTheme(!isDark.value)
  }

  return {
    isDark,
    initTheme,
    applyTheme,
    toggleTheme,
  }
}

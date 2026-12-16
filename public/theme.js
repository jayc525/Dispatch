(() => {
  const system = matchMedia('(prefers-color-scheme: dark)')
  function apply() {
    let saved
    try { saved = localStorage.getItem('dispatch-theme') } catch {}
    document.documentElement.dataset.theme = saved === 'light' || saved === 'dark'
      ? saved : system.matches ? 'dark' : 'light'
    window.dispatchEvent(new Event('dispatch-theme'))
  }
  apply()
  system.addEventListener('change', apply)
  window.addEventListener('storage', e => {
    if (e.key === 'dispatch-theme' || !e.key) apply()
  })
})()

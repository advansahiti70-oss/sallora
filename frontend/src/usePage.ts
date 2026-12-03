import { useEffect } from 'react'

const setMeta = (name: string, content: string) => document.querySelector(`meta[name="${name}"]`)?.setAttribute('content', content)

/** The browser tab's title, the description for search engines, and the colour around the page on a phone. */
export function usePage({ title, description, dark = false }: { title: string; description: string; dark?: boolean }) {
  useEffect(() => {
    document.title = title
    setMeta('description', description)
    setMeta('theme-color', getComputedStyle(document.documentElement).getPropertyValue(dark ? '--ink' : '--crema').trim())
  }, [title, description, dark])
}

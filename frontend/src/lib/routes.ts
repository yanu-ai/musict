// Two addresses, one app:
//   <base>             home and file mode, cross-origin isolated so stem separation can use several threads
//   <base>youtube/?v=  YouTube mode, not isolated, because isolation blocks the YouTube player
// The server decides isolation per path (vite.config.ts locally, public/_headers when hosted),
// so moving between the two modes is a page load, not just a state change.

const base = import.meta.env.BASE_URL

export const isYouTubePage = () => location.pathname.startsWith(`${base}youtube`)
/** The speed test (Benchmark.tsx), isolated like file mode. Not linked from the app. */
export const isBenchmarkPage = () => /^benchmark\/?$/.test(location.pathname.slice(base.length))
/** The privacy page (Privacy.tsx). */
export const isPrivacyPage = () => /^privacy\/?$/.test(location.pathname.slice(base.length))
export const homeUrl = () => base
export const privacyUrl = () => `${base}privacy`
export const FEEDBACK_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSdccLLDnCpiI8INl4DxUqWhAtTIFJ6m3OORd4XKxuExgZA2yA/viewform'
export const youTubeUrl = (videoId: string) => `${base}youtube/?v=${encodeURIComponent(videoId)}`
/** The video id in the current YouTube-page address, if any. */
export const videoIdInUrl = () => new URLSearchParams(location.search).get('v')

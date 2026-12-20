import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { isBenchmarkPage, isPrivacyPage } from './lib/routes'

const show = (page: ReactNode) => createRoot(document.getElementById('root')!).render(<StrictMode>{page}</StrictMode>)

// These pages' code is only downloaded when someone opens them.
if (isBenchmarkPage()) void import('./Benchmark.tsx').then(({ default: Benchmark }) => show(<Benchmark />))
else if (isPrivacyPage()) void import('./Privacy.tsx').then(({ default: Privacy }) => show(<Privacy />))
else show(<App />)

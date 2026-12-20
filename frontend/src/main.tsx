import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { isBenchmarkPage } from './lib/routes'

const show = (page: ReactNode) => createRoot(document.getElementById('root')!).render(<StrictMode>{page}</StrictMode>)

// The speed test's code is only downloaded when someone opens it.
if (isBenchmarkPage()) void import('./Benchmark.tsx').then(({ default: Benchmark }) => show(<Benchmark />))
else show(<App />)

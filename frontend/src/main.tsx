import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
// Roboto Flex is the MD3 font (self-hosted, no CDN); Chinese uses system fonts.
import '@fontsource-variable/roboto-flex'
// Inter stays for the old --font-family until every page has moved to MD3.
import '@fontsource-variable/inter'
import './styles/tokens.css'
import './styles/global.css'
import { App } from './App'
import { ThemeProvider } from './theme/ThemeProvider'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ThemeProvider>
  </StrictMode>,
)

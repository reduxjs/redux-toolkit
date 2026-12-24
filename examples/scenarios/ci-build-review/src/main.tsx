import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Provider } from 'react-redux'
import { BrowserRouter, Route, Routes } from 'react-router'
import { BuildsPage } from './BuildsPage.tsx'
import { store } from './store.ts'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Provider store={store}>
      <BrowserRouter useTransitions={false}>
        <Routes>
          <Route path="/" element={<BuildsPage />} />
          <Route path="/builds/:buildId" element={<BuildsPage />} />
        </Routes>
      </BrowserRouter>
    </Provider>
  </StrictMode>,
)

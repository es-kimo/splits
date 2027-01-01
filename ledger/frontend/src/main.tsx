import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// 글자 범위별로 잘게 나뉜 파일이라, 화면에 쓰인 글자가 든 조각만 내려받는다.
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import '@es-kimo/design-system/styles.css'
import './styles/screens.css'
import './styles/app.css'
import { App } from './App'

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

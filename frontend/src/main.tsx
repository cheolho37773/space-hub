import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './app/App.tsx';
import './app/styles.css';
import './app/shell.css';
import './features/booking/booking.css';
import './features/home/home.css';
import './features/guide/guide.css';
import './app/operator.css';

const root = document.getElementById('root');
if (!root) throw new Error('앱을 표시할 요소를 찾을 수 없습니다.');

createRoot(root).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);

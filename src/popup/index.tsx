import { createRoot } from 'react-dom/client';
import App from './App';
import { isPanel } from './panel';

// Bundled fonts (emitted to dist/fonts at build time).
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/700.css';
import '@fontsource/jetbrains-mono/800.css';

import './popup.css';

document.body.classList.toggle('panel', isPanel);

const container = document.getElementById('root');
if (container) {
  const root = createRoot(container);
  root.render(<App />);
}

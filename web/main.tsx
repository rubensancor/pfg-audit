import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { ConmutadorPrototipo } from './prototipo-form-pregunta.tsx';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/400-italic.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-sans/700.css';
import '@fontsource/ibm-plex-serif/500.css';
import './estilos.css';

createRoot(document.getElementById('raiz')!).render(
  <>
    <App />
    {import.meta.env.DEV && <ConmutadorPrototipo />}
  </>,
);

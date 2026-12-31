import { createRoot } from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@fontsource/barlow-semi-condensed/latin-500.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import './styles/tokens.css';
import './styles/components.css';
import './styles/app.css';
import './styles/mobile.css';
import { startAgent } from './agent';
import { startInstall } from './install';
import { App } from './ui/App';
import { Guard } from './ui/Guard';
import { useApp } from './state';

if (import.meta.env.DEV) Object.assign(window, { app: useApp });
startAgent(); startInstall();
createRoot(document.getElementById('root')!).render(<Guard><App /></Guard>);

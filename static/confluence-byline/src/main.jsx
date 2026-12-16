import React from 'react';
import { createRoot } from 'react-dom/client';
import ConfluenceApp from './ConfluenceApp.jsx';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(<ConfluenceApp />);
}

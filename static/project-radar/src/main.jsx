import React from 'react';
import { createRoot } from 'react-dom/client';
import ProjectApp from './ProjectApp.jsx';

const container = document.getElementById('root');
if (container) {
  const root = createRoot(container);
  root.render(
    <React.StrictMode>
      <ProjectApp />
    </React.StrictMode>
  );
}

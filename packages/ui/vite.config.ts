import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Витрина Cue DS (`npm run dev:ui`): все токены и компоненты на одной странице.
export default defineConfig({
  root: 'showcase',
  plugins: [react(), tailwindcss()],
  server: { port: 5176 },
});

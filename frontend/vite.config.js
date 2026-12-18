import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The dev proxy keeps API calls same-origin, so the session cookie stays first-party.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:4000' } },
});

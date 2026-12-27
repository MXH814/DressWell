import { defineConfig } from 'vite';

// Keep the storefront entry small and let the browser cache the React runtime independently.
export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom/client'],
          icons: ['lucide-react'],
        },
      },
    },
  },
});

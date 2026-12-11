import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  // Versión de prueba (npm run build:demo): la base de datos va dentro del navegador
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  build: mode === 'demo' ? { outDir: 'dist-demo', target: 'es2022' } : undefined,
}))

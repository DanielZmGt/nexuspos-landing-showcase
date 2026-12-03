// @ts-check
import { defineConfig } from 'astro/config';

import tailwindcss from '@tailwindcss/vite';

import react from '@astrojs/react';

import vercel from '@astrojs/vercel';

import cabecerasSeguridad from './integraciones/cabeceras-seguridad.ts';

// https://astro.build/config
export default defineConfig({
  vite: {
    plugins: [tailwindcss()]
  },

  // cabecerasSeguridad corre después del adapter (Astro lo antepone) y escribe las
  // cabeceras de seguridad en .vercel/output/config.json para TODAS las rutas.
  integrations: [react(), cabecerasSeguridad()],
  adapter: vercel({
    webAnalytics: {
      enabled: true,
    },
  })
});

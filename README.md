# Nexus POS landing site (excerpt)

## What it is

The marketing and sales site for Nexus POS, a point-of-sale system for small businesses in Mexico (nexuspos.com.mx). Most pages are prerendered static HTML, and a few server endpoints run on Vercel for the parts that need a server: a sales chat called "Nexus IA" that streams answers from an LLM, a self-serve 7-day trial form, a download that only works with a code the backend issued, and Stripe checkout for licenses and for a monthly AI add-on. Payments, trials and downloads are handled by a separate operator backend; this site talks to it through a same-domain proxy.

## My role

Sole developer: design, front end, server endpoints, tests and deployment.

## Tech stack

- Astro 6 in hybrid mode (prerendered pages plus SSR endpoints with `prerender = false`)
- React 19 islands for the interactive parts (chat, trial form, download form)
- Tailwind CSS v4 (CSS-first config) and shadcn/ui components
- TypeScript, Vitest
- Vercel (`@astrojs/vercel` adapter, Vercel Web Analytics)
- LLM providers: NVIDIA NIM (streaming, several models in order) with Anthropic as a fallback
- Stripe Checkout and Supabase, both reached through the operator backend

## Architecture

```mermaid
flowchart LR
    B[Browser] -->|static pages| CDN[Vercel CDN<br/>prerendered Astro pages]
    B -->|POST /api/chat| CHAT[SSR: chat endpoint]
    B -->|POST /api/track| TRACK[SSR: analytics beacon]
    B -->|/api-op/*| PROXY[SSR: allow-listed proxy]
    B -->|POST /api/ia/checkout| CK[SSR: AI add-on checkout]
    CHAT -->|SSE stream| NV[NVIDIA NIM models]
    CHAT -.->|fallback| AN[Anthropic API]
    PROXY --> OP[Operator backend<br/>separate repo]
    CK --> OP
    TRACK --> W[Analytics worker]
    OP --> ST[Stripe Checkout]
    OP --> SB[(Supabase)]
    MW[Astro middleware +<br/>build integration] -. security headers .- CHAT
    MW -. security headers .- CDN
```

The browser only ever talks to its own origin. Anything that needs secrets (LLM keys, the operator token, the analytics secret) stays in the SSR endpoints.

## Notable problems solved

1. **Streaming chat with provider fallback.** `src/lib/chat-nvidia.ts` tries an ordered list of models and moves on when one returns 410 (retired), another error, or an empty body. If none answers, it calls Anthropic and wraps the reply in the same SSE format, so `src/components/ChatWidget.tsx` does not care which provider answered. This came from a real outage where a hard-coded model was retired and the chat quietly returned 503.
2. **Chat guardrails.** `src/pages/api/chat.ts` requires a same-host `Origin`, rate-limits per IP, validates the message history (`sanitizeMensajes`) and short-circuits common prompt-injection phrasings with a canned reply before calling a model. The system prompt in `src/lib/chat-knowledge.ts` keeps the bot on topic and tells it never to invent prices or features (real prices are replaced with placeholders in this excerpt).
3. **Rate limiting in serverless without a store.** `src/lib/ratelimit.ts` is a best-effort in-memory limiter that prunes itself so the map cannot grow without bound. It reads the client IP only from headers the platform sets, and groups IPv6 addresses by /64 so rotating addresses inside one block does not get around the limit. Tests in `tests/ratelimit.test.ts`.
4. **Security headers on static and dynamic pages.** Astro middleware does not run for prerendered pages on Vercel, and the adapter drops `headers` from `vercel.json`. `integraciones/cabeceras-seguridad.ts` writes the headers into the build output config after the adapter runs, and `src/middleware.ts` applies the same set to SSR responses, both from one source (`src/lib/cabeceras-seguridad.ts`). It also handles responses with immutable headers, which once caused the chat to fail with a 500.
5. **A proxy that cannot be turned into an open relay.** `src/pages/api-op/[...path].ts` forwards only an exact allow-list of paths, rejects dot-segments and encoded separators, caps body size, does not follow redirects, and builds outbound headers from scratch so a browser cannot forge the forwarded-IP header (`src/lib/operador.ts`, `tests/operador*.test.ts`).
6. **Privacy-minded analytics.** The cookie-less beacon in `src/layouts/Layout.astro` and `src/pages/api/track.ts` keeps only an allow-list of fields, strips query strings and fragments from URLs (they can carry sign-in tokens), and adds geo data on the server, not from the client (`src/lib/track-sanitize.ts`).
7. **Checkout that cannot create duplicate subscriptions.** `src/pages/api/ia/checkout.ts` takes the device from the user's account, never from the request body, and refuses to open a second Stripe subscription while one is active or past due. Operator error text is logged and never shown to the user (`src/lib/ia-operador.ts`).
8. **Trial and download flows.** `src/components/DemoForm.tsx` and `src/lib/trial-registro.ts` handle both the old and new operator responses, since the two services deploy separately. `src/components/DescargaForm.tsx` exchanges a code for a signed installer URL.

## What's in this excerpt / what's left out

Included: Astro and Vitest config, the build integration, middleware, the chat, analytics, proxy and checkout endpoints, the React islands, the pricing component's checkout script, the base layout and a set of unit tests.

Left out: licensing and activation, the operator backend, account and cloud-access pages, deployment secrets and analytics tokens, the product catalog with real prices, SEO verification values, images and video, and customer-specific content. Some imports point to files that are not part of this excerpt.

## Resumen en español

Sitio de ventas de Nexus POS, un punto de venta para negocios pequeños en México. Usa Astro 6 en modo híbrido (páginas estáticas y algunos endpoints en servidor), islas de React 19, Tailwind v4 y shadcn/ui, desplegado en Vercel. Yo lo hice solo: diseño, front end, endpoints, pruebas y despliegue.

Lo más interesante del código: un chat de ventas que transmite la respuesta por SSE y cambia de modelo o de proveedor si uno falla; protecciones del chat (origen obligatorio, límite por IP, validación del historial y filtro de inyección de prompt); un límite de peticiones en memoria pensado para serverless; cabeceras de seguridad que cubren tanto páginas estáticas como dinámicas; un proxy con lista blanca hacia el backend de pagos; analítica sin cookies que quita datos sensibles de las URLs; y un checkout de Stripe que no permite suscripciones duplicadas.

Se omiten las licencias y la activación, los secretos de despliegue, los precios reales y el código ligado a clientes.

---

Curated excerpt of a private codebase, shared for portfolio review. © Daniel Zamudio. All rights reserved.

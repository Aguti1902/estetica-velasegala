# Estética Vela-Segalà

Web del centro de estética de Vela-Segalà. Cliente recurrente de Agutidesigns (mismo cliente que la Clínica Dental Vela-Segalà). Tiene citas, bonos de pago con Stripe y panel de administración.

## Dónde está publicada
- https://www.esteticasegala.com (proyecto de Vercel `estetica-velasegala`)

## Tecnología
- React + Vite + Tailwind + Framer Motion.
- `api/`: funciones de Vercel (pagos Stripe, webhook, panel admin).
- Supabase como base de datos (esquemas en los `supabase-*.sql`).
- Correos con Resend.

## Estructura
- `src/pages/`: páginas públicas. `src/pages/admin/` y `src/admin/`: panel.
- `src/data/`: textos y datos de tratamientos.
- `api/`: backend (webhook de Stripe, citas, admin).

## Importante en este proyecto
- Los bonos (50/100/200 €) se cobran con Stripe: no cambies precios ni el webhook sin preguntar.

## Cómo se publica un cambio
1. Haz el cambio en la rama `main` (o en una rama y luego fusiónala).
2. Antes de subir, comprueba que compila: `npm install` y `npm run build`.
3. Al subir a `main`, Vercel publica solo en 1-2 minutos (proyecto `estetica-velasegala`). No hace falta tocar nada más.
4. Cuando termines, dile a Alejandro qué has cambiado y en qué URL puede verlo.

## Reglas para trabajar aquí
- Responde siempre en español, claro y sin tecnicismos innecesarios: Alejandro no es programador.
- Las claves (Stripe, Supabase, APIs) viven en las variables de entorno de Vercel. Nunca las escribas en el código ni las subas a GitHub.
- Pregunta antes de: borrar contenido, cambiar precios o pagos, tocar la base de datos, cambiar dominios o variables de Vercel, o enviar algo al cliente.
- Cambios de texto, imágenes, colores o secciones: hazlos directamente.
- Este repositorio es de un cliente de Agutidesigns (Alejandro "Guti"). No mezcles nada de otros clientes.

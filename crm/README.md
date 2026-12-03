# CRM · Estética Vela-Segalà

App aparte de la web (esteticasegala.com), pensada para el equipo de la estética: agenda por cabina y máquina, fichas de clientas con datos de salud protegidos, WhatsApp oficial con confirmaciones, recordatorios y respuestas con botones.

- **Tecnología:** React + Vite + Tailwind en `src/`, funciones de Vercel en `api/` y Supabase (proyecto propio en Frankfurt).
- **Seguridad:** cada persona entra con su propio usuario. Los permisos los aplica la base de datos (RLS):
  - **Recepción** no ve los datos de salud.
  - **Solo administración** cambia los ajustes, borra registros y ve el registro de actividad.
- **Sin solapes:** la base de datos impide reservar a la vez la misma cabina, la misma máquina o la misma profesional, y respeta los bloqueos de agenda.

## Qué hay hecho

| Módulo | Qué incluye |
|---|---|
| **Inicio** | Citas de hoy, mañana sin confirmar, cobrado hoy y en el mes, cumpleaños, inactivas, bonos que caducan, stock bajo y lista de espera |
| **Agenda** | Vista diaria por cabina, horario del centro, bloqueos, cambios en directo y sin solapes de cabina, máquina ni profesional. Desde cada cita: cobrar, rellenar la ficha de la visita, marcar «realizada» o «no vino» y cancelar |
| **Clientas** | Buscador, categorías propias (Oro, Plata…), ficha con pestañas (resumen, expediente y fotos, salud, bonos, pagos, WhatsApp), privacidad y consentimientos de avisos y promociones |
| **Expediente** | Ficha de cada visita: zona, parámetros de la máquina, productos, evolución e indicaciones. Fotos de antes y después en un almacén privado |
| **Bonos** | Tipos de bono (sesiones, precio, caducidad), venta con cobro, consumo de sesiones desde la cita, deshacer y cancelar |
| **Caja** | Cobros por tarjeta, efectivo, Bizum, transferencia o tarjeta regalo, devoluciones, venta de productos, cierre diario con descuadre y exportación. Un día cerrado ya no se puede tocar |
| **Comisiones** | Porcentaje por tratamiento o por profesional, cálculo automático al marcar la cita como realizada, pendientes, liquidaciones y exportación. Cada profesional ve solo las suyas |
| **Inventario** | Productos de cabina y de venta, entradas, ventas, ajustes, alertas de stock bajo y descuento automático de lo que gasta cada tratamiento |
| **WhatsApp** | Confirmación y recordatorio automáticos con botones. Centro de recordatorios del día: indicaciones antes y después, seguimiento, cumpleaños y reactivación. Bandeja de conversaciones con respuesta, campañas por categoría (solo con consentimiento) y plantillas editables |
| **Informes** | Ingresos, ocupación de cabinas, citas por canal, formas de pago, «no vino», cancelaciones, clientas nuevas, tratamientos, profesionales y exportación a Excel |
| **Seguridad** | Usuario individual, permisos por rol en la base de datos y registro de actividad. Los datos clínicos solo los ven administración y profesionales |

**Siguientes fases:** presupuestos, consentimientos con firma, facturación (Verifactu), Booksy, reserva desde la web, IA en WhatsApp y traspaso de datos desde Gesden y desde el panel actual.

## Puesta en marcha

1. **Supabase** (proyecto nuevo, región `eu-central-1`):
   - Ejecuta en orden las migraciones de `supabase/migrations/`, de la `0001` a la `0004`.
   - En *Authentication → URL Configuration*, pon la URL del CRM como *Site URL* y añade `https://<url-del-crm>/**` a las *Redirect URLs*.
   - Desactiva *Allow new users to sign up*: solo se entra por invitación.
2. **Primera administradora:** invítala desde *Authentication → Users → Invite* y, después, ejecuta:
   ```sql
   insert into public.staff (id, full_name, email, role)
   select id, 'Maribel', email, 'admin' from auth.users where email = 'email@de-maribel';
   ```
   El resto del equipo se da de alta desde el propio CRM, en *Ajustes → Equipo*.
3. **Vercel:** crea un proyecto nuevo con este mismo repositorio y, como *Root Directory*, la carpeta `crm`. Añade las variables de `.env.example`.
4. **WhatsApp (Meta):** número dado de alta en WhatsApp Cloud API, con dos plantillas de categoría *Utilidad* en español.
   - Cada plantilla tiene 5 variables y 3 botones de respuesta rápida: `Confirmo`, `Cambiar cita`, `Cancelar`.
   - `confirmacion_cita`: «Hola {{1}}, tu cita de {{2}} en {{3}} queda reservada para el {{4}} a las {{5}}. Si necesitas cambiarla, pulsa un botón.»
   - `recordatorio_cita`: «Hola {{1}}, te recordamos tu cita de {{2}} en {{3}} mañana, {{4}}, a las {{5}}. ¿Nos confirmas que vienes?»
   - Webhook: `https://<url-del-crm>/api/whatsapp/webhook`, con el mismo `WHATSAPP_VERIFY_TOKEN` y suscripción a `messages`.
5. **Recordatorios:** Vercel Cron llama cada hora a `/api/cron/reminders`, y cada hora hace falta el plan Pro de Vercel. En el plan gratuito, cambia en `vercel.json` el horario a `"0 17 * * *"` (una vez al día) y pon `REMINDER_HOURS=30`.

## Comprobar antes de subir

```bash
npm install
npm test        # lógica, webhook de WhatsApp y recordatorios
npx eslint .
npm run build
```

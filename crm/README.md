# CRM · Estética Vela-Segalà

App aparte de la web (esteticasegala.com), pensada para el equipo de la estética: agenda por cabina y máquina, fichas de clientas con datos de salud protegidos, WhatsApp oficial con confirmaciones, recordatorios y respuestas con botones.

- **Tecnología:** React + Vite + Tailwind en `src/`, funciones de Vercel en `api/` y Supabase (proyecto propio en Frankfurt).
- **Seguridad:** cada persona entra con su propio usuario. Los permisos los aplica la base de datos (RLS):
  - **Recepción** no ve los datos de salud.
  - **Solo administración** cambia los ajustes, borra registros y ve el registro de actividad.
- **Sin solapes:** la base de datos impide reservar a la vez la misma cabina, la misma máquina o la misma profesional, y respeta los bloqueos de agenda.

## Qué hay hecho (Fase 1)

| Parte | Estado |
|---|---|
| Login individual, invitaciones por email, recuperar contraseña | ✅ |
| Agenda diaria por cabina, con horario del centro, bloqueos y cambios en directo | ✅ |
| Citas: crear, mover, cancelar con motivo, «realizada», «no vino» | ✅ |
| Clientas: buscador, ficha, historial, gasto, consentimiento de privacidad y avisos | ✅ |
| Datos de salud y contraindicaciones (solo admin y profesionales) | ✅ |
| Registro de actividad (quién tocó qué y cuándo) | ✅ |
| Ajustes: centros y horarios, cabinas, máquinas, tratamientos y equipo | ✅ |
| WhatsApp: confirmación al reservar, recordatorio automático y botones Confirmo / Cambiar / Cancelar | ✅ (falta conectar la cuenta de Meta) |

**Siguientes fases:** Booksy, reserva desde la web, IA en WhatsApp, ficha de tratamientos con fotos, bonos y presupuestos, consentimientos con firma, facturación (Verifactu), informes y traspaso de datos desde Gesden y desde el panel actual.

## Puesta en marcha

1. **Supabase** (proyecto nuevo, región `eu-central-1`):
   - Ejecuta en orden `supabase/migrations/0001_base.sql` y `0002_realtime.sql`.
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

import { Activity } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useSettings } from '../lib/settings'
import { loadAudit } from '../lib/data'
import { friendlyError } from '../lib/errors'
import { fmtDateTime } from '../lib/format'
import { Empty, ErrorBox, PageHeader, Spinner } from '../components/ui'

const TABLES = { clients: 'Clienta', client_health: 'Datos de salud', appointments: 'Cita', staff: 'Equipo' }
const ACTIONS = { insert: 'creó', update: 'cambió', delete: 'borró' }

/** Registro de quién ha tocado qué: lo exige la protección de datos de salud */
export default function ActivityPage() {
  const { isAdmin } = useAuth()
  const s = useSettings()
  const [rows, setRows] = useState(null)
  const [table, setTable] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isAdmin) return
    loadAudit({ table: table || undefined, limit: 200 }).then(setRows).catch((e) => setError(friendlyError(e)))
  }, [table, isAdmin])

  if (!isAdmin) return <Navigate to="/agenda" replace />

  const describe = (r) => {
    if (r.action !== 'update' || !r.changes || Array.isArray(r.changes)) {
      return Array.isArray(r.changes) ? `Campos: ${r.changes.join(', ')}` : ''
    }
    return Object.keys(r.changes).join(', ')
  }

  return (
    <div>
      <PageHeader icon={Activity} title="Actividad" subtitle="Quién ha creado, cambiado o borrado cada registro" />
      <select className="input mb-4 max-w-xs" value={table} onChange={(e) => setTable(e.target.value)}>
        <option value="">Todo</option>
        {Object.entries(TABLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <ErrorBox error={error} />
      {!rows ? <Spinner /> : rows.length === 0 ? <Empty title="Sin actividad" /> : (
        <div className="card divide-y divide-line">
          {rows.map((r) => (
            <div key={r.id} className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-3 text-sm">
              <span>
                <b>{s.staffById[r.actor]?.full_name || 'Sistema'}</b> {ACTIONS[r.action]} · {TABLES[r.table_name] || r.table_name}
                <span className="block text-xs text-muted">{describe(r)}</span>
              </span>
              <span className="text-[13px] text-muted">{fmtDateTime(r.at)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

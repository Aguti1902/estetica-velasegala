import { AlertTriangle, CheckCircle2, FileUp, Upload } from 'lucide-react'
import { useMemo, useState } from 'react'
import { ErrorBox, Modal, Notice } from './ui'
import { friendlyError } from '../lib/errors'
import { IMPORT_FIELDS, buildClients, guessMapping, parseCsv } from '../lib/importRules'
import { useSettings } from '../lib/settings'
import { supabase } from '../lib/supabase'

const CHUNK = 500

/** Traspaso de clientas desde el Excel o CSV que exporta Gesden (u otro programa) */
export default function ImportClients({ onClose, onDone }) {
  const s = useSettings()
  const [file, setFile] = useState(null)
  const [table, setTable] = useState(null) // { headers, rows }
  const [map, setMap] = useState({})
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')

  async function read(f) {
    setError(''); setFile(f); setResult(null)
    try {
      let rows
      if (/\.xlsx$/i.test(f.name)) {
        const { default: readXlsx } = await import('read-excel-file')
        rows = await readXlsx(f)
      } else if (/\.(csv|txt)$/i.test(f.name)) {
        const buf = await f.arrayBuffer()
        let text = new TextDecoder('utf-8', { fatal: false }).decode(buf)
        if (text.includes('\uFFFD')) text = new TextDecoder('windows-1252').decode(buf) // Excel antiguo en Windows
        rows = parseCsv(text)
      } else {
        throw new Error('Sube el archivo en Excel (.xlsx) o CSV. Si Gesden lo da en .xls, ábrelo en Excel y guárdalo como .xlsx.')
      }
      // La cabecera es la primera fila con al menos 3 celdas escritas
      const h = rows.findIndex((r) => r.filter((c) => c !== null && String(c).trim() !== '').length >= 3)
      if (h < 0) throw new Error('No encuentro la fila de títulos de las columnas.')
      const headers = rows[h].map((c) => String(c ?? '').trim())
      setTable({ headers, rows: rows.slice(h + 1) })
      setMap(guessMapping(headers))
    } catch (err) { setError(friendlyError(err)); setTable(null) }
  }

  const clients = useMemo(() => (table ? buildClients(table.rows, map) : []), [table, map])
  const ok = clients.filter((c) => !c.problem)
  const problems = clients.filter((c) => c.problem)
  const hasName = map.full_name !== undefined || map.first_name !== undefined || map.last_name !== undefined

  async function run() {
    setBusy(true); setError(''); setProgress(0)
    const total = { nuevas: 0, repetidas: 0, con_error: 0, errores: [] }
    try {
      for (let i = 0; i < ok.length; i += CHUNK) {
        const part = ok.slice(i, i + CHUNK).map((c) => { const row = { ...c }; delete row.problem; return row })
        const { data, error: e } = await supabase.rpc('import_clients', { p_center: s.center.id, p_rows: part })
        if (e) throw e
        total.nuevas += data.nuevas; total.repetidas += data.repetidas; total.con_error += data.con_error; total.errores.push(...(data.errores || []))
        setProgress(Math.min(ok.length, i + CHUNK))
      }
      setResult(total)
      onDone?.()
    } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }

  return (
    <Modal title="Importar clientas" subtitle={`A la clínica de ${s.center?.name}`} onClose={onClose} wide
      footer={result ? <button className="btn-primary" onClick={onClose}>Hecho</button> : (
        <>
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          {table && <button className="btn-primary" disabled={busy || !ok.length || !hasName} onClick={run}><Upload size={15} />{busy ? `Importando… ${progress}/${ok.length}` : `Importar ${ok.length} clientas`}</button>}
        </>
      )}>
      {result ? (
        <div className="space-y-3">
          <Notice tone="ok" icon={CheckCircle2}><b>{result.nuevas}</b> clientas nuevas importadas.{result.repetidas ? ` ${result.repetidas} ya estaban en el CRM (mismo teléfono, email o nº de ficha) y no se han tocado.` : ''}</Notice>
          {result.con_error > 0 && (
            <Notice tone="warn" icon={AlertTriangle}>{result.con_error} no se han podido importar: {result.errores.slice(0, 5).map((e) => `fila ${e.fila} (${e.motivo})`).join(', ')}{result.errores.length > 5 ? '…' : ''}</Notice>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line px-6 py-8 text-center hover:border-accent hover:bg-accent-soft/40">
            <FileUp size={26} className="text-accent" />
            <span className="font-medium">{file ? file.name : 'Elige el archivo exportado de Gesden'}</span>
            <span className="text-sm text-muted">Excel (.xlsx) o CSV, con una fila de títulos. Se pueden importar varias veces: las que ya están no se duplican.</span>
            <input type="file" accept=".xlsx,.csv,.txt" className="sr-only" onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} />
          </label>
          {error && <ErrorBox error={error} />}
          {table && (
            <>
              <div>
                <p className="mb-2 text-sm font-medium">Columnas del archivo <span className="font-normal text-muted">(revisa que cada dato venga de la columna correcta)</span></p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {IMPORT_FIELDS.map(([f, label]) => (
                    <label key={f} className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-sm">
                      <span>{label}</span>
                      <select className="input h-8 w-44 py-0 text-[13px]" value={map[f] ?? ''} onChange={(e) => setMap((m) => { const n = { ...m }; if (e.target.value === '') delete n[f]; else n[f] = Number(e.target.value); return n })}>
                        <option value="">— No hay —</option>
                        {table.headers.map((h, i) => <option key={i} value={i}>{h || `Columna ${i + 1}`}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
                {!hasName && <p className="mt-2 text-sm text-red-700">Falta decir de qué columna sale el nombre.</p>}
              </div>
              <div className="grid grid-cols-3 gap-3 text-center text-sm">
                <div className="card p-3"><b className="block text-xl">{clients.length}</b>filas</div>
                <div className="card p-3"><b className="block text-xl text-emerald-700">{ok.length}</b>se importan</div>
                <div className="card p-3"><b className="block text-xl text-amber-700">{problems.length}</b>se saltan</div>
              </div>
              <div className="overflow-x-auto rounded-xl border border-line">
                <table className="w-full text-[13px]">
                  <thead><tr className="border-b border-line bg-subtle/60 text-left text-xs text-muted"><th className="px-3 py-2">Fila</th><th className="px-3 py-2">Nombre</th><th className="px-3 py-2">Móvil</th><th className="px-3 py-2">Email</th><th className="px-3 py-2">Nacimiento</th><th className="px-3 py-2">DNI</th><th className="px-3 py-2"></th></tr></thead>
                  <tbody>
                    {[...problems.slice(0, 5), ...ok.slice(0, 8)].map((c) => (
                      <tr key={c.row} className="border-b border-line/70 last:border-0">
                        <td className="px-3 py-1.5 text-muted">{c.row}</td>
                        <td className="px-3 py-1.5 font-medium">{c.full_name || '—'}</td>
                        <td className="px-3 py-1.5">{c.phone || '—'}</td>
                        <td className="px-3 py-1.5">{c.email || '—'}</td>
                        <td className="px-3 py-1.5">{c.birth_date || '—'}</td>
                        <td className="px-3 py-1.5">{c.tax_id || '—'}</td>
                        <td className="px-3 py-1.5 text-amber-700">{c.problem || ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  )
}

import { useEffect, useMemo, useState } from 'react'
import './App.css'
import brandBanner from './IMG/Bancolombia-1280x720-1.webp'
import combinedLogo from './IMG/Tcs-Bancolombia.png'

type NavKey =
  | 'Inventario'
  | 'Infodisk'
  | 'MKSYSB'
  | 'InformeRendimientoCapacidad'
  | 'LPAR2RRD'
  | 'HMCScanner'
  | 'controles CIS'


type ReportItem = {
  name: string
  url: string
  modifiedAt?: string
  sizeBytes?: number
}

const NAV_ITEMS: Array<{ key: NavKey; label: string; title: string }> = [
  { key: 'Inventario', label: 'Inventario', title: 'Inventario' },
  { key: 'Infodisk', label: 'Infodisk', title: 'Infodisk' },
  { key: 'MKSYSB', label: 'MKSYSB', title: 'MKSYSB' },
  {
    key: 'InformeRendimientoCapacidad',
    label: 'Informe de rendimiento y capacidad',
    title: 'Informe de rendimiento y capacidad',
  },
  { key: 'LPAR2RRD', label: 'LPAR2RRD', title: 'LPAR2RRD' },
  { key: 'HMCScanner', label: 'HMCScanner', title: 'HMCScanner' },
  { key: 'controles CIS', label: 'Controles CIS', title: 'Controles CIS' },
]

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes)) return '-'
  const sign = bytes < 0 ? '-' : ''
  let value = Math.abs(bytes)
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let idx = 0
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024
    idx += 1
  }
  const digits = idx === 0 ? 0 : value < 10 ? 2 : 1
  return `${sign}${value.toFixed(digits)} ${units[idx]}`
}

function formatDateTime(iso?: string) {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d)
}

function fileExtension(name: string) {
  const match = /\.([a-z0-9]+)$/i.exec(name.trim())
  return match?.[1]?.toLowerCase() ?? ''
}

function fileKindLabel(name: string) {
  const ext = fileExtension(name)
  if (ext === 'xlsx' || ext === 'xls') return 'Excel'
  if (ext === 'csv') return 'CSV'
  if (ext === 'pdf') return 'PDF'
  if (ext === 'zip' || ext === '7z' || ext === 'rar') return 'Comprimido'
  if (ext === 'json') return 'JSON'
  if (ext === 'txt' || ext === 'log') return 'Texto'
  return ext ? ext.toUpperCase() : 'Archivo'
}

function normalizeApiItems(payload: unknown): ReportItem[] {
  if (Array.isArray(payload)) {
    return payload
      .filter((x) => x && typeof x === 'object')
      .map((x) => x as Record<string, unknown>)
      .map((x) => ({
        name: String(x.name ?? x.filename ?? ''),
        url: String(x.url ?? x.href ?? ''),
        modifiedAt:
          typeof x.modifiedAt === 'string'
            ? x.modifiedAt
            : typeof x.modified === 'string'
            ? x.modified
            : undefined,
        sizeBytes:
          typeof x.sizeBytes === 'number'
            ? x.sizeBytes
            : typeof x.size === 'number'
            ? x.size
            : undefined,
      }))
      .filter((x) => x.name && x.url)
  }

  if (payload && typeof payload === 'object') {
    const p = payload as Record<string, unknown>
    const items = p.items ?? p.data ?? p.reports
    return normalizeApiItems(items)
  }

  return []
}

function parseDirectoryListingHtml(html: string, baseUrl?: string): ReportItem[] {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const anchors = Array.from(doc.querySelectorAll('a[href]'))
  const items = anchors
    .map((a) => {
      const href = a.getAttribute('href') ?? ''
      const name = (a.textContent ?? '').trim()
      if (!href || !name) return null
      if (name === '../' || name === '..') return null
      try {
        const url = new URL(href, baseUrl).toString()
        return { name: name.replace(/\/$/, ''), url } satisfies ReportItem
      } catch {
        return null
      }
    })
    .filter((x): x is ReportItem => Boolean(x))
    .filter((x) => x.url && x.name)

  const dedup = new Map<string, ReportItem>()
  for (const item of items) dedup.set(item.url, item)
  return Array.from(dedup.values())
}

async function fetchReports(category: NavKey, signal?: AbortSignal) {
  const apiUrl =
    (import.meta.env.VITE_REPORTS_API_URL as string | undefined) ?? '/api/reports'

  const url = new URL(apiUrl, window.location.origin)
  url.searchParams.set('category', category)

  const res = await fetch(url.toString(), { signal })
  const contentType = res.headers.get('content-type') ?? ''

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(text || `Error al cargar informes (${res.status})`)
  }

  if (contentType.includes('application/json')) {
    const data = (await res.json()) as unknown
    return normalizeApiItems(data)
  }

  const text = await res.text()
  return parseDirectoryListingHtml(text, url.toString())
}

function App() {
  const [activeKey, setActiveKey] = useState<NavKey>('HMCScanner')
  const [query, setQuery] = useState('')
  const [reloadToken, setReloadToken] = useState(0)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [items, setItems] = useState<ReportItem[]>([])
  const [lastLoadedAt, setLastLoadedAt] = useState<number | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    
    

    fetchReports(activeKey, controller.signal)
      .then((data) => {
        setItems(data)
        setLastLoadedAt(Date.now())
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return
        const message =
          e instanceof Error ? e.message : 'No se pudieron cargar los informes'
        setError(message)
        setItems([])
      })
      .finally(() => {
        if (controller.signal.aborted) return
        setIsLoading(false)
      })

    return () => controller.abort()
  }, [activeKey, reloadToken])

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase()
    const sorted = [...items].sort((a, b) => {
      const aTime = a.modifiedAt ? new Date(a.modifiedAt).getTime() : -1
      const bTime = b.modifiedAt ? new Date(b.modifiedAt).getTime() : -1
      return bTime - aTime
    })
    if (!q) return sorted
    return sorted.filter((x) => x.name.toLowerCase().includes(q))
  }, [items, query])

  const active = NAV_ITEMS.find((x) => x.key === activeKey) ?? NAV_ITEMS[0]

  return (
    <div className="bc-page">

      <header className="bc-logoBanner">
        <img
          src={brandBanner}
          alt=""
          className="bc-logoBannerImg"
          loading="eager"
          aria-hidden="true"
        />
        <div className="bc-bannerTitle">Portal plataformas centrales pseries</div>
      </header>

      <nav className="navbar navbar-expand-lg navbar-dark bc-navbar">
        <div className="container-fluid px-3 px-lg-4">
          <div className="bc-brand">
            <div className="bc-brand-text text-white">
              <div className="bc-brand-title">Informes</div>
              <div className="bc-brand-sub">Centro de descargas</div>
            </div>
          </div>
          <div className="ms-auto">
            <div
              className="nav nav-pills bc-nav gap-1"
              role="tablist"
              aria-label="Secciones"
            >
              {NAV_ITEMS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  className={`nav-link ${item.key === activeKey ? 'active' : ''}`}
                  onClick={() => setActiveKey(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </nav>

      <main className="container-fluid px-3 px-lg-4 py-4 bc-main">
        <div className="row justify-content-center">
          <div className="col-12 col-xxl-10">
            <div className="card bc-card">
              <div className="card-header bc-card-header">
                <div className="d-flex flex-column flex-lg-row gap-3 align-items-lg-center justify-content-between">
                  <div>
                    <h1 className="h4 mb-1 text-white">{active.title}</h1>
                    <div className="bc-subtitle">
                      Reportes disponibles (ultimos 6 meses)
                      {lastLoadedAt ? (
                        <span className="ms-2 bc-meta">
                          Actualizado:{' '}
                          {formatDateTime(new Date(lastLoadedAt).toISOString())}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="d-flex flex-column flex-sm-row gap-2 align-items-stretch">
                    <div className="input-group">
                      <span className="input-group-text bg-transparent text-white border-opacity-25">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
                          <path
                            d="M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z"
                            stroke="currentColor"
                            strokeWidth="1.8"
                          />
                          <path
                            d="M20 20l-4.2-4.2"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                          />
                        </svg>
                      </span>
                      <input
                        className="form-control bc-input"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Buscar por nombre..."
                        aria-label="Buscar informes"
                      />
                    </div>
                    <button
                      type="button"
                      className="btn bc-btn-outline"
                      onClick={() => setReloadToken((x) => x + 1)}
                      disabled={isLoading}
                    >
                      Actualizar
                    </button>
                  </div>
                </div>
              </div>

              <div className="card-body p-0">
                {error ? (
                  <div className="p-4">
                    <div className="alert alert-danger mb-0">
                      <div className="fw-bold mb-1">No se pudieron cargar los informes</div>
                      <div className="mb-3">{error}</div>
                      <button
                        type="button"
                        className="btn bc-btn-primary"
                        onClick={() => setReloadToken((x) => x + 1)}
                        disabled={isLoading}
                      >
                        Reintentar
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="table-responsive">
                    <table className="table table-hover table-striped align-middle mb-0 bc-table">
                      <thead>
                        <tr>
                          <th scope="col">Archivo</th>
                          <th scope="col" className="text-nowrap">Modificado</th>
                          <th scope="col" className="text-nowrap">Tamano</th>
                          <th scope="col" className="text-end">Accion</th>
                        </tr>
                      </thead>
                      <tbody>
                        {isLoading ? (
                          Array.from({ length: 7 }).map((_, idx) => (
                            <tr key={idx}>
                              <td colSpan={4} className="py-3">
                                <div className="placeholder-glow">
                                  <span className="placeholder col-9 me-2" />
                                  <span className="placeholder col-2" />
                                </div>
                              </td>
                            </tr>
                          ))
                        ) : filteredItems.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-5">
                              <div className="text-center">
                                <div className="h6 text-white mb-1">Sin resultados</div>
                                <div className="bc-subtitle">
                                  No hay informes para mostrar con el filtro actual.
                                </div>
                              </div>
                            </td>
                          </tr>
                        ) : (
                          filteredItems.map((item) => (
                            <tr key={item.url}>
                              <td>
                                <div className="d-flex gap-2 align-items-center">
                                  <span className="badge rounded-pill bc-badge">
                                    {fileKindLabel(item.name)}
                                  </span>
                                  <a
                                    className="bc-link bc-ellipsis"
                                    href={item.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    title={item.name}
                                  >
                                    {item.name}
                                  </a>
                                </div>
                              </td>
                              <td className="bc-meta">
                                {formatDateTime(item.modifiedAt)}
                              </td>
                              <td className="bc-meta">
                                {typeof item.sizeBytes === 'number'
                                  ? formatBytes(item.sizeBytes)
                                  : '-'}
                              </td>
                              <td className="text-end">
                                <a
                                  className="btn btn-sm bc-btn-primary"
                                  href={item.url}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  Descargar
                                </a>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="bc-footer">
        <div className="bc-footer-inner">
          <img
            src={combinedLogo}
            alt="Bancolombia | TCS"
            className="bc-footer-logo"
          />
        </div>
      </footer>

    </div>
  )
}

export default App

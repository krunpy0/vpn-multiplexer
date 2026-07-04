import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Check, Copy, Loader2, Plus, Save, Trash2, WifiOff } from 'lucide-react'
import './App.css'

type FriendLink = {
  id: string
  name: string
  enabled: boolean
  created_at: string
  last_accessed_at: string | null
}

type Settings = {
  source_url: string
  updated_at: string
}

type Toast = {
  type: 'success' | 'error'
  message: string
} | null

const apiBase = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
const subscriptionBase = (
  import.meta.env.VITE_SUB_BASE_URL ||
  apiBase ||
  window.location.origin
).replace(/\/$/, '')

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...init?.headers,
    },
  })

  if (!response.ok) {
    let message = `Request failed with ${response.status}`
    try {
      const payload = await response.json()
      if (payload?.error) {
        message = payload.error
      }
    } catch {
      // Keep the status-based message for non-JSON errors.
    }
    throw new Error(message)
  }

  if (response.status === 204) {
    return undefined as T
  }

  return response.json() as Promise<T>
}

function useVpnApi() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [links, setLinks] = useState<FriendLink[]>([])
  const [loading, setLoading] = useState(true)
  const [backendDown, setBackendDown] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [settingsResponse, linksResponse] = await Promise.all([
        apiFetch<Settings>('/api/settings'),
        apiFetch<FriendLink[]>('/api/links'),
      ])
      setSettings(settingsResponse)
      setLinks(linksResponse)
      setBackendDown(false)
    } catch (error) {
      setBackendDown(true)
      throw error
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    queueMicrotask(() => {
      load().catch(() => {
        // The persistent banner carries the actionable state.
      })
    })
  }, [load])

  const saveSettings = useCallback(async (sourceUrl: string) => {
    const saved = await apiFetch<Settings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ source_url: sourceUrl }),
    })
    setSettings(saved)
    setBackendDown(false)
  }, [])

  const createLink = useCallback(async (name: string) => {
    const created = await apiFetch<FriendLink>('/api/links', {
      method: 'POST',
      body: JSON.stringify({ name }),
    })
    setLinks((current) => [created, ...current])
    setBackendDown(false)
  }, [])

  const patchLink = useCallback(async (id: string, patch: Partial<Pick<FriendLink, 'name' | 'enabled'>>) => {
    const updated = await apiFetch<FriendLink>(`/api/links/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    })
    setLinks((current) => current.map((link) => (link.id === id ? updated : link)))
    setBackendDown(false)
    return updated
  }, [])

  const deleteLink = useCallback(async (id: string) => {
    await apiFetch<void>(`/api/links/${id}`, { method: 'DELETE' })
    setLinks((current) => current.filter((link) => link.id !== id))
    setBackendDown(false)
  }, [])

  return {
    backendDown,
    createLink,
    deleteLink,
    links,
    loading,
    patchLink,
    saveSettings,
    settings,
  }
}

function formatRelativeTime(value: string | null) {
  if (!value) {
    return 'никогда'
  }

  const date = new Date(value)
  const diffSeconds = Math.round((date.getTime() - Date.now()) / 1000)
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ['year', 60 * 60 * 24 * 365],
    ['month', 60 * 60 * 24 * 30],
    ['day', 60 * 60 * 24],
    ['hour', 60 * 60],
    ['minute', 60],
  ]

  const formatter = new Intl.RelativeTimeFormat('ru', { numeric: 'auto' })
  for (const [unit, secondsInUnit] of units) {
    if (Math.abs(diffSeconds) >= secondsInUnit) {
      return formatter.format(Math.round(diffSeconds / secondsInUnit), unit)
    }
  }

  return formatter.format(diffSeconds, 'second')
}

function sortLinks(links: FriendLink[]) {
  return [...links].sort((a, b) => {
    const aTime = new Date(a.last_accessed_at || a.created_at).getTime()
    const bTime = new Date(b.last_accessed_at || b.created_at).getTime()
    return bTime - aTime
  })
}

function App() {
  const {
    backendDown,
    createLink,
    deleteLink,
    links,
    loading,
    patchLink,
    saveSettings,
    settings,
  } = useVpnApi()

  const [sourceUrl, setSourceUrl] = useState('')
  const [sourceTouched, setSourceTouched] = useState(false)
  const [friendName, setFriendName] = useState('')
  const [toast, setToast] = useState<Toast>(null)
  const [savingSettings, setSavingSettings] = useState(false)
  const [creating, setCreating] = useState(false)
  const sortedLinks = useMemo(() => sortLinks(links), [links])

  const displayedSourceUrl = sourceTouched ? sourceUrl : settings?.source_url || ''

  function showToast(nextToast: Toast) {
    setToast(nextToast)
    window.setTimeout(() => setToast(null), 2800)
  }

  async function handleSaveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSavingSettings(true)
    try {
      await saveSettings(displayedSourceUrl.trim())
      setSourceTouched(false)
      showToast({ type: 'success', message: 'Настройки сохранены' })
    } catch (error) {
      showToast({ type: 'error', message: error instanceof Error ? error.message : 'Ошибка сохранения' })
    } finally {
      setSavingSettings(false)
    }
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = friendName.trim()
    if (!name) {
      showToast({ type: 'error', message: 'Введите имя друга' })
      return
    }

    setCreating(true)
    try {
      await createLink(name)
      setFriendName('')
      showToast({ type: 'success', message: 'Ссылка создана' })
    } catch (error) {
      showToast({ type: 'error', message: error instanceof Error ? error.message : 'Ошибка создания' })
    } finally {
      setCreating(false)
    }
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">VPN subscription proxy</p>
          <h1>Multiplexer Admin</h1>
        </div>
        <div className="status-pill">
          <span className={backendDown ? 'dot offline' : 'dot'} />
          {backendDown ? 'Backend недоступен' : 'Backend online'}
        </div>
      </header>

      <section className="runtime-info" aria-label="Runtime configuration">
        <div>
          <span>API base</span>
          <code>{apiBase || window.location.origin}</code>
        </div>
        <div>
          <span>Subscription base</span>
          <code>{subscriptionBase}</code>
        </div>
      </section>

      {backendDown && (
        <div className="banner" role="alert">
          <WifiOff size={18} />
          Backend недоступен. Проверьте `VITE_API_URL`, Railway service и CORS-настройки.
        </div>
      )}

      {toast && (
        <div className={`toast ${toast.type}`} role="status">
          {toast.message}
        </div>
      )}

      <section className="panel settings-panel">
        <div className="section-heading">
          <h2>Настройки</h2>
          <span>{settings?.updated_at ? `Обновлено ${formatRelativeTime(settings.updated_at)}` : ''}</span>
        </div>
        <form className="inline-form" onSubmit={handleSaveSettings}>
          <label className="field wide">
            <span>Source URL</span>
            <input
              value={displayedSourceUrl}
              onChange={(event) => {
                setSourceTouched(true)
                setSourceUrl(event.target.value)
              }}
              placeholder="https://provider.example/subscription"
              spellCheck={false}
            />
          </label>
          <button className="primary-button" type="submit" disabled={savingSettings || loading}>
            {savingSettings ? <Loader2 className="spin" size={17} /> : <Save size={17} />}
            Сохранить
          </button>
        </form>
      </section>

      <section className="panel create-panel">
        <div className="section-heading">
          <h2>Новая ссылка</h2>
          <span>{links.length} всего</span>
        </div>
        <form className="inline-form" onSubmit={handleCreate}>
          <label className="field">
            <span>Имя друга</span>
            <input
              value={friendName}
              onChange={(event) => setFriendName(event.target.value)}
              placeholder="Например, Alex"
            />
          </label>
          <button className="primary-button" type="submit" disabled={creating || loading}>
            {creating ? <Loader2 className="spin" size={17} /> : <Plus size={17} />}
            Создать ссылку
          </button>
        </form>
      </section>

      <section className="links-section">
        <div className="section-heading list-heading">
          <h2>Ссылки друзей</h2>
          <span>Сначала недавно использованные</span>
        </div>

        {loading ? (
          <div className="empty-state">
            <Loader2 className="spin" size={22} />
            Загрузка...
          </div>
        ) : sortedLinks.length === 0 ? (
          <div className="empty-state">Ссылок пока нет</div>
        ) : (
          <div className="link-list">
            {sortedLinks.map((link) => (
              <FriendLinkRow
                key={link.id}
                link={link}
                onDelete={deleteLink}
                onPatch={patchLink}
                showToast={showToast}
              />
            ))}
          </div>
        )}
      </section>
    </main>
  )
}

function FriendLinkRow({
  link,
  onDelete,
  onPatch,
  showToast,
}: {
  link: FriendLink
  onDelete: (id: string) => Promise<void>
  onPatch: (id: string, patch: Partial<Pick<FriendLink, 'name' | 'enabled'>>) => Promise<FriendLink>
  showToast: (toast: Toast) => void
}) {
  const [enabled, setEnabled] = useState(link.enabled)
  const [name, setName] = useState(link.name)
  const [copied, setCopied] = useState(false)
  const [savingName, setSavingName] = useState(false)
  const fullUrl = `${subscriptionBase}/sub/${link.id}`

  async function handleToggle() {
    const nextEnabled = !enabled
    setEnabled(nextEnabled)
    try {
      await onPatch(link.id, { enabled: nextEnabled })
    } catch (error) {
      setEnabled(!nextEnabled)
      showToast({ type: 'error', message: error instanceof Error ? error.message : 'Ошибка обновления' })
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(fullUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1000)
    } catch {
      showToast({ type: 'error', message: 'Не удалось скопировать ссылку' })
    }
  }

  async function saveName() {
    const trimmedName = name.trim()
    if (!trimmedName || trimmedName === link.name) {
      setName(link.name)
      return
    }

    setSavingName(true)
    try {
      await onPatch(link.id, { name: trimmedName })
      showToast({ type: 'success', message: 'Имя обновлено' })
    } catch (error) {
      setName(link.name)
      showToast({ type: 'error', message: error instanceof Error ? error.message : 'Ошибка обновления' })
    } finally {
      setSavingName(false)
    }
  }

  async function handleDelete() {
    if (!window.confirm(`Удалить ссылку для ${link.name}?`)) {
      return
    }

    try {
      await onDelete(link.id)
      showToast({ type: 'success', message: 'Ссылка удалена' })
    } catch (error) {
      showToast({ type: 'error', message: error instanceof Error ? error.message : 'Ошибка удаления' })
    }
  }

  return (
    <article className={`link-row ${enabled ? '' : 'disabled'}`}>
      <div className="link-main">
        <label className="name-input">
          <span>Имя</span>
          <input
            value={name}
            onBlur={saveName}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.currentTarget.blur()
              }
            }}
          />
        </label>
        {savingName && <Loader2 className="spin muted-icon" size={16} />}
      </div>

      <div className="url-copy">
        <code title={fullUrl}>{fullUrl}</code>
        <button className="icon-button copy-button" type="button" onClick={handleCopy} title="Copy">
          {copied ? <Check size={16} /> : <Copy size={16} />}
          {copied ? 'Copied!' : 'Copy'}
        </button>
      </div>

      <div className="row-meta">
        <button
          className={`toggle ${enabled ? 'on' : ''}`}
          type="button"
          role="switch"
          aria-checked={enabled}
          onClick={handleToggle}
        >
          <span />
          {enabled ? 'enabled' : 'disabled'}
        </button>
        <span className="last-access">Последний доступ: {formatRelativeTime(link.last_accessed_at)}</span>
        <button className="icon-button danger" type="button" onClick={handleDelete} title="Удалить">
          <Trash2 size={16} />
        </button>
      </div>
    </article>
  )
}

export default App

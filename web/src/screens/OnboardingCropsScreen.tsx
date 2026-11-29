import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, X } from 'lucide-react'
import { api, ApiError, PLAN_LIMIT_MESSAGE } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { useGardens } from '../garden/GardenContext'
import { categoryLabel } from '../api/labels'
import SubscribeCta from '../components/SubscribeCta'
import type { Crop } from '../api/types'

// Онбординг-выбор стартовых культур (зеркало Android OnboardingCropsScreen):
// после создания участка предлагаем выбрать культуры и батчем создаём посадки.
export default function OnboardingCropsScreen() {
  const navigate = useNavigate()
  const { active, loading: gardensLoading } = useGardens()
  const { user, refresh } = useAuth()

  const [crops, setCrops] = useState<Crop[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [saving, setSaving] = useState(false)
  // Уже созданные в этой попытке посадки: при ошибке посередине их нельзя слать повторно.
  const [created, setCreated] = useState(0)

  // Сколько культур ещё можно выбрать на free-тарифе; null — «Про»/промо, лимита нет.
  const limit =
    user?.subscribed || user?.promo_active ? null : Math.max(0, (user?.plantings_limit ?? 3) - created)

  // Ответ логина/регистрации не содержит статуса подписки — берём актуальный из /auth/me.
  useEffect(() => {
    refresh().catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Нет участка (прямой заход по URL) — онбординг бессмыслен, уводим на «Сегодня».
  // Ждём окончания загрузки садов, иначе редирект сработает на null во время загрузки.
  useEffect(() => {
    if (!gardensLoading && !active) navigate('/today', { replace: true })
  }, [gardensLoading, active, navigate])

  useEffect(() => {
    api
      .getCrops()
      .then(setCrops)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Не удалось загрузить культуры'))
      .finally(() => setLoading(false))
  }, [])

  const categories = useMemo(
    () => Array.from(new Set(crops.map((c) => c.category).filter(Boolean))) as string[],
    [crops],
  )

  const q = search.trim().toLowerCase()
  const visible = q
    ? crops.filter((c) => c.name.toLowerCase().includes(q))
    : category
      ? crops.filter((c) => c.category === category)
      : crops

  const toggle = (id: number) => {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else if (limit !== null && next.size >= limit) {
      // Лимит — до сохранения, а не после: предлагаем «Про» (SubscribeCta под ошибкой).
      setError(PLAN_LIMIT_MESSAGE)
      return
    } else next.add(id)
    setSelected(next)
    setError(null)
  }

  const skip = () => navigate('/today', { replace: true })

  const addSelected = async () => {
    if (selected.size === 0 || !active) {
      skip()
      return
    }
    setSaving(true)
    setError(null)
    const today = new Date().toISOString().slice(0, 10)
    // По одной: параллельные запросы обходят проверку лимита на сервере, а после ошибки
    // в выборе остаётся только несозданное — повтор не плодит дубли.
    const rest = new Set(selected)
    try {
      for (const cropId of selected) {
        await api.createPlanting({ garden_id: active.id, crop_id: cropId, planted_at: today })
        rest.delete(cropId)
      }
      // Даты выставлены = сегодня без явного выбора — пользователь сможет поправить в «Посадках».
      navigate('/plantings', { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось добавить посадки')
      setCreated(created + selected.size - rest.size)
      setSelected(rest)
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto flex h-dvh max-w-2xl flex-col px-6 py-6">
      <div className="flex flex-col items-center text-center">
        <span className="text-5xl" aria-hidden>🌱</span>
        <h1 className="mt-2 text-2xl font-black">Что вы выращиваете?</h1>
        <p className="font-semibold text-muted">
          Покажем, что делать с каждой из них уже сегодня — полив, подкормка, сроки
        </p>
        {limit !== null && (
          <p className="mt-2 font-bold">
            Бесплатно до {user?.plantings_limit ?? 3} посадок: выбрано {created + selected.size} из{' '}
            {user?.plantings_limit ?? 3}
          </p>
        )}
      </div>

      {loading ? (
        <div className="flex flex-1 items-center justify-center font-bold text-muted">Загрузка…</div>
      ) : (
        <>
          <div className="relative mt-4">
            <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
            <input
              className="dacha-input pl-10 pr-10"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск культуры…"
              autoComplete="off"
            />
            {search && (
              <button
                type="button"
                aria-label="Очистить"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-btn p-1 text-muted hover:bg-background"
                onClick={() => setSearch('')}
              >
                <X size={18} aria-hidden />
              </button>
            )}
          </div>

          {!search && categories.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                className={`dacha-chip ${category === null ? 'dacha-chip-active' : ''}`}
                onClick={() => setCategory(null)}
              >
                Все
              </button>
              {categories.map((c) => (
                <button
                  key={c}
                  className={`dacha-chip ${category === c ? 'dacha-chip-active' : ''}`}
                  onClick={() => setCategory(c)}
                >
                  {categoryLabel(c)}
                </button>
              ))}
            </div>
          )}

          <div className="mt-3 flex-1 overflow-y-auto">
            {visible.length === 0 ? (
              <div className="flex h-full items-center justify-center font-semibold text-muted">
                {q ? `Ничего не найдено по «${search.trim()}»` : 'Культуры не найдены'}
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2 pb-2 sm:grid-cols-4">
                {visible.map((c) => {
                  const on = selected.has(c.id)
                  return (
                    <button
                      key={c.id}
                      disabled={saving}
                      onClick={() => toggle(c.id)}
                      className={`min-h-[48px] rounded-card border px-2 py-2 text-center text-xs font-bold leading-tight transition ${
                        on
                          ? 'border-primary bg-primary text-white'
                          : 'border-black/10 bg-white text-[#3a2a1a] hover:bg-background'
                      }`}
                    >
                      {c.name}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {error && (
            <div className="mt-2 flex flex-col items-center gap-1">
              <p className="text-center text-sm font-bold text-red-600">{error}</p>
              <SubscribeCta message={error} />
            </div>
          )}

          {/* Button — главное CTA; текстовая ссылка — второстепенное действие («Пропустить»).
              Раньше это была одна кнопка, менявшая роль при 0 выбранных — «Пропустить» выглядел
              равноценной опцией, а не запасным путём. */}
          <button
            className="dacha-btn mt-3 h-[52px] shrink-0"
            disabled={saving || selected.size === 0}
            onClick={addSelected}
          >
            {saving ? '…' : `Добавить (${selected.size})`}
          </button>
          <button
            type="button"
            className="mt-2 shrink-0 py-1 text-sm font-bold text-link underline disabled:opacity-50"
            disabled={saving}
            onClick={skip}
          >
            Пропустить
          </button>
        </>
      )}
    </div>
  )
}

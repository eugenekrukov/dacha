// Модели — зеркало backend/src/routes/*. Имена полей = столбцы БД (snake_case).
// Канон enum-значений — android/CONVENTIONS.md §5a.

export interface AuthResponse {
  token: string
  user: UserProfile
}

export interface UserProfile {
  id: number
  email: string | null // null у гостя (POST /auth/guest)
  is_guest?: boolean
  name?: string | null
  email_verified?: boolean
  plantings_limit?: number
  subscribed?: boolean
  subscription_until?: string | null
  auto_renew?: boolean
  plan?: string | null
  has_saved_card?: boolean
  billing_recurring?: boolean // у магазина включено автопродление (YOOKASSA_RECURRING=on)
  promo_active?: boolean
  promo_lifetime?: boolean
  promo_until?: string | null
  store?: string | null
  pending_email?: string | null
}

export interface Garden {
  id: number
  name: string
  region?: string | null
  city?: string | null
  climate_zone?: string | null
  // loam | sandy | clay | peat | black_earth — см. SOIL_TYPES в EditGardenScreen.
  soil_type?: string | null
  // Начало сезона ухода (день года) для зоны участка. Считает сервер (normalizeGarden):
  // клиенту не нужно знать ни про зоны, ни про пороги температуры.
  season_start_doy?: number | null
  season_end_doy?: number | null
  garden_type?: string | null
  planting_count?: number
}

export interface BedHistoryEntry {
  // Нужен, чтобы посадка не предупреждала о севообороте сама на себя (см. rotationWarning).
  planting_id?: number | null
  crop_name: string
  family: string | null
  year: number
}

export interface GardenBed {
  id: number
  garden_id: number
  name: string
  type: 'soil' | 'greenhouse'
  width_cm?: number | null
  length_cm?: number | null
  history: BedHistoryEntry[]
}

export type PlantingStage =
  | 'sowing'
  | 'transplanted'
  | 'growing'
  | 'flowering'
  | 'harvesting'
  | 'done'

export interface OverdueCareTask {
  name: string
  days_overdue: number
  product?: string | null
}

export interface Planting {
  id: number
  garden_id: number
  crop_id: number
  crop_name?: string
  stage: PlantingStage
  conditions?: 'soil' | 'greenhouse'
  sowing_method?: 'seedling' | 'direct'
  variety?: string | null
  variety_id?: number | null
  bed_id?: number | null
  quantity?: number
  planted_at?: string
  created_at?: string
  yield_per_plant_kg?: number | null
  watering_freq_days?: number | null
  harvest_days?: number | null
  last_action_at?: string | null
  last_action_type?: string | null
  next_care_task?: NextCareTask | null
  overdue_care_task?: OverdueCareTask | null
  // Посадка только для чтения: она сверх free-набора (3 активных), а подписки нет.
  // Считает бэкенд (utils/access.js, isPlantingLocked) — клиент лишь отражает.
  locked?: boolean
}

// Формат formatTasks (backend todayLogic.js): готовые title/description + детали.
export interface CropRef {
  id: number
  name: string
}

// Ступень срочности задачи. Считает бэкенд (utils/todayLogic.js, urgencyLevel) — клиент
// только красит, порог просрочки в одном месте на обе платформы.
//   critical — заморозки (окно погоды) · late — просрочка > 7 дн.
//   soon — просрочка 1–7 дн.          · normal — сегодня или ещё предстоит
export type TaskUrgency = 'critical' | 'late' | 'soon' | 'normal'

export interface TodayTask {
  type: string
  priority?: number
  urgency?: TaskUrgency
  title: string
  description?: string
  // Подсказка «как делать/чем/когда» — отдельное поле, не часть description (не обрезать вместе).
  hint?: string | null
  planting_id: number | null
  crop_name?: string | null
  days_overdue?: number | null
  days_until?: number | null
  care_task_name?: string | null
  product?: string | null
  // Групповая care-задача (несколько культур): для мульти-посадочного действия.
  crops?: string[] | null
  planting_ids?: number[] | null
  crop_names_with_ids?: CropRef[] | null
}

export interface WeatherInfo {
  temp_c: number | null
  temp_min: number | null
  temp_max: number | null
  humidity: number | null
  condition: string | null
  condition_text: string | null
  frost_risk: boolean | null
  heat_risk: boolean | null
  precip_prob_pct: number | null
  soil_temp_c: number | null
}

export interface ForecastDay {
  date: string
  min_temp_c: number | null
  max_temp_c: number | null
  precip_mm: number | null
  precip_prob_pct: number | null
  condition: string | null
  condition_text: string | null
}

export interface TodayResponse {
  tasks: TodayTask[]
  // Всего задач до среза и сколько не поместилось (экран показывает «и ещё N»).
  tasks_total?: number
  tasks_hidden?: number
  weather: WeatherInfo | null
  forecast: ForecastDay[]
  garden_name?: string
  [key: string]: unknown
}

// «Работы на этой неделе» (GET /season-works)
export interface SeasonWork {
  id: string
  key: string // id:год — ключ для «Сделано/Не актуально»
  title: string
  details: string
  category: 'plan' | 'prep' | 'sow' | 'plant' | 'care' | 'prune' | 'harvest'
  crop: string | null
  in_garden: boolean
  days_left: number
  link: string | null
}

export interface SeasonWorksResponse {
  region: string | null
  items: SeasonWork[]
}

export interface Recommendation {
  type: string
  priority?: string
  planting_id: number | null
  crop_name?: string | null
  message: string
}

export interface MoonDay {
  date: string
  phaseFraction: number // 0..1, 0/1=новолуние, 0.5=полнолуние
  illumination: number // 0..1
  favorable: boolean
  label: string | null
  phaseLabel: string
  message: string
}

export interface MoonCalendarResponse {
  days: MoonDay[]
  today: MoonDay
}

export interface CareTask {
  name: string
  day_offset: number
  repeat_days?: number | null
  // К чему привязано day_offset: 'start' (по умолчанию) — к началу вегетации,
  // 'end' — к её концу, тогда отрицательное значение означает «до листопада».
  anchor?: 'start' | 'end' | null
}

// Болезни/вредители/подкормки/полив — зеркало backend crops schema (миграция 005) и android Models.kt.
export interface CropDisease {
  name: string
  symptoms?: string | null
  conditions?: string | null
  treatment?: string | null
  prevention?: string | null
}

export interface CropPest {
  name: string
  signs?: string | null
  treatment?: string | null
  prevention?: string | null
}

export interface FertilizingEntry {
  stage?: string | null
  timing?: string | null
  fertilizer_type?: string | null
  product_example?: string | null
  dose?: string | null
  method?: string | null
  notes?: string | null
}

export interface WateringStage {
  freq_days?: number | null
  amount_l_m2?: number | null
  notes?: string | null
}

export interface WateringDetails {
  seedling?: WateringStage | null
  sprouted?: WateringStage | null
  growing?: WateringStage | null
  flowering?: WateringStage | null
  fruiting?: WateringStage | null
  harvesting?: WateringStage | null
  notes?: string | null
}

export interface ClimateZoneWindow {
  sow_start?: number | null
  sow_end?: number | null
  transplant_start?: number | null
  transplant_end?: number | null
}

export interface Crop {
  id: number
  name: string
  category?: string | null
  family?: string | null
  image_url?: string | null
  image_credit?: string | null
  is_perennial?: boolean
  sowing_start_day?: number | null
  sowing_end_day?: number | null
  transplant_days?: number | null
  harvest_days?: number | null
  watering_freq_days?: number | null
  frost_sensitive?: boolean
  yield_per_plant_kg?: number | null
  spacing_in_row_cm?: number | null
  spacing_between_rows_cm?: number | null
  notes?: string | null
  care_tasks?: CareTask[] | null
  good_neighbors?: string[] | null
  bad_neighbors?: string[] | null
  good_predecessors?: string[] | null
  bad_predecessors?: string[] | null
  diseases?: CropDisease[] | null
  pests?: CropPest[] | null
  watering_details?: WateringDetails | null
  fertilizing_schedule?: FertilizingEntry[] | null
  climate_zones?: Record<string, ClimateZoneWindow> | null
}

export interface NextCareTask {
  name: string
  days_until: number
}

// Канон значений — android/CONVENTIONS.md §5a
export type ActionType = 'watering' | 'fertilizing' | 'treatment' | 'other'

export interface ActionLog {
  id: number
  planting_id: number
  action_type: string
  notes?: string | null
  auto?: boolean
  logged_at: string
  crop_name?: string
}

// /geocode/suggest
export interface GeocodeSuggestion {
  name: string
  display_name: string
  lat: number
  lon: number
  zone?: string | null
}

export interface CreateGardenRequest {
  name: string
  city?: string
  region?: string
  climate_zone?: string
  soil_type?: string
  garden_type?: 'soil' | 'greenhouse' | 'mixed'
}

export interface CreatePlantingRequest {
  garden_id: number
  crop_id: number
  planted_at?: string
  quantity?: number
  conditions?: 'soil' | 'greenhouse'
  sowing_method?: 'seedling' | 'direct'
  variety?: string
  variety_id?: number
  bed_id?: number
}

export interface UpdatePlantingInfoRequest {
  planted_at?: string
  quantity?: number
  conditions?: 'soil' | 'greenhouse'
  sowing_method?: 'seedling' | 'direct'
  variety?: string
  variety_id?: number | null
  bed_id?: number
}

// Сорт из справочника (GET /crops/:id/varieties)
export interface CropVariety {
  id: number
  crop_id: number
  name: string
  ripening?: string | null
  harvest_days?: number | null
  harvest_doy_start?: number | null
  harvest_doy_end?: number | null
  is_hybrid?: boolean
  conditions?: string | null
  regions?: number[] | null
}

export interface Harvest {
  id: number
  planting_id: number
  crop_name?: string
  weight_kg?: number | null
  quantity?: number | null
  notes?: string | null
  harvested_at: string
}

export interface AnalyticsSummary {
  total_actions: number
  total_harvests: number
  plantings_count: number
  activity_by_day: { date: string; count: number }[]
  onboarding: { garden: boolean; planting: boolean; action: boolean; harvest: boolean }
}

// Справочник проблем растений (дефициты/болезни/вредители) — зеркало backend routes/guide.js.
// Блог (GET /blog/feed) — зеркало backend/src/services/blogFeed.js. Статья открывается
// на сайте (url), нативного рендера тела нет.
export interface BlogPost {
  slug: string
  title: string
  url: string
  published_at: string
  image?: string | null
  lead?: string | null
}

export type GuideKind = 'deficiency' | 'disease' | 'pest'

export interface GuideEntry {
  id: number
  slug: string
  name: string
  kind: GuideKind
  element?: string | null
  category?: string | null
  danger?: number | null
  symptoms?: string | null
  season?: string | null
  image_url?: string | null
  // Полные поля приходят из GET /guide (и /guide?crop_id=...). При фильтре по культуре —
  // ещё и signs (признаки, специфичные для этой культуры).
  description?: string | null
  conditions?: string | null
  treatment?: string | null
  prevention?: string | null
  signs?: string | null
}

export interface GuideCropLink {
  crop_id: number
  crop_name: string
  signs?: string | null
  image_url?: string | null
}

// Фото-дневник посадки (F12). url/thumb_url — относительные, требуют Bearer (см. AuthImage).
export interface PlantingPhoto {
  id: number
  planting_id: number
  action_id: number | null
  caption: string | null
  taken_at: string
  width: number | null
  height: number | null
  url: string        // /photos/file/:id
  thumb_url: string  // /photos/file/:id?thumb=1
  ai_diagnosis?: AiDiagnosisCandidate[] | null
  ai_diagnosed_at?: string | null
}

// AI-диагностика фото посадки (F2)
export interface AiDiagnosisCandidate {
  id: number
  name: string
  confidence: 'high' | 'medium' | 'low'
  reasoning: string
}

export interface AiDiagnosisResult {
  candidates: AiDiagnosisCandidate[]
  disclaimer: string
  diagnosed_at: string
}

export interface GuideEntryDetail extends GuideEntry {
  description?: string | null
  conditions?: string | null
  treatment?: string | null
  prevention?: string | null
  image_credit?: string | null
  crops?: GuideCropLink[]
}

// Персональная лента «Мой участок» (GET /feed) — зеркало backend/src/routes/feed.js.
// Запись-центричная модель: action (действие+заметка+фото), photo (одиночное фото), milestone (веха).
export interface FeedPhoto {
  photo_id: number
  url: string        // /photos/file/:id
  thumb_url: string  // /photos/file/:id?thumb=1
}

export type MilestoneKind = 'sowing' | 'first_harvest' | 'done'

export interface FeedItem {
  type: 'action' | 'photo' | 'milestone'
  date: string
  planting_id?: number | null
  crop_name?: string | null
  // action
  action_id?: number
  action_type?: string
  note?: string | null
  photos?: FeedPhoto[]
  // photo (одиночное, без привязки к действию)
  photo_id?: number
  caption?: string | null
  url?: string
  thumb_url?: string
  // milestone
  kind?: MilestoneKind
  weight_kg?: number | null
}

export interface FeedResponse {
  items: FeedItem[]
  next_offset: number | null
}

export type BillingPlan = 'monthly' | 'yearly'

export interface CreatePaymentResponse {
  payment_id: string
  confirmation_url: string
  status: string
}

// --- Инвентарь семян (GET /seeds) ---

export interface Seed {
  id: number
  crop_name: string
  variety: string | null
  expires_on: string | null   // YYYY-MM-DD, срок с пакетика (месяц нормализован в последний день)
  wanted: boolean              // true — позиция «хочу купить», не пакетик в коробке
  created_at: string
  expired: boolean
  expires_this_year: boolean
  photo_url: string | null    // /seeds/:id/photo
  thumb_url: string | null    // /seeds/:id/photo?thumb=1
}

// Позиция «Списка покупок» — см. GET /seeds/shopping-list. Либо автообнаруженный пробел
// (manual: false, id: null — культура из активной посадки без семян, crop_id указан), либо
// вручную добавленная запись «хочу купить» (manual: true, id — реальная строка seeds).
export interface SeedShoppingItem {
  id: number | null
  crop_id: number | null
  crop_name: string
  variety: string | null
  manual: boolean
}

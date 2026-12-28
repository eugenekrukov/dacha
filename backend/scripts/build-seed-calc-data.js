'use strict'

/**
 * Собирает landing/spravochnik/assets/seed-calc-data.js — даты заморозков и потепления по городам
 * для калькулятора «Когда сеять рассаду».
 *
 *   node scripts/build-seed-calc-data.js <папка с JSON>
 *
 * Папка: по файлу «<Город>.json» — ответ архива Open-Meteo за 10 полных лет:
 *   https://archive-api.open-meteo.com/v1/archive?latitude=..&longitude=..&start_date=2017-01-01
 *     &end_date=2026-12-20&daily=temperature_2m_min,temperature_2m_mean&timezone=auto
 * Лимит архива минутный (~12 таких запросов), поэтому загрузка отдельно от расчёта.
 * Обновлять раз в год, зимой: сдвинуть окно на год и закоммитить результат.
 */

const fs = require('fs')
const path = require('path')
const { translitToSlug } = require('../src/utils/translit')

const OUT = path.join(__dirname, '..', '..', 'landing', 'spravochnik', 'assets', 'seed-calc-data.js')
const WARM_FROM = 9
const WARM_TO = 17
const HALF = 7 // сглаживание климатической нормы ±7 дней
const JUL15 = 196

// Где архив у нуля ТЕПЛЕЕ ближайшей метеостанции (NOAA GHCN-Daily, апрель–май 2017–2026, станция
// до 15 км) больше чем на 0,5 °C: без поправки конец заморозков выходил раньше настоящего.
// Обратный сдвиг (архив холоднее) не правим — он ошибается в безопасную сторону.
const WARM_BIAS = {
  'Волгоград': 2.3, 'Липецк': 1.6, 'Магнитогорск': 1.5, 'Чита': 1.1, 'Псков': 0.9, 'Ставрополь': 0.9,
  'Петрозаводск': 0.7, 'Вологда': 0.6
}

// День невисокосного года: 29 февраля выбрасываем, чтобы 1 мая было одним днём в любом году.
function doyOf(iso) {
  const [, m, d] = iso.split('-').map(Number)
  if (m === 2 && d === 29) return null
  return Math.round((Date.UTC(2027, m - 1, d) - Date.UTC(2027, 0, 1)) / 86400000) + 1
}

const median = a => { const s = [...a].sort((x, y) => x - y); return Math.round((s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2) }
// «В 9 годах из 10»: девятое значение из десяти отсортированных.
const nineOfTen = a => [...a].sort((x, y) => x - y)[Math.ceil(a.length * 0.9) - 1]

function cityRow(name, daily) {
  const bias = WARM_BIAS[name] || 0
  const years = new Map()
  daily.time.forEach((iso, i) => {
    const doy = doyOf(iso)
    if (!doy) return
    const y = iso.slice(0, 4)
    if (!years.has(y)) years.set(y, { min: [], mean: [] })
    const t = daily.temperature_2m_min[i]
    years.get(y).min[doy] = t == null ? null : t - bias
    years.get(y).mean[doy] = daily.temperature_2m_mean[i]
  })
  const list = [...years.values()]
  if (list.length !== 10) throw new Error(`${name}: ожидалось 10 лет, есть ${list.length}`)
  for (const y of list) for (let d = 1; d <= 340; d++) if (y.min[d] == null || y.mean[d] == null) throw new Error(`${name}: пропуск, день ${d}`)

  const lastBelow = limit => list.map(y => { let r = 1; for (let d = 1; d < JUL15; d++) if (y.min[d] <= limit) r = d; return r })
  const firstAutumn = list.map(y => { for (let d = JUL15; d <= 340; d++) if (y.min[d] <= 0) return d; return 340 })

  const norm = []
  for (let d = 1; d <= 340; d++) norm[d] = list.reduce((s, y) => s + y.mean[d], 0) / list.length
  const smooth = d => { let s = 0; for (let k = d - HALF; k <= d + HALF; k++) s += norm[k]; return s / (2 * HALF + 1) }
  // Первый день, после которого норма до середины июля уже не опускается ниже порога.
  const warm = []
  for (let t = WARM_FROM; t <= WARM_TO; t++) {
    let day = null
    for (let d = JUL15; d > HALF; d--) { if (smooth(d) < t) break; day = d }
    warm.push(day)
  }
  // Последний день, до которого норма с середины июля ещё держится выше порога.
  const cool = []
  for (let t = WARM_FROM; t <= WARM_TO; t++) {
    let day = null
    for (let d = JUL15; d <= 340 - HALF; d++) { if (smooth(d) < t) break; day = d }
    cool.push(day)
  }
  const f0 = lastBelow(0)
  return {
    name, slug: translitToSlug(name),
    usual: median(f0), f0: nineOfTen(f0), worst: Math.max(...f0),
    f3: nineOfTen(lastBelow(-3)), f4: nineOfTen(lastBelow(-4)),
    autumn: median(firstAutumn), warm, cool
  }
}

function main() {
  const dir = process.argv[2]
  if (!dir) { console.error('Использование: node scripts/build-seed-calc-data.js <папка с JSON>'); process.exit(1) }
  const cities = fs.readdirSync(dir).filter(f => f.endsWith('.json'))
    .map(f => cityRow(path.basename(f, '.json'), JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).daily))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
  const body = JSON.stringify({ years: '2017–2026', warmFrom: WARM_FROM, cities }).replace(/\},\{/g, '},\n{')
  fs.writeFileSync(OUT, `/* Сгенерировано backend/scripts/build-seed-calc-data.js. Данные: Open-Meteo (CC BY 4.0). */
(function (d) { if (typeof module !== 'undefined' && module.exports) module.exports = d; else window.SEED_CALC_DATA = d })(${body})
`, 'utf8')
  console.log(`Готово: ${cities.length} городов → ${OUT}`)
}

if (require.main === module) main()
module.exports = { cityRow, doyOf }

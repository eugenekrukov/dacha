'use strict'

const { calc, range, CROPS } = require('../../../landing/spravochnik/assets/seed-calc.js')
const { cityRow, doyOf } = require('../../scripts/build-seed-calc-data')
const { renderCalcPage, renderCalcWidget, DATA } = require('../../scripts/lib/seedCalcPage')

const crop = slug => CROPS.find(c => c.slug === slug)
const city = slug => DATA.cities.find(c => c.slug === slug)

describe('калькулятор посева: расчёт', () => {
  // warm[0] — порог +9 °C; у томата теплица +11 (индекс 2), грунт +14 (индекс 5)
  const base = { f0: 130, f3: 110, f4: 100, autumn: 280, warm: [105, 110, 120, 125, 130, 140, 150, 160, null], cool: [270, 265, 260, 255, 250, 245, 235, 225, null] }

  it('высадка — позднее из мороза и тепла, посев отсчитан назад', () => {
    const r = calc(base, crop('tomat'), false, 9)
    expect(r.plant).toBe(140) // тепло позже заморозка
    expect(r.byFrost).toBe(false)
    expect(r.sowFrom).toBe(140 - 65 - 7)
    expect(r.sowTo).toBe(140 - 55 - 7)
    const late = calc({ ...base, f0: 150 }, crop('tomat'), false, 9)
    expect(late.plant).toBe(151)
    expect(late.byFrost).toBe(true)
  })

  it('теплица берёт −3 °C, холодостойкие — −4 °C', () => {
    expect(calc({ ...base, f3: 125 }, crop('tomat'), true, 9).plant).toBe(126)
    expect(calc({ ...base, f4: 119 }, crop('kapusta-belokochannaya'), false, 9).plant).toBe(120)
  })

  it('нет нужного тепла или способа — null, а не выдуманная дата', () => {
    expect(calc(base, crop('arbuz'), false, 9)).toBeNull()
    expect(calc(base, crop('kabachok'), true, 9)).toBeNull()
  })

  it('предупреждает, если урожай не успевает до осеннего заморозка', () => {
    expect(calc({ ...base, autumn: 200 }, crop('tomat'), false, 9).late).toBe(true)
    expect(calc(base, crop('tomat'), false, 9).late).toBe(false)
    // мороза ещё нет, но лето короткое: порог +14 держится до 195-го дня
    const short = { ...base, cool: [270, 265, 260, 255, 250, 195, 190, 185, null] }
    expect(calc(short, crop('tomat'), false, 9)).toMatchObject({ late: true, end: 195 })
  })

  it('диапазон дат внутри месяца, через месяц и через Новый год', () => {
    expect(range(60, 69)).toBe('1–10 марта')
    expect(range(55, 65)).toBe('24 февраля — 6 марта')
    expect(range(-2, 5)).toBe('29 декабря — 5 января')
  })
})

describe('калькулятор посева: данные', () => {
  it('29 февраля не сдвигает даты високосного года', () => {
    expect(doyOf('2024-02-29')).toBeNull()
    expect(doyOf('2024-05-01')).toBe(doyOf('2025-05-01'))
  })

  it('«в 9 годах из 10» — девятое значение, один выброс его не двигает', () => {
    const time = []; const min = []; const mean = []
    for (let y = 2017; y <= 2026; y++) {
      for (let t = Date.UTC(y, 0, 1); t < Date.UTC(y, 11, 20); t += 86400000) {
        const iso = new Date(t).toISOString().slice(0, 10)
        const d = doyOf(iso)
        time.push(iso)
        min.push(d == null || d <= 120 || d >= 280 || (y === 2020 && d === 150) ? -1 : 5)
        mean.push(d == null || d < 125 ? 0 : 20)
      }
    }
    const row = cityRow('Тест', { time, temperature_2m_min: min, temperature_2m_mean: mean })
    expect(row).toMatchObject({ usual: 120, f0: 120, worst: 150, autumn: 280 })
  })

  it('все города полные и упорядочены: юг раньше севера', () => {
    expect(DATA.cities.length).toBe(70)
    expect(new Set(DATA.cities.map(c => c.slug)).size).toBe(70)
    for (const c of DATA.cities) {
      expect(c.usual).toBeLessThanOrEqual(c.f0)
      expect(c.f0).toBeLessThanOrEqual(c.worst)
      expect(c.f3).toBeLessThanOrEqual(c.f0)
    }
    const sow = s => calc(city(s), crop('tomat'), true, DATA.warmFrom).sowFrom
    expect(calc(city('murmansk'), crop('tomat'), false, DATA.warmFrom).late).toBe(true)
    expect(calc(city('moskva'), crop('tomat'), false, DATA.warmFrom).late).toBe(false)
    expect(sow('krasnodar')).toBeLessThan(sow('moskva'))
    expect(sow('moskva')).toBeLessThan(sow('surgut'))
  })
})

describe('калькулятор посева: страницы', () => {
  it('страница содержит обе таблицы без JS и не содержит битых значений', () => {
    const html = renderCalcPage()
    for (const c of CROPS) expect(html).toContain(`data-crop="${c.slug}"`)
    for (const c of DATA.cities) expect(html).toContain(`<td>${c.name}</td>`)
    expect(html).not.toMatch(/undefined|NaN|\bnull\b/)
  })

  it('виджет статьи: своя культура, неизвестная — ошибка генерации', () => {
    expect(renderCalcWidget('perec')).toContain('data-seed-calc="perec"')
    // без версии вернувшийся посетитель получает старые стили и скрипт из кэша
    for (const f of ['seed-calc.css', 'seed-calc.js', 'seed-calc-data.js']) {
      expect(renderCalcWidget('perec')).toMatch(new RegExp(`${f.replace('.', '\\.')}\\?v=[0-9a-f]{8}"`))
    }
    expect(() => renderCalcWidget('net-takoy')).toThrow()
  })
})

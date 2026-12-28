/* Калькулятор «Когда сеять рассаду»: расчёт + виджет. Один файл на браузер, генераторы и тесты.
 * Данные по городам — seed-calc-data.js (собирает backend/scripts/build-seed-calc-data.js).
 *
 * Дата высадки = позднее из двух: «заморозков уже не будет» (в 9 годах из 10) и «среднесуточная
 * температура дошла до нужной культуре». Дата посева = высадка − возраст рассады − дни на всходы.
 */
(function (root) {
  'use strict'

  // age — возраст рассады от всходов, дни; germ — дни на всходы; open/house — минимальная
  // среднесуточная температура для высадки в грунт / неотапливаемую теплицу; hardy — переносит
  // до −4 °C; fruit — дней от высадки до первого урожая (harvest_days − transplant_days из crops).
  var CROPS = [
    { slug: 'tomat', name: 'Томат', age: [55, 65], germ: 7, open: 14, house: 11, fruit: 50 },
    { slug: 'perec', name: 'Перец', age: [65, 75], germ: 12, open: 16, house: 13, fruit: 55 },
    { slug: 'perec-ostryy', name: 'Перец острый', age: [70, 80], germ: 14, open: 16, house: 13, fruit: 55 },
    { slug: 'baklazhan', name: 'Баклажан', age: [60, 70], germ: 10, open: 16, house: 14, fruit: 65 },
    { slug: 'ogurec', name: 'Огурец', age: [20, 28], germ: 4, open: 15, house: 12, fruit: 30 },
    { slug: 'kabachok', name: 'Кабачок', age: [20, 28], germ: 5, open: 14, fruit: 25 },
    { slug: 'kapusta-belokochannaya', name: 'Капуста белокочанная', age: [40, 50], germ: 5, open: 9, hardy: true, fruit: 85 },
    { slug: 'kapusta-cvetnaya', name: 'Капуста цветная', age: [40, 50], germ: 5, open: 10, hardy: true, fruit: 35 },
    { slug: 'kapusta-brokkoli', name: 'Капуста брокколи', age: [35, 45], germ: 5, open: 10, hardy: true, fruit: 35 },
    { slug: 'selderey', name: 'Сельдерей', age: [65, 75], germ: 14, open: 11, hardy: true, fruit: 110 },
    { slug: 'luk-porey', name: 'Лук-порей', age: [65, 75], germ: 10, open: 9, hardy: true, fruit: 95 },
    { slug: 'arbuz', name: 'Арбуз', age: [25, 35], germ: 6, open: 17, house: 14, fruit: 60 },
    { slug: 'dynya', name: 'Дыня', age: [25, 35], germ: 6, open: 17, house: 14, fruit: 60 },
    { slug: 'bazilik', name: 'Базилик', age: [40, 50], germ: 7, open: 15, house: 12, fruit: 15 },
    { slug: 'petuniya', name: 'Петуния', age: [70, 80], germ: 10, open: 13, flower: true },
    { slug: 'barhatcy', name: 'Бархатцы', age: [35, 45], germ: 6, open: 13, flower: true }
  ]

  var MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']

  // День года невисокосного года; ноль и меньше — это ещё декабрь прошлого.
  function parts(doy) {
    var d = new Date(Date.UTC(2027, 0, doy))
    return { d: d.getUTCDate(), m: d.getUTCMonth() }
  }
  function date(doy) {
    var p = parts(doy)
    return p.d + ' ' + MONTHS[p.m]
  }
  function range(a, b) {
    var x = parts(a), y = parts(b)
    return x.m === y.m ? x.d + '–' + date(b) : date(a) + ' — ' + date(b)
  }

  /**
   * city — запись из seed-calc-data.js, crop — из CROPS, house — теплица.
   * null: такой способ для культуры не считаем либо в городе не бывает нужного тепла.
   */
  function calc(city, crop, house, warmFrom) {
    var t = house ? crop.house : crop.open
    if (!t) return null
    var warm = city.warm[t - warmFrom]
    if (warm == null) return null
    var frost = house ? city.f3 : crop.hardy ? city.f4 : city.f0
    var plant = Math.max(frost + 1, warm)
    var harvest = crop.fruit ? plant + crop.fruit : null
    // До какого дня культуре хватает тепла: осенний мороз или остывание ниже того же порога.
    var end = Math.min(city.autumn, city.cool[t - warmFrom])
    return {
      sowFrom: plant - crop.age[1] - crop.germ,
      sowTo: plant - crop.age[0] - crop.germ,
      plant: plant,
      harvest: harvest,
      byFrost: frost + 1 >= warm,
      temp: t,
      end: end,
      // Две недели запаса: первый плод накануне холодов — это не урожай.
      late: !crop.hardy && harvest != null && harvest + 14 > end
    }
  }

  // Ячейка таблицы «все культуры»: одинаковая в готовом HTML и после смены города.
  function cell(r) {
    return !r ? '—' : range(r.sowFrom, r.sowTo) + (r.late ? ' (рискованно)' : '')
  }

  var api = { CROPS: CROPS, calc: calc, date: date, range: range, cell: cell }
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return }

  // ---- виджет: <div data-seed-calc="perec"><noscript>…</noscript></div> ----
  var data = root.SEED_CALC_DATA
  if (!data) return
  var KEY = 'seedCalcCity'

  function el(tag, attrs, kids) {
    var n = document.createElement(tag)
    for (var k in attrs || {}) n.setAttribute(k, attrs[k])
    ;(kids || []).forEach(function (c) { n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c) })
    return n
  }
  function find(list, slug) { return list.filter(function (x) { return x.slug === slug })[0] }
  function saved() { try { return localStorage.getItem(KEY) } catch (e) { return null } }
  function save(v) { try { localStorage.setItem(KEY, v) } catch (e) { /* приватный режим */ } }

  function field(label, id, options, value) {
    var s = el('select', { id: id }, options.map(function (o) { return el('option', { value: o.slug }, [o.name]) }))
    s.value = value
    return { box: el('div', { 'class': 'calc-field' }, [el('label', { 'for': id }, [label]), s]), input: s }
  }

  function mount(box, n) {
    var q = new URLSearchParams(location.search)
    var full = box.hasAttribute('data-full')
    var city0 = find(data.cities, q.get('gorod')) || find(data.cities, saved()) || find(data.cities, 'moskva')
    var crop0 = (full && find(CROPS, q.get('kultura'))) || find(CROPS, box.getAttribute('data-seed-calc')) || CROPS[0]
    var city = field('Город', 'calc-city-' + n, data.cities, city0.slug)
    var crop = field('Культура', 'calc-crop-' + n, CROPS, crop0.slug)
    var place = field('Куда высадите', 'calc-place-' + n,
      [{ slug: 'house', name: 'Теплица без обогрева' }, { slug: 'open', name: 'Открытый грунт' }],
      crop0.house ? 'house' : 'open')
    var out = el('div', { 'class': 'calc-out', 'aria-live': 'polite' })

    function render() {
      var c = find(data.cities, city.input.value)
      var k = find(CROPS, crop.input.value)
      place.input.options[0].disabled = !k.house
      if (!k.house) place.input.value = 'open'
      var house = place.input.value === 'house'
      var r = calc(c, k, house, data.warmFrom)
      out.textContent = ''
      if (!r) {
        out.appendChild(el('p', { 'class': 'calc-main' }, [k.name + ' здесь ' + (house ? 'без обогрева теплицы' : 'в открытом грунте') + ' не вырастет']))
        out.appendChild(el('p', {}, ['Среднесуточная температура даже летом не держится выше +' + (house ? k.house : k.open) + ' °C.' +
          (!house && k.house ? ' Попробуйте вариант с теплицей.' : '')]))
      } else {
        out.appendChild(el('p', { 'class': 'calc-main' }, ['Сейте ' + range(r.sowFrom, r.sowTo)]))
        out.appendChild(el('p', {}, ['Высадка ' + (house ? 'в теплицу' : 'в грунт') + ' — с ' + date(r.plant) +
          '. К этому дню рассаде будет ' + k.age[0] + '–' + k.age[1] + ' дней, ещё ' + k.germ + ' уйдёт на всходы.']))
        out.appendChild(el('p', {}, [r.byFrost
          ? 'Дату задаёт мороз: ' + (house ? 'ночи холоднее −3 °C' : k.hardy ? 'ночи холоднее −4 °C' : 'заморозки') + ' в 9 годах из 10 заканчиваются к ' + date(r.plant - 1) + '.'
          : 'Дату задаёт тепло: средняя температура суток доходит до +' + r.temp + ' °C около ' + date(r.plant) + '.']))
        if (r.late) {
          out.appendChild(el('p', { 'class': 'calc-warn' }, ['Урожай под угрозой: первые плоды ждите около ' + date(r.harvest) +
            ', а тепла этой культуре хватает только до ' + date(r.end) + '. ' + (!house && k.house ? 'Лучше теплица или самый ранний сорт.' : 'Берите самый ранний сорт.')]))
        }
      }
      if (!full) out.appendChild(el('p', {}, [el('a', { href: '/spravochnik/kogda-seyat-rassadu/?gorod=' + c.slug + '&kultura=' + k.slug }, ['Все культуры и заморозки по городам'])]))
      var all = document.getElementById('calc-all')
      if (full && all) fillAll(all, c)
    }

    function changed() {
      save(city.input.value)
      render()
      if (full) history.replaceState(null, '', '?gorod=' + city.input.value + '&kultura=' + crop.input.value)
    }
    ;[city, crop, place].forEach(function (f) { f.input.addEventListener('change', changed) })
    box.textContent = ''
    box.appendChild(el('div', { 'class': 'calc-fields' }, [city.box, crop.box, place.box]))
    box.appendChild(out)
    render()
  }

  // Таблица «все культуры» уже есть в HTML для Москвы — подменяем даты под выбранный город.
  function fillAll(table, c) {
    document.getElementById('calc-all-city').textContent = c.name
    CROPS.forEach(function (k) {
      var row = table.querySelector('[data-crop="' + k.slug + '"]')
      if (!row) return
      ;[true, false].forEach(function (house, i) {
        var r = calc(c, k, house, data.warmFrom)
        row.cells[i + 1].textContent = cell(r)
      })
    })
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-seed-calc]'), mount)
})(typeof window !== 'undefined' ? window : this)

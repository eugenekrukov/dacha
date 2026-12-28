'use strict'

/**
 * Страница /spravochnik/kogda-seyat-rassadu/ и её виджет для статей блога.
 * Расчёт общий с браузером: landing/spravochnik/assets/seed-calc.js. Таблицы рендерим сразу в HTML
 * (для Москвы), чтобы страница была полезна поисковику и читателю без JS.
 */

const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { esc, renderShell, breadcrumbJsonLd, faqJsonLd } = require('./seoPage')

const ASSETS = path.join(__dirname, '..', '..', '..', 'landing', 'spravochnik', 'assets')
const { CROPS, calc, date, range, cell } = require(path.join(ASSETS, 'seed-calc.js'))
const DATA = require(path.join(ASSETS, 'seed-calc-data.js'))

const SITE = 'https://calendacha.ru'
const CALC_PATH = '/spravochnik/kogda-seyat-rassadu/'
const city = slug => DATA.cities.find(c => c.slug === slug)

// ?v=<хэш содержимого>: иначе браузер держит старый расчёт из кэша после выкладки.
function asset(name) {
  const hash = crypto.createHash('md5').update(fs.readFileSync(path.join(ASSETS, name))).digest('hex').slice(0, 8)
  const url = `/spravochnik/assets/${name}?v=${hash}`
  return name.endsWith('.css') ? `<link rel="stylesheet" href="${url}">` : `<script src="${url}" defer></script>`
}

function widget(cropSlug, full) {
  return asset('seed-calc.css') + `<div class="calc" data-seed-calc="${esc(cropSlug)}"${full ? ' data-full' : ''}>` +
    `<noscript><p>Для расчёта нужен JavaScript. ${full ? 'Готовые даты есть в таблицах ниже.' : `<a href="${CALC_PATH}">Таблицы сроков по городам</a>`}</p></noscript></div>` +
    asset('seed-calc-data.js') + asset('seed-calc.js')
}

/** Блок для статьи блога: калькулятор с уже выбранной культурой. */
function renderCalcWidget(cropSlug) {
  if (!CROPS.some(c => c.slug === cropSlug)) throw new Error(`Калькулятор: нет культуры «${cropSlug}»`)
  return `<section class="calc-embed"><h2>Рассчитайте дату для своего города</h2>${widget(cropSlug, false)}</section>`
}

function sowing(citySlug, cropSlug, house) {
  const r = calc(city(citySlug), CROPS.find(c => c.slug === cropSlug), house, DATA.warmFrom)
  return range(r.sowFrom, r.sowTo)
}

function faq() {
  const m = city('moskva')
  return [
    {
      q: 'Когда сеять помидоры на рассаду в 2027 году?',
      a: `Для теплицы без обогрева: в Москве ${sowing('moskva', 'tomat', true)}, в Краснодаре ${sowing('krasnodar', 'tomat', true)}, в Новосибирске ${sowing('novosibirsk', 'tomat', true)}. Для открытого грунта сеют позже: в Москве ${sowing('moskva', 'tomat', false)}.`
    },
    {
      q: 'Когда заканчиваются заморозки в Москве?',
      a: `Обычно около ${date(m.usual)}, в 9 годах из 10 — не позже ${date(m.f0)}. Самый поздний за ${DATA.years} годы был ${date(m.worst)}. В области и в низинах последний заморозок бывает позже, чем в городе.`
    },
    {
      q: 'Почему даты отличаются от написанных на пакете семян?',
      a: 'На пакете один срок на всю страну. Калькулятор отсчитывает посев назад от дня, когда в вашем городе заканчиваются заморозки и становится достаточно тепло для культуры.'
    },
    {
      q: 'Что будет, если посеять рассаду раньше срока?',
      a: 'Она перерастёт: вытянется на окне без света, зацветёт в стакане и после высадки будет дольше болеть. Посеять на неделю позже безопаснее, чем на две недели раньше.'
    }
  ]
}

function cropsTable() {
  const m = city('moskva')
  const td = (c, house) => `<td>${cell(calc(m, c, house, DATA.warmFrom))}</td>`
  return '<div class="table-scroll"><table class="varieties" id="calc-all"><thead><tr><th>Культура</th><th>Посев для теплицы</th><th>Посев для грунта</th></tr></thead><tbody>' +
    CROPS.map(c => `<tr data-crop="${c.slug}"><td><a href="/spravochnik/kultury/${c.slug}/">${esc(c.name)}</a></td>${td(c, true)}${td(c, false)}</tr>`).join('') +
    '</tbody></table></div>'
}

function citiesTable() {
  return '<div class="table-scroll"><table class="varieties"><thead><tr><th>Город</th><th>Обычно последний</th><th>В 9 годах из 10 не позже</th><th>Самый поздний</th><th>Первый осенний</th></tr></thead><tbody>' +
    DATA.cities.map(c => `<tr><td>${esc(c.name)}</td><td>${date(c.usual)}</td><td>${date(c.f0)}</td><td>${date(c.worst)}</td><td>${date(c.autumn)}</td></tr>`).join('') +
    '</tbody></table></div>'
}

function renderCalcPage() {
  const questions = faq()
  const title = 'Когда сеять рассаду в 2027 году: калькулятор по городу'
  const body = `<h1>Когда сеять рассаду: калькулятор по городу и культуре</h1>
<p>Выберите город и культуру. Дату считаем от погоды: когда у вас за последние 10 лет заканчивались заморозки и начиналось тепло.</p>
${widget('tomat', true)}
<section class="card"><h2>Сроки посева на рассаду: <span id="calc-all-city">Москва</span></h2>
<p>Все культуры сразу. Город меняется вместе с калькулятором. Прочерк — так культуру не выращивают или ей не хватит тепла. «Рискованно» — урожай может не успеть до холодов.</p>
${cropsTable()}</section>
<section class="card"><h2>Когда заканчиваются заморозки в вашем городе</h2>
<p>Последняя весенняя ночь с температурой воздуха 0 °C и ниже за ${DATA.years} годы. Если высаживаете без укрытия, смотрите на колонку «в 9 годах из 10»: «обычно» значит, что в половине лет мороз был и позже.</p>
${citiesTable()}</section>
<section class="card"><h2>Как мы считаем</h2>
<p><b>День высадки</b> — позднее из двух событий. Первое: заморозки закончились в 9 годах из 10. Для теплицы без обогрева берём ночи холоднее −3 °C, для капусты, сельдерея и порея — холоднее −4 °C. Второе: средняя температура суток дошла до нужной культуре, например для томата +14 °C в грунте и +11 °C в теплице.</p>
<p><b>День посева</b> — день высадки минус возраст рассады и минус дни на всходы. Для томата это 55–65 и 7 дней.</p>
<p><b>Чего расчёт не знает.</b> Погода взята из архива <a href="https://open-meteo.com/" rel="nofollow noopener" target="_blank">Open-Meteo</a> для координат города. Для 39 городов из 70 мы сверили его с метеостанциями и поправили те, где архив оказался теплее. Участок в низине или в поле холоднее: сдвиньте высадку и посев на неделю-полторы позже. Перед самой высадкой смотрите прогноз, а не календарь.</p></section>
<section class="faq"><h2>Частые вопросы</h2>${questions.map(e => `<details><summary>${esc(e.q)}</summary><p>${esc(e.a)}</p></details>`).join('')}</section>
<a class="cta" href="/app/">🌱 Получать напоминания о посеве →</a>`

  return renderShell({
    title,
    description: `Выберите город и культуру и получите даты посева и высадки. Расчёт по заморозкам за 10 лет, ${DATA.cities.length} городов России.`,
    canonical: SITE + CALC_PATH,
    breadcrumbs: '<a href="/">Главная</a> / <a href="/spravochnik/">Справочник</a> / Когда сеять рассаду',
    bodyHtml: body,
    jsonLdBlocks: [
      {
        '@context': 'https://schema.org', '@type': 'WebApplication', name: 'Калькулятор посева рассады',
        url: SITE + CALC_PATH, applicationCategory: 'UtilitiesApplication', operatingSystem: 'Any', inLanguage: 'ru',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'RUB' }
      },
      breadcrumbJsonLd([
        { name: 'Главная', url: `${SITE}/` },
        { name: 'Справочник', url: `${SITE}/spravochnik/` },
        { name: 'Когда сеять рассаду', url: SITE + CALC_PATH }
      ]),
      faqJsonLd(questions)
    ]
  })
}

module.exports = { renderCalcPage, renderCalcWidget, CALC_PATH, CROPS, DATA }

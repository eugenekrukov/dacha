'use strict'

/**
 * Генерирует статические SEO-страницы справочника культур и проблем растений
 * из данных crops / guide_entries / crop_guide_entries в landing/spravochnik/.
 * Дизайн: docs/superpowers/specs/2026-07-01-spravochnik-seo-pages-design.md
 *
 *   node scripts/generate-spravochnik.js
 *
 * Использует .env backend (DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD). Только
 * читает БД. Перезаписывает landing/spravochnik/ целиком и landing/sitemap.xml.
 * Запускать ПОСЛЕ backfill-crop-slugs.js (иначе культуры без slug получат
 * нестабильный временный slug на лету — см. предупреждение в консоли).
 */

require('dotenv').config()
const { Pool } = require('pg')
const fs = require('fs')
const path = require('path')
const { translitToSlug } = require('../src/utils/translit')
const { dayOfYearToDateLabel } = require('../src/utils/dayOfYear')
const {
  esc, writePage, pruneStalePages, mskDate, countHtmlFiles, articleJsonLd, breadcrumbJsonLd, renderShell,
  mergeSitemapUrls
} = require('./lib/seoPage')
const { renderCalcPage, CALC_PATH } = require('./lib/seedCalcPage')

const SITE = 'https://calendacha.ru'
const OUT_DIR = path.join(__dirname, '..', '..', 'landing', 'spravochnik')
const SITEMAP_PATH = path.join(__dirname, '..', '..', 'landing', 'sitemap.xml')
// Страницы вне /spravochnik/, которые этот генератор тоже считает «своими» в sitemap.xml
// (перезаписывает каждый прогон) — см. mergeSitemapUrls в lib/seoPage.js.
const STATIC_PAGES = [`${SITE}/`, `${SITE}/offer`, `${SITE}/privacy`, `${SITE}/account-deletion`]

// Источник — shared/categoryLabels.json, тот же файл читает web/src/api/labels.ts.
// Раньше это были две независимые копии, и они разъехались (баг: "shrub"/"tree"
// не переведены на статичных SEO-страницах справочника, 2026-08-25).
const CATEGORY_LABELS = require('../../shared/categoryLabels.json')
const KIND_LABELS = {
  deficiency: 'Дефициты микроэлементов', disease: 'Болезни', pest: 'Вредители'
}
const RIPENING_LABELS = {
  early: 'ранний', mid: 'средний', late: 'поздний',
  summer: 'летний', autumn: 'осенний', winter: 'зимний'
}

let cropsById = new Map()

// SEO: title >60 симв. обрезается в сниппете поиска (для кириллицы порог даже
// чуть жёстче латиницы). Приоритет при переполнении — отбросить бренд-суффикс
// (он и так виден в сниппете отдельной строкой домена), а не резать само
// название культуры/проблемы — обрезка названия по буквам вводит в заблуждение.
const TITLE_LIMIT = 60

function buildCropTitle(name) {
  const withBrand = `${name} — когда сажать и как ухаживать | Календарь дачника`
  if (withBrand.length <= TITLE_LIMIT) return withBrand
  return `${name} — когда сажать и как ухаживать`
}

function buildEntryTitle(name) {
  const withBrand = `${name} — признаки и лечение | Календарь дачника`
  if (withBrand.length <= TITLE_LIMIT) return withBrand
  return `${name} — признаки и лечение`
}

// SEO: description >160 симв. обрезается в сниппете. Бюджет считаем от общей
// длины строки (префикс + факт из БД), а не режем факт фиксированным куском —
// иначе при длинном названии сумма всё равно могла перевалить за 160.
const DESCRIPTION_LIMIT = 155

function buildEntryDescription(entry) {
  const prefix = `${entry.name}: как распознать и что делать. `
  const budget = Math.max(0, DESCRIPTION_LIMIT - prefix.length)
  return prefix + (entry.description || '').slice(0, budget)
}

function textToHtml(text) {
  if (!text) return ''
  return String(text)
    .split(/\n\s*\n/)
    .map(block => `<p>${esc(block).replace(/\n/g, '<br>')}</p>`)
    .join('\n')
}

// Хаб справочника — та же структура, что вкладка «Все» в приложении (ReferenceScreen.tsx):
// разделы с превью-карточками и ссылкой «Все N →». Раньше были две голые плитки-ссылки.
const HUB_PREVIEW = 6
const HUB_PREVIEW_SMALL = 4

function hubGroup(title, cardsHtml) {
  return cardsHtml ? `<h3>${esc(title)}</h3><div class="blog-grid">${cardsHtml}</div>` : ''
}

function renderHub(crops, entries, posts) {
  const cropCard = c => photoCard(`/spravochnik/kultury/${c.slug}/`, c.name, CATEGORY_LABELS[c.category] || c.category || '', c.image_url, '🌱')
  const entryCard = e => photoCard(`/spravochnik/problemy/${e.slug}/`, e.name, KIND_LABELS[e.kind] || e.kind, e.image_url, '🩺')
  const preview = (list, n) => list.slice(0, n)

  let html = `<h1>Справочник «Календаря дачника»</h1>
<p>Всё, что приложение знает о культурах и проблемах растений — в открытом доступе.</p>
<a class="cta" href="${CALC_PATH}">🌱 Когда сеять рассаду: расчёт для вашего города →</a>`

  html += '<section class="hub-section"><h2>Культуры</h2>'
  html += hubGroup('Однолетние', preview(crops.filter(c => !c.is_perennial), HUB_PREVIEW).map(cropCard).join(''))
  html += hubGroup('Многолетние', preview(crops.filter(c => c.is_perennial), HUB_PREVIEW).map(cropCard).join(''))
  html += `<a class="hub-more" href="/spravochnik/kultury/">Все культуры (${crops.length}) →</a></section>`

  html += '<section class="hub-section"><h2>Болезни и вредители</h2>'
  for (const kind of ['deficiency', 'disease', 'pest']) {
    html += hubGroup(KIND_LABELS[kind], preview(entries.filter(e => e.kind === kind), HUB_PREVIEW_SMALL).map(entryCard).join(''))
  }
  html += `<a class="hub-more" href="/spravochnik/problemy/">Все проблемы (${entries.length}) →</a></section>`

  if (posts.length) {
    html += '<section class="hub-section"><h2>Статьи</h2><div class="blog-grid">'
    html += posts.map(p => photoCard(`/blog/${p.slug}/`, p.title, p.dateLabel || '', p.image, '📖')).join('')
    html += '</div><a class="hub-more" href="/blog/">Все статьи →</a></section>'
  }
  return html
}

// Свежие опубликованные статьи для хаба — из манифеста generate-blog.js (на VPS он есть,
// локально может не быть — тогда раздел «Статьи» просто не рисуется).
// ponytail: срез на момент генерации; хаб устаревает, пока справочник не перегенерируют.
function latestPosts(n) {
  let manifest = {}
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '.blog-manifest.json'), 'utf8'))
  } catch { return [] }
  const now = Date.now()
  return Object.entries(manifest)
    .map(([slug, m]) => ({ slug, title: m.seoTitle || m.title, dateLabel: m.dateLabel, image: m.image, at: Date.parse(m.scheduledAt) }))
    .filter(p => !(p.at > now))
    .sort((a, b) => (b.at || 0) - (a.at || 0))
    .slice(0, n)
}

// Карточка с фото — тот же .blog-card/.blog-grid, что у списка блога (visual parity
// с приложением: фото сверху, подпись снизу, см. CropsScreen.tsx в web/).
// Без фото — эмодзи-заглушка вместо пустого места, как у .blog-card-media-fallback.
function photoCard(href, name, meta, imageUrl, fallbackEmoji) {
  const media = imageUrl
    ? `<img src="${esc(imageUrl)}" alt="${esc(name)}" loading="lazy">`
    : `<div class="blog-card-media-fallback">${fallbackEmoji}</div>`
  return `<a class="blog-card" href="${href}">${media}<div class="blog-card-body">
    <div class="blog-card-title">${esc(name)}</div>
    <div class="blog-card-date">${esc(meta)}</div>
  </div></a>`
}

function renderKulturyIndex(crops) {
  const byCategory = new Map()
  for (const c of crops) {
    const cat = c.category || 'other'
    if (!byCategory.has(cat)) byCategory.set(cat, [])
    byCategory.get(cat).push(c)
  }
  let html = '<h1>Справочник культур</h1><p>Сроки посева, ухода и совместимость для культур из «Календаря дачника».</p>'
  for (const [cat, list] of byCategory) {
    const label = esc(CATEGORY_LABELS[cat] || cat)
    html += `<h2>${label}</h2><div class="blog-grid">`
    html += list.map(c => photoCard(`/spravochnik/kultury/${c.slug}/`, c.name, label, c.image_url, '🌱')).join('')
    html += '</div>'
  }
  return html
}

function renderProblemyIndex(entries) {
  const byKind = new Map()
  for (const e of entries) {
    if (!byKind.has(e.kind)) byKind.set(e.kind, [])
    byKind.get(e.kind).push(e)
  }
  let html = '<h1>Справочник проблем растений</h1><p>Дефициты микроэлементов, болезни и вредители — признаки и лечение.</p>'
  for (const [kind, list] of byKind) {
    const label = esc(KIND_LABELS[kind] || kind)
    html += `<h2>${label}</h2><div class="blog-grid">`
    html += list.map(e => photoCard(`/spravochnik/problemy/${e.slug}/`, e.name, label, e.image_url, '🩺')).join('')
    html += '</div>'
  }
  return html
}

function renderVarietiesTable(varieties) {
  if (!varieties.length) return ''
  const hasRegions = varieties.some(v => v.regions && v.regions.length)
  let html = '<div class="card"><h2>Сорта</h2><table class="varieties"><thead><tr>'
  html += '<th>Сорт</th><th>Срок / группа спелости</th>'
  if (hasRegions) html += '<th>Регионы допуска (Госреестр)</th>'
  html += '</tr></thead><tbody>'
  for (const v of varieties) {
    const ripe = v.harvest_days
      ? `${v.harvest_days} дн.`
      : (v.ripening ? (RIPENING_LABELS[v.ripening] || v.ripening) : '—')
    html += `<tr><td>${esc(v.name)}${v.is_hybrid ? ' F1' : ''}</td><td>${esc(ripe)}</td>`
    if (hasRegions) html += `<td>${v.regions && v.regions.length ? esc(v.regions.join(', ')) : '—'}</td>`
    html += '</tr>'
  }
  html += '</tbody></table></div>'
  return html
}

function renderCropBody(crop, relatedEntries, varieties = []) {
  const sowing = (crop.sowing_start_day && crop.sowing_end_day)
    ? `с ${dayOfYearToDateLabel(crop.sowing_start_day)} по ${dayOfYearToDateLabel(crop.sowing_end_day)}`
    : null
  const companions = (crop.companion_crops || []).map(id => cropsById.get(id)).filter(Boolean)

  let html = `<h1>${esc(crop.name)}</h1><div>`
  if (crop.category) html += `<span class="badge">${esc(CATEGORY_LABELS[crop.category] || crop.category)}</span>`
  if (crop.family) html += `<span class="badge">${esc(crop.family)}</span>`
  html += '</div>'

  if (crop.image_url) {
    html += `<img class="photo" src="${esc(crop.image_url)}" alt="${esc(crop.name)}" loading="lazy">`
    if (crop.image_credit) html += `<div class="photo-credit">Фото: ${esc(crop.image_credit)}</div>`
  }

  html += '<div class="card"><h2>Сроки и уход</h2>'
  html += `<p>Посев: ${sowing ? esc(sowing) : 'сроки индивидуальны для региона'}.</p>`
  if (crop.transplant_days) html += `<p>Высадка рассады: через ${crop.transplant_days} дн. после всходов.</p>`
  if (crop.harvest_days) html += `<p>Сбор урожая: через ${crop.harvest_days} дн. после посадки.</p>`
  html += `<p>Полив: раз в ${crop.watering_freq_days || 3} дн.</p>`
  html += `<p>${crop.frost_sensitive ? 'Чувствительна к заморозкам' : 'Устойчива к лёгким заморозкам'}.</p>`
  html += '</div>'

  html += renderVarietiesTable(varieties)

  if (crop.notes) html += `<div class="card"><h2>Заметки</h2>${textToHtml(crop.notes)}</div>`

  if (companions.length) {
    html += `<div class="related"><h2>Хорошо соседствуют</h2><ul>${
      companions.map(c => `<li><a href="/spravochnik/kultury/${c.slug}/">${esc(c.name)}</a></li>`).join('')
    }</ul></div>`
  }

  if (relatedEntries.length) {
    html += `<div class="related"><h2>Возможные проблемы</h2><ul>${
      relatedEntries.map(e => `<li><a href="/spravochnik/problemy/${e.slug}/">${esc(e.name)}</a></li>`).join('')
    }</ul></div>`
  }

  html += `<a class="cta" href="/app/">🌱 Добавить «${esc(crop.name)}» в свой Календарь дачника →</a>`
  return html
}

function renderEntryBody(entry, affectedCrops) {
  let html = `<h1>${esc(entry.name)}</h1><div>`
  html += `<span class="badge">${esc(KIND_LABELS[entry.kind] || entry.kind)}</span>`
  if (entry.danger) html += `<span class="badge">Опасность: ${'⚠️'.repeat(Math.min(3, entry.danger))}</span>`
  html += '</div>'

  if (entry.image_url) {
    html += `<img class="photo" src="${esc(entry.image_url)}" alt="${esc(entry.name)}" loading="lazy">`
    if (entry.image_credit) html += `<div class="photo-credit">Фото: ${esc(entry.image_credit)}</div>`
  }

  const fields = [
    ['Описание', entry.description],
    ['Симптомы', entry.symptoms],
    ['Причины', entry.conditions],
    ['Лечение', entry.treatment],
    ['Профилактика', entry.prevention]
  ]
  for (const [label, value] of fields) {
    if (value) html += `<div class="card"><h2>${label}</h2>${textToHtml(value)}</div>`
  }
  if (entry.season) html += `<p><b>Период риска:</b> ${esc(entry.season)}</p>`

  if (affectedCrops.length) {
    html += '<div class="related"><h2>Поражает культуры</h2>'
    for (const link of affectedCrops) {
      html += `<div class="card"><h2><a href="/spravochnik/kultury/${link.crop.slug}/">${esc(link.crop.name)}</a></h2>`
      const img = link.image_url || entry.image_url
      const credit = link.image_url ? link.image_credit : entry.image_credit
      if (img) {
        html += `<img class="photo" src="${esc(img)}" alt="${esc(entry.name)} у ${esc(link.crop.name)}" loading="lazy">`
        if (credit) html += `<div class="photo-credit">Фото: ${esc(credit)}</div>`
      }
      if (link.signs) html += `<p>${esc(link.signs)}</p>`
      html += '</div>'
    }
    html += '</div>'
  }

  html += `<a class="cta" href="/app/">🌱 Открыть Календарь дачника →</a>`
  return html
}

function writeSitemap(crops, entries) {
  // Статичные страницы правятся руками — их дата = mtime файла (git меняет его только у изменённых).
  const fileDate = (name) => mskDate(fs.statSync(path.join(OUT_DIR, '..', name)).mtime)
  const urls = [
    { loc: `${SITE}/`, priority: '1.0', freq: 'monthly', lastmod: fileDate('index.html') },
    { loc: `${SITE}/offer`, priority: '0.3', freq: 'yearly', lastmod: fileDate('offer.html') },
    { loc: `${SITE}/privacy`, priority: '0.3', freq: 'yearly', lastmod: fileDate('privacy.html') },
    { loc: `${SITE}/account-deletion`, priority: '0.3', freq: 'yearly', lastmod: fileDate('account-deletion.html') },
    { loc: `${SITE}/spravochnik/`, priority: '0.6', freq: 'monthly' },
    { loc: `${SITE}/spravochnik/kultury/`, priority: '0.5', freq: 'monthly' },
    { loc: `${SITE}/spravochnik/problemy/`, priority: '0.5', freq: 'monthly' },
    { loc: `${SITE}${CALC_PATH}`, priority: '0.8', freq: 'monthly' },
    ...crops.map(c => ({ loc: `${SITE}/spravochnik/kultury/${c.slug}/`, priority: '0.4', freq: 'yearly' })),
    ...entries.map(e => ({ loc: `${SITE}/spravochnik/problemy/${e.slug}/`, priority: '0.4', freq: 'yearly' }))
  ]
  // isOwned: статические страницы верхнего уровня + всё /spravochnik/* — остальное (например,
  // записи блога от generate-blog.js) сохраняется как есть, не затирается этим прогоном.
  mergeSitemapUrls(SITEMAP_PATH, (loc) => STATIC_PAGES.includes(loc) || loc.startsWith(`${SITE}/spravochnik/`), urls)
}

async function main() {
  const pool = new Pool({
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT) || 5432,
    database: process.env.DB_NAME || 'dacha_db',
    user: process.env.DB_USER || 'dacha_user',
    password: process.env.DB_PASSWORD || ''
  })

  const cropsRes = await pool.query(
    `SELECT id, slug, name, category, family, sowing_start_day, sowing_end_day,
            transplant_days, harvest_days, watering_freq_days, frost_sensitive,
            companion_crops, notes, image_url, image_credit, is_perennial
     FROM crops ORDER BY name ASC`
  )
  const entriesRes = await pool.query(
    `SELECT id, slug, name, kind, element, category, danger, description, symptoms,
            conditions, treatment, prevention, season, image_url, image_credit
     FROM guide_entries ORDER BY name ASC`
  )
  const linksRes = await pool.query(
    'SELECT crop_id, entry_id, signs, image_url, image_credit FROM crop_guide_entries ORDER BY crop_id, entry_id'
  )
  const varietiesRes = await pool.query(
    `SELECT crop_id, name, ripening, harvest_days, is_hybrid, regions
     FROM crop_varieties ORDER BY crop_id, name ASC`
  )
  await pool.end()

  // slug + коллизии
  const cropSlugSeen = new Set()
  const crops = []
  for (const row of cropsRes.rows) {
    let slug = row.slug
    if (!slug) {
      slug = translitToSlug(row.name) || `crop-${row.id}`
      console.warn(`⚠️  Культура #${row.id} "${row.name}" без slug в БД — временный "${slug}" (запустите backfill-crop-slugs.js для стабильного URL).`)
    }
    if (cropSlugSeen.has(slug)) throw new Error(`Коллизия slug культуры: "${slug}" (#${row.id} "${row.name}")`)
    cropSlugSeen.add(slug)
    crops.push({ ...row, slug })
  }

  const entrySlugSeen = new Set()
  for (const row of entriesRes.rows) {
    if (entrySlugSeen.has(row.slug)) throw new Error(`Коллизия slug записи справочника: "${row.slug}"`)
    entrySlugSeen.add(row.slug)
  }
  const entries = entriesRes.rows

  cropsById = new Map(crops.map(c => [c.id, c]))

  for (const crop of crops) {
    for (const companionId of (crop.companion_crops || [])) {
      if (!cropsById.has(companionId)) {
        console.warn(`⚠️  Культура #${crop.id} "${crop.name}": companion_crops содержит несуществующий id ${companionId} — пропущено на странице.`)
      }
    }
  }

  const entriesById = new Map(entries.map(e => [e.id, e]))
  const cropToLinks = new Map()
  const entryToLinks = new Map()
  for (const link of linksRes.rows) {
    if (!cropToLinks.has(link.crop_id)) cropToLinks.set(link.crop_id, [])
    cropToLinks.get(link.crop_id).push(link)
    if (!entryToLinks.has(link.entry_id)) entryToLinks.set(link.entry_id, [])
    entryToLinks.get(link.entry_id).push(link)
  }

  const cropToVarieties = new Map()
  for (const v of varietiesRes.rows) {
    if (!cropToVarieties.has(v.crop_id)) cropToVarieties.set(v.crop_id, [])
    cropToVarieties.get(v.crop_id).push(v)
  }

  fs.mkdirSync(path.join(OUT_DIR, 'kultury'), { recursive: true })
  fs.mkdirSync(path.join(OUT_DIR, 'problemy'), { recursive: true })

  writePage(path.join(OUT_DIR, 'index.html'), renderShell({
    title: 'Справочник — Календарь дачника',
    description: 'Сроки посадки культур и лечение проблем растений — открытый справочник приложения «Календарь дачника».',
    canonical: `${SITE}/spravochnik/`,
    breadcrumbs: '<a href="/">Главная</a> / Справочник',
    bodyHtml: renderHub(crops, entries, latestPosts(HUB_PREVIEW)),
    activeNav: 'spravochnik'
  }))

  writePage(path.join(OUT_DIR, 'kultury', 'index.html'), renderShell({
    title: 'Справочник культур — когда сажать | Календарь дачника',
    description: 'Сроки посева и высадки, полив и совместимость для 45+ культур — овощи, зелень, ягоды, цветы.',
    canonical: `${SITE}/spravochnik/kultury/`,
    breadcrumbs: '<a href="/">Главная</a> / <a href="/spravochnik/">Справочник</a> / Культуры',
    bodyHtml: renderKulturyIndex(crops),
    activeNav: 'spravochnik'
  }))

  for (const crop of crops) {
    const links = (cropToLinks.get(crop.id) || [])
      .map(l => entriesById.get(l.entry_id))
      .filter(Boolean)
    const dir = path.join(OUT_DIR, 'kultury', crop.slug)
    fs.mkdirSync(dir, { recursive: true })
    writePage(path.join(dir, 'index.html'), renderShell({
      title: buildCropTitle(crop.name),
      description: `${crop.name}: сроки посева и высадки, полив, совместимость с другими культурами. Справочник «Календаря дачника».`,
      canonical: `${SITE}/spravochnik/kultury/${crop.slug}/`,
      breadcrumbs: `<a href="/">Главная</a> / <a href="/spravochnik/">Справочник</a> / <a href="/spravochnik/kultury/">Культуры</a> / ${esc(crop.name)}`,
      bodyHtml: renderCropBody(crop, links, cropToVarieties.get(crop.id) || []),
      activeNav: 'spravochnik',
      image: crop.image_url || undefined,
      jsonLdBlocks: [
        articleJsonLd(crop.name, `${SITE}/spravochnik/kultury/${crop.slug}/`, {
          image: crop.image_url ? [crop.image_url] : undefined
        }),
        breadcrumbJsonLd([
          { name: 'Главная', url: `${SITE}/` },
          { name: 'Справочник', url: `${SITE}/spravochnik/` },
          { name: 'Культуры', url: `${SITE}/spravochnik/kultury/` },
          { name: crop.name, url: `${SITE}/spravochnik/kultury/${crop.slug}/` }
        ])
      ]
    }))
  }

  writePage(path.join(OUT_DIR, 'problemy', 'index.html'), renderShell({
    title: 'Справочник проблем растений — болезни, вредители, дефициты | Календарь дачника',
    description: 'Признаки, причины и лечение болезней, вредителей и дефицитов микроэлементов у садовых культур.',
    canonical: `${SITE}/spravochnik/problemy/`,
    breadcrumbs: '<a href="/">Главная</a> / <a href="/spravochnik/">Справочник</a> / Проблемы',
    bodyHtml: renderProblemyIndex(entries),
    activeNav: 'spravochnik'
  }))

  for (const entry of entries) {
    const affectedCrops = (entryToLinks.get(entry.id) || [])
      .map(l => ({ crop: cropsById.get(l.crop_id), signs: l.signs, image_url: l.image_url, image_credit: l.image_credit }))
      .filter(l => l.crop)
    const dir = path.join(OUT_DIR, 'problemy', entry.slug)
    fs.mkdirSync(dir, { recursive: true })
    writePage(path.join(dir, 'index.html'), renderShell({
      title: buildEntryTitle(entry.name),
      description: buildEntryDescription(entry),
      canonical: `${SITE}/spravochnik/problemy/${entry.slug}/`,
      breadcrumbs: `<a href="/">Главная</a> / <a href="/spravochnik/">Справочник</a> / <a href="/spravochnik/problemy/">Проблемы</a> / ${esc(entry.name)}`,
      bodyHtml: renderEntryBody(entry, affectedCrops),
      activeNav: 'spravochnik',
      image: entry.image_url || undefined,
      jsonLdBlocks: [
        articleJsonLd(entry.name, `${SITE}/spravochnik/problemy/${entry.slug}/`, {
          image: entry.image_url ? [entry.image_url] : undefined
        }),
        breadcrumbJsonLd([
          { name: 'Главная', url: `${SITE}/` },
          { name: 'Справочник', url: `${SITE}/spravochnik/` },
          { name: 'Проблемы', url: `${SITE}/spravochnik/problemy/` },
          { name: entry.name, url: `${SITE}/spravochnik/problemy/${entry.slug}/` }
        ])
      ]
    }))
  }

  const calcDir = path.join(OUT_DIR, path.basename(CALC_PATH))
  fs.mkdirSync(calcDir, { recursive: true })
  writePage(path.join(calcDir, 'index.html'), renderCalcPage())

  // удалённые культуры/проблемы (assets/ и прочее в OUT_DIR не трогаем)
  pruneStalePages(path.join(OUT_DIR, 'kultury'))
  pruneStalePages(path.join(OUT_DIR, 'problemy'))

  writeSitemap(crops, entries)

  const expectedFiles = 4 + crops.length + entries.length
  const actualFiles = countHtmlFiles(OUT_DIR)
  if (actualFiles !== expectedFiles) {
    throw new Error(`Ожидалось ${expectedFiles} HTML-файлов, создано ${actualFiles} — проверьте лог выше.`)
  }
  console.log(`Готово: ${actualFiles} страниц в ${OUT_DIR}, sitemap.xml обновлён (${expectedFiles} URL).`)
}

main().catch(e => {
  console.error('Ошибка генерации:', e.message)
  process.exitCode = 1
})

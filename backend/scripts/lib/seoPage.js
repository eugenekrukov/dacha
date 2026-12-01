'use strict'

/**
 * Общие хелперы для генераторов статических SEO-страниц лендинга
 * (generate-spravochnik.js, generate-blog.js): HTML-шаблон, JSON-LD, sitemap.xml.
 *
 * Вынесено 2026-07-18, когда появился второй генератор (блог) — до этого жило
 * только внутри generate-spravochnik.js.
 */

const fs = require('fs')
const path = require('path')

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ))
}

// Что записано и что реально изменилось за этот прогон: по written чистим устаревшие страницы,
// по changed ставим lastmod в sitemap.xml.
const written = new Set()
const changed = new Set()

function writePage(filePath, html) {
  const file = path.resolve(filePath)
  written.add(file)
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === html) return
  fs.writeFileSync(file, html, 'utf8')
  changed.add(file)
}

// Удаляет подпапки, чей index.html в этом прогоне не записан (культура удалена, страниц
// пагинации стало меньше). Вызывать ПОСЛЕ записи: снос папки до неё лишил бы writePage
// старой версии для сравнения, и lastmod менялся бы у всех страниц.
function pruneStalePages(dir) {
  if (!fs.existsSync(dir)) return
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && !written.has(path.resolve(dir, entry.name, 'index.html'))) {
      fs.rmSync(path.join(dir, entry.name), { recursive: true, force: true })
    }
  }
}

// День по Москве: сервер в UTC, публикация в 00:00 МСК иначе получала бы вчерашнюю дату.
function mskDate(date) {
  return date.toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' })
}

function countHtmlFiles(dir) {
  let count = 0
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) count += countHtmlFiles(full)
    else if (entry.name.endsWith('.html')) count += 1
  }
  return count
}

function articleJsonLd(name, url, extra = {}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: name,
    url,
    inLanguage: 'ru',
    publisher: {
      '@type': 'Person',
      name: 'Крюков Евгений Владимирович',
      email: 'dacha@studio1008.com'
    },
    ...extra
  }
}

function faqJsonLd(entries) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: entries.map((e) => ({
      '@type': 'Question',
      name: e.q,
      acceptedAnswer: { '@type': 'Answer', text: e.a }
    }))
  }
}

function breadcrumbJsonLd(items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: it.name,
      item: it.url
    }))
  }
}

function renderShell({ title, description, canonical, breadcrumbs, bodyHtml, jsonLdBlocks, stylesheet, image }) {
  const jsonLdHtml = (jsonLdBlocks || [])
    .map(block => `<script type="application/ld+json">${JSON.stringify(block).replace(/</g, '\\u003c')}</script>`)
    .join('\n')
  // og:image/twitter:image раньше вообще не рендерились здесь (баг, найден Вебмастер-валидатором
  // микроразметки 2026-08-25: "поле og:image отсутствует или пусто" — при том что у поста/культуры/
  // проблемы своя картинка часто есть). Без картинки — фолбэк на дефолтный og.png сайта, как у
  // index.html/offer.html и т.п., чтобы превью в ВК/Telegram не были пустыми.
  const ogImage = image || `${new URL(canonical).origin}/og.png`
  // Шапка/подвал — не здесь: nginx SSI подставляет их на каждый запрос из одного и того же
  // файла landing/_includes/{header,footer}.html (server-side include, ssi on; в nginx-конфиге
  // сайта — см. docs/DEPLOY.md). Правка меню/кнопки входа больше не требует перегенерации
  // страниц: один файл меняется — сразу виден на всём сайте.
  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}">
<meta name="theme-color" content="#FF7B00">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" type="image/png" sizes="192x192" href="/favicon-192.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Календарь дачника">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${esc(ogImage)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${esc(ogImage)}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800;900&display=swap" rel="stylesheet">
<link rel="stylesheet" href="${stylesheet || '/spravochnik/assets/style.css'}">
${jsonLdHtml}
</head>
<body>
<!--#include virtual="/_includes/header.html" -->
<main><div class="wrap">
<div class="breadcrumbs">${breadcrumbs}</div>
${bodyHtml}
</div></main>
<!--#include virtual="/_includes/footer.html" -->
</body>
</html>`
}

// --- sitemap.xml: слияние без взаимного затирания между генераторами ---

function parseSitemapUrls(xml) {
  if (!xml) return []
  const urls = []
  const re = /<url>\s*<loc>([\s\S]*?)<\/loc>\s*<lastmod>([\s\S]*?)<\/lastmod>\s*<changefreq>([\s\S]*?)<\/changefreq>\s*<priority>([\s\S]*?)<\/priority>\s*<\/url>/g
  let m
  while ((m = re.exec(xml))) {
    urls.push({ loc: m[1], lastmod: m[2], freq: m[3], priority: m[4] })
  }
  return urls
}

function renderSitemap(urls) {
  const body = urls.map(u => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${u.lastmod}</lastmod>
    <changefreq>${u.freq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>
`
}

/**
 * Мердж sitemap.xml между несколькими независимыми генераторами: каждый знает только
 * свою зону (isOwned(loc)) и не трогает записи остальных. Без этого второй генератор,
 * перезаписывающий файл целиком, тихо стирал бы URL первого при следующем запуске.
 *
 * lastmod: явный u.lastmod → сегодня, если страница новая или её html изменился в этом
 * прогоне → иначе прежняя дата из sitemap.xml.
 * ponytail: прежняя дата живёт только в sitemap.xml; потеряли файл — у всех страниц будет сегодня.
 */
function mergeSitemapUrls(sitemapPath, isOwned, freshUrls) {
  const today = mskDate(new Date())
  const root = path.dirname(sitemapPath)
  const existingXml = fs.existsSync(sitemapPath) ? fs.readFileSync(sitemapPath, 'utf8') : ''
  const existing = parseSitemapUrls(existingXml)
  const kept = existing.filter(u => !isOwned(u.loc))
  const prev = new Map(existing.map(u => [u.loc, u.lastmod]))
  const lastmodOf = (u) => {
    if (u.lastmod) return u.lastmod
    const file = path.resolve(path.join(root, new URL(u.loc).pathname, 'index.html'))
    return changed.has(file) ? today : prev.get(u.loc) || today
  }
  const fresh = freshUrls.map(u => ({ loc: u.loc, lastmod: lastmodOf(u), freq: u.freq, priority: u.priority }))
  fs.writeFileSync(sitemapPath, renderSitemap([...kept, ...fresh]), 'utf8')
}

module.exports = {
  esc, writePage, pruneStalePages, mskDate, countHtmlFiles, articleJsonLd, breadcrumbJsonLd, faqJsonLd, renderShell,
  mergeSitemapUrls
}

'use strict'

/**
 * Генерирует статические страницы блога из файла контент-плана — того же формата,
 * что грузится в очередь автопостера ВК/Telegram (см. scripts/vk-queue.js,
 * src/services/vkContent.js). Сайт становится каноническим источником текста:
 * посты в соцсетях — то же самое + ссылка на статью.
 *
 *   node scripts/generate-blog.js <file.md>
 *   node scripts/generate-blog.js <file.md> --refresh-existing   # только уже опубликованные посты
 *   node scripts/generate-blog.js <file.md> --due                # только новые, чьё время (scheduledAt) настало
 *
 * Публикация по таймеру: cron на VPS ежедневно в 00:00 МСК запускает scripts/publish-blog-due.sh,
 * а тот — этот скрипт с --due. Дата в заголовке поста = день и час выхода статьи.
 *
 * По уточнению владельца (2026-08-13, отменяет решение от 2026-07-18): в блог идёт весь файл
 * целиком, включая уже опубликованные в ВК посты — сайт хранит архив, а не только анонсы
 * будущего. Гонять тот же батч-файл повторно безопасно: buildSlug находит существующий слаг
 * по совпадению заголовка и просто перезаписывает страницу, дублей не плодит.
 * Slug — без даты, translitToSlug(заголовок), коллизии — числовой суффикс.
 * Идемпотентно: повторный прогон не плодит дублей — состояние в
 * backend/scripts/.blog-manifest.json (не коммитится, как и landing/spravochnik/ —
 * генерируется на VPS, см. docs/DEPLOY.md).
 */

const fs = require('fs')
const path = require('path')
const { parseContentFile } = require('../src/services/vkContent')
const { translitToSlug } = require('../src/utils/translit')
const {
  esc, writePage, pruneStalePages, renderShell, articleJsonLd, breadcrumbJsonLd, faqJsonLd, mergeSitemapUrls
} = require('./lib/seoPage')
const { renderCalcWidget } = require('./lib/seedCalcPage')

const SITE = 'https://calendacha.ru'
const OUT_DIR = path.join(__dirname, '..', '..', 'landing', 'blog')
const SITEMAP_PATH = path.join(__dirname, '..', '..', 'landing', 'sitemap.xml')
const MANIFEST_PATH = path.join(__dirname, '.blog-manifest.json')

const TITLE_LIMIT = 60
const DESCRIPTION_LIMIT = 155
const SLUG_LIMIT = 60
const PAGE_SIZE = 12

function loadManifest() {
  if (!fs.existsSync(MANIFEST_PATH)) return {}
  return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'))
}

function saveManifest(manifest) {
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8')
}

// Тот же заголовок при повторном прогоне возвращает свой же slug (идемпотентность);
// другой заголовок, случайно давший тот же slug — получает числовой суффикс.
function buildSlug(title, manifest) {
  const base = translitToSlug(title).slice(0, SLUG_LIMIT).replace(/-+$/, '') || 'post'
  let slug = base
  let n = 2
  while (manifest[slug] && manifest[slug].title !== title) {
    slug = `${base}-${n}`
    n++
  }
  return slug
}

// [текст](/путь/) — только внутренние ссылки (путь с «/»): перелинковка статей и справочника.
// Внешних ссылок в статьях нет и не нужно, поэтому «https://…» сюда не попадёт.
function inlineMd(s) {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\[([^\]]+)\]\((\/[^)\s]*)\)/g, '<a href="$2">$1</a>')
}

// ---- Перелинковка: «Читайте также» подбирается автоматически по словам заголовков ----
// ponytail: сходство по заголовкам (stem = 5 букв, вес = IDF), без тела статьи — в манифесте
// его нет. Потолок: омонимия и слова вне заголовка не видны; тогда ссылки дописывают руками.
const STEM_LEN = 5
const RELATED_MAX = 3
const RELATED_MIN_SCORE = 1.5
// Хотя бы одно общее слово должно быть редким (≤12% заголовков): «как», «когда», «делать» связью не считаются.
const SPECIFIC_DF = 0.12
// Служебные слова и действия: общая «когда сажать/обрезать» не делает статьи родственными,
// связывает только предмет (культура, болезнь, приём).
const GENERIC_STEMS = new Set(('когда можно нужно нужна почем зачем делат делае прави сроки срока осень лучше после чтобы ' +
  'пора призн причи начин стоит вмест решае решаю важне каждо прост больш именн сразу сейча вовсе подго готов остав ' +
  'убира убрат копат уборк сажат посад обрез обрат хранен храни зиму зимой зимы летом весна весно сезон месяц').split(' '))
function stemsOf(title) {
  const words = String(title).toLowerCase().replace(/ё/g, 'е').split(/[^а-я]+/)
  return new Set(words.filter(w => w.length >= 4).map(w => w.slice(0, STEM_LEN)).filter(st => !GENERIC_STEMS.has(st)))
}

function pickRelated(slug, title, manifest) {
  const entries = Object.entries(manifest).map(([sl, m]) => ({ slug: sl, title: m.seoTitle || m.title, at: m.scheduledAt }))
  const stems = new Map(entries.map(e => [e.slug, stemsOf(e.title)]))
  const df = new Map()
  for (const set of stems.values()) for (const st of set) df.set(st, (df.get(st) || 0) + 1)
  const mine = stemsOf(title)
  const n = entries.length + 1
  return entries
    .filter(e => e.slug !== slug)
    .map(e => {
      let score = 0
      let specific = false
      for (const st of stems.get(e.slug)) {
        if (!mine.has(st)) continue
        score += Math.log(n / (df.get(st) || 1))
        if ((df.get(st) || 1) / n <= SPECIFIC_DF) specific = true
      }
      return { ...e, score: specific ? score : 0 }
    })
    .filter(e => e.score >= RELATED_MIN_SCORE)
    .sort((a, b) => b.score - a.score || new Date(b.at) - new Date(a.at))
    .slice(0, RELATED_MAX)
}

// Карточка культуры справочника по слову из заголовка: имена берём из <h1> уже сгенерированных
// страниц /spravochnik/kultury/*/ (без БД; нет папки — просто нет ссылки).
function loadCropIndex() {
  const dir = path.join(OUT_DIR, '..', 'spravochnik', 'kultury')
  if (!fs.existsSync(dir)) return []
  const out = []
  for (const slug of fs.readdirSync(dir)) {
    const f = path.join(dir, slug, 'index.html')
    if (!fs.existsSync(f)) continue
    const m = fs.readFileSync(f, 'utf8').match(/<h1>([^<]+)<\/h1>/)
    if (m) out.push({ slug, name: m[1], stems: stemsOf(m[1]) })
  }
  return out
}

function pickCrop(title, crops) {
  const mine = stemsOf(title)
  return crops.find(c => c.stems.size && [...c.stems].every(st => mine.has(st))) || null
}

function renderRelated(related, crop) {
  if (!related.length && !crop) return ''
  const items = related.map(r => `<li><a href="/blog/${r.slug}/">${esc(r.title)}</a></li>`)
  if (crop) items.push(`<li><a href="/spravochnik/kultury/${crop.slug}/">${esc(crop.name)}: справочник культуры</a></li>`)
  return `<nav class="related" aria-label="Читайте также"><h2>Читайте также</h2><ul>${items.join('')}</ul></nav>`
}

// Упоминание приложения в тексте статьи → ссылка на вход в веб-версию (блог живёт на сайте
// приложения, 2026-09-22). Только первое упоминание в абзаце — без ссылочной каши.
const APP_MENTION_RE = /«Календар[а-яё]* дачника»|приложени[а-яё]+/i
function linkAppMention(html) {
  return html.replace(APP_MENTION_RE, m => `<a href="/app/">${m}</a>`)
}

// Тело поста → секции по подзаголовкам "### " (единственный уровень вложенности
// в контент-плане, см. docs/vk-content/*.md). Абзац до первого подзаголовка — лид-абзац.
// В исходниках заголовок и следующий за ним текст НЕ разделены пустой строкой
// ("### Заголовок\nТекст сразу с новой строки") — проверяем только первую строку блока,
// остаток блока после заголовка уходит в тело этой же секции.
function mdBodyToSections(text) {
  const blocks = String(text).split(/\n\s*\n/).map(b => b.trim()).filter(Boolean)
  const sections = []
  let current = null
  for (const block of blocks) {
    const lines = block.split('\n')
    const h = lines[0].match(/^#{1,6}\s+(.+)$/)
    if (h) {
      current = { heading: h[1], paragraphs: [] }
      sections.push(current)
      const rest = lines.slice(1).join('\n').trim()
      if (rest) current.paragraphs.push(rest)
    } else if (current) {
      current.paragraphs.push(block)
    } else {
      sections.push({ heading: null, paragraphs: [block] })
    }
  }
  return sections
}

// Статьи, где вместо «средней полосы» читателю нужна дата для его города: слаг → культура.
// Не маркером в тексте .md: те же файлы читает приложение (blogFeed), маркер попал бы в статью.
const CALC_POSTS = {
  'kogda-seyat-perec-na-rassadu-sroki-dlya-teplicy-i-grunta': 'perec',
  'petuniya-iz-semyan-kogda-seyat-i-kak-vyrastit-rassadu': 'petuniya',
  'lunnyy-kalendar-posevnoy-na-2027-god-blagopriyatnye-dni': 'tomat'
}

function buildTitle(title) {
  const withBrand = `${title} | Календарь дачника`
  return withBrand.length <= TITLE_LIMIT ? withBrand : title
}

function buildDescription(body) {
  const firstPara = String(body).split(/\n\s*\n/)[0].replace(/^#{1,6}\s+/, '').trim()
  return firstPara.length <= DESCRIPTION_LIMIT ? firstPara : firstPara.slice(0, DESCRIPTION_LIMIT - 1).trim() + '…'
}

function renderPostBody(post) {
  let html = `<h1>${esc(post.title)}</h1>`
  html += `<div><time class="badge" datetime="${esc(post.scheduledAt)}">${esc(post.dateLabel)}</time></div>`
  if (post.image) html += `<img class="photo" src="${esc(post.image)}" alt="${esc(post.title)}" loading="lazy">`
  html += '<article class="article-body">'
  let leadDone = false
  let calcDone = false
  for (const s of mdBodyToSections(post.body)) {
    const body = s.paragraphs.map(p => {
      const cls = leadDone ? '' : ' class="lead"'
      leadDone = true
      return `<p${cls}>${linkAppMention(inlineMd(p)).replace(/\n/g, '<br>')}</p>`
    }).join('')
    // Калькулятор — сразу после лида, перед первым подзаголовком.
    if (s.heading && post.calcCrop && !calcDone) { html += renderCalcWidget(post.calcCrop); calcDone = true }
    html += s.heading ? `<h2>${inlineMd(s.heading)}</h2>${body}` : body
  }
  html += '</article>'
  if (post.faq && post.faq.length) html += renderFaq(post.faq)
  html += post.relatedHtml || ''
  html += `<a class="cta" href="/app/">🌱 Открыть «Календарь дачника» →</a>`
  return html
}

// <details>/<summary> — нативный аккордеон без JS, разметка совпадает с FAQPage JSON-LD
// (см. faqJsonLd в lib/seoPage.js), который собирается из тех же post.faq.
function renderFaq(faq) {
  let html = '<section class="faq"><h2>Частые вопросы</h2>'
  html += faq.map((e) => `
    <details>
      <summary>${inlineMd(e.q)}</summary>
      <p>${inlineMd(e.a)}</p>
    </details>`).join('')
  html += '</section>'
  return html
}

// Плейсхолдер для постов без картинки (parseContentFile.image может быть null) —
// чтобы сетка не «прыгала» из-за карточек разной формы.
function renderCardMedia(post) {
  return post.image
    ? `<img src="${esc(post.image)}" alt="${esc(post.seoTitle || post.title)}" loading="lazy">`
    : `<div class="blog-card-media-fallback">🌱</div>`
}

function pageUrl(page) {
  return page <= 1 ? '/blog/' : `/blog/page/${page}/`
}

function renderPagination(page, totalPages) {
  if (totalPages <= 1) return ''
  let html = '<nav class="pagination" aria-label="Страницы блога">'
  if (page > 1) html += `<a href="${pageUrl(page - 1)}" aria-label="Предыдущая страница">‹</a>`
  for (let p = 1; p <= totalPages; p++) {
    html += p === page
      ? `<span class="current" aria-current="page">${p}</span>`
      : `<a href="${pageUrl(p)}">${p}</a>`
  }
  if (page < totalPages) html += `<a href="${pageUrl(page + 1)}" aria-label="Следующая страница">›</a>`
  html += '</nav>'
  return html
}

function renderIndex(pagePosts, page, totalPages) {
  let html = '<h1>Блог «Календаря дачника»</h1>'
  html += '<p>Разборы конкретных ситуаций на грядке — что делать и почему именно так.</p>'
  html += '<div class="blog-grid">'
  html += pagePosts.map(p => `
    <a class="blog-card" href="/blog/${p.slug}/">
      ${renderCardMedia(p)}
      <div class="blog-card-body">
        <div class="blog-card-title">${esc(p.seoTitle || p.title)}</div>
        <div class="blog-card-date">${esc(p.dateLabel)}</div>
      </div>
    </a>`).join('')
  html += '</div>'
  html += renderPagination(page, totalPages)
  return html
}

function main() {
  const file = process.argv[2]
  const refreshExisting = process.argv.includes('--refresh-existing')
  const due = process.argv.includes('--due')
  if (!file) {
    console.error('Использование: node scripts/generate-blog.js <file.md> [--refresh-existing | --due]')
    process.exit(1)
  }
  const md = fs.readFileSync(file, 'utf8')
  const parsed = parseContentFile(md)
  if (parsed.length === 0) {
    console.error('Посты не найдены. Формат заголовка: "## YYYY-MM-DD HH:MM — Заголовок"')
    process.exit(1)
  }

  const manifest = loadManifest()
  const crops = loadCropIndex()
  fs.mkdirSync(OUT_DIR, { recursive: true })

  // --refresh-existing: перегенерировать (новая обёртка renderShell и т.п.) только те посты
  // из файла, что уже когда-то были опубликованы (совпадение по title в манифесте, а не по
  // sourceFile — исходный файл мог с тех пор переименоваться/исчезнуть, см. docs/DEPLOY.md).
  // Остальные посты файла не публикуются — иначе безобидное «обнови обёртку» тихо выложило бы
  // в блог статьи, которые ещё не были для этого предназначены.
  const existingTitles = new Set(Object.values(manifest).map(m => m.title))
  // --due: публикация по таймеру — только новые статьи, у которых scheduledAt уже наступил
  // (BLOG_NOW — подмена «сейчас» для проверки). Без флага публикуется весь файл, как раньше.
  const now = process.env.BLOG_NOW ? new Date(process.env.BLOG_NOW) : new Date()
  const eligible = due
    ? parsed.filter(p => !existingTitles.has(p.title) && new Date(p.scheduledAt) <= now)
    : refreshExisting ? parsed.filter(p => existingTitles.has(p.title)) : parsed
  if (refreshExisting && eligible.length === 0) {
    console.log('Из этого файла ни одна статья ещё не публиковалась — нечего обновлять.')
    return
  }
  if (due && eligible.length === 0) {
    console.log(`Нет статей к публикации (${path.basename(file)}).`)
    return
  }

  for (const post of eligible) {
    // Слаг — всегда от заголовка-хука (post.title), не от seoTitle: слаг уже проиндексирован
    // Яндексом/пользователями, менять его при добавлении SEO-заголовка нельзя (сломает URL).
    const slug = buildSlug(post.title, manifest)
    // Часовой пояс МСК явно: сервер в UTC, а статья на 00:00 МСК иначе получила бы вчерашнюю дату.
    const dateLabel = new Date(post.scheduledAt).toLocaleDateString('ru-RU', {
      day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Moscow'
    })
    const canonical = `${SITE}/blog/${slug}/`
    // pageTitle — то, что видят поиск и пользователь на странице (<title>/H1/JSON-LD/карточка).
    // post.title остаётся хуком для соцсетей; pageTitle = seoTitle, если задан в секции "SEO:"
    // контент-файла, иначе прежнее поведение — тот же хук.
    const pageTitle = post.seoTitle || post.title

    const dir = path.join(OUT_DIR, slug)
    fs.mkdirSync(dir, { recursive: true })
    writePage(path.join(dir, 'index.html'), renderShell({
      title: buildTitle(pageTitle),
      description: buildDescription(post.body),
      canonical,
      breadcrumbs: `<a href="/">Главная</a> / <a href="/blog/">Блог</a> / ${esc(pageTitle)}`,
      bodyHtml: renderPostBody({
        ...post, title: pageTitle, dateLabel, calcCrop: CALC_POSTS[slug],
        relatedHtml: renderRelated(pickRelated(slug, pageTitle, manifest), pickCrop(pageTitle, crops))
      }),
      activeNav: 'blog',
      image: post.image || undefined,
      jsonLdBlocks: [
        articleJsonLd(pageTitle, canonical, {
          '@type': 'BlogPosting',
          description: buildDescription(post.body),
          datePublished: post.scheduledAt,
          dateModified: post.scheduledAt,
          image: post.image ? [post.image] : undefined,
          author: { '@type': 'Person', name: 'Крюков Евгений Владимирович' },
          mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
          speakable: { '@type': 'SpeakableSpecification', cssSelector: ['h1', '.lead'] }
        }),
        breadcrumbJsonLd([
          { name: 'Главная', url: `${SITE}/` },
          { name: 'Блог', url: `${SITE}/blog/` },
          { name: pageTitle, url: canonical }
        ]),
        ...(post.faq && post.faq.length ? [faqJsonLd(post.faq)] : [])
      ]
    }))

    manifest[slug] = {
      title: post.title, seoTitle: post.seoTitle || null, scheduledAt: post.scheduledAt,
      dateLabel, image: post.image || null, sourceFile: path.basename(file)
    }
    if (due) console.log(`NEW_URL: ${canonical}`) // publish-blog-due.sh отправляет их в IndexNow
  }

  // Ссылка на несуществующий слаг = 404 для читателя и робота: предупреждаем, не падаем
  // (ссылка на статью, которая выйдет позже по таймеру, временно «битая» — это тоже видно здесь).
  for (const post of eligible) {
    for (const [, sl] of String(post.body).matchAll(/\]\(\/blog\/([a-z0-9-]+)\/\)/g)) {
      if (!manifest[sl]) console.warn(`WARN: в «${post.title}» ссылка на несуществующую статью /blog/${sl}/`)
    }
  }

  saveManifest(manifest)

  const allPosts = Object.entries(manifest)
    .map(([slug, p]) => ({ slug, ...p }))
    .sort((a, b) => new Date(b.scheduledAt) - new Date(a.scheduledAt))

  // Пагинация — по PAGE_SIZE статей. Старые страницы пагинации, которых больше не должно
  // существовать (список статей уменьшился — редкость, но не будет висеть мёртвых html),
  // подчищаем после записи.
  const totalPages = Math.max(1, Math.ceil(allPosts.length / PAGE_SIZE))
  for (let page = 1; page <= totalPages; page++) {
    const pagePosts = allPosts.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
    const dir = page === 1 ? OUT_DIR : path.join(OUT_DIR, 'page', String(page))
    fs.mkdirSync(dir, { recursive: true })
    writePage(path.join(dir, 'index.html'), renderShell({
      title: page === 1 ? 'Блог — Календарь дачника' : `Блог — страница ${page} — Календарь дачника`,
      description: 'Разборы садовых и огородных вопросов от «Календаря дачника»: что делать и почему.',
      canonical: `${SITE}${pageUrl(page)}`,
      breadcrumbs: '<a href="/">Главная</a> / Блог',
      bodyHtml: renderIndex(pagePosts, page, totalPages),
      activeNav: 'blog'
    }))
  }

  pruneStalePages(path.join(OUT_DIR, 'page'))

  // isOwned: только /blog/* — записи spravochnik/статики от другого генератора не трогаем.
  const urls = [
    { loc: `${SITE}/blog/`, priority: '0.5', freq: 'weekly' },
    ...Array.from({ length: totalPages - 1 }, (_, i) => ({
      loc: `${SITE}${pageUrl(i + 2)}`, priority: '0.3', freq: 'weekly'
    })),
    ...allPosts.map(p => ({ loc: `${SITE}/blog/${p.slug}/`, priority: '0.4', freq: 'yearly' }))
  ]
  mergeSitemapUrls(SITEMAP_PATH, (loc) => loc.startsWith(`${SITE}/blog/`), urls)

  console.log(`Готово: обработано постов из "${path.basename(file)}" — ${eligible.length}` +
    `, всего в блоге — ${allPosts.length}.`)
}

main()

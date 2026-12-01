'use strict'

const fs = require('fs')
const os = require('os')
const path = require('path')
const { writePage, pruneStalePages, mskDate, mergeSitemapUrls } = require('../../scripts/lib/seoPage')

const SITE = 'https://calendacha.ru'
const OLD = '2026-01-01'

describe('lastmod в sitemap.xml', () => {
  let root, sitemap
  const page = (slug) => path.join(root, 'blog', slug, 'index.html')
  const put = (slug, html) => {
    fs.mkdirSync(path.dirname(page(slug)), { recursive: true })
    fs.writeFileSync(page(slug), html, 'utf8')
  }
  const entry = (slug) => ({ loc: `${SITE}/blog/${slug}/`, freq: 'yearly', priority: '0.4' })
  const lastmod = (loc) => fs.readFileSync(sitemap, 'utf8').split(`<loc>${loc}</loc>`)[1].match(/<lastmod>(.*?)</)[1]

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'sitemap-'))
    sitemap = path.join(root, 'sitemap.xml')
  })
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

  it('меняется только у новых и изменившихся страниц', () => {
    const old = ['same', 'edited', 'untouched']
    old.forEach(s => put(s, 'v1'))
    const urls = old.map(entry)
    mergeSitemapUrls(sitemap, () => true, urls.map(u => ({ ...u, lastmod: OLD })))

    writePage(page('same'), 'v1')
    writePage(page('edited'), 'v2')
    put('new', '')
    writePage(page('new'), 'v1')
    mergeSitemapUrls(sitemap, () => true, [...urls, entry('new')])

    const today = mskDate(new Date())
    expect(lastmod(`${SITE}/blog/same/`)).toBe(OLD)
    expect(lastmod(`${SITE}/blog/untouched/`)).toBe(OLD)
    expect(lastmod(`${SITE}/blog/edited/`)).toBe(today)
    expect(lastmod(`${SITE}/blog/new/`)).toBe(today)
    expect(fs.readFileSync(page('edited'), 'utf8')).toBe('v2')
  })

  it('чужие записи не трогает, явный lastmod сохраняет', () => {
    const home = { loc: `${SITE}/`, freq: 'monthly', priority: '1.0', lastmod: OLD }
    mergeSitemapUrls(sitemap, () => true, [home])
    mergeSitemapUrls(sitemap, (loc) => loc.startsWith(`${SITE}/blog/`), [entry('a')])
    expect(lastmod(`${SITE}/`)).toBe(OLD)
  })

  it('pruneStalePages удаляет только незаписанные в этом прогоне', () => {
    put('keep', 'v1')
    put('gone', 'v1')
    writePage(page('keep'), 'v1')
    pruneStalePages(path.join(root, 'blog'))
    expect(fs.existsSync(page('keep'))).toBe(true)
    expect(fs.existsSync(page('gone'))).toBe(false)
  })

  it('день считается по Москве', () => {
    expect(mskDate(new Date('2026-11-29T21:00:00Z'))).toBe('2026-11-30')
  })
})

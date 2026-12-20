'use strict'

const supertest = require('supertest')
const { buildApp, makeToken } = require('./helpers/buildApp')
const { getMoonPhase } = require('../data/tips')

function makeMockDb() {
  return { query: async () => ({ rows: [] }) }
}

describe('GET /moon-calendar', () => {
  it('401 без токена', async () => {
    const app = await buildApp(makeMockDb())
    const res = await supertest(app.server).get('/moon-calendar?year=2026&month=6')
    expect(res.status).toBe(401)
    await app.close()
  })

  it('400 без year/month', async () => {
    const app = await buildApp(makeMockDb())
    const token = makeToken(app)
    const res = await supertest(app.server).get('/moon-calendar').set('Authorization', `Bearer ${token}`)
    expect(res.status).toBe(400)
    await app.close()
  })

  it('400 при month вне диапазона 1-12', async () => {
    const app = await buildApp(makeMockDb())
    const token = makeToken(app)
    const res = await supertest(app.server).get('/moon-calendar?year=2026&month=13').set('Authorization', `Bearer ${token}`)
    expect(res.status).toBe(400)
    await app.close()
  })

  it('возвращает день на каждую дату месяца + today', async () => {
    const app = await buildApp(makeMockDb())
    const token = makeToken(app)
    const res = await supertest(app.server).get('/moon-calendar?year=2026&month=6').set('Authorization', `Bearer ${token}`)
    expect(res.status).toBe(200)
    expect(res.body.days).toHaveLength(30)
    expect(res.body.days[0]).toMatchObject({ date: '2026-06-01' })
    expect(res.body.today).toHaveProperty('message')
    await app.close()
  })

  it('новолуние (15.06.2026) и полнолуние (30.06.2026) помечены неблагоприятными', async () => {
    const app = await buildApp(makeMockDb())
    const token = makeToken(app)
    const res = await supertest(app.server).get('/moon-calendar?year=2026&month=6').set('Authorization', `Bearer ${token}`)
    const day15 = res.body.days.find(d => d.date === '2026-06-15')
    const day30 = res.body.days.find(d => d.date === '2026-06-30')
    const day22 = res.body.days.find(d => d.date === '2026-06-22')
    expect(day15.favorable).toBe(false)
    expect(day15.label).toContain('Новолуние')
    expect(day30.favorable).toBe(false)
    expect(day30.label).toContain('Полнолуние')
    expect(day22.favorable).toBe(true)
    expect(day22.label).toBeNull()
    await app.close()
  })
})

describe('getMoonPhase — дни фаз 2027 года (МСК)', () => {
  // Те же даты опубликованы в статье блога «Лунный календарь посевной на 2027 год».
  const NEW_MOON = ['01-07', '02-06', '03-08', '04-07', '05-06', '06-04', '07-04', '08-02', '08-31', '09-30', '10-29', '11-28', '12-27']
  const FULL_MOON = ['01-22', '02-21', '03-22', '04-21', '05-20', '06-19', '07-18', '08-17', '09-16', '10-15', '11-14', '12-13']

  it('паузой отмечен ровно день фазы, без пропусков и соседних дней', () => {
    const found = { 0: [], 2: [] }
    for (let t = Date.UTC(2027, 0, 1, 12); t < Date.UTC(2028, 0, 1); t += 86400000) {
      const date = new Date(t)
      found[getMoonPhase(date)]?.push(date.toISOString().slice(5, 10))
    }
    expect(found[0]).toEqual(NEW_MOON)
    expect(found[2]).toEqual(FULL_MOON)
  })

  it('между новолунием и полнолунием луна растёт, после — убывает', () => {
    expect(getMoonPhase(new Date('2027-03-09T12:00:00Z'))).toBe(1)
    expect(getMoonPhase(new Date('2027-03-21T12:00:00Z'))).toBe(1)
    expect(getMoonPhase(new Date('2027-03-23T12:00:00Z'))).toBe(3)
  })

  it('фаза одинакова в течение московских суток', () => {
    expect(getMoonPhase(new Date('2027-03-07T21:00:00Z'))).toBe(0)
    expect(getMoonPhase(new Date('2027-03-08T20:59:00Z'))).toBe(0)
    expect(getMoonPhase(new Date('2027-03-08T21:00:00Z'))).toBe(1)
  })
})

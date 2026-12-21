'use strict'

const cron = require('node-cron')
const emailService = require('../services/emailService')
const yk = require('../services/yookassaService')
const { buildUrl } = require('../utils/unsubscribe')

// Письма жизненного цикла ПЛАТНОЙ подписки шлём на эти смещения (в днях) от subscription_until.
// Отрицательное — заранее («скоро закончится»), положительное — после окончания (мотивашки).
// Только для подписок без автопродления: тем, у кого auto_renew=true, вместо них уходит одно письмо
// за AUTO_RENEW_REMINDER_OFFSET дней до автосписания (см. runAutoRenewReminders).
const SUBSCRIPTION_EMAIL_OFFSETS = [-3, 0, 3, 30]
const AUTO_RENEW_REMINDER_OFFSET = -3

function startSubscriptionEmailsJob(db) {
  // Раз в день в 09:30 (через полчаса после trial-emails, чтобы не толкаться за одну SMTP-сессию).
  cron.schedule('30 9 * * *', () => {
    runSubscriptionEmails(db)
  })
  console.log('[subscription-emails] Запущен: письма об окончании подписки каждый день в 09:30')
}

// mailer инъектируется для тестируемости (по умолчанию — реальный emailService).
async function runSubscriptionEmails(db, mailer = emailService) {
  try {
    await runAutoRenewReminders(db, mailer)

    // Кандидаты: реальные пользователи, подтверждён email, есть оплаченная подписка (была хотя бы
    // раз), без автопродления, у кого смещение от subscription_until входит в список рассылки.
    const res = await db.query(`
      SELECT u.id, u.email, u.subscription_until,
             FLOOR(EXTRACT(EPOCH FROM (NOW() - u.subscription_until)) / 86400)::int AS offset_days
      FROM users u
      WHERE u.is_test = false
        AND u.email_verified = true
        AND u.email_optout = false
        AND u.subscription_until IS NOT NULL
        AND u.auto_renew = false
    `)

    const candidates = res.rows.filter(
      (u) => SUBSCRIPTION_EMAIL_OFFSETS.includes(u.offset_days)
    )
    if (candidates.length === 0) {
      console.log('[subscription-emails] Нет кандидатов на сегодня')
      return
    }

    let sent = 0
    let skipped = 0
    for (const u of candidates) {
      // Уже слали письмо на это смещение для этого цикла подписки?
      const dup = await db.query(
        'SELECT 1 FROM subscription_emails WHERE user_id = $1 AND subscription_until = $2 AND offset_days = $3',
        [u.id, u.subscription_until, u.offset_days]
      )
      if (dup.rows.length > 0) { skipped++; continue }

      const opts = { unsubscribeUrl: buildUrl(u.id) }
      const ok = await mailer.sendSubscriptionEmail(u.email, u.offset_days, opts)
      if (ok) {
        // Фиксируем факт отправки (идемпотентность). Гонка исключена — джоб один.
        await db.query(
          'INSERT INTO subscription_emails (user_id, subscription_until, offset_days) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
          [u.id, u.subscription_until, u.offset_days]
        )
        sent++
      } else {
        // Почта отключена/ошибка — НЕ фиксируем, попробуем в следующий запуск.
        skipped++
      }
    }

    console.log(`[subscription-emails] Готово: отправлено=${sent}, пропущено=${skipped}`)
  } catch (err) {
    console.error('[subscription-emails] Критическая ошибка:', err.message)
  }
}

// Уведомление за 3 дня до автосписания (оферта, п. 3). Техническое письмо: отписка от
// информационных писем (email_optout) на него не действует. Идемпотентность — та же таблица
// subscription_emails (ключ user_id + subscription_until + offset_days).
async function runAutoRenewReminders(db, mailer) {
  const res = await db.query(`
    SELECT u.id, u.email, u.plan, u.subscription_until
    FROM users u
    WHERE u.is_test = false
      AND u.email IS NOT NULL
      AND u.auto_renew = true
      AND u.payment_method_id IS NOT NULL
      AND u.subscription_until IS NOT NULL
      AND FLOOR(EXTRACT(EPOCH FROM (NOW() - u.subscription_until)) / 86400)::int = $1
  `, [AUTO_RENEW_REMINDER_OFFSET])

  let sent = 0
  for (const u of res.rows) {
    const planCfg = yk.getPlan(u.plan) || yk.getPlan('monthly')
    const dup = await db.query(
      'SELECT 1 FROM subscription_emails WHERE user_id = $1 AND subscription_until = $2 AND offset_days = $3',
      [u.id, u.subscription_until, AUTO_RENEW_REMINDER_OFFSET]
    )
    if (dup.rows.length > 0) continue
    const ok = await mailer.sendAutoRenewReminder(u.email, planCfg.amount, u.plan)
    if (ok) {
      await db.query(
        'INSERT INTO subscription_emails (user_id, subscription_until, offset_days) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        [u.id, u.subscription_until, AUTO_RENEW_REMINDER_OFFSET]
      )
      sent++
    }
  }
  if (res.rows.length > 0) console.log(`[subscription-emails] Напоминаний об автосписании: ${sent}/${res.rows.length}`)
}

module.exports = {
  startSubscriptionEmailsJob, runSubscriptionEmails, runAutoRenewReminders,
  SUBSCRIPTION_EMAIL_OFFSETS, AUTO_RENEW_REMINDER_OFFSET
}

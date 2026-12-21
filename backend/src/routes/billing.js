'use strict'

const yookassa = require('../services/yookassaService')
const { extendSubscription, revokeSubscription } = require('../utils/access')

// Прямые платежи ЮKassa. Заменяют синк RuStore-подписки (POST /auth/subscription).
// create-payment → клиент открывает confirmation_url; webhook payment.succeeded продлевает
// subscription_until и сохраняет карту для автопродления; cancel-autorenew выключает рекуррент.
module.exports = async function (fastify, opts) {
  // Сервис инъектируется для тестируемости (по умолчанию — реальный).
  const yk = (opts && opts.yookassa) || yookassa
  const nalogService = require('../services/nalogService')
  const nalog = (opts && opts.nalog) || nalogService

  // POST /billing/create-payment {plan} — создаёт платёж, возвращает ссылку на оплату.
  fastify.post('/create-payment', {
    onRequest: [fastify.authenticate, fastify.requireAccount],
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: {
      body: {
        type: 'object',
        required: ['plan'],
        properties: { plan: { type: 'string', enum: ['monthly', 'yearly'] } }
      }
    }
  }, async (request, reply) => {
    if (!yk.isEnabled()) return reply.code(503).send({ error: 'billing_disabled' })

    const db = fastify.db
    const userRes = await db.query('SELECT id, email FROM users WHERE id = $1', [request.user.userId])
    const user = userRes.rows[0]
    if (!user) return reply.code(404).send({ error: 'user_not_found' })

    let payment
    try {
      payment = await yk.createPayment(user, request.body.plan)
    } catch (e) {
      fastify.log.error(`[billing] createPayment failed: ${e.message}`)
      return reply.code(502).send({ error: 'payment_provider_error' })
    }

    // Фиксируем платёж как pending (продление произойдёт по вебхуку payment.succeeded).
    await db.query(
      `INSERT INTO payments (user_id, yk_payment_id, status, amount, plan, is_recurring)
       VALUES ($1, $2, 'pending', $3, $4, false)
       ON CONFLICT (yk_payment_id) DO NOTHING`,
      [user.id, payment.id, yk.getPlan(request.body.plan).amount, request.body.plan]
    )

    return { payment_id: payment.id, confirmation_url: payment.confirmation_url, status: payment.status }
  })

  // POST /billing/webhook — уведомления ЮKassa (публичный, без JWT).
  // Безопасность: при включённом биллинге перезапрашиваем платёж из API (источник истины),
  // а не доверяем телу запроса. Идемпотентность — по payments.yk_payment_id.
  fastify.post('/webhook', async (request, reply) => {
    // Если биллинг выключен (нет ключей ЮKassa), у нас нет способа проверить подлинность
    // запроса — раньше код в этом случае доверял телу запроса напрямую, что позволяло
    // подделать payment.succeeded для любого user_id. В проде биллинг всегда включён;
    // если он внезапно выключен (ошибка конфигурации/деплоя), безопаснее отклонить вебхук,
    // чем тихо начать доверять непроверенным данным.
    if (!yk.isEnabled()) {
      fastify.log.warn('[billing] webhook получен при отключённом биллинге — отклонён')
      return reply.code(503).send({ error: 'billing_disabled' })
    }

    const body = request.body || {}
    const event = body.event
    let object = body.object
    if (!object || !object.id) return reply.code(200).send({ ok: true })

    // object.id подставляется в путь запроса к ЮKassa (getPayment/getRefund). Тело вебхука
    // непроверяемо (подпись не валидируем — доверяем перезапросу), поэтому id должен быть строго
    // идентификатором ЮKassa (UUID-подобный), иначе можно попытаться увести запрос на другой путь API.
    if (typeof object.id !== 'string' || !/^[a-z0-9_-]{1,64}$/i.test(object.id)) {
      return reply.code(200).send({ ok: true })
    }

    const db = fastify.db

    // --- Возврат средств: отзываем период, выданный исходным платежом ---
    // refund.succeeded → object = объект ВОЗВРАТА (object.id — id возврата, object.payment_id —
    // исходный платёж). НЕ перезапрашиваем как payment; верифицируем через getRefund.
    // Без обработки клиент мог бы оплатить → вернуть деньги → пользоваться доступом бесплатно.
    if (event === 'refund.succeeded') {
      let refund
      try {
        refund = await yk.getRefund(object.id)
      } catch (e) {
        fastify.log.error(`[billing] webhook getRefund failed: ${e.message}`)
        return reply.code(500).send({ error: 'verify_failed' })  // 500 → ЮKassa повторит
      }
      if (refund.status !== 'succeeded' || !refund.payment_id) {
        return reply.code(200).send({ ok: true })
      }

      // Атомарный claim: два параллельных вебхука (ретраи ЮKassa) не отзовут период дважды.
      // Отзываем только у платежа, который у нас подтверждён как succeeded: если succeeded-вебхук
      // мы не обработали, дни не выдавались — и вычитать нечего.
      const claim = await db.query(
        `UPDATE payments SET status = 'refunded'
         WHERE yk_payment_id = $1 AND status = 'succeeded'
         RETURNING user_id, plan, npd_receipt_uuid, npd_status`,
        [refund.payment_id]
      )
      const pay = claim.rows[0]
      if (!pay) return reply.code(200).send({ ok: true })  // неизвестный / уже возвращён

      // Полный возврат за период → вычитаем выданные дни. Частичные возвраты не про-рейтим
      // (бизнес-модель — разовая оплата за период; возврат = отмена этого периода).
      const planCfg = yk.getPlan(pay.plan) || yk.getPlan('monthly')
      try {
        const userRes = await db.query('SELECT subscription_until FROM users WHERE id = $1', [pay.user_id])
        const current = userRes.rows[0] && userRes.rows[0].subscription_until
        const until = revokeSubscription(current, planCfg.days)
        await db.query(
          'UPDATE users SET subscription_until = $1, auto_renew = false WHERE id = $2',
          [until, pay.user_id]
        )
      } catch (e) {
        // Возвращаем claim, чтобы ретрай ЮKassa (на 500) смог отозвать период.
        await db.query("UPDATE payments SET status = 'succeeded' WHERE yk_payment_id = $1", [refund.payment_id])
        fastify.log.error(`[billing] refund revoke failed: ${e.message}`)
        return reply.code(500).send({ error: 'refund_failed' })
      }
      // Если по платежу был выдан чек НПД — поставить его на аннулирование.
      if (nalog.isEnabled() && pay.npd_receipt_uuid) {
        await db.query(
          "UPDATE payments SET npd_status = 'cancel_pending' WHERE yk_payment_id = $1",
          [refund.payment_id]
        )
      } else if (nalog.isEnabled() && (pay.npd_status === 'pending' || pay.npd_status === 'registering')) {
        // Возврат пришёл до регистрации чека (или во время неё — 'registering' — см. nalogJob.js
        // claim) — снимаем платёж с очереди, чтобы не пробить чек НПД на уже возвращённые деньги.
        await db.query(
          "UPDATE payments SET npd_status = NULL WHERE yk_payment_id = $1",
          [refund.payment_id]
        )
      }
      return reply.code(200).send({ ok: true })
    }

    // Доверяем не телу, а перезапрошенному из ЮKassa объекту (защита от подделки).
    try {
      object = await yk.getPayment(object.id)
    } catch (e) {
      fastify.log.error(`[billing] webhook getPayment failed: ${e.message}`)
      return reply.code(500).send({ error: 'verify_failed' })  // 500 → ЮKassa повторит
    }

    const status = object.status   // succeeded | canceled | pending | waiting_for_capture
    const userId = parseInt(object.metadata && object.metadata.user_id)
    const metaPlan = object.metadata && object.metadata.plan
    // metadata приходит из перезапрошенного у ЮKassa объекта, но сам plan мы туда положили
    // при create-payment — на всякий случай не пишем в БД ничего, кроме известного тарифа.
    const plan = yk.getPlan(metaPlan) ? metaPlan : 'monthly'

    if (!userId) return reply.code(200).send({ ok: true })

    // Решение принимаем ТОЛЬКО по статусу перезапрошенного у ЮKassa объекта. Поле event из тела
    // непроверяемо: раньше условие было `status === 'succeeded' || event === 'payment.succeeded'`,
    // и пользователь мог создать платёж, не оплатить его и сам прислать event=payment.succeeded
    // со своим payment_id → подписка продлевалась бесплатно.
    if (status === 'succeeded') {
      const planCfg = yk.getPlan(plan) || yk.getPlan('monthly')
      const isRecurring = !!(object.metadata && object.metadata.recurring)
      const amount = object.amount && object.amount.value

      // Атомарный claim вместо «SELECT status → UPDATE»: при двух параллельных вебхуках
      // (ретраи ЮKassa) продлевает только тот, чей INSERT/UPDATE реально сменил статус.
      // refunded не перезаписываем — возврат пришёл раньше, доступ выдавать нельзя.
      const claim = await db.query(
        `INSERT INTO payments (user_id, yk_payment_id, status, amount, plan, is_recurring)
         VALUES ($1, $2, 'succeeded', $3, $4, $5)
         ON CONFLICT (yk_payment_id) DO UPDATE SET status = 'succeeded'
           WHERE payments.status NOT IN ('succeeded', 'refunded')
         RETURNING id`,
        [userId, object.id, amount, plan, isRecurring]
      )
      if (claim.rows.length === 0) return reply.code(200).send({ ok: true })  // уже обработан

      try {
        const userRes = await db.query('SELECT subscription_until, promo_until FROM users WHERE id = $1', [userId])
        const current = userRes.rows[0] && userRes.rows[0].subscription_until
        const promoUntil = userRes.rows[0] && userRes.rows[0].promo_until
        const until = extendSubscription(current, planCfg.days, promoUntil)

        // Сохранённая карта для автосписаний (если ЮKassa вернула saved=true).
        const pm = object.payment_method
        const savedCardId = pm && pm.saved ? pm.id : null

        // Автопродление включаем только если карта реально сохранена (рекуррент-режим магазина).
        // При разовой оплате (YOOKASSA_RECURRING=off) карта не сохраняется → auto_renew=false, продление вручную.
        const autoRenew = savedCardId != null
        await db.query(
          `UPDATE users
           SET subscription_until = $1,
               plan = $2,
               auto_renew = $3,
               payment_method_id = COALESCE($4, payment_method_id)
           WHERE id = $5`,
          [until, plan, autoRenew, savedCardId, userId]
        )
      } catch (e) {
        // Снимаем claim, иначе ретрай ЮKassa увидит succeeded и доступ так и не будет выдан.
        await db.query("UPDATE payments SET status = 'pending' WHERE yk_payment_id = $1", [object.id])
        fastify.log.error(`[billing] extend subscription failed: ${e.message}`)
        return reply.code(500).send({ error: 'extend_failed' })
      }

      // Поставить платёж в очередь на регистрацию чека НПД (если «Мой налог» подключён).
      if (nalog.isEnabled()) {
        await db.query(
          "UPDATE payments SET npd_status = 'pending' WHERE yk_payment_id = $1 AND npd_status IS NULL",
          [object.id]
        )
      }
      return reply.code(200).send({ ok: true })
    }

    if (status === 'canceled') {
      await db.query(
        `INSERT INTO payments (user_id, yk_payment_id, status, plan)
         VALUES ($1, $2, 'canceled', $3)
         ON CONFLICT (yk_payment_id) DO UPDATE SET status = 'canceled'
           WHERE payments.status NOT IN ('succeeded', 'refunded')`,
        [userId, object.id, plan || null]
      )
      return reply.code(200).send({ ok: true })
    }

    // Прочие статусы (pending/waiting) — подтверждаем приём, ничего не меняем.
    return reply.code(200).send({ ok: true })
  })

  // POST /billing/cancel-autorenew — выключает автопродление. Доступ доживает до subscription_until.
  fastify.post('/cancel-autorenew', {
    onRequest: [fastify.authenticate]
  }, async (request) => {
    const res = await fastify.db.query(
      'UPDATE users SET auto_renew = false WHERE id = $1 RETURNING auto_renew, subscription_until',
      [request.user.userId]
    )
    return {
      auto_renew: res.rows[0] ? res.rows[0].auto_renew : false,
      subscription_until: res.rows[0] ? res.rows[0].subscription_until : null
    }
  })
}

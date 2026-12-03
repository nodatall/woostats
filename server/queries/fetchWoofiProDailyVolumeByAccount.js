const { setTimeout: delay } = require('node:timers/promises')
const orderlyRequest = require('../lib/orderlyRequest')
const dayjs = require('../lib/dayjs')
const { client } = require('../database')

const FIRST_DATE = '2023-10-25'
const PAGE_SIZE = 500

module.exports = async function fetchWoofiProDailyVolumeByAccount() {
  const { date } = await client.one('SELECT MAX(date) AS date FROM woofi_pro_daily_volume_by_account')
  const startDate = date ? dayjs.utc(date).subtract(1, 'day').format('YYYY-MM-DD') : FIRST_DATE
  const endDate = dayjs.utc().format('YYYY-MM-DD')
  const results = []
  const accountDates = new Set()
  let total

  for (let page = 1; ; page++) {
    if (page > 1) await delay(3400)
    const response = await orderlyRequest({
      path: '/v1/volume/broker/daily',
      params: { start_date: startDate, end_date: endDate, page, size: PAGE_SIZE },
    })

    const { rows, meta } = response.data || {}
    if (page === 1) total = meta?.total
    if (
      !Number.isSafeInteger(total) || total < 0 ||
      meta?.total !== total || meta.current_page !== page || meta.records_per_page !== PAGE_SIZE ||
      !Array.isArray(rows) || rows.length !== Math.min(PAGE_SIZE, total - results.length)
    ) {
      throw new Error('Incomplete Orderly broker volume pagination')
    }

    for (const row of rows) {
      const { date, account_id, address, broker_id, perp_volume } = row || {}
      const key = `${date}:${account_id}`
      if (
        broker_id !== 'woofi_pro' || !address || !account_id ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < startDate || date > endDate ||
        !Number.isFinite(perp_volume) || perp_volume < 0 || accountDates.has(key)
      ) {
        throw new Error('Invalid or duplicate row in Orderly broker volume response')
      }
      accountDates.add(key)
      results.push({ date, address, perp_volume })
    }

    if (results.length === total) return results
  }
}

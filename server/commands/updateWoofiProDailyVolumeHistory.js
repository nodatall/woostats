const axios = require('axios')
const { client } = require('../database')
const dayjs = require('../lib/dayjs')

const BROKER_ID = 'woofi_pro'
const DAILY_STATS_URL = 'https://api.orderly.org/md/volume/builder/daily_stats'
const DECIMAL = /^\d+(?:\.\d+)?$/

module.exports = async function updateWoofiProDailyVolumeHistory() {
  let data
  try {
    const response = await axios.get(DAILY_STATS_URL, {
      params: { broker_id: BROKER_ID },
      timeout: 15000,
    })
    data = response.data
  } catch (error) {
    throw new Error(`Orderly daily stats request failed (${error.response?.status || error.code || 'unknown error'})`)
  }

  const today = dayjs.utc().startOf('day')
  const todayDate = today.format('YYYY-MM-DD')
  const rows = parseDailyStats(data, todayDate)
  if (!rows.some(({ date }) => date >= today.subtract(1, 'day').format('YYYY-MM-DD'))) {
    throw new Error('Orderly daily stats are stale')
  }

  // Fill any missing dates, and refresh the last saved day and the recent
  // window to pick up corrections and partial-day volume.
  await client.none(
    `WITH refresh_window AS (
       SELECT LEAST($3, COALESCE(MAX(date), $3)) AS start_date
       FROM volume_by_exchange
       WHERE exchange = $1
     )
     INSERT INTO volume_by_exchange (date, exchange, volume)
     SELECT date, $1, taker_volume + maker_volume
     FROM jsonb_to_recordset($2::jsonb)
       AS volume_rows(date text, taker_volume numeric, maker_volume numeric)
     ON CONFLICT (date, exchange) DO UPDATE SET volume = EXCLUDED.volume
     WHERE volume_by_exchange.date >= (SELECT start_date FROM refresh_window)
       AND volume_by_exchange.volume IS DISTINCT FROM EXCLUDED.volume`,
    [BROKER_ID, JSON.stringify(rows), today.subtract(2, 'day').format('YYYY-MM-DD')]
  )
}

function parseDailyStats(data, today) {
  if (!Array.isArray(data)) throw new Error('Invalid Orderly daily stats response')

  const dates = new Set()
  return data.map(row => {
    const { date: timestamp, takerVolume, makerVolume } = row || {}
    const date = typeof timestamp === 'string' ? timestamp.slice(0, 10) : ''
    if (
      date > today ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !dayjs.utc(date).isValid() ||
      dayjs.utc(date).format('YYYY-MM-DD') !== date ||
      timestamp !== `${date}T00:00:00.000Z` ||
      dates.has(date) ||
      typeof takerVolume !== 'string' || !DECIMAL.test(takerVolume) ||
      typeof makerVolume !== 'string' || !DECIMAL.test(makerVolume)
    ) {
      throw new Error('Invalid or duplicate row in Orderly daily stats response')
    }

    dates.add(date)
    return { date, taker_volume: takerVolume, maker_volume: makerVolume }
  })
}

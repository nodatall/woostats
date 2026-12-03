const axios = require('axios')
const { client } = require('../database')
const dayjs = require('../lib/dayjs')
const fetchWoofiProDailyVolumeByAccount = require('../queries/fetchWoofiProDailyVolumeByAccount')

let running = false

module.exports = async function updateWoofiProDailyVolumeByAccount() {
  if (running) return
  running = true

  try {
    const rows = await fetchWoofiProDailyVolumeByAccount()
    if (rows.length) {
      await client.none(
        `INSERT INTO woofi_pro_daily_volume_by_account (date, account_id, volume)
         SELECT date, address, SUM(perp_volume)
         FROM jsonb_to_recordset($1::jsonb) AS broker_rows(date text, address text, perp_volume numeric)
         GROUP BY date, address
         ON CONFLICT (account_id, date) DO UPDATE SET volume = EXCLUDED.volume
         WHERE woofi_pro_daily_volume_by_account.volume IS DISTINCT FROM EXCLUDED.volume`,
        [JSON.stringify(rows)]
      )
    }

    if (process.env.DUNE_API_KEY) await uploadCSV()
  } finally {
    running = false
  }
}

async function uploadCSV() {
  const records = await client.any(
    'SELECT date, account_id, volume FROM woofi_pro_daily_volume_by_account ORDER BY date, account_id'
  )
  if (!records.length) return
  const rows = records.map(({ date, account_id, volume }) =>
    [dayjs.utc(date).toISOString(), account_id, volume].join(',')
  )
  const data = ['date,account_id,volume', ...rows].join('\n')
  if (Buffer.byteLength(data) > 200 * 1024 * 1024) {
    throw new Error('WOOFi Pro account CSV exceeds the 200 MB Dune upload limit')
  }

  try {
    await axios.post(
      'https://api.dune.com/api/v1/table/upload/csv',
      {
        data,
        description: 'Woofi Pro Daily Volume by Account',
        table_name: 'woofi_pro_daily_volume_by_account',
        is_private: false,
      },
      {
        headers: { 'X-Dune-Api-Key': process.env.DUNE_API_KEY },
        timeout: 30000,
        maxBodyLength: Infinity,
      }
    )
  } catch (error) {
    throw new Error(`WOOFi Pro account CSV upload failed (${error.response?.status || error.code || 'unknown error'})`)
  }
}

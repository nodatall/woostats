const assert = require('node:assert/strict')
const test = require('node:test')
const { createWorker } = require('../worker')

test('publishes Pro chart history at startup and while the account and MP jobs are unavailable', async () => {
  const schedules = new Map()
  const cached = []
  const broadcasts = []
  const errors = []
  let refreshCount = 0
  let finishMp
  const pendingMp = new Promise(resolve => { finishMp = resolve })
  const worker = createWorker({
    cronService: { schedule: (expression, task) => schedules.set(expression, task) },
    workerLogger: { error: message => errors.push(message) },
    cache: { update: async data => cached.push(data) },
    updateStarChildPlatformStatsCommand: async () => {},
    updateWoofiProDailyVolumeHistoryCommand: async () => { refreshCount++ },
    updateWoofiProDailyVolumeByAccountCommand: async () => { throw new Error('Expired key') },
    updateTotalWoofiMpCommand: () => pendingMp,
    getExchangeVolumeHistoryQuery: async ({ exchangeId }) => {
      assert.equal(exchangeId, 'woofi_pro')
      return [{ date: '2026-12-02', volume: String(refreshCount) }]
    },
  })
  await worker.start({ emit: (event, data) => broadcasts.push({ event, data }) })

  const scheduledRun = schedules.get('*/10 * * * *')()
  try {
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(refreshCount, 2)
    assert.deepEqual(cached, [
      { woofiProVolumeHistory: [{ date: '2026-12-02', volume: '1' }] },
      { woofiProVolumeHistory: [{ date: '2026-12-02', volume: '2' }] },
    ])
    assert.deepEqual(broadcasts, cached.map(data => ({ event: 'send', data })))
    assert.deepEqual(errors, ['WOOFi Pro account refresh failed'])
  } finally {
    finishMp()
    await scheduledRun
  }
})

const assert = require('node:assert/strict')
const test = require('node:test')
const { initializeSocket } = require('../socket')
const { createWorker } = require('../worker')

test('publishes Pro chart history at startup and while the account and MP jobs are unavailable', async () => {
  const schedules = new Map()
  const broadcasts = []
  const errors = []
  let refreshCount = 0
  let finishMp
  const pendingMp = new Promise(resolve => { finishMp = resolve })
  const worker = createWorker({
    cronService: { schedule: (expression, task) => schedules.set(expression, task) },
    workerLogger: { error: message => errors.push(message) },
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
    assert.deepEqual(broadcasts, [
      { event: 'send', data: { woofiProVolumeHistory: [{ date: '2026-12-02', volume: '1' }] } },
      { event: 'send', data: { woofiProVolumeHistory: [{ date: '2026-12-02', volume: '2' }] } },
    ])
    assert.deepEqual(errors, ['WOOFi Pro account refresh failed'])
  } finally {
    finishMp()
    await scheduledRun
  }
})

test('serves current Pro chart history to new connections even with stale cached data', async () => {
  const fresh = [{ date: '2026-12-02', volume: '426439.565174' }]
  const networkCache = {
    woofiProVolumeHistory: [{ date: '2026-11-20', volume: '2302887.601143' }],
    woofiPro24hrVolume: 2000000,
  }
  let connect
  let getPage
  const sent = []
  initializeSocket({ on: (_event, handler) => { connect = handler } }, {
    cache: {
      CACHE_NAMES: ['general', 'network', 'token'],
      get: async name => name === 'network' ? networkCache : {},
    },
    getVolumeHistory: async ({ exchangeId }) => {
      assert.equal(exchangeId, 'woofi_pro')
      return fresh
    },
  })
  connect({
    on: (_event, handler) => { getPage = handler },
    emit: (_event, data) => sent.push(data),
  })

  await getPage({ pageName: 'network' })
  await getPage({ pageName: 'token' })
  assert.deepEqual(sent.filter(data => data.woofiProVolumeHistory), [
    { ...networkCache, woofiProVolumeHistory: fresh },
    { ...networkCache, woofiProVolumeHistory: fresh },
  ])
})

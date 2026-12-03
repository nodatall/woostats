const memoryCache = require('./lib/memoryCache')
const logger = require('./lib/logger')
const getExchangeVolumeHistory = require('./queries/getExchangeVolumeHistory')

function initializeSocket(socket, {
  cache = memoryCache,
  getVolumeHistory = getExchangeVolumeHistory,
} = {}) {
  socket.on('connection', function (socketConnection) {
    socketConnection.on('get', async function ({ pageName }) {
      try {
        const cacheName = pageName || 'network'
        const proHistory = getVolumeHistory({ exchangeId: 'woofi_pro' }).catch(error => {
          logger.error('socket Pro history fetch failed', { message: error.message })
        })
        const generalCache = await cache.get('general')
        const pageCache = await cache.get(cacheName)
        const initialData = { ...generalCache, ...pageCache }
        if (cacheName === 'network') initialData.woofiProVolumeHistory = await proHistory
        socketConnection.emit('send', initialData)

        const remainingCaches = {}
        const remainingCacheNames = cache.CACHE_NAMES
          .filter(_cacheName => !['general', cacheName].includes(_cacheName))

        for (const _cacheName of remainingCacheNames) {
          const remainingCache = await cache.get(_cacheName)
          Object.assign(remainingCaches, remainingCache)
        }
        if (cacheName !== 'network') remainingCaches.woofiProVolumeHistory = await proHistory

        socketConnection.emit('send', { ...remainingCaches })
      } catch (error) {
        logger.error('socket cache fetch failed', {
          message: error.message,
          stack: error.stack,
        })
        socketConnection.emit('send', {})
      }
    })
  })
}

module.exports = { initializeSocket }

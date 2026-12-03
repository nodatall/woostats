const axios = require('axios')
const base58 = require('base-x')('123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz')
const nacl = require('tweetnacl')

module.exports = async function orderlyRequest({ path, params }) {
  const { ORDERLY_ACCOUNT_ID, ORDERLY_API_KEY, ORDERLY_API_SECRET } = process.env
  const encodedSecret = ORDERLY_API_SECRET?.split(':')[1]
  if (!ORDERLY_ACCOUNT_ID || !ORDERLY_API_KEY || !encodedSecret) {
    throw new Error('Orderly broker credentials are missing or incomplete')
  }

  const timestamp = Date.now().toString()
  const requestPath = `${path}?${new URLSearchParams(params)}`
  const seed = base58.decode(encodedSecret).slice(0, 32)
  const keyPair = nacl.sign.keyPair.fromSeed(seed)
  const signature = nacl.sign.detached(Buffer.from(`${timestamp}GET${requestPath}`), keyPair.secretKey)
  const signatureBase64 = Buffer.from(signature).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_')

  let response
  try {
    response = await axios.get(`https://api-evm.orderly.org${requestPath}`, {
      headers: {
        'orderly-timestamp': timestamp,
        'orderly-account-id': ORDERLY_ACCOUNT_ID,
        'orderly-key': ORDERLY_API_KEY,
        'orderly-signature': signatureBase64,
      },
      timeout: 15000,
    })
  } catch (error) {
    const status = error.response?.status || error.code || 'unknown error'
    const code = error.response?.data?.code
    throw new Error(`Orderly broker request failed (${status}${Number.isInteger(code) ? `, API code ${code}` : ''})`)
  }

  if (response.data?.success !== true) {
    const code = response.data?.code
    throw new Error(`Orderly broker request rejected${Number.isInteger(code) ? ` (API code ${code})` : ''}`)
  }
  return response.data
}

const Groq = require('groq-sdk')

let _client = null

function getGroqClient() {
  if (!process.env.GROQ_API_KEY) return null
  if (!_client) _client = new Groq({ apiKey: process.env.GROQ_API_KEY })
  return _client
}

module.exports = { getGroqClient }

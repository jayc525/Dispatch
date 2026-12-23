const { profiles } = require('../shared/simulation')

function fallback(message, ride, pickup, destination) {
  const hindi = /\b(kya|kitna|kitni|hai|ho|haan|kaha|kidhar|kab|bhai|yaar|aap|abhi|chalo|kahan|karna|rahe)\b/i.test(message)
  if (/thank|shukriya/i.test(message)) return 'Anytime!'
  if (/fare|price|cost|paise|kiraya/i.test(message))
    return hindi ? 'Fare Rs ' + ride.fare + ' hai.' : 'The fare is Rs ' + ride.fare + '.'
  if (ride.status === 'Arrived') return hindi ? pickup + ' ke gate pe hoon.' : "I'm at the gate at " + pickup + '.'
  if (ride.status === 'Riding') return hindi ? destination + ' ja rahe hain.' : "We're heading to " + destination + '.'
  return hindi ? pickup + ' aa raha hoon.' : 'On my way to ' + pickup + '!'
}

async function reply(message, ride, places, key = process.env.GROQ_API_KEY, request = fetch) {
  const pickup = places[ride.from][0], destination = places[ride.to][0]
  const driver = profiles[ride.driver]
  if (key && driver) {
    try {
      const response = await request('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        signal: AbortSignal.timeout(3500),
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: process.env.DISPATCH_CHAT_MODEL || 'llama-3.3-70b-versatile',
          max_completion_tokens: 70,
          messages: [
            { role: 'system', content: [
              'You are ' + driver.name + ', a simulated Bhopal driver. Personality: ' + driver.label,
              'Answer only ride questions in one casual sentence under 18 words. Match English or Roman Hinglish.',
              'Never claim to change a booking, request money or personal info, or invent an ETA.',
              'Pickup: ' + pickup + '. Destination: ' + destination + '. Fare INR ' + ride.fare + '. Status: ' + ride.status,
            ].join(' ') },
            { role: 'user', content: message },
          ],
        }),
      })
      if (response.ok) {
        const text = (await response.json()).choices?.[0]?.message?.content?.trim()
        if (text && text.length <= 180) return text
      }
    } catch {
      // Network failures and timeouts use the same local replies as offline demos.
    }
  }
  return fallback(message, ride, pickup, destination)
}
module.exports = { reply }

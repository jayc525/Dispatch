function report(e) {
  const code = e.errorCode || e.code || 'UNKNOWN'
  const reasons = {
    P1000: 'Authentication failed. Copy a fresh connection string from Neon.',
    P1001: 'Cannot reach Neon. Check internet, DNS and database availability.',
    P1002: 'Database timed out. Wait for Neon to wake up and retry.',
    P1003: 'Database does not exist. Check the selected Neon database.',
    P1010: 'Database access denied. Check the selected role.',
    P1011: 'TLS connection failed. Check the SSL settings.',
    P1012: 'Prisma configuration error. Regenerate the client.',
    P1013: 'Invalid database URL. Copy the complete URL without quotes.',
    P2024: 'Connection pool timeout. Retry with a direct Neon connection.',
    P2028: 'Transaction timed out or closed. Try a direct Neon connection.',
    P2010: 'SQL failed. Check the database schema and role permissions.',
    EADDRINUSE: 'Local port is occupied.',
    ERR_INVALID_URL: 'Invalid connection URL.',
  }
  const sql = e.meta?.code
  console.error(
    'Dispatch error',
    /^[A-Z0-9_]{1,24}$/.test(code) ? code : 'UNKNOWN',
    /^[A-Z0-9]{5}$/.test(sql) ? 'SQLSTATE ' + sql : '',
    reasons[code] || 'Startup or database operation failed.',
  )
}
module.exports = report

// Prisma interactive clients inherit this method: preserve its dynamic receiver.
export function trackFixtureThrottleKeys(db, ownedKeys) {
  const queryRaw = db.$queryRaw;
  db.$queryRaw = function (sql, ...values) {
    if (Array.isArray(sql) && sql[0].trim().startsWith('INSERT INTO app.auth_throttles')
      && typeof values[0] === 'string' && /^[0-9a-f]{64}$/.test(values[0])) {
      ownedKeys.add(values[0]);
    }
    return Reflect.apply(queryRaw, this, [sql, ...values]);
  };
}

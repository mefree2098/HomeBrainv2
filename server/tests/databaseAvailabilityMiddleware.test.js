const test = require('node:test');
const assert = require('node:assert/strict');

const databaseConfig = require('../config/database');
const { databaseAvailabilityGuard } = require('../middleware/databaseAvailability');

function createResponseRecorder() {
  return {
    statusCode: 200,
    payload: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(value) {
      this.payload = value;
      return this;
    }
  };
}

test('databaseAvailabilityGuard calls next when MongoDB is connected', (t) => {
  const originalIsDatabaseReady = databaseConfig.isDatabaseReady;

  t.after(() => {
    databaseConfig.isDatabaseReady = originalIsDatabaseReady;
  });

  databaseConfig.isDatabaseReady = () => true;

  let nextCalled = false;
  const res = createResponseRecorder();

  databaseAvailabilityGuard({}, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(res.payload, null);
});

test('databaseAvailabilityGuard returns 503 when MongoDB is unavailable', (t) => {
  const originalIsDatabaseReady = databaseConfig.isDatabaseReady;
  const originalGetDatabaseStateLabel = databaseConfig.getDatabaseStateLabel;

  t.after(() => {
    databaseConfig.isDatabaseReady = originalIsDatabaseReady;
    databaseConfig.getDatabaseStateLabel = originalGetDatabaseStateLabel;
  });

  databaseConfig.isDatabaseReady = () => false;
  databaseConfig.getDatabaseStateLabel = () => 'disconnected';

  let nextCalled = false;
  const res = createResponseRecorder();

  databaseAvailabilityGuard({}, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 503);
  assert.deepEqual(res.payload, {
    success: false,
    message: 'HomeBrain database is reconnecting. Please retry shortly.',
    database: {
      status: 'disconnected'
    }
  });
});

test('startup API requests share the first database connection and respect disconnected clients', async t => {
  const { createStartupDatabaseGuard } = require('../middleware/databaseAvailability');
  const connection = Promise.withResolvers();
  let ready = false;
  t.mock.method(databaseConfig, 'isDatabaseReady', () => ready);
  const guard = createStartupDatabaseGuard(connection.promise);
  let nextCalls = 0;
  const pending = [createResponseRecorder(), { destroyed: true }].map(res => guard({}, res, () => nextCalls++));
  assert.equal(nextCalls, 0);
  ready = true;
  connection.resolve();
  await Promise.all(pending);
  assert.equal(nextCalls, 1);
  ready = false;
  const res = createResponseRecorder();
  await guard({}, res, () => assert.fail());
  assert.equal(res.statusCode, 503);
});

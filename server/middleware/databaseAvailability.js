const databaseConfig = require('../config/database');

function databaseAvailabilityGuard(req, res, next) {
  if (databaseConfig.isDatabaseReady()) {
    return next();
  }

  return res.status(503).json({
    success: false,
    message: 'HomeBrain database is reconnecting. Please retry shortly.',
    database: {
      status: databaseConfig.getDatabaseStateLabel()
    }
  });
}

// Share a bounded first-connection wait across requests. Later database
// outages still use the normal reconnecting response immediately.
function createStartupDatabaseGuard(connection, timeoutMs = 8000) {
  let pending = true;
  let timer;
  const window = new Promise((resolve) => {
    const finish = () => {
      pending = false;
      clearTimeout(timer);
      resolve();
    };
    timer = setTimeout(finish, timeoutMs);
    timer.unref();
    connection.then(finish, finish);
  });
  return async (req, res, next) => {
    if (pending && !databaseConfig.isDatabaseReady()) await window;
    if (!res.destroyed) return databaseAvailabilityGuard(req, res, next);
  };
}

module.exports = {
  createStartupDatabaseGuard,
  databaseAvailabilityGuard
};

const fs = require('fs');
const path = require('path');

const CLUSTER_LOG_DIR = process.env.CLUSTER_LOG_DIR || '/var/log/cluster';
const SERVICE_NAME = process.env.SERVICE_NAME || 'microservice';
const POD_NAME = process.env.INSTANCE_ID || process.env.HOSTNAME || SERVICE_NAME;

function appendServiceLog(message) {
  try {
    if (!fs.existsSync(CLUSTER_LOG_DIR)) {
      fs.mkdirSync(CLUSTER_LOG_DIR, { recursive: true });
    }
    const line = `[${new Date().toISOString()}] [${SERVICE_NAME}] [${POD_NAME}] ${message}\n`;
    fs.appendFileSync(path.join(CLUSTER_LOG_DIR, 'services.log'), line, 'utf8');
  } catch (err) {
    // Do not crash service if shared volume is not mounted (e.g., standalone local dev)
  }
}

function buildMongoUri(defaultDbName) {
  if (process.env.MONGO_URI) return process.env.MONGO_URI;
  const base = process.env.MONGODB_URI_BASE;
  const dbName = process.env.DB_NAME || defaultDbName;
  if (!base) return `mongodb://localhost:27017/${dbName}`;
  const [uriWithoutQuery, query] = base.split('?');
  const cleanBase = uriWithoutQuery.replace(/\/+$/, '');
  return query ? `${cleanBase}/${dbName}?${query}` : `${cleanBase}/${dbName}`;
}

function requestLogMiddleware(req, res, next) {
  if (req.path === '/health') return next();
  const start = Date.now();
  res.on('finish', () => {
    const ms = Date.now() - start;
    appendServiceLog(`${req.method} ${req.originalUrl} -> ${res.statusCode} (${ms}ms)`);
  });
  next();
}

module.exports = { appendServiceLog, buildMongoUri, requestLogMiddleware, POD_NAME };

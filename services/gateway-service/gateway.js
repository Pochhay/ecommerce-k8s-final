require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const { createProxyMiddleware } = require('http-proxy-middleware');

const app = express();
app.use(cors());

const PORT = process.env.PORT || 8000;
const JWT_SECRET = process.env.JWT_SECRET || 'supersecretkey123';
const INSTANCE_ID = process.env.INSTANCE_ID || process.env.HOSTNAME || 'gateway-pod';
const SHARED_LOG_DIR = process.env.SHARED_LOG_DIR || '/shared-dir';
const CLUSTER_LOG_DIR = process.env.CLUSTER_LOG_DIR || '/var/log/cluster';

// -------------------------------------------------------------
// Kubernetes Shared Volume Logging (emptyDir + PersistentVolumeClaim)
// -------------------------------------------------------------
const ensureHtmlFile = (filePath, title, subtitle) => {
  if (!fs.existsSync(filePath)) {
    const header = [
      '<!DOCTYPE html><html><head><meta charset="utf-8">',
      `<title>${title}</title>`,
      '<style>body{font-family:monospace;background:#0f172a;color:#e2e8f0;padding:20px;}h1{color:#38bdf8;margin-bottom:4px;}p.sub{color:#94a3b8;margin-top:0;}pre{background:#1e293b;padding:8px 12px;border-radius:6px;margin:4px 0;white-space:pre-wrap;}</style>',
      '</head><body>',
      `<h1>${title}</h1>`,
      `<p class="sub">${subtitle}</p>`,
      ''
    ].join('\n');
    fs.writeFileSync(filePath, header, 'utf8');
  }
};

const writeSharedLogs = (line) => {
  const safeHtml = line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // 1. Same-Pod emptyDir shared volume (read by nginx-log-viewer sidecar at /usr/share/nginx/html/pod-logs)
  try {
    fs.mkdirSync(SHARED_LOG_DIR, { recursive: true });
    ensureHtmlFile(
      path.join(SHARED_LOG_DIR, 'index.html'),
      `Pod Shared Volume Logs (emptyDir) — ${INSTANCE_ID}`,
      'Written by gateway-container -> Served live by nginx-log-viewer sidecar container in the same Pod'
    );
    fs.appendFileSync(path.join(SHARED_LOG_DIR, 'pod.log'), line + '\n', 'utf8');
    fs.appendFileSync(path.join(SHARED_LOG_DIR, 'index.html'), `<pre>${safeHtml}</pre>\n`, 'utf8');
  } catch (err) {
    // Ignore when running outside Kubernetes without mounted volume
  }

  // 2. Cluster-wide PersistentVolumeClaim shared volume (read by nginx-log-viewer at /usr/share/nginx/html/logs)
  try {
    fs.mkdirSync(CLUSTER_LOG_DIR, { recursive: true });
    ensureHtmlFile(
      path.join(CLUSTER_LOG_DIR, 'index.html'),
      'E-Commerce Cluster Shared Logs (Kubernetes PVC)',
      'Shared across all Gateway & Microservice Pods | Raw files: <a style="color:#38bdf8" href="access.log">access.log</a> | <a style="color:#38bdf8" href="services.log">services.log</a>'
    );
    if (!fs.existsSync(path.join(CLUSTER_LOG_DIR, 'services.log'))) {
      fs.writeFileSync(path.join(CLUSTER_LOG_DIR, 'services.log'), '', 'utf8');
    }
    fs.appendFileSync(path.join(CLUSTER_LOG_DIR, 'access.log'), line + '\n', 'utf8');
    fs.appendFileSync(path.join(CLUSTER_LOG_DIR, 'index.html'), `<pre>${safeHtml}</pre>\n`, 'utf8');
  } catch (err) {
    // Ignore when running outside Kubernetes without mounted volume
  }
};

// Tag response with Kubernetes Pod name and log every request to shared volumes
app.use((req, res, next) => {
  res.setHeader('X-Gateway-Instance', INSTANCE_ID);
  const start = Date.now();
  res.on('finish', () => {
    if (req.path === '/health') return;
    const ms = Date.now() - start;
    const role = (req.user && req.user.role) ? req.user.role : 'Guest';
    const entry = `[${new Date().toISOString()}] [GATEWAY:${INSTANCE_ID}] [${role}] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${ms}ms)`;
    writeSharedLogs(entry);
  });
  next();
});

// -------------------------------------------------------------
// Centralized JWT Authentication & Header Sanitization
// -------------------------------------------------------------
const isPublicRoute = (req) => {
  const cleanPath = req.path.replace(/\/+$/, '') || '/';

  // 0. Root portal / discovery endpoint
  if (req.method === 'GET' && cleanPath === '/') return true;

  // 1. Health check endpoints
  if (cleanPath === '/health' || cleanPath.endsWith('/health')) return true;

  // 2. Authentication routes (Registration and Login)
  if (cleanPath.startsWith('/api/auth')) return true;

  // 3. Public catalog browsing
  if (req.method === 'GET' && cleanPath.startsWith('/api/products')) return true;

  // 4. Public review browsing
  if (req.method === 'GET' && cleanPath.startsWith('/api/reviews')) return true;

  // 5. Public stock status check
  if (req.method === 'GET' && /^\/api\/inventory\/[^/]+$/.test(cleanPath)) return true;

  return false;
};

const gatewayAuthMiddleware = (req, res, next) => {
  // Strip untrusted identity headers from external requests to prevent spoofing
  delete req.headers['x-user-id'];
  delete req.headers['x-user-role'];
  delete req.headers['x-user-email'];

  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    if (isPublicRoute(req)) {
      return next();
    }
    return res.status(401).json({ message: 'Access Denied: No Token Provided' });
  }

  try {
    const verified = jwt.verify(token, JWT_SECRET);
    req.user = verified;

    // RBAC: Check for Admin-only product creation
    const cleanPath = req.path.replace(/\/+$/, '') || '/';
    if (req.method === 'POST' && cleanPath === '/api/products' && verified.role !== 'Admin') {
      return res.status(403).json({ message: 'Access Denied: Unauthorized Role' });
    }

    // Set forwarded user identity headers for downstream microservices
    req.headers['x-user-id'] = String(verified.id || verified._id || '');
    req.headers['x-user-role'] = String(verified.role || 'Customer');
    req.headers['x-user-email'] = String(verified.email || '');

    next();
  } catch (err) {
    return res.status(400).json({ message: 'Invalid or Expired Token' });
  }
};

// Apply centralized JWT verification to all incoming requests
app.use(gatewayAuthMiddleware);

// Helper to inject identity headers into outgoing proxy requests
const injectUserHeaders = (proxyReq, req) => {
  if (req.user) {
    proxyReq.setHeader('x-user-id', String(req.user.id || req.user._id || ''));
    proxyReq.setHeader('x-user-role', String(req.user.role || 'Customer'));
    proxyReq.setHeader('x-user-email', String(req.user.email || ''));
  }
};

// Clean 502 error handler if a downstream microservice is unreachable
const handleProxyError = (err, req, res) => {
  console.error(`[API Gateway ${INSTANCE_ID}] Proxy error on ${req.originalUrl}:`, err.message);
  if (!res.headersSent) {
    res.status(502).json({
      error: 'Bad Gateway',
      message: `Downstream service unreachable: ${err.message}`,
      gatewayInstance: INSTANCE_ID
    });
  }
};

// -------------------------------------------------------------
// Downstream Microservice URLs (Kubernetes Internal ClusterIP DNS)
// -------------------------------------------------------------
const AUTH_SERVICE_URL = process.env.AUTH_SERVICE_URL || 'http://auth-service:8001';
const ORDER_SERVICE_URL = process.env.ORDER_SERVICE_URL || 'http://order-service:8002';
const PRODUCT_SERVICE_URL = process.env.PRODUCT_SERVICE_URL || 'http://product-service:8003';
const INVENTORY_SERVICE_URL = process.env.INVENTORY_SERVICE_URL || 'http://inventory-service:8004';
const CART_SERVICE_URL = process.env.CART_SERVICE_URL || 'http://cart-service:8005';
const REVIEW_SERVICE_URL = process.env.REVIEW_SERVICE_URL || 'http://review-service:8007';
const NOTIFICATION_SERVICE_URL = process.env.NOTIFICATION_SERVICE_URL || 'http://notification-service:8008';

// 1. Auth Service (ClusterIP Port 8001)
app.use('/api/auth', createProxyMiddleware({
  target: AUTH_SERVICE_URL,
  changeOrigin: true,
  pathRewrite: { '^/api/auth': '/api' },
  on: {
    proxyReq: injectUserHeaders,
    error: handleProxyError
  }
}));

// 2. Product Catalog Service (ClusterIP Port 8003 — K8s Service load balances across 2 Pods)
app.use('/api/products', createProxyMiddleware({
  target: PRODUCT_SERVICE_URL,
  changeOrigin: true,
  on: {
    proxyReq: injectUserHeaders,
    error: handleProxyError
  }
}));

// 3. Inventory Service (ClusterIP Port 8004)
app.use('/api/inventory', createProxyMiddleware({
  target: INVENTORY_SERVICE_URL,
  changeOrigin: true,
  on: {
    proxyReq: injectUserHeaders,
    error: handleProxyError
  }
}));

// 4. Cart Service (ClusterIP Port 8005)
app.use('/api/cart', createProxyMiddleware({
  target: CART_SERVICE_URL,
  changeOrigin: true,
  on: {
    proxyReq: injectUserHeaders,
    error: handleProxyError
  }
}));

// 5. Order Service (ClusterIP Port 8002)
app.use('/api/orders', createProxyMiddleware({
  target: ORDER_SERVICE_URL,
  changeOrigin: true,
  on: {
    proxyReq: injectUserHeaders,
    error: handleProxyError
  }
}));

// 6. Review & Rating Service (ClusterIP Port 8007)
app.use('/api/reviews', createProxyMiddleware({
  target: REVIEW_SERVICE_URL,
  changeOrigin: true,
  on: {
    proxyReq: injectUserHeaders,
    error: handleProxyError
  }
}));

// 7. Notification / Email Service (ClusterIP Port 8008)
app.use('/api/notifications', createProxyMiddleware({
  target: NOTIFICATION_SERVICE_URL,
  changeOrigin: true,
  on: {
    proxyReq: injectUserHeaders,
    error: handleProxyError
  }
}));

// Root Discovery Endpoint
app.get('/', (req, res) => {
  res.json({
    project: 'Cloud-Native E-Commerce Microservices on Kubernetes',
    course: 'CLD 376 - Cloud Native Development',
    gatewayPod: INSTANCE_ID,
    fanoutHost: 'aupp.com',
    endpoints: {
      health: '/health',
      auth: '/api/auth',
      products: '/api/products',
      inventory: '/api/inventory',
      cart: '/api/cart',
      orders: '/api/orders',
      reviews: '/api/reviews',
      notifications: '/api/notifications',
      clusterSharedLogs: '/logs/',
      podSharedLogs: '/pod-logs/'
    }
  });
});

// Gateway Health & Route Inspection
app.get('/health', (req, res) => {
  res.json({
    status: 'UP',
    service: 'api-gateway',
    instance: INSTANCE_ID,
    authOffloading: 'ENABLED',
    timestamp: new Date().toISOString(),
    routes: {
      auth: AUTH_SERVICE_URL,
      products: PRODUCT_SERVICE_URL,
      inventory: INVENTORY_SERVICE_URL,
      cart: CART_SERVICE_URL,
      orders: ORDER_SERVICE_URL,
      reviews: REVIEW_SERVICE_URL,
      notifications: NOTIFICATION_SERVICE_URL
    }
  });
});

app.listen(PORT, () => {
  const msg = `[${new Date().toISOString()}] [GATEWAY:${INSTANCE_ID}] Started API Gateway on port ${PORT}`;
  console.log(msg);
  writeSharedLogs(msg);
});

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const passport = require('./config/passport');
const prisma = require('./config/database');
const AuthUtils = require('./utils/auth');



// Import routes
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');

const app = express();
const PORT = process.env.PORT || 5000;

app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const ms = Date.now() - start;
    // Route templates keep OAuth codes, search strings and private record IDs out of access logs.
    console.log(JSON.stringify({
      timestamp: new Date().toISOString(), method: req.method,
      route: req.route?.path || 'unmatched', status: res.statusCode, durationMs: ms
    }));
  });
  next();
});


// Security middleware
app.use(helmet({
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: "cross-origin" }
}));

// CORS configuration
app.use(cors({
  origin: function (origin, callback) {
    const allowedOrigins = [
      process.env.CLIENT_URL,
      'http://localhost:3000',
      'http://localhost:3001',
      'http://127.0.0.1:3000'
    ].filter(Boolean);
    
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
}));

app.use((req, res, next) => {
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  next();
});

// Body parsing middleware
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

// Passport middleware
app.use(passport.initialize());

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    success: true,
    message: 'Server is running',
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV
  });
});

// API routes
app.use('/api/auth', authRoutes);
const tracker = require('./routes/tracker');
app.use('/api/users', tracker.audit, userRoutes);
app.use('/api/tracker', tracker);
const { authenticate } = require('./middleware/auth');
app.use('/api/library', authenticate, require('./library'));
app.use('/api/resumes', authenticate, require('./resumes'));
app.use('/api/applications', authenticate, require('./applications'));
app.use('/api/schedule', authenticate, require('./schedule'));
app.use('/api/organizer', authenticate, require('./organizer'));
app.use('/api/mail', authenticate, require('./mail'));
app.use('/api/assistant', authenticate, require('./assistant'));
app.use('/api/account', authenticate, require('./account'));

// Welcome route
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'Welcome to the Authentication API',
    version: '1.0.0',
    documentation: '/api/docs'
  });
});

// 404 handler
// app.all('/*', (req, res) => {
//   res.status(404).json({
//     success: false,
//     message: 'Route not found',
//     path: req.originalUrl
//   });
// });

// Global error handler
app.use((error, req, res, next) => {
  console.error('Request failed', error.name, error.status || 500);

  // Prisma errors
  if (error.code === 'P2002') {
    return res.status(400).json({
      success: false,
      message: 'A record with this information already exists',
      field: error.meta?.target?.[0] || 'unknown'
    });
  }

  if (error.code === 'P2025') {
    return res.status(404).json({
      success: false,
      message: 'Record not found'
    });
  }

  // JWT errors
  if (error.name === 'JsonWebTokenError') {
    return res.status(401).json({
      success: false,
      message: 'Invalid token'
    });
  }

  if (error.name === 'TokenExpiredError') {
    return res.status(401).json({
      success: false,
      message: 'Token expired'
    });
  }

  // CORS errors
  if (error.message === 'Not allowed by CORS') {
    return res.status(403).json({
      success: false,
      message: 'CORS policy violation'
    });
  }

  // Validation errors
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({
      success: false,
      message: 'Invalid JSON payload'
    });
  }

  // Rate limit errors
  if (error.status === 429) {
    return res.status(429).json({
      success: false,
      message: 'Too many requests, please try again later'
    });
  }

  // Default error response
  res.status(error.status || 500).json({
    success: false,
    message: error.status >= 400 && error.status < 500 ? error.message : 'Internal server error'
  });
});

// Cleanup function
const cleanup = async () => {
  console.log('Cleaning up expired refresh tokens...');
  try {
    await AuthUtils.cleanExpiredTokens();
    console.log('Cleanup completed');
  } catch (error) {
    console.error('Cleanup failed:', error);
  }
};

if (require.main === module) {
  cleanup();
  const timer = setInterval(cleanup, 3600000);
  const server = app.listen(PORT, () => console.log('Jobify listening on port', PORT));
  for (const signal of ['SIGTERM','SIGINT']) process.once(signal, () => {
    clearInterval(timer);
    server.close(async () => { await prisma.$disconnect(); process.exit(0); });
  });
}
module.exports = app;

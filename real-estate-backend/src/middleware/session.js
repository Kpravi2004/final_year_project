const session = require('express-session');

// For development, use memory store. In production, use Redis.
const sessionMiddleware = session({
    secret: process.env.SESSION_SECRET || 'patta-secret',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 10 * 60 * 1000 } // 10 minutes
});

module.exports = sessionMiddleware;
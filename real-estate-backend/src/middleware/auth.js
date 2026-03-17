const jwt = require('jsonwebtoken');
const db = require('../config/database');

module.exports = async (req, res, next) => {
    try {
        const token = req.header('Authorization')?.replace('Bearer ', '');
        if (!token) throw new Error();
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await db.query('SELECT id, name, email, role FROM users WHERE id = $1', [decoded.id]);
        if (!user.rows.length) throw new Error();
        req.user = user.rows[0];
        next();
    } catch (err) {
        res.status(401).json({ error: 'Please authenticate' });
    }
};
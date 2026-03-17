//
const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const admin = require('../middleware/admin');
const modelTraining = require('../services/modelTrainingService');
const db = require('../config/database');

// All admin routes require auth + admin role
router.use(auth, admin);

router.get('/pending-properties', async (req, res) => {
    const props = await db.query(`
        SELECT p.*, u.name as owner_name
        FROM properties p
        JOIN users u ON p.owner_id = u.id
        WHERE p.status_id = (SELECT id FROM property_status WHERE status='pending')
        ORDER BY p.created_at
    `);
    res.json(props.rows);
});

router.post('/verify/:id', async (req, res) => {
    const { id } = req.params;
    const { approved, comments } = req.body; // approved = true/false
    const status = approved ? 'approved' : 'rejected';
    await db.query(
        'UPDATE properties SET status_id = (SELECT id FROM property_status WHERE status=$1), verified_at=CURRENT_TIMESTAMP, verified_by=$2 WHERE id=$3',
        [status, req.user.id, id]
    );
    // Optionally log verification
    res.json({ message: `Property ${status}` });
});

router.post('/train-models', async (req, res) => {
    const results = await modelTraining.trainAll();
    res.json(results);
});

router.get('/model-metrics', async (req, res) => {
    const metrics = await modelTraining.getMetrics();
    res.json(metrics);
});

module.exports = router;

//
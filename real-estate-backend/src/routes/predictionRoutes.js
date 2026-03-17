const express = require('express');
const router = express.Router();
const predictionController = require('../controllers/predictionController');
const amenityService = require('../services/amenityService'); // <-- Import the service

/**
 * @route   POST /api/predict
 * @desc    Predict price using user‑provided features (and optional coordinates)
 * @access  Public
 */
router.post('/', predictionController.predictFromFeatures);

/**
 * @route   GET /api/predict/factors/:land_type_id
 * @desc    Get all prediction factors (with possible values) for a land type
 * @access  Public
 */
router.get('/factors/:land_type_id', predictionController.getFactors);

/**
 * @route   GET /api/predict/amenities
 * @desc    Fetch nearby amenities for given coordinates
 * @access  Public
 */
router.get('/amenities', async (req, res) => {
    try {
        const { lat, lng } = req.query;
        if (!lat || !lng) {
            return res.status(400).json({ error: 'lat and lng query parameters are required' });
        }
        const amenities = await amenityService.fetchAmenities(parseFloat(lat), parseFloat(lng));
        res.json(amenities);
    } catch (error) {
        console.error('Amenities fetch error:', error);
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
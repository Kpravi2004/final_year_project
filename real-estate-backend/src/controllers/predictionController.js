const db = require('../config/database');
const predictionService = require('../services/predictionService');
const amenityService = require('../services/amenityService');

/**
 * POST /api/predict
 * Predict price using user‑provided features and optional coordinates
 */
exports.predictFromFeatures = async (req, res) => {
    try {
        const { land_type_id, lat, lng, ...features } = req.body;

        if (!land_type_id) {
            return res.status(400).json({ error: 'land_type_id is required' });
        }

        // If coordinates are provided, fetch live amenities
        let amenities = {};
        if (lat && lng) {
            amenities = await amenityService.fetchAmenities(parseFloat(lat), parseFloat(lng));
        }

        // Call the prediction service
        const predictedPrice = await predictionService.predictPrice(
            land_type_id,
            features,
            amenities
        );

        res.json({
            land_type_id,
            predicted_price: predictedPrice,
            amenities_used: amenities // optional, for debugging
        });
    } catch (error) {
        console.error('Prediction error:', error);
        res.status(500).json({ error: error.message });
    }
};

/**
 * GET /api/predict/factors/:land_type_id
 * Return all prediction factors for a given land type
 */
exports.getFactors = async (req, res) => {
    try {
        const { land_type_id } = req.params;

        const result = await db.query(
            `SELECT factor_name, factor_type, possible_values, is_required, display_order
             FROM prediction_factors
             WHERE land_type_id = $1
             ORDER BY display_order, id`,
            [land_type_id]
        );

        res.json(result.rows);
    } catch (error) {
        console.error('Error fetching factors:', error);
        res.status(500).json({ error: error.message });
    }
};
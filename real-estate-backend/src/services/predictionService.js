const MLR = require('ml-regression-multivariate-linear');
const db = require('../config/database');

class PredictionService {
    /**
     * Train a new model for a given land type using approved properties
     * @param {number} landTypeId - 1 (Agricultural) or 2 (Residential)
     * @returns {object} Training results (R², data count, etc.)
     */
    async trainModel(landTypeId) {
        // 1. Fetch training data – approved properties with a price
        const dataQuery = `
            SELECT p.*, ph.price as hist_price
            FROM properties p
            LEFT JOIN price_history ph ON p.id = ph.property_id
            WHERE p.land_type_id = $1
              AND p.status_id = (SELECT id FROM property_status WHERE status='approved')
              AND (p.price IS NOT NULL OR ph.price IS NOT NULL)
              AND p.location IS NOT NULL
            LIMIT 1000
        `;
        const data = await db.query(dataQuery, [landTypeId]);

        if (data.rows.length < 2) {
            throw new Error(`Not enough training data (only ${data.rows.length} properties)`);
        }

        // 2. Get the list of prediction factors for this land type (in correct order)
        const factors = await db.query(
            'SELECT factor_name, factor_type FROM prediction_factors WHERE land_type_id = $1 ORDER BY display_order, id',
            [landTypeId]
        );
        const factorNames = factors.rows.map(f => f.factor_name);

        // 3. Build feature matrix (X) and target vector (y)
        const X = [];
        const y = [];

        for (const prop of data.rows) {
            const features = prop.features || {};
            const vector = [];

            for (const f of factors.rows) {
                let val = features[f.factor_name];
                if (val == null) {
                    val = this._defaultForType(f.factor_type);
                }

                if (f.factor_type === 'boolean') {
                    val = val ? 1 : 0;
                } else if (f.factor_type === 'categorical') {
                    // Simple encoding – you may want to store a mapping table
                    const possible = await this._getPossibleValues(landTypeId, f.factor_name);
                    val = possible.indexOf(val);
                    if (val === -1) val = 0;
                }

                vector.push(parseFloat(val));
            }

            // Add location‑based columns from the property table
            // (These are part of the factors list, so they must be appended in the same order)
            if (factorNames.includes('distance_to_city_center_km')) {
                vector.push(prop.distance_to_city_center || 0);
            }
            if (factorNames.includes('schools_1km_count')) {
                vector.push(prop.schools_1km_count || 0);
            }
            if (factorNames.includes('hospitals_1km_count')) {
                vector.push(prop.hospitals_1km_count || 0);
            }
            if (factorNames.includes('bus_stops_1km_count')) {
                vector.push(prop.bus_stops_1km_count || 0);
            }

            X.push(vector);
            const price = prop.price || prop.hist_price;
            y.push([parseFloat(price)]);
        }

        // 4. Normalize features (z‑score) and store statistics
        const featureStats = {};
        const Xnorm = [];

        for (let i = 0; i < X[0].length; i++) {
            const values = X.map(row => row[i]);
            const mean = this._mean(values);
            const std = this._std(values, mean) || 1; // avoid division by zero
            featureStats[`feature_${i}_mean`] = mean;
            featureStats[`feature_${i}_std`] = std;
        }

        for (const row of X) {
            const normRow = row.map((val, i) =>
                (val - featureStats[`feature_${i}_mean`]) / featureStats[`feature_${i}_std`]
            );
            Xnorm.push(normRow);
        }

        // 5. Normalize target prices
        const prices = y.map(p => p[0]);
        const priceMean = this._mean(prices);
        const priceStd = this._std(prices, priceMean) || 1;
        const ynorm = prices.map(p => [(p - priceMean) / priceStd]);

        // 6. Train the model
        const regression = new MLR(Xnorm, ynorm);
        const modelJSON = regression.toJSON();

        // 7. Calculate R² on the original scale
        const predsNorm = regression.predict(Xnorm).map(p => p[0]);
        const preds = predsNorm.map(p => p * priceStd + priceMean);
        const ssRes = prices.reduce((sum, p, i) => sum + Math.pow(p - preds[i], 2), 0);
        const ssTot = prices.reduce((sum, p) => sum + Math.pow(p - priceMean, 2), 0);
        const r2 = 1 - ssRes / ssTot;

        // 8. Save the model to the database
        const stats = {
            price_mean: priceMean,
            price_std: priceStd,
            ...featureStats
        };

        await db.query(
            `INSERT INTO trained_models
                (land_type_id, model_data, feature_names, stats, r2_score, training_data_count)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (land_type_id) DO UPDATE
             SET model_data = EXCLUDED.model_data,
                 feature_names = EXCLUDED.feature_names,
                 stats = EXCLUDED.stats,
                 r2_score = EXCLUDED.r2_score,
                 training_data_count = EXCLUDED.training_data_count,
                 trained_at = CURRENT_TIMESTAMP`,
            [
                landTypeId,
                JSON.stringify(modelJSON),
                factorNames,
                JSON.stringify(stats),
                r2,
                data.rows.length
            ]
        );

        return { success: true, r2, count: data.rows.length };
    }

    /**
     * Predict price for given land type, user features, and amenities
     * @param {number} landTypeId - 1 or 2
     * @param {object} userFeatures - Key‑value pairs of feature values (from form)
     * @param {object} amenities - Output from amenityService.fetchAmenities()
     * @returns {number} Predicted price in INR
     */
    async predictPrice(landTypeId, userFeatures, amenities = {}) {
        // 1. Load the trained model
        const modelRow = await db.query(
            'SELECT model_data, feature_names, stats FROM trained_models WHERE land_type_id = $1',
            [landTypeId]
        );
        if (!modelRow.rows.length) {
            throw new Error('No trained model found for this land type');
        }
        const model = MLR.load(modelRow.rows[0].model_data);
        const featureNames = modelRow.rows[0].feature_names;
        const stats = modelRow.rows[0].stats;

        // 2. Get factor definitions (for proper encoding)
        const factors = await db.query(
            'SELECT factor_name, factor_type FROM prediction_factors WHERE land_type_id = $1 ORDER BY display_order, id',
            [landTypeId]
        );
        const factorMap = Object.fromEntries(factors.rows.map(f => [f.factor_name, f.factor_type]));

        // 3. Build the feature vector in the correct order
        const vector = [];
        for (const name of featureNames) {
            let val;

            // Value precedence: userFeatures > amenities > default 0
            if (userFeatures.hasOwnProperty(name)) {
                val = userFeatures[name];
            } else if (amenities.hasOwnProperty(name)) {
                val = amenities[name];
            } else if (name === 'distance_to_city_center_km') {
                val = amenities.city_center_distance_km || 0;
            } else if (name === 'schools_1km_count') {
                val = amenities.amenities?.['education.school']?.count_1km || 0;
            } else if (name === 'hospitals_1km_count') {
                val = amenities.amenities?.['healthcare.hospital']?.count_1km || 0;
            } else if (name === 'bus_stops_1km_count') {
                val = amenities.amenities?.['public_transport.bus_stop']?.count_1km || 0;
            } else {
                val = 0;
            }

            const type = factorMap[name] || 'numeric';
            if (type === 'boolean') {
                val = val ? 1 : 0;
            } else if (type === 'categorical') {
                const possible = await this._getPossibleValues(landTypeId, name);
                val = possible.indexOf(val);
                if (val === -1) val = 0;
            }

            vector.push(parseFloat(val));
        }

        // 4. Normalize the vector using stored stats
        const normVector = vector.map((val, i) => {
            const mean = stats[`feature_${i}_mean`] || 0;
            const std = stats[`feature_${i}_std`] || 1;
            return (val - mean) / std;
        });

        // 5. Predict and denormalize
        const normPred = model.predict([normVector])[0][0];
        const price = normPred * stats.price_std + stats.price_mean;

        return Math.round(price);
    }

    // --- Private helpers -------------------------------------------------

    async _getPossibleValues(landTypeId, factorName) {
        const res = await db.query(
            'SELECT possible_values FROM prediction_factors WHERE land_type_id = $1 AND factor_name = $2',
            [landTypeId, factorName]
        );
        return res.rows[0]?.possible_values || [];
    }

    _defaultForType(type) {
        if (type === 'boolean') return false;
        if (type === 'categorical') return '';
        return 0;
    }

    _mean(arr) {
        return arr.reduce((a, b) => a + b, 0) / arr.length;
    }

    _std(arr, mean) {
        if (arr.length < 2) return 0;
        const sqDiff = arr.map(v => Math.pow(v - mean, 2));
        return Math.sqrt(this._mean(sqDiff));
    }
}

module.exports = new PredictionService();
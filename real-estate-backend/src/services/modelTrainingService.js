const predictionService = require('./predictionService');
const db = require('../config/database');

class ModelTrainingService {
    async trainAll() {
        const landTypes = await db.query('SELECT id FROM land_types');
        const results = [];
        for (const lt of landTypes.rows) {
            try {
                const res = await predictionService.trainModel(lt.id);
                results.push({ landTypeId: lt.id, ...res });
            } catch (err) {
                results.push({ landTypeId: lt.id, error: err.message });
            }
        }
        return results;
    }

    async getMetrics(landTypeId = null) {
        let query = `
            SELECT tm.land_type_id, lt.name, tm.r2_score, tm.training_data_count, tm.trained_at
            FROM trained_models tm
            JOIN land_types lt ON tm.land_type_id = lt.id
        `;
        const params = [];
        if (landTypeId) {
            query += ' WHERE tm.land_type_id = $1';
            params.push(landTypeId);
        }
        const res = await db.query(query, params);
        return res.rows;
    }
}

module.exports = new ModelTrainingService();
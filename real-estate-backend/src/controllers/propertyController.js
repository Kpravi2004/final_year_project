const db = require('../config/database');
const amenityService = require('../services/amenityService');
const predictionService = require('../services/predictionService');

exports.getProperties = async (req, res) => {
    try {
        const { land_type_id, city, district, min_price, max_price, page = 1, limit = 20 } = req.query;
        let query = `
            SELECT p.*, u.name as owner_name,
                (SELECT url FROM media WHERE property_id = p.id AND is_primary = true LIMIT 1) as primary_image
            FROM properties p
            JOIN users u ON p.owner_id = u.id
            WHERE p.status_id = (SELECT id FROM property_status WHERE status='approved')
        `;
        const values = [];
        let idx = 1;
        if (land_type_id) {
            query += ` AND p.land_type_id = $${idx++}`;
            values.push(land_type_id);
        }
        if (city) {
            query += ` AND p.city ILIKE $${idx++}`;
            values.push(`%${city}%`);
        }
        if (district) {
            query += ` AND p.district ILIKE $${idx++}`;
            values.push(`%${district}%`);
        }
        if (min_price) {
            query += ` AND p.price >= $${idx++}`;
            values.push(min_price);
        }
        if (max_price) {
            query += ` AND p.price <= $${idx++}`;
            values.push(max_price);
        }
        const offset = (page - 1) * limit;
        query += ` ORDER BY p.created_at DESC LIMIT $${idx++} OFFSET $${idx++}`;
        values.push(limit, offset);

        const result = await db.query(query, values);
        const count = await db.query('SELECT COUNT(*) FROM properties WHERE status_id = (SELECT id FROM property_status WHERE status=\'approved\')');
        res.json({
            properties: result.rows,
            pagination: {
                page: parseInt(page),
                limit: parseInt(limit),
                total: parseInt(count.rows[0].count)
            }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.getProperty = async (req, res) => {
    try {
        const { id } = req.params;
        const prop = await db.query(`
            SELECT p.*, u.name as owner_name, u.email, u.phone,
                (SELECT json_agg(row_to_json(m)) FROM (SELECT id, url, type, is_primary FROM media WHERE property_id = p.id) m) as media
            FROM properties p
            JOIN users u ON p.owner_id = u.id
            WHERE p.id = $1
        `, [id]);
        if (!prop.rows.length) return res.status(404).json({ error: 'Not found' });
        res.json(prop.rows[0]);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.createProperty = async (req, res) => {
    const client = await db.pool.connect();
    try {
        await client.query('BEGIN');
        const { title, description, land_type_id, area, address, city, district, features, patta_number, survey_number, village, taluk, price } = req.body;
        const owner_id = req.user.id; // from auth middleware
        const result = await client.query(`
            INSERT INTO properties (title, description, land_type_id, owner_id, status_id, area, address, city, district, features, patta_number, survey_number, village, taluk, price, created_at, updated_at)
            VALUES ($1, $2, $3, $4, 1, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            RETURNING id
        `, [title, description, land_type_id, owner_id, area, address, city, district, JSON.stringify(features), patta_number, survey_number, village, taluk, price]);

        const propertyId = result.rows[0].id;

        // Handle file uploads (if any) – you'd integrate multer
        // For simplicity, we skip media handling here.

        await client.query('COMMIT');
        res.status(201).json({ propertyId, message: 'Property submitted for verification' });
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(500).json({ error: err.message });
    } finally {
        client.release();
    }
};

exports.predictForProperty = async (req, res) => {
    try {
        const { id } = req.params;
        const { overrideFeatures } = req.body;

        // Get property details
        const prop = await db.query('SELECT * FROM properties WHERE id = $1', [id]);
        if (!prop.rows.length) return res.status(404).json({ error: 'Property not found' });

        const property = prop.rows[0];

        // If property has coordinates, fetch live amenities; otherwise use stored values
        let amenities = {};
        if (property.location) {
            const { x: lng, y: lat } = property.location; // PostGIS returns as {x,y}
            amenities = await amenityService.fetchAmenities(lat, lng);
        } else {
            // Use stored values
            amenities = {
                city_center_distance_km: property.distance_to_city_center,
                amenities: {
                    'education.school': { count_1km: property.schools_1km_count },
                    'healthcare.hospital': { count_1km: property.hospitals_1km_count },
                    'public_transport.bus_stop': { count_1km: property.bus_stops_1km_count }
                }
            };
        }

        // Merge property features with user overrides
        const features = { ...property.features, ...overrideFeatures };

        const predictedPrice = await predictionService.predictPrice(
            property.land_type_id,
            features,
            amenities
        );

        res.json({ property_id: id, predicted_price: predictedPrice });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.getAmenities = async (req, res) => {
    try {
        const { id } = req.params;
        const { lat, lng } = req.query;

        let propertyId = id;
        let latitude = lat ? parseFloat(lat) : null;
        let longitude = lng ? parseFloat(lng) : null;

        if (!latitude || !longitude) {
            // Get from property location
            const prop = await db.query('SELECT ST_X(location) as lng, ST_Y(location) as lat FROM properties WHERE id = $1', [propertyId]);
            if (!prop.rows.length || !prop.rows[0].lat) {
                return res.status(400).json({ error: 'No coordinates available' });
            }
            latitude = prop.rows[0].lat;
            longitude = prop.rows[0].lng;
        }

        const amenities = await amenityService.fetchAmenities(latitude, longitude);
        res.json(amenities);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};
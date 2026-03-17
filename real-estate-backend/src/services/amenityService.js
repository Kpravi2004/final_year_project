const axios = require('axios');

class AmenityService {
    async fetchAmenities(lat, lng, radius = 5000) {
        // Each group: logical key -> array of possible category strings to try
        const categoryGroups = [
            { key: 'healthcare.hospital', names: ['healthcare.hospital'] },
            { key: 'education.school', names: ['education.school'] },
            { key: 'public_transport.bus', names: ['public_transport.bus', 'public_transport.bus_stop', 'public_transport.bus_station'] },
            { key: 'public_transport.railway', names: ['public_transport.railway', 'public_transport.railway_station'] },
            { key: 'commercial.supermarket', names: ['commercial.supermarket'] },
            { key: 'catering.restaurant', names: ['catering.restaurant'] }
        ];

        const amenities = {};

        for (const group of categoryGroups) {
            let lastError = null;
            let items = [];

            for (const catName of group.names) {
                const url = `https://api.geoapify.com/v2/places?categories=${catName}&filter=circle:${lng},${lat},${radius}&bias=proximity:${lng},${lat}&apiKey=${process.env.GEOAPIFY_API_KEY}&limit=100`;

                try {
                    const response = await axios.get(url);
                    const features = response.data.features || [];

                    items = features
                        .map(f => {
                            const featureLat = f.geometry.coordinates[1];
                            const featureLng = f.geometry.coordinates[0];
                            const distanceKm = this._haversine(lat, lng, featureLat, featureLng);
                            const distanceM = distanceKm * 1000;
                            return {
                                name: f.properties.name || 'Unknown',
                                distance: distanceM,
                                lat: featureLat,
                                lng: featureLng
                            };
                        })
                        .sort((a, b) => a.distance - b.distance);

                    // Success – break out of inner loop
                    break;
                } catch (error) {
                    lastError = error;
                    console.warn(`Category ${catName} failed:`, error.message);
                }
            }

            if (lastError && items.length === 0) {
                console.error(`All attempts failed for ${group.key}:`, lastError.message);
            }

            amenities[group.key] = {
                count_500m: items.filter(i => i.distance <= 500).length,
                count_1km: items.filter(i => i.distance <= 1000).length,
                count_2km: items.filter(i => i.distance <= 2000).length,
                nearest_distance: items.length > 0 ? items[0].distance : null,
                nearest_name: items.length > 0 ? items[0].name : null
            };
        }

        // City center distance (unchanged)
        const cityCenters = {
            'Tirunelveli': { lat: 8.7139, lng: 77.7567 },
            'Madurai': { lat: 9.9252, lng: 78.1198 },
            'Coimbatore': { lat: 11.0168, lng: 76.9558 },
            'Kanyakumari': { lat: 8.0784, lng: 77.5411 },
            'Thoothukkudi': { lat: 8.7642, lng: 78.1348 },
            'Tenkasi': { lat: 8.9590, lng: 77.3153 },
            'Virudhunagar': { lat: 9.5680, lng: 77.9624 },
            'Ramanathapuram': { lat: 9.3636, lng: 78.8395 },
            'Sivagangai': { lat: 9.8470, lng: 78.4859 },
            'Dindigul': { lat: 10.3673, lng: 77.9803 },
            'Theni': { lat: 10.0105, lng: 77.4767 },
            'Kanniyakumari': { lat: 8.0883, lng: 77.5385 }
        };
        let minDist = Infinity;
        for (const coord of Object.values(cityCenters)) {
            const dist = this._haversine(lat, lng, coord.lat, coord.lng);
            if (dist < minDist) minDist = dist;
        }
        const cityCenterDist = Math.round(minDist * 100) / 100;

        return {
            city_center_distance_km: cityCenterDist,
            amenities
        };
    }

    _haversine(lat1, lon1, lat2, lon2) {
        const R = 6371;
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLon = (lon2 - lon1) * Math.PI / 180;
        const a =
            Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c;
    }

    async updatePropertyWithAmenities(propertyId, lat, lng) {
        const amenities = await this.fetchAmenities(lat, lng);
        const db = require('../config/database');

        const query = `
            UPDATE properties
            SET
                location = ST_SetSRID(ST_MakePoint($1, $2), 4326),
                distance_to_city_center = $3,
                schools_1km_count = $4,
                hospitals_1km_count = $5,
                bus_stops_1km_count = $6,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = $7
        `;
        const values = [
            lng, lat,
            amenities.city_center_distance_km,
            amenities.amenities['education.school']?.count_1km || 0,
            amenities.amenities['healthcare.hospital']?.count_1km || 0,
            (amenities.amenities['public_transport.bus']?.count_1km || 0) + 
            (amenities.amenities['public_transport.railway']?.count_1km || 0), // combine bus and rail for bus_stops_1km_count
            propertyId
        ];
        await db.query(query, values);
        return amenities;
    }
}

module.exports = new AmenityService();
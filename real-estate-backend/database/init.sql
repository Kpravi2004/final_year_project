-- Enable PostGIS
CREATE EXTENSION IF NOT EXISTS postgis;

-- Users
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    phone VARCHAR(20),
    role VARCHAR(20) DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Land types (only Agricultural and Residential)
CREATE TABLE land_types (
    id SERIAL PRIMARY KEY,
    name VARCHAR(50) UNIQUE NOT NULL,
    description TEXT
);
INSERT INTO land_types (name, description) VALUES 
('Agricultural', 'Farm land, plantations, agricultural plots'),
('Residential', 'House plots, residential layouts');

-- Property status
CREATE TABLE property_status (
    id SERIAL PRIMARY KEY,
    status VARCHAR(20) UNIQUE NOT NULL
);
INSERT INTO property_status (status) VALUES ('pending'), ('approved'), ('rejected'), ('sold');

-- Properties table with PostGIS point
CREATE TABLE properties (
    id SERIAL PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    description TEXT,
    land_type_id INTEGER REFERENCES land_types(id),
    owner_id INTEGER REFERENCES users(id),
    status_id INTEGER REFERENCES property_status(id) DEFAULT 1,
    price DECIMAL(12,2),
    area DECIMAL(10,2),        -- in acres or cents (interpreted based on land type)
    address TEXT,
    city VARCHAR(100),
    district VARCHAR(100),
    location GEOMETRY(POINT, 4326),
    features JSONB,             -- dynamic fields (soil_type, water_available, etc.)
    -- Auto‑calculated from coordinates
    distance_to_city_center DECIMAL(10,2),
    schools_1km_count INTEGER DEFAULT 0,
    hospitals_1km_count INTEGER DEFAULT 0,
    bus_stops_1km_count INTEGER DEFAULT 0,
    -- Verification fields
    patta_number VARCHAR(50),
    survey_number VARCHAR(50),
    village VARCHAR(100),
    taluk VARCHAR(100),
    verified_at TIMESTAMP,
    verified_by INTEGER REFERENCES users(id),
    fmb_sketch_url TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_properties_location ON properties USING GIST(location);
CREATE INDEX idx_properties_land_type ON properties(land_type_id);
CREATE INDEX idx_properties_status ON properties(status_id);

-- Media (images, videos, documents)
CREATE TABLE media (
    id SERIAL PRIMARY KEY,
    property_id INTEGER REFERENCES properties(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    type VARCHAR(10) CHECK (type IN ('image', 'video', 'document')),
    is_primary BOOLEAN DEFAULT false,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Price history
CREATE TABLE price_history (
    id SERIAL PRIMARY KEY,
    property_id INTEGER REFERENCES properties(id) ON DELETE CASCADE,
    price DECIMAL(12,2) NOT NULL,
    recorded_date DATE NOT NULL,
    source VARCHAR(50) DEFAULT 'user_input',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Prediction factors per land type
CREATE TABLE prediction_factors (
    id SERIAL PRIMARY KEY,
    land_type_id INTEGER REFERENCES land_types(id),
    factor_name VARCHAR(100) NOT NULL,
    factor_type VARCHAR(20) CHECK (factor_type IN ('numeric', 'categorical', 'boolean')),
    possible_values JSONB,          -- for categorical: ["red","black","sandy"]
    is_required BOOLEAN DEFAULT true,
    display_order INTEGER DEFAULT 0,
    UNIQUE(land_type_id, factor_name)
);

-- Insert factors for Agricultural (land_type_id = 1)
INSERT INTO prediction_factors (land_type_id, factor_name, factor_type, possible_values, display_order) VALUES
(1, 'area_acres', 'numeric', NULL, 1),
(1, 'soil_type', 'categorical', '["black","red","sandy","loamy","clay"]', 2),
(1, 'water_available', 'boolean', NULL, 3),
(1, 'irrigation_type', 'categorical', '["canal","borewell","well","rainfed","drip"]', 4),
(1, 'electricity_available', 'boolean', NULL, 5),
(1, 'tree_type', 'categorical', '["coconut","mango","none","mixed"]', 6),
(1, 'tree_stage', 'categorical', '["none","young","half_grown","full_grown"]', 7),
(1, 'distance_to_road_km', 'numeric', NULL, 8),
(1, 'distance_to_market_km', 'numeric', NULL, 9);

-- Insert factors for Residential (land_type_id = 2)
INSERT INTO prediction_factors (land_type_id, factor_name, factor_type, possible_values, display_order) VALUES
(2, 'area_cents', 'numeric', NULL, 1),
(2, 'plot_shape', 'categorical', '["regular","irregular","corner"]', 2),
(2, 'road_width_feet', 'numeric', NULL, 3),
(2, 'facing', 'categorical', '["north","south","east","west"]', 4),
(2, 'water_connection', 'boolean', NULL, 5),
(2, 'electricity_connection', 'boolean', NULL, 6),
(2, 'approval_status', 'categorical', '["approved","unapproved","dtcp","cmda"]', 7),
(2, 'distance_to_city_center_km', 'numeric', NULL, 8),
(2, 'distance_to_bus_stop_km', 'numeric', NULL, 9),
(2, 'distance_to_railway_km', 'numeric', NULL, 10),
(2, 'distance_to_hospital_km', 'numeric', NULL, 11),
(2, 'distance_to_school_km', 'numeric', NULL, 12),
(2, 'schools_1km_count', 'numeric', NULL, 13),
(2, 'hospitals_1km_count', 'numeric', NULL, 14);

-- Trained models (store as JSON)
CREATE TABLE trained_models (
    id SERIAL PRIMARY KEY,
    land_type_id INTEGER REFERENCES land_types(id) UNIQUE,
    model_data JSONB NOT NULL,
    feature_names TEXT[],
    stats JSONB,            -- normalization stats (mean, std for each feature)
    r2_score DECIMAL(5,4),
    trained_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    training_data_count INTEGER
);

-- Verification documents
CREATE TABLE verification_docs (
    id SERIAL PRIMARY KEY,
    property_id INTEGER REFERENCES properties(id) ON DELETE CASCADE,
    doc_url TEXT NOT NULL,
    doc_type VARCHAR(50) CHECK (doc_type IN ('patta', 'id_proof', 'other')),
    verified BOOLEAN DEFAULT false,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
require('dotenv').config();

const required = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME', 'JWT_SECRET', 'GEOAPIFY_API_KEY'];
required.forEach(varName => {
    if (!process.env[varName]) {
        console.error(`Missing required env var: ${varName}`);
        process.exit(1);
    }
});

module.exports = {
    port: process.env.PORT || 5000,
    nodeEnv: process.env.NODE_ENV,
    db: {
        host: process.env.DB_HOST,
        port: process.env.DB_PORT,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        name: process.env.DB_NAME,
    },
    jwt: {
        secret: process.env.JWT_SECRET,
        expiresIn: process.env.JWT_EXPIRES_IN,
    },
    geoapify: process.env.GEOAPIFY_API_KEY,
    clientUrl: process.env.CLIENT_URL,
};
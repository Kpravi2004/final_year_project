const app = require('./src/app');
const cron = require('node-cron');
const modelTraining = require('./src/services/modelTrainingService');

const PORT = process.env.PORT || 5000;

// Schedule model training daily at 2am
if (process.env.NODE_ENV === 'production') {
    cron.schedule('0 2 * * *', async () => {
        console.log('Running scheduled model training...');
        await modelTraining.trainAll();
    });
}

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
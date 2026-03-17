const modelTrainingService = require('../src/services/modelTrainingService');

(async () => {
    try {
        console.log('Starting model training...');
        const results = await modelTrainingService.trainAll();
        console.log('Training results:', JSON.stringify(results, null, 2));
        process.exit(0);
    } catch (err) {
        console.error('Training failed:', err);
        process.exit(1);
    }
})();
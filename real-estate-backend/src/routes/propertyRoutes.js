const express = require('express');
const router = express.Router();
const propertyController = require('../controllers/propertyController');
const auth = require('../middleware/auth');

router.get('/', propertyController.getProperties);
router.get('/:id', propertyController.getProperty);
router.get('/:id/amenities', propertyController.getAmenities);
router.get('/:id/predict', propertyController.predictForProperty);
router.post('/', auth, propertyController.createProperty); // requires login

module.exports = router;
const express = require('express');
const router = express.Router();
const { predictTransaction, predictSingleTransaction, explainTransaction, temporalAnalysis } = require('../controllers/predictController');

router.post('/', predictTransaction);
router.post('/single', predictSingleTransaction);
router.post('/explain', explainTransaction);
router.post('/temporal', temporalAnalysis);

module.exports = router;

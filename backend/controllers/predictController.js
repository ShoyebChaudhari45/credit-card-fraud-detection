const axios = require('axios');
const { sendFraudAlert } = require('../services/emailService');

exports.predictTransaction = async (req, res) => {
  try {
    const response = await axios.post(`${process.env.ML_URL}/predict`, req.body, {
      headers: req.headers['content-type'] ? { 'Content-Type': req.headers['content-type'] } : {}
    });
    res.json(response.data);
  } catch (error) {
    console.error("Prediction error:", error.message);
    res.status(500).json({ error: "Prediction failed" });
  }
};

// Single transaction prediction with JSON body + email alerts + explanation
exports.predictSingleTransaction = async (req, res) => {
  try {
    const transactionData = req.body;
    console.log("Received single transaction data:", transactionData);

    const response = await axios.post(`${process.env.ML_URL}/predict-single`, transactionData, {
      headers: { 'Content-Type': 'application/json' }
    });

    const result = response.data;

    // If fraud detected, trigger email alert
    if (result.is_fraud === 1) {
      console.log("🚨 Fraud detected! Triggering email alert...");
      const alertResult = await sendFraudAlert({
        transactionData,
        probability: result.probability,
        explanation: result.explanation,
        temporalAnalysis: result.temporal_analysis
      });
      result.alert_status = alertResult;
    }

    res.json(result);
  } catch (error) {
    console.error("Single prediction error:", error.message);
    res.status(500).json({ error: "Single transaction prediction failed" });
  }
};

// Standalone explain endpoint
exports.explainTransaction = async (req, res) => {
  try {
    const response = await axios.post(`${process.env.ML_URL}/explain`, req.body, {
      headers: { 'Content-Type': 'application/json' }
    });
    res.json(response.data);
  } catch (error) {
    console.error("Explain error:", error.message);
    res.status(500).json({ error: "Explanation failed" });
  }
};

// Standalone temporal analysis endpoint
exports.temporalAnalysis = async (req, res) => {
  try {
    const response = await axios.post(`${process.env.ML_URL}/temporal-analysis`, req.body, {
      headers: { 'Content-Type': 'application/json' }
    });
    res.json(response.data);
  } catch (error) {
    console.error("Temporal analysis error:", error.message);
    res.status(500).json({ error: "Temporal analysis failed" });
  }
};

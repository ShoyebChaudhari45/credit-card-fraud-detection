import joblib
import numpy as np
import pandas as pd
from flask import Flask, request, jsonify
from flask_cors import CORS
import json
import os

app = Flask(__name__)
CORS(app)

# --- Load Model ---
try:
    wrapped = joblib.load("model.pkl")
    model = wrapped["model"]
    scaler = wrapped["scaler"]
    feature_names = wrapped["feature_names"]
    print("✅ Wrapped model loaded successfully!")
    print(f"🧩 Model expects {len(feature_names)} features.")
except Exception as e:
    print("❌ Could not load model:", e)
    model, scaler, feature_names = None, None, None


# ─── Helper: Get Feature Contributions ───
def get_feature_contributions(features_dict):
    """Calculate each feature's contribution to the prediction using model importances."""
    if model is None:
        return []

    importances = model.feature_importances_
    df = pd.DataFrame([features_dict])
    for col in feature_names:
        if col not in df.columns:
            df[col] = 0.0
    df = df[feature_names].apply(pd.to_numeric, errors="coerce").fillna(0)
    X_scaled = scaler.transform(df)

    contributions = []
    for i, fname in enumerate(feature_names):
        score = abs(float(X_scaled[0][i])) * importances[i]
        contributions.append({
            "feature": fname,
            "raw_value": round(float(features_dict.get(fname, 0)), 4),
            "scaled_value": round(float(X_scaled[0][i]), 4),
            "importance": round(float(importances[i]), 6),
            "contribution_score": round(score * 100, 2),
            "severity": "HIGH" if score > 0.05 else ("MEDIUM" if score > 0.02 else "LOW")
        })

    contributions.sort(key=lambda x: x["contribution_score"], reverse=True)
    return contributions[:8]


# ─── Helper: Build Explanation Data (for NVIDIA NIM to use on frontend) ───
def build_explanation_data(features_dict, probability, temporal_info=None):
    """
    Build model-based explanation data. The actual NVIDIA NIM AI call
    happens via the Node.js backend which proxies to NVIDIA's API.
    """
    top_factors = get_feature_contributions(features_dict)

    if probability > 0.9:
        confidence = "VERY HIGH"
    elif probability > 0.7:
        confidence = "HIGH"
    elif probability > 0.4:
        confidence = "MEDIUM"
    elif probability > 0.1:
        confidence = "LOW"
    else:
        confidence = "VERY LOW"

    return {
        "confidence": confidence,
        "fraud_probability_pct": round(probability * 100, 2),
        "model_top_features": top_factors,
        "needs_ai": True  # Flag: frontend should call NVIDIA NIM AI via backend
    }


# ─── Helper: Temporal Pattern Analysis ───
def analyze_temporal_patterns(time_seconds, amount):
    hour_of_day = int((time_seconds / 3600) % 24)

    risk_score = 0.0
    risk_reasons = []

    if 0 <= hour_of_day < 5:
        risk_score += 0.35
        risk_reasons.append({
            "factor": "Late Night Transaction",
            "detail": f"Transaction at ~{hour_of_day}:00 AM falls in high-risk hours (12AM-5AM)",
            "score_impact": 0.35
        })
    elif 5 <= hour_of_day < 7:
        risk_score += 0.15
        risk_reasons.append({
            "factor": "Early Morning Transaction",
            "detail": f"Transaction at ~{hour_of_day}:00 AM is in elevated risk hours (5AM-7AM)",
            "score_impact": 0.15
        })
    elif 22 <= hour_of_day <= 23:
        risk_score += 0.20
        risk_reasons.append({
            "factor": "Late Evening Transaction",
            "detail": f"Transaction at ~{hour_of_day}:00 falls in elevated risk hours (10PM-12AM)",
            "score_impact": 0.20
        })
    else:
        risk_reasons.append({
            "factor": "Normal Business Hours",
            "detail": f"Transaction at ~{hour_of_day}:00 is within normal hours",
            "score_impact": 0.0
        })

    if amount > 2000:
        risk_score += 0.25
        risk_reasons.append({
            "factor": "High-Value Transaction",
            "detail": f"Amount ${amount:.2f} exceeds high-value threshold ($2000)",
            "score_impact": 0.25
        })
    elif amount > 500:
        risk_score += 0.10
        risk_reasons.append({
            "factor": "Above-Average Amount",
            "detail": f"Amount ${amount:.2f} is above average ($500 threshold)",
            "score_impact": 0.10
        })
    elif amount < 1.0 and amount > 0:
        risk_score += 0.20
        risk_reasons.append({
            "factor": "Micro-Transaction",
            "detail": f"Amount ${amount:.2f} is a micro-transaction (common in card testing fraud)",
            "score_impact": 0.20
        })

    if amount > 1000 and (hour_of_day < 5 or hour_of_day >= 22):
        risk_score += 0.20
        risk_reasons.append({
            "factor": "High-Value + Unusual Hour Combo",
            "detail": f"${amount:.2f} transaction during off-hours significantly increases risk",
            "score_impact": 0.20
        })

    risk_score = min(risk_score, 1.0)

    if risk_score >= 0.5:
        risk_level = "HIGH"
    elif risk_score >= 0.25:
        risk_level = "ELEVATED"
    elif risk_score >= 0.1:
        risk_level = "MODERATE"
    else:
        risk_level = "LOW"

    return {
        "risk_score": round(risk_score, 2),
        "risk_level": risk_level,
        "hour_of_day": hour_of_day,
        "time_seconds": time_seconds,
        "amount": amount,
        "risk_reasons": risk_reasons
    }


# --- Predict Route (CSV Upload) ---
@app.route("/predict", methods=["POST"])
def predict():
    try:
        file = request.files["file"]
        df = pd.read_csv(file)

        print(f"📥 Uploaded shape: {df.shape}")

        time_values = df["Time"].values if "Time" in df.columns else np.zeros(len(df))
        amount_values = df["Amount"].values if "Amount" in df.columns else np.zeros(len(df))

        for col in feature_names:
            if col not in df.columns:
                df[col] = 0.0

        df = df[feature_names].apply(pd.to_numeric, errors="coerce").fillna(0)
        X_scaled = scaler.transform(df)
        probs = model.predict_proba(X_scaled)[:, 1]

        threshold = 0.01
        preds = (probs >= threshold).astype(int)

        fraud_count = int((preds == 1).sum())
        legit_count = int((preds == 0).sum())

        temporal_results = []
        for i in range(len(df)):
            t_info = analyze_temporal_patterns(float(time_values[i]), float(amount_values[i]))
            temporal_results.append(t_info)

        print(f"✅ Predictions done! Fraud: {fraud_count}, Legitimate: {legit_count}")

        return jsonify({
            "predictions": preds.tolist(),
            "probabilities": probs.tolist(),
            "fraud_count": fraud_count,
            "legit_count": legit_count,
            "temporal_analysis": temporal_results
        })

    except Exception as e:
        import traceback
        print("🔥 Prediction error:", e)
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# --- Predict Single Transaction Route ---
@app.route("/predict-single", methods=["POST"])
def predict_single():
    try:
        data = request.json
        print(f"📥 Received single transaction: {data}")

        df = pd.DataFrame([data])
        for col in feature_names:
            if col not in df.columns:
                df[col] = 0.0

        df = df[feature_names].apply(pd.to_numeric, errors="coerce").fillna(0)
        X_scaled = scaler.transform(df)
        prob = model.predict_proba(X_scaled)[:, 1][0]

        threshold = 0.01
        is_fraud = int(prob >= threshold)

        time_val = float(data.get("Time", 0))
        amount_val = float(data.get("Amount", 0))
        temporal_info = analyze_temporal_patterns(time_val, amount_val)

        explanation = build_explanation_data(data, float(prob), temporal_info)

        result = {
            "prediction": "Fraudulent" if is_fraud == 1 else "Legitimate",
            "is_fraud": is_fraud,
            "probability": float(prob),
            "threshold": threshold,
            "temporal_analysis": temporal_info,
            "explanation": explanation
        }

        print(f"✅ Single prediction: {result['prediction']} (prob={prob:.4f})")
        return jsonify(result)

    except Exception as e:
        import traceback
        print("🔥 Single prediction error:", e)
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# --- Explain Route (standalone) ---
@app.route("/explain", methods=["POST"])
def explain():
    try:
        data = request.json
        features = data.get("features", {})
        probability = float(data.get("probability", 0))
        temporal_info = data.get("temporal_info", None)

        explanation = build_explanation_data(features, probability, temporal_info)
        return jsonify(explanation)

    except Exception as e:
        import traceback
        print("🔥 Explanation error:", e)
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# --- Temporal Analysis Route (standalone) ---
@app.route("/temporal-analysis", methods=["POST"])
def temporal_analysis():
    try:
        data = request.json
        time_seconds = float(data.get("Time", data.get("time", 0)))
        amount = float(data.get("Amount", data.get("amount", 0)))

        result = analyze_temporal_patterns(time_seconds, amount)
        return jsonify(result)

    except Exception as e:
        import traceback
        print("🔥 Temporal analysis error:", e)
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# --- Run App ---
if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000)

import joblib
import numpy as np
import pandas as pd
from flask import Flask, request, jsonify
from flask_cors import CORS
import json
import os
import google.generativeai as genai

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

# --- Configure Gemini AI ---
GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "")
gemini_model = None

if GEMINI_API_KEY:
    try:
        genai.configure(api_key=GEMINI_API_KEY)
        gemini_model = genai.GenerativeModel("gemini-2.0-flash")
        print("✅ Gemini AI configured successfully!")
    except Exception as e:
        print(f"⚠️ Gemini AI setup failed: {e}")
        gemini_model = None
else:
    print("⚠️ GEMINI_API_KEY not set — set it to enable AI-powered explanations")
    print("   Run: set GEMINI_API_KEY=your-api-key (Windows)")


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


# ─── Helper: Generate Explanation with Gemini AI ───
def generate_explanation(features_dict, probability, temporal_info=None):
    """
    Generate an intelligent fraud explanation using Google Gemini AI.
    Falls back to a basic analysis if Gemini is not configured.
    """
    top_factors = get_feature_contributions(features_dict)

    # Determine confidence level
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

    # ── Try Gemini AI for intelligent explanation ──
    if gemini_model:
        try:
            prompt = f"""You are an expert fraud analyst AI for a credit card fraud detection system. 
Analyze the following transaction and provide an intelligent, detailed explanation.

## Transaction Data:
- **Fraud Probability:** {probability * 100:.2f}%
- **Confidence Level:** {confidence}
- **Transaction Amount:** ${features_dict.get('Amount', 0):.2f}
- **Transaction Time:** {features_dict.get('Time', 0)} seconds from dataset start

## Top Contributing Features (from ML model analysis):
{json.dumps(top_factors, indent=2)}

## Temporal Risk Info:
{json.dumps(temporal_info, indent=2) if temporal_info else 'Not available'}

## Instructions:
Provide your analysis in the following JSON format ONLY (no markdown, no code blocks, just raw JSON):
{{
    "summary": "A 2-3 sentence summary explaining why this transaction was classified this way. Be specific about the risk signals. Write in professional fraud analyst tone.",
    "detailed_analysis": "A detailed paragraph (4-6 sentences) explaining the fraud patterns detected, what makes this transaction suspicious or legitimate, and what the key risk indicators suggest. Mention specific feature contributions.",
    "risk_factors": [
        {{
            "factor_name": "Name of the risk factor",
            "description": "Detailed explanation of this specific risk signal",
            "severity": "HIGH/MEDIUM/LOW",
            "recommendation": "Brief action recommendation"
        }}
    ],
    "recommendation": "Overall recommendation for this transaction (e.g., 'Block and investigate', 'Flag for review', 'Allow with monitoring', 'Safe to process')"
}}

Give exactly 3-5 risk factors. Be specific and analytical, not generic."""

            response = gemini_model.generate_content(prompt)
            response_text = response.text.strip()

            # Clean up response - remove markdown code blocks if present
            if response_text.startswith("```"):
                lines = response_text.split("\n")
                lines = [l for l in lines if not l.strip().startswith("```")]
                response_text = "\n".join(lines)

            gemini_result = json.loads(response_text)

            # Merge model feature data with Gemini analysis
            return {
                "summary": gemini_result.get("summary", ""),
                "detailed_analysis": gemini_result.get("detailed_analysis", ""),
                "risk_factors": gemini_result.get("risk_factors", []),
                "recommendation": gemini_result.get("recommendation", ""),
                "confidence": confidence,
                "fraud_probability_pct": round(probability * 100, 2),
                "model_top_features": top_factors,
                "ai_powered": True
            }

        except Exception as e:
            print(f"⚠️ Gemini AI explanation failed: {e}")
            # Fall through to basic explanation

    # ── Fallback: Basic explanation without Gemini ──
    high_factors = [f for f in top_factors if f["severity"] == "HIGH"]
    factor_names = [f["feature"] for f in high_factors[:3]] if high_factors else [top_factors[0]["feature"]] if top_factors else ["Unknown"]

    summary = f"This transaction has a {confidence} fraud probability ({probability*100:.2f}%). "
    if probability >= 0.01:
        summary += f"Key contributing features: {', '.join(factor_names)}. "
        if temporal_info and temporal_info.get("risk_level") in ["HIGH", "ELEVATED"]:
            summary += f"Temporal analysis also indicates elevated risk."
    else:
        summary += "No significant risk factors detected."

    return {
        "summary": summary,
        "detailed_analysis": "Gemini AI is not configured. Set the GEMINI_API_KEY environment variable to enable intelligent AI-powered explanations. Currently showing basic model feature importance analysis only.",
        "risk_factors": [
            {
                "factor_name": f["feature"],
                "description": f"Feature {f['feature']} has a contribution score of {f['contribution_score']} ({f['severity']} severity)",
                "severity": f["severity"],
                "recommendation": "Review this factor"
            }
            for f in top_factors[:5]
        ],
        "recommendation": "Configure GEMINI_API_KEY for intelligent recommendations",
        "confidence": confidence,
        "fraud_probability_pct": round(probability * 100, 2),
        "model_top_features": top_factors,
        "ai_powered": False
    }


# ─── Helper: Temporal Pattern Analysis ───
def analyze_temporal_patterns(time_seconds, amount):
    """
    Analyze time-based patterns for fraud risk.
    Time is in seconds from the first transaction in the dataset (up to ~172800 = 2 days).
    """
    hour_of_day = int((time_seconds / 3600) % 24)

    risk_score = 0.0
    risk_reasons = []

    # 1. Late night / early morning risk (12 AM - 5 AM)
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

    # 2. Amount-based temporal risk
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

    # 3. Combination risk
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

        # Temporal analysis
        time_val = float(data.get("Time", 0))
        amount_val = float(data.get("Amount", 0))
        temporal_info = analyze_temporal_patterns(time_val, amount_val)

        # AI Explanation via Gemini
        explanation = generate_explanation(data, float(prob), temporal_info)

        result = {
            "prediction": "Fraudulent" if is_fraud == 1 else "Legitimate",
            "is_fraud": is_fraud,
            "probability": float(prob),
            "threshold": threshold,
            "temporal_analysis": temporal_info,
            "explanation": explanation
        }

        print(f"✅ Single prediction: {result['prediction']} (prob={prob:.4f}, ai_powered={explanation.get('ai_powered', False)})")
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

        explanation = generate_explanation(features, probability, temporal_info)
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

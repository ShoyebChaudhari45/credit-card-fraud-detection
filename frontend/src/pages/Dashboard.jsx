import React, { useEffect, useState } from "react";
import axios from "axios";
import Papa from "papaparse";
import Navbar from "../components/DashboardNavbar";
import Swal from "sweetalert2";
import {
  PieChart, Pie, Cell, Tooltip, Legend, ResponsiveContainer,
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
} from "recharts";
import { motion, AnimatePresence } from "framer-motion";

// ─── Call NVIDIA NIM AI via backend ───
async function callNvidiaAI(predictionResult) {
  try {
    console.log("🤖 Calling NVIDIA NIM AI via backend...");
    const response = await fetch("http://localhost:4000/api/ai-explain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(predictionResult)
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      console.error("NVIDIA NIM API error:", response.status, errData?.error || "");
      return null;
    }

    const data = await response.json();
    console.log("✅ NVIDIA NIM explanation received");
    return data;
  } catch (err) {
    console.error("NVIDIA NIM call failed:", err);
    return null;
  }
}

export default function Dashboard() {
  const [data, setData] = useState([]);
  const [predictions, setPredictions] = useState([]);
  const [stats, setStats] = useState({ fraud: 0, legit: 0 });
  const [loading, setLoading] = useState(false);
  const [userName, setUserName] = useState("User");
  const [activeTab, setActiveTab] = useState("form");
  const [singleResult, setSingleResult] = useState(null);
  const [aiExplanation, setAiExplanation] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);

  const initialFormState = {
    Time: "", Amount: "",
    V1: "", V2: "", V3: "", V4: "", V5: "", V6: "", V7: "",
    V8: "", V9: "", V10: "", V11: "", V12: "", V13: "", V14: "",
    V15: "", V16: "", V17: "", V18: "", V19: "", V20: "", V21: "",
    V22: "", V23: "", V24: "", V25: "", V26: "", V27: "", V28: ""
  };
  const [formData, setFormData] = useState(initialFormState);
  const COLORS = ["#14b8a6", "#ef4444"];

  useEffect(() => {
    try {
      const storedUser = JSON.parse(localStorage.getItem("user"));
      if (storedUser?.name) setUserName(storedUser.name);
    } catch { setUserName("User"); }
  }, []);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSinglePredict = async (e) => {
    e.preventDefault();
    setLoading(true);
    setSingleResult(null);
    setAiExplanation(null);

    try {
      const transactionData = {};
      Object.keys(formData).forEach(key => {
        transactionData[key] = parseFloat(formData[key]) || 0;
      });

      const res = await axios.post("http://127.0.0.1:5000/predict-single", transactionData, {
        headers: { "Content-Type": "application/json" }
      });

      const result = res.data;
      setSingleResult(result);
      setLoading(false);

      // Show initial SweetAlert
      Swal.fire({
        icon: result.is_fraud ? "warning" : "success",
        title: result.is_fraud ? "⚠️ Fraudulent Transaction!" : "✅ Legitimate Transaction",
        html: `
          <p><strong>Prediction:</strong> ${result.prediction}</p>
          <p><strong>Fraud Probability:</strong> ${(result.probability * 100).toFixed(2)}%</p>
          <p style="font-size:12px;color:#a78bfa;margin-top:8px;">🤖 NVIDIA NIM AI is analyzing this transaction...</p>
        `,
        confirmButtonColor: "#14b8a6",
        background: "#0f172a",
        color: "#e0e0e0",
      });

      // Call NVIDIA NIM AI via backend
      setAiLoading(true);
      const aiResult = await callNvidiaAI(result);
      setAiLoading(false);

      if (aiResult) {
        setAiExplanation(aiResult);
        console.log("🤖 NVIDIA NIM AI explanation received:", aiResult);
      } else {
        console.warn("⚠️ NVIDIA NIM AI returned no result, using model data only");
      }
    } catch (err) {
      console.error("❌ Error:", err);
      Swal.fire({ icon: "error", title: "Prediction Failed", text: "Something went wrong. Please try again." });
      setLoading(false);
      setAiLoading(false);
    }
  };

  const handleReset = () => {
    setFormData(initialFormState);
    setSingleResult(null);
    setAiExplanation(null);
  };

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    Swal.fire({ icon: "success", title: "Logged Out", text: "You have successfully logged out.", confirmButtonColor: "#14b8a6" })
      .then(() => (window.location.href = "/login"));
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setLoading(true);

    try {
      Papa.parse(file, {
        header: true,
        complete: async function (results) {
          const parsedData = results?.data || [];
          setData(parsedData);
          const formData = new FormData();
          formData.append("file", file);
          const res = await axios.post("http://127.0.0.1:5000/predict", formData, {
            headers: { "Content-Type": "multipart/form-data" },
          });
          const preds = res.data?.predictions || [];
          setPredictions(preds);
          const fraud = preds.filter((p) => p === 1).length;
          const legit = preds.filter((p) => p === 0).length;
          setStats({ fraud, legit });
          setLoading(false);
          Swal.fire({
            icon: fraud > 0 ? "warning" : "success",
            title: fraud > 0 ? "⚠️ Fraudulent Transactions Found!" : "✅ Analysis Complete!",
            text: `Detected ${fraud} fraudulent and ${legit} legitimate transactions.`,
            confirmButtonColor: "#14b8a6",
          });
        },
      });
    } catch (err) {
      console.error("❌ Error:", err);
      Swal.fire({ icon: "error", title: "Prediction Failed", text: "Something went wrong." });
      setLoading(false);
    }
  };

  const chartData = [{ name: "Legitimate", value: stats.legit }, { name: "Fraudulent", value: stats.fraud }];
  const barData = [{ name: "Fraudulent", value: stats.fraud }, { name: "Legitimate", value: stats.legit }];
  const detailedData = data.map((row, i) => ({
    id: i + 1, amount: row?.Amount || "-", time: row?.Time || "-",
    prediction: predictions[i] === 1 ? "Fraudulent" : predictions[i] === 0 ? "Legitimate" : "-",
  }));

  const severityColor = (s) => s === "HIGH" ? "bg-red-500" : s === "MEDIUM" ? "bg-orange-500" : "bg-green-500";
  const riskLevelColor = (l) => l === "HIGH" ? "text-red-400" : l === "ELEVATED" ? "text-orange-400" : l === "MODERATE" ? "text-yellow-400" : "text-green-400";

  // Merge NVIDIA NIM explanation with model explanation
  const mergedExplanation = aiExplanation || null;

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#030711] via-[#0A1A2F] to-[#04131C] text-white">
      <Navbar
        extraButtons={
          <div className="flex gap-4 items-center">
            <span className="text-gray-300 text-sm">👤 {userName}</span>
            <button onClick={handleLogout} className="bg-gradient-to-r from-red-500 to-pink-500 hover:from-pink-500 hover:to-red-500 px-4 py-2 text-sm rounded-lg font-medium transition-all">Logout</button>
          </div>
        }
      />

      <div className="pt-24 px-10">
        <motion.h1 initial={{ opacity: 0, y: -30 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8 }}
          className="text-4xl font-extrabold bg-gradient-to-r from-teal-400 to-cyan-500 bg-clip-text text-transparent mb-8">
          Welcome, {userName}!
        </motion.h1>

        <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.2 }}
          className="bg-white/5 border border-white/10 p-8 rounded-2xl shadow-lg">
          <div className="flex justify-center gap-4 mb-6">
            <button onClick={() => setActiveTab("form")}
              className={`px-6 py-2 rounded-lg font-medium transition-all ${activeTab === "form" ? "bg-gradient-to-r from-teal-500 to-cyan-500 text-white" : "bg-white/10 text-gray-400 hover:bg-white/20"}`}>
              📝 Manual Entry
            </button>
            <button onClick={() => setActiveTab("csv")}
              className={`px-6 py-2 rounded-lg font-medium transition-all ${activeTab === "csv" ? "bg-gradient-to-r from-teal-500 to-cyan-500 text-white" : "bg-white/10 text-gray-400 hover:bg-white/20"}`}>
              📂 CSV Upload
            </button>
          </div>

          {activeTab === "form" && (
            <div>
              <h2 className="text-xl font-semibold mb-6 text-teal-400 text-center">Enter Transaction Details</h2>
              <form onSubmit={handleSinglePredict} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm text-gray-400 mb-1">Time (seconds from first transaction)</label>
                    <input type="number" name="Time" value={formData.Time} onChange={handleInputChange} placeholder="e.g., 0" step="any" className="w-full px-4 py-2 bg-slate-800 border border-gray-600 rounded-lg text-white focus:outline-none focus:border-teal-400" />
                  </div>
                  <div>
                    <label className="block text-sm text-gray-400 mb-1">Amount ($)</label>
                    <input type="number" name="Amount" value={formData.Amount} onChange={handleInputChange} placeholder="e.g., 149.62" step="any" className="w-full px-4 py-2 bg-slate-800 border border-gray-600 rounded-lg text-white focus:outline-none focus:border-teal-400" />
                  </div>
                </div>

                <div>
                  <h3 className="text-lg font-medium text-gray-300 mb-3">PCA Components (V1-V28)</h3>
                  <p className="text-sm text-gray-500 mb-4">These are anonymized features from PCA transformation. Enter values or leave at 0.</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-3">
                    {Array.from({ length: 28 }, (_, i) => i + 1).map((num) => (
                      <div key={`V${num}`}>
                        <label className="block text-xs text-gray-500 mb-1">V{num}</label>
                        <input type="number" name={`V${num}`} value={formData[`V${num}`]} onChange={handleInputChange} placeholder="0" step="any" className="w-full px-2 py-1.5 bg-slate-800 border border-gray-600 rounded text-white text-sm focus:outline-none focus:border-teal-400" />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex justify-center gap-4 pt-4">
                  <button type="submit" disabled={loading} className="px-8 py-3 bg-gradient-to-r from-teal-500 to-cyan-500 hover:from-teal-600 hover:to-cyan-600 text-white rounded-lg font-medium transition-all disabled:opacity-50">
                    {loading ? "🔍 Analyzing..." : "🔮 Predict Transaction"}
                  </button>
                  <button type="button" onClick={handleReset} className="px-8 py-3 bg-white/10 hover:bg-white/20 text-gray-300 rounded-lg font-medium transition-all">🔄 Reset</button>
                </div>
              </form>

              {/* ═══ RESULTS ═══ */}
              <AnimatePresence>
                {singleResult && (
                  <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}
                    transition={{ duration: 0.5 }} className="mt-8 space-y-6">

                    {/* Prediction Banner */}
                    <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
                      className={`p-6 rounded-xl text-center ${singleResult.is_fraud ? "bg-red-500/20 border border-red-500/50" : "bg-teal-500/20 border border-teal-500/50"}`}>
                      <h3 className={`text-2xl font-bold ${singleResult.is_fraud ? "text-red-400" : "text-teal-400"}`}>
                        {singleResult.is_fraud ? "⚠️ Fraudulent Transaction" : "✅ Legitimate Transaction"}
                      </h3>
                      <p className="text-gray-300 mt-2">
                        Fraud Probability: <span className="font-semibold">{(singleResult.probability * 100).toFixed(2)}%</span>
                      </p>
                      {singleResult.is_fraud && singleResult.alert_status && (
                        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }}
                          className="mt-3 inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-teal-500/20 border border-teal-500/40">
                          <span className="relative flex h-2.5 w-2.5">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-teal-400 opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-teal-500"></span>
                          </span>
                          <span className="text-teal-400 text-sm font-medium">
                            📧 {singleResult.alert_status.sent ? `Alert sent to ${singleResult.alert_status.to}` : "Fraud alert logged (configure SMTP for email)"}
                          </span>
                        </motion.div>
                      )}
                    </motion.div>

                    {/* ═══ NVIDIA NIM AI EXPLANATION ═══ */}
                    <motion.div initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: 0.2, duration: 0.5 }}
                      className="bg-white/5 border border-white/10 rounded-2xl overflow-hidden shadow-lg">

                      <div className="bg-gradient-to-r from-purple-600/30 to-pink-600/30 px-6 py-4 border-b border-white/10">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <h3 className="text-lg font-bold text-purple-300 flex items-center gap-2">
                            🤖 {mergedExplanation ? "NVIDIA NIM AI Fraud Analysis" : "AI Fraud Analysis"}
                          </h3>
                          <div className="flex items-center gap-2">
                            {mergedExplanation && (
                              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-green-500/30 text-green-300 border border-green-500/40 flex items-center gap-1">
                                ✨ Powered by NVIDIA NIM
                              </span>
                            )}
                            {aiLoading && (
                              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-500/30 text-blue-300 border border-blue-500/40 animate-pulse">
                                ⏳ NVIDIA NIM thinking...
                              </span>
                            )}
                            <span className={`px-3 py-1 rounded-full text-xs font-semibold ${singleResult.explanation?.confidence === "VERY HIGH" ? "bg-red-500/30 text-red-300" :
                              singleResult.explanation?.confidence === "HIGH" ? "bg-orange-500/30 text-orange-300" :
                                singleResult.explanation?.confidence === "MEDIUM" ? "bg-yellow-500/30 text-yellow-300" :
                                  "bg-green-500/30 text-green-300"
                              }`}>
                              {singleResult.explanation?.confidence} Confidence
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* NVIDIA NIM Summary */}
                      {mergedExplanation ? (
                        <div className="px-6 py-4">
                          <p className="text-gray-300 text-sm leading-relaxed">{mergedExplanation.summary}</p>
                        </div>
                      ) : aiLoading ? (
                        <div className="px-6 py-6 text-center">
                          <div className="inline-flex items-center gap-3 text-green-300">
                            <svg className="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
                            </svg>
                            <span>NVIDIA NIM AI is analyzing this transaction...</span>
                          </div>
                        </div>
                      ) : (
                        <div className="px-6 py-4">
                          <p className="text-gray-400 text-sm">Waiting for AI analysis...</p>
                        </div>
                      )}

                      {/* Detailed Analysis */}
                      {mergedExplanation?.detailed_analysis && (
                        <div className="px-6 pb-4">
                          <h4 className="text-sm font-semibold text-purple-400 uppercase tracking-wide mb-2">Detailed Analysis</h4>
                          <div className="bg-white/5 rounded-lg p-4 border border-white/5">
                            <p className="text-gray-400 text-sm leading-relaxed">{mergedExplanation.detailed_analysis}</p>
                          </div>
                        </div>
                      )}

                      {/* Risk Factors */}
                      {mergedExplanation?.risk_factors?.length > 0 && (
                        <div className="px-6 pb-4">
                          <h4 className="text-sm font-semibold text-gray-400 uppercase tracking-wide mb-3">Risk Factors</h4>
                          <div className="space-y-2">
                            {mergedExplanation.risk_factors.map((factor, idx) => (
                              <motion.div key={idx} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }}
                                transition={{ delay: 0.3 + idx * 0.08 }}
                                className={`p-3 rounded-lg border ${factor.severity === "HIGH" ? "bg-red-500/10 border-red-500/20" :
                                  factor.severity === "MEDIUM" ? "bg-orange-500/10 border-orange-500/20" :
                                    "bg-white/5 border-white/10"
                                  }`}>
                                <div className="flex items-center justify-between mb-1">
                                  <span className="text-sm font-medium text-gray-200">
                                    {factor.severity === "HIGH" ? "🔴" : factor.severity === "MEDIUM" ? "🟡" : "🟢"}{" "}
                                    {factor.factor_name || "Risk Factor"}
                                  </span>
                                  <span className={`${severityColor(factor.severity)} text-white text-xs px-2.5 py-0.5 rounded-full font-medium`}>
                                    {factor.severity}
                                  </span>
                                </div>
                                <p className="text-xs text-gray-400 ml-5">{factor.description}</p>
                                {factor.recommendation && (
                                  <p className="text-xs text-yellow-400/80 ml-5 mt-1">💡 {factor.recommendation}</p>
                                )}
                              </motion.div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Recommendation */}
                      {mergedExplanation?.recommendation && (
                        <div className="px-6 pb-5">
                          <div className={`rounded-lg p-4 flex items-start gap-3 ${singleResult.is_fraud ? "bg-red-500/10 border border-red-500/30" : "bg-green-500/10 border border-green-500/30"
                            }`}>
                            <span className="text-xl mt-0.5">{singleResult.is_fraud ? "🛡️" : "✅"}</span>
                            <div>
                              <h5 className="text-sm font-semibold text-gray-200 mb-1">Recommendation</h5>
                              <p className={`text-sm font-medium ${singleResult.is_fraud ? "text-red-300" : "text-green-300"}`}>
                                {mergedExplanation.recommendation}
                              </p>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Model Features (collapsible) */}
                      {singleResult.explanation?.model_top_features?.length > 0 && (
                        <details className="px-6 pb-5">
                          <summary className="text-sm font-semibold text-gray-500 cursor-pointer hover:text-gray-300 transition-colors">
                            📊 View Model Feature Contributions
                          </summary>
                          <div className="mt-3 overflow-x-auto">
                            <table className="w-full text-sm">
                              <thead>
                                <tr className="text-gray-500 text-xs uppercase">
                                  <th className="text-left pb-2 pr-4">Feature</th>
                                  <th className="text-right pb-2 pr-4">Raw</th>
                                  <th className="text-right pb-2 pr-4">Scaled</th>
                                  <th className="text-center pb-2">Score</th>
                                </tr>
                              </thead>
                              <tbody>
                                {singleResult.explanation.model_top_features.map((feat, idx) => (
                                  <tr key={idx} className="border-t border-white/5">
                                    <td className="py-2 pr-4 font-mono text-cyan-400 text-xs">{feat.feature}</td>
                                    <td className="py-2 pr-4 text-right text-gray-400">{feat.raw_value}</td>
                                    <td className="py-2 pr-4 text-right text-gray-400">{feat.scaled_value}</td>
                                    <td className="py-2 text-center">
                                      <span className={`${severityColor(feat.severity)} text-white text-xs px-2 py-0.5 rounded-full`}>{feat.contribution_score}</span>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </details>
                      )}
                    </motion.div>

                    {/* ═══ TEMPORAL RISK ═══ */}
                    {singleResult.temporal_analysis && (
                      <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: 0.4, duration: 0.5 }}
                        className="bg-white/5 border border-white/10 rounded-2xl overflow-hidden shadow-lg">
                        <div className="bg-gradient-to-r from-orange-600/30 to-yellow-600/30 px-6 py-4 border-b border-white/10">
                          <div className="flex items-center justify-between">
                            <h3 className="text-lg font-bold text-orange-300">⏰ Temporal Pattern Analysis</h3>
                            <span className={`text-sm font-semibold ${riskLevelColor(singleResult.temporal_analysis.risk_level)}`}>
                              {singleResult.temporal_analysis.risk_level} RISK
                            </span>
                          </div>
                        </div>
                        <div className="px-6 py-4">
                          <div className="flex items-center gap-4 mb-5">
                            <div className="flex-1">
                              <div className="flex justify-between text-xs text-gray-500 mb-1">
                                <span>Risk Score</span>
                                <span className="font-semibold text-gray-300">{(singleResult.temporal_analysis.risk_score * 100).toFixed(0)}%</span>
                              </div>
                              <div className="w-full bg-gray-700 rounded-full h-3 overflow-hidden">
                                <motion.div initial={{ width: 0 }}
                                  animate={{ width: `${singleResult.temporal_analysis.risk_score * 100}%` }}
                                  transition={{ delay: 0.6, duration: 0.8, ease: "easeOut" }}
                                  className={`h-full rounded-full ${singleResult.temporal_analysis.risk_score >= 0.5 ? "bg-gradient-to-r from-red-500 to-red-400" :
                                    singleResult.temporal_analysis.risk_score >= 0.25 ? "bg-gradient-to-r from-orange-500 to-orange-400" :
                                      "bg-gradient-to-r from-green-500 to-green-400"
                                    }`} />
                              </div>
                            </div>
                            <div className="text-center bg-white/5 rounded-lg px-4 py-2 min-w-[80px]">
                              <p className="text-xs text-gray-500">Hour</p>
                              <p className="text-xl font-bold text-orange-400">{singleResult.temporal_analysis.hour_of_day}:00</p>
                            </div>
                          </div>
                          {singleResult.temporal_analysis.risk_reasons && (
                            <div className="space-y-2">
                              {singleResult.temporal_analysis.risk_reasons.map((reason, idx) => (
                                <motion.div key={idx} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
                                  transition={{ delay: 0.5 + idx * 0.1 }}
                                  className={`flex items-start gap-3 p-3 rounded-lg ${reason.score_impact > 0.2 ? "bg-red-500/10 border border-red-500/20" :
                                    reason.score_impact > 0 ? "bg-orange-500/10 border border-orange-500/20" :
                                      "bg-white/5 border border-white/5"
                                    }`}>
                                  <span className="mt-0.5">{reason.score_impact > 0.2 ? "🔴" : reason.score_impact > 0 ? "🟡" : "🟢"}</span>
                                  <div>
                                    <p className="text-sm font-medium text-gray-200">{reason.factor}</p>
                                    <p className="text-xs text-gray-400 mt-0.5">{reason.detail}</p>
                                    {reason.score_impact > 0 && (
                                      <p className="text-xs text-orange-400 mt-1 font-medium">+{(reason.score_impact * 100).toFixed(0)}% risk impact</p>
                                    )}
                                  </div>
                                </motion.div>
                              ))}
                            </div>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {activeTab === "csv" && (
            <div className="text-center">
              <h2 className="text-xl font-semibold mb-4 text-teal-400">Upload Transactions CSV for Prediction</h2>
              <input type="file" accept=".csv" onChange={handleFileUpload} className="block mx-auto mb-4 text-gray-400 border border-gray-600 rounded-lg cursor-pointer bg-slate-800 focus:outline-none p-2" />
              <a href="/fraud_test.csv" download className="inline-block px-4 py-2 bg-teal-500 hover:bg-teal-600 text-white rounded-lg text-sm transition-all">⬇️ Download Sample CSV</a>
              {loading && <p className="mt-4 text-gray-400 animate-pulse">🔍 Analyzing... Please wait.</p>}
            </div>
          )}
        </motion.div>

        {predictions.length > 0 && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 }} className="mt-10 grid grid-cols-1 sm:grid-cols-3 gap-6">
            {[
              { label: "Total Transactions", value: predictions.length, color: "text-cyan-400" },
              { label: "Legitimate", value: stats.legit, color: "text-teal-400" },
              { label: "Fraudulent", value: stats.fraud, color: "text-red-400" },
            ].map((stat, i) => (
              <motion.div key={i} whileHover={{ scale: 1.05 }} className="p-6 bg-white/5 border border-white/10 rounded-xl shadow-lg text-center">
                <p className="text-gray-400 text-sm">{stat.label}</p>
                <h3 className={`text-3xl font-bold mt-2 ${stat.color}`}>{stat.value}</h3>
              </motion.div>
            ))}
          </motion.div>
        )}

        {predictions.length > 0 && (
          <motion.div initial={{ opacity: 0, y: 50 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 }} className="mt-12 grid grid-cols-1 lg:grid-cols-2 gap-10">
            <div className="bg-white/5 border border-white/10 p-6 rounded-2xl shadow-lg">
              <h2 className="text-xl font-semibold mb-4 text-teal-400">Fraud vs Legitimate</h2>
              <ResponsiveContainer width="100%" height={300}>
                <PieChart>
                  <Pie data={chartData} cx="50%" cy="50%" outerRadius={100} fill="#8884d8" dataKey="value" label={({ name, percent }) => `${name} ${(percent * 100).toFixed(1)}%`}>
                    {chartData.map((e, i) => (<Cell key={`cell-${i}`} fill={COLORS[i]} />))}
                  </Pie>
                  <Tooltip /><Legend />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="bg-white/5 border border-white/10 p-6 rounded-2xl shadow-lg">
              <h2 className="text-xl font-semibold mb-4 text-teal-400">Transaction Comparison</h2>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={barData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" /><XAxis dataKey="name" stroke="#9ca3af" /><YAxis stroke="#9ca3af" /><Tooltip />
                  <Bar dataKey="value" radius={[8, 8, 0, 0]}>
                    {barData.map((e, i) => (<Cell key={`cell-${i}`} fill={e.name === "Fraudulent" ? "#ef4444" : "#14b8a6"} />))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </motion.div>
        )}

        {predictions.length > 0 && (
          <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.8 }}
            className="mt-12 bg-white/5 border border-white/10 p-6 rounded-2xl shadow-lg overflow-x-auto">
            <h2 className="text-xl font-semibold mb-4 text-teal-400">Detailed Transaction Analysis</h2>
            <table className="w-full text-sm text-left text-gray-300">
              <thead className="bg-white/10 text-gray-400 uppercase">
                <tr><th className="px-4 py-2">Sl.No.</th><th className="px-4 py-2">Time</th><th className="px-4 py-2">Amount</th><th className="px-4 py-2">Prediction</th></tr>
              </thead>
              <tbody>
                {detailedData.map((row) => (
                  <tr key={row.id} className="border-b border-white/10 hover:bg-white/10 transition">
                    <td className="px-4 py-2">{row.id}</td><td className="px-4 py-2">{row.time}</td><td className="px-4 py-2">{row.amount}</td>
                    <td className={`px-4 py-2 font-semibold ${row.prediction === "Fraudulent" ? "text-red-400" : row.prediction === "Legitimate" ? "text-teal-400" : "text-gray-400"}`}>{row.prediction}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </motion.div>
        )}
      </div>
    </div>
  );
}

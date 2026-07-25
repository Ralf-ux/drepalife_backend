import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import userRoutes from "./user/userRoutes.js";
import genotypematchRoutes from "./genotypematches/genotymatchRoutes.js";
import axios from "axios";
import dotenv from "dotenv";
import HealthTip from "./models/HealthTip.js";
import Rating from "./models/Rating.js";
import Appointment from "./models/Appointment.js";
import checkIfAuthenticated from "./middleware/authmiddleware.js";

dotenv.config();

const app = express();

// ── Security middleware ──────────────────────────────────────────────────────
app.use(helmet());
app.use(cors());

// Global rate limiter: max 100 requests per 15 minutes per IP
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many requests, please try again later.", success: false },
});
app.use(limiter);

// Stricter limiter for auth endpoints — only login/register
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 50,
  message: { message: "Too many auth attempts, please try again later.", success: false },
});

// ── Database ─────────────────────────────────────────────────────────────────
const connect = async (retries = 5, delay = 3000) => {
  for (let i = 1; i <= retries; i++) {
    try {
      await mongoose.connect(process.env.MONGO_URI);
      console.log("✅ Connected to MongoDB successfully");
      return;
    } catch (error) {
      console.error(`❌ MongoDB connection attempt ${i}/${retries} failed: ${error.message}`);
      if (i < retries) {
        console.log(`⏳ Retrying in ${delay / 1000}s...`);
        await new Promise((res) => setTimeout(res, delay));
      } else {
        console.error("💀 Could not connect to MongoDB. Make sure mongod is running.");
        process.exit(1);
      }
    }
  }
};
connect();

// ── Body parser ───────────────────────────────────────────────────────────────
app.use(express.json({ limit: "10kb" }));

// ── Test endpoint ─────────────────────────────────────────────────────────────
app.get("/api/test", (req, res) => {
  res.json({
    message: "Backend connection successful!",
    status: "OK",
    timestamp: new Date().toISOString(),
  });
});

// ── Get all health experts (public) ──────────────────────────────────────────
app.get("/api/experts", async (req, res) => {
  try {
    const { default: userModel } = await import("./user/userModel.js");
    const experts = await userModel
      .find({ role: "health_expert" })
      .select("-password")
      .sort({ createdAt: -1 });

    // Attach average rating to each expert
    const expertsWithRatings = await Promise.all(
      experts.map(async (expert) => {
        const ratings = await Rating.find({ expertId: expert._id });
        const avg =
          ratings.length > 0
            ? ratings.reduce((sum, r) => sum + r.rating, 0) / ratings.length
            : 0;
        return {
          ...expert.toObject(),
          averageRating: Math.round(avg * 10) / 10,
          totalRatings: ratings.length,
        };
      })
    );

    res.status(200).json({ experts: expertsWithRatings, success: true });
  } catch (error) {
    console.error("Get experts error:", error.message);
    res.status(500).json({ message: "Server error", success: false });
  }
});

// ── Get single expert by ID ───────────────────────────────────────────────────
app.get("/api/experts/:id", async (req, res) => {
  try {
    const { default: userModel } = await import("./user/userModel.js");
    const expert = await userModel.findById(req.params.id).select("-password");
    if (!expert || expert.role !== "health_expert") {
      return res.status(404).json({ message: "Expert not found", success: false });
    }
    const ratings = await Rating.find({ expertId: expert._id });
    const avg =
      ratings.length > 0
        ? ratings.reduce((sum, r) => sum + r.rating, 0) / ratings.length
        : 0;
    res.status(200).json({
      expert: {
        ...expert.toObject(),
        averageRating: Math.round(avg * 10) / 10,
        totalRatings: ratings.length,
      },
      success: true,
    });
  } catch (error) {
    res.status(500).json({ message: "Server error", success: false });
  }
});

// ── Get all patients (for experts) ───────────────────────────────────────────
app.get("/api/patients", checkIfAuthenticated, async (req, res) => {
  try {
    if (req.user.role !== "health_expert" && req.user.role !== "admin") {
      return res.status(403).json({ message: "Forbidden", success: false });
    }
    const { default: userModel } = await import("./user/userModel.js");
    const patients = await userModel
      .find({ role: "patient" })
      .select("-password")
      .sort({ createdAt: -1 });
    res.status(200).json({ patients, success: true });
  } catch (error) {
    res.status(500).json({ message: "Server error", success: false });
  }
});

// ── Ratings ───────────────────────────────────────────────────────────────────
// Submit or update a rating
app.post("/api/ratings", checkIfAuthenticated, async (req, res) => {
  try {
    const { expertId, rating, comment } = req.body;
    if (!expertId || !rating) {
      return res.status(400).json({ message: "expertId and rating are required", success: false });
    }
    if (rating < 1 || rating > 5) {
      return res.status(400).json({ message: "Rating must be between 1 and 5", success: false });
    }
    // Upsert: one rating per patient per expert
    const result = await Rating.findOneAndUpdate(
      { expertId, patientId: req.user.id },
      { rating, comment: comment || "" },
      { upsert: true, new: true }
    );
    res.status(200).json({ rating: result, success: true });
  } catch (error) {
    console.error("Rating error:", error.message);
    res.status(500).json({ message: "Server error", success: false });
  }
});

// Get ratings for an expert
app.get("/api/ratings/:expertId", async (req, res) => {
  try {
    const ratings = await Rating.find({ expertId: req.params.expertId });
    const avg =
      ratings.length > 0
        ? ratings.reduce((sum, r) => sum + r.rating, 0) / ratings.length
        : 0;
    res.status(200).json({
      averageRating: Math.round(avg * 10) / 10,
      totalRatings: ratings.length,
      ratings,
      success: true,
    });
  } catch (error) {
    res.status(500).json({ message: "Server error", success: false });
  }
});

// ── Appointments ──────────────────────────────────────────────────────────────
// Book an appointment
app.post("/api/appointments", checkIfAuthenticated, async (req, res) => {
  try {
    const { expertId, date, time, reason, type } = req.body;
    if (!expertId || !date || !time || !reason) {
      return res.status(400).json({ message: "All fields are required", success: false });
    }
    const appointment = new Appointment({
      expertId,
      patientId: req.user.id,
      patientName: req.user.name || "Patient",
      date,
      time,
      reason,
      type: type || "chat",
    });
    await appointment.save();
    res.status(201).json({ appointment, success: true });
  } catch (error) {
    console.error("Appointment error:", error.message);
    res.status(500).json({ message: "Server error", success: false });
  }
});

// Get appointments for the logged-in user (patient or expert)
app.get("/api/appointments", checkIfAuthenticated, async (req, res) => {
  try {
    const query =
      req.user.role === "patient"
        ? { patientId: req.user.id }
        : { expertId: req.user.id };
    const appointments = await Appointment.find(query).sort({ createdAt: -1 });
    res.status(200).json({ appointments, success: true });
  } catch (error) {
    res.status(500).json({ message: "Server error", success: false });
  }
});

// ── HeyGen Token Generation ──────────────────────────────────────────────────
app.post("/api/heygen/token", checkIfAuthenticated, async (req, res) => {
  try {
    let sessionToken = "mock_session_token_" + Date.now();
    if (process.env.HEYGEN_API_KEY) {
      try {
        const response = await axios.post(
          "https://api.heygen.com/v1/streaming.create_token",
          {},
          {
            headers: {
              "x-api-key": process.env.HEYGEN_API_KEY,
              "Content-Type": "application/json",
            },
            timeout: 8000,
          }
        );
        if (response.data && response.data.data && response.data.data.token) {
          sessionToken = response.data.data.token;
        }
      } catch (err) {
        console.error("Failed to fetch token from HeyGen, fallback to mock:", err.message);
        // Continue with mock token — don't throw
      }
    }
    res.json({ sessionToken, success: true, isMock: !process.env.HEYGEN_API_KEY });
  } catch (error) {
    res.status(500).json({ error: error.message, success: false });
  }
});

// ── Routes ────────────────────────────────────────────────────────────────────
app.use("/api/users", authLimiter, userRoutes);
app.use("/api/genotype-matches", genotypematchRoutes);

// ── AI Consultation (protected) ───────────────────────────────────────────────
app.post("/consult", checkIfAuthenticated, async (req, res) => {
  try {
    const { symptoms } = req.body;

    if (!symptoms || typeof symptoms !== "string" || symptoms.trim().length === 0) {
      return res.status(400).json({ error: "Please describe your symptoms." });
    }

    if (!process.env.OPENROUTER_API_KEY) {
      return res.status(200).json({
        advice:
          "⚠️ AI service is currently offline. Please consult a registered health expert through the Consultation tab for medical advice.",
      });
    }

    // Emergency symptom shortcut
    const lower = symptoms.toLowerCase();
    if (lower.includes("severe pain") || lower.includes("difficulty breathing")) {
      return res.json({
        advice: "⚠️ Emergency detected. Please go to the nearest hospital immediately or call emergency services.",
      });
    }

    const response = await axios.post(
      "https://openrouter.ai/api/v1/chat/completions",
      {
        model: "openai/gpt-3.5-turbo",
        messages: [
          {
            role: "system",
            content:
              "You are a compassionate medical assistant specializing in sickle cell disease. Provide helpful, evidence-based advice. Always recommend consulting a doctor for diagnosis or treatment decisions. Keep responses concise and practical.",
          },
          { role: "user", content: `Patient says: ${symptoms}` },
        ],
        max_tokens: 500,
        temperature: 0.7,
      },
      {
        headers: {
          Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://drepalife.app",
          "X-Title": "Drepalife Health Assistant",
        },
        timeout: 15000,
      }
    );

    res.json({ advice: response.data.choices[0].message.content });
  } catch (error) {
    console.error("Consult API error:", error.response?.data || error.message);
    // Always return a friendly message instead of crashing
    res.status(200).json({
      advice:
        "I'm having trouble connecting right now. Please try again in a moment, or visit the Consultation tab to speak with one of our registered health experts.",
    });
  }
});

// ── Health Tips (GET is public, mutations are protected) ──────────────────────
app.get("/health-tips", async (req, res) => {
  try {
    const tips = await HealthTip.find().sort({ createdAt: -1 });
    res.json(tips);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/health-tips", checkIfAuthenticated, async (req, res) => {
  try {
    const { title, content } = req.body;
    if (!title || !content) {
      return res.status(400).json({ error: "Title and content are required." });
    }
    const newTip = new HealthTip({
      title,
      content,
      authorName: req.user.name || "Health Expert",
    });
    await newTip.save();
    res.status(201).json(newTip);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put("/health-tips/:id", checkIfAuthenticated, async (req, res) => {
  try {
    const { id } = req.params;
    const { title, content } = req.body;
    if (!title || !content) {
      return res.status(400).json({ error: "Title and content are required." });
    }
    const updatedTip = await HealthTip.findByIdAndUpdate(
      id,
      { title, content },
      { new: true }
    );
    if (!updatedTip) {
      return res.status(404).json({ error: "Health tip not found" });
    }
    res.json(updatedTip);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete("/health-tips/:id", checkIfAuthenticated, async (req, res) => {
  try {
    const { id } = req.params;
    const deletedTip = await HealthTip.findByIdAndDelete(id);
    if (!deletedTip) {
      return res.status(404).json({ error: "Health tip not found" });
    }
    res.json({ message: "Health tip deleted", success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ── Global error handler ──────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error("Unhandled error:", err);
  res.status(500).json({ message: "Internal server error", success: false });
});

// ── Start server ──────────────────────────────────────────────────────────────
const port = process.env.PORT || 3000;
app.listen(port, "0.0.0.0", () => {
  console.log(`Server running on http://localhost:${port}`);
});

import userModel from "./userModel.js";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";

// Fields that are safe to return to the client (never expose password)
const sanitizeUser = (user) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  gender: user.gender,
  phone: user.phone,
  Emergencycontact: user.Emergencycontact,
  Specialisation: user.Specialisation,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

// Fields that are allowed to be updated (prevents mass-assignment attacks)
const UPDATABLE_FIELDS = ["name", "gender", "phone", "Emergencycontact", "Specialisation"];

export const register = async (req, res) => {
  try {
    const { name, useremail, password, phone, emergencycontact, specialisation, role, gender } =
      req.body;

    // Basic validation
    if (!name || !useremail || !password || !role) {
      return res.status(400).json({ message: "Name, email, password and role are required.", success: false });
    }

    if (password.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters.", success: false });
    }

    // Role whitelist — clients cannot self-assign admin
    const allowedRoles = ["patient", "health_expert"];
    if (!allowedRoles.includes(role)) {
      return res.status(400).json({ message: "Invalid role.", success: false });
    }

    if (role === "health_expert" && !specialisation) {
      return res.status(400).json({
        message: "Specialisation is required for health experts.",
        success: false,
      });
    }

    const existingUser = await userModel.findOne({ email: useremail });
    if (existingUser) {
      return res.status(409).json({
        message: "This email is already registered. Try signing in instead.",
        success: false,
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const newUser = await userModel.create({
      name,
      email: useremail,
      password: hashedPassword,
      role,
      phone,
      gender,
      Emergencycontact: emergencycontact,
      Specialisation: specialisation,
    });

    res.status(201).json({
      message: "User registered successfully",
      user: sanitizeUser(newUser),
      success: true,
    });
  } catch (error) {
    console.error("Register error:", error);
    res.status(500).json({ message: "Server error", success: false });
  }
};

export const login = async (req, res) => {
  try {
    const { useremail, password } = req.body;

    if (!useremail || !password) {
      return res.status(400).json({ message: "Email and password are required.", success: false });
    }

    // ── Hardcoded admin access ────────────────────────────────────────────────
    if (useremail === "admin@drepalife.com" && password === "admin@1234") {
      const adminUser = {
        _id: "admin_static_id",
        name: "Administrator",
        email: "admin@drepalife.com",
        role: "admin",
      };
      const token = jwt.sign({ user: adminUser }, process.env.JWT_SECRET, { expiresIn: "24h" });
      return res.status(200).json({ message: "Login successful", token, success: true, user: adminUser });
    }
    // ─────────────────────────────────────────────────────────────────────────

    const user = await userModel.findOne({ email: useremail });
    if (!user) {
      return res.status(401).json({ message: "Invalid email or password", success: false });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      return res.status(401).json({ message: "Invalid email or password", success: false });
    }

    const safe = sanitizeUser(user);
    const token = jwt.sign({ user: safe }, process.env.JWT_SECRET, { expiresIn: "24h" });

    res.status(200).json({ message: "Login successful", token, success: true, user: safe });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ message: "Server error", success: false });
  }
};

export const getAllUsers = async (req, res) => {
  try {
    // Only admins can list all users
    if (req.user.role !== "admin") {
      return res.status(403).json({ message: "Forbidden", success: false });
    }
    const users = await userModel.find().select("-password");
    res.status(200).json({ users, success: true });
  } catch (error) {
    console.error("getAllUsers error:", error);
    res.status(500).json({ message: "Server error", success: false });
  }
};

export const getAllUsersById = async (req, res) => {
  try {
    const { userId } = req.params;

    // Users can only view their own profile, admins can view any
    if (req.user._id.toString() !== userId && req.user.role !== "admin") {
      return res.status(403).json({ message: "Forbidden", success: false });
    }

    const user = await userModel.findById(userId).select("-password");
    if (!user) {
      return res.status(404).json({ message: "User not found", success: false });
    }
    res.status(200).json({ user, success: true });
  } catch (error) {
    console.error("getAllUsersById error:", error);
    res.status(500).json({ message: "Server error", success: false });
  }
};

export const deleteUserById = async (req, res) => {
  try {
    // Only admins can delete users
    if (req.user.role !== "admin") {
      return res.status(403).json({ message: "Forbidden", success: false });
    }

    const { userId } = req.params;
    const user = await userModel.findByIdAndDelete(userId);
    if (!user) {
      return res.status(404).json({ message: "User not found", success: false });
    }
    res.status(200).json({ message: "User deleted successfully", success: true });
  } catch (error) {
    console.error("deleteUserById error:", error);
    res.status(500).json({ message: "Server error", success: false });
  }
};

export const updateUserById = async (req, res) => {
  try {
    const { userId } = req.params;

    // Users can only update their own profile, admins can update any
    if (req.user._id.toString() !== userId && req.user.role !== "admin") {
      return res.status(403).json({ message: "Forbidden", success: false });
    }

    // Whitelist: only allow safe fields to be updated
    const updates = {};
    for (const field of UPDATABLE_FIELDS) {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: "No valid fields to update.", success: false });
    }

    const updatedUser = await userModel
      .findByIdAndUpdate(userId, updates, { new: true, runValidators: true })
      .select("-password");

    if (!updatedUser) {
      return res.status(404).json({ message: "User not found", success: false });
    }

    res.status(200).json({
      message: "User updated successfully",
      user: updatedUser,
      success: true,
    });
  } catch (error) {
    console.error("updateUserById error:", error);
    res.status(500).json({ message: "Server error", success: false });
  }
};

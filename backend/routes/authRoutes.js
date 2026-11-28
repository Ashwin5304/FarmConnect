const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const multer = require("multer");
const fs = require("fs");
const path = require("path");

const User = require("../models/User");
const { protect } = require("../middleware/authMiddleware");

const router = express.Router();

const profileFolder = path.join(__dirname, "../uploads/profiles");
fs.mkdirSync(profileFolder, { recursive: true });

function publicUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    address: user.address,
    role: user.role,
    profilePicture: user.profilePicture || "",
    upiId: user.role === "farmer" ? (user.upiId || "") : undefined,
    upiHolderName: user.role === "farmer" ? (user.upiHolderName || "") : undefined,
    location: user.location || {
      latitude: null,
      longitude: null,
      formattedAddress: ""
    },
    businessDetails: user.role === "farmer"
      ? (user.businessDetails || {
          identificationType: "",
          identificationNumber: ""
        })
      : undefined
  };
}

function deleteOldProfilePicture(profilePicture) {
  if (!profilePicture || !profilePicture.startsWith("/uploads/profiles/")) {
    return;
  }

  const filename = path.basename(profilePicture);
  const oldPath = path.join(profileFolder, filename);

  if (fs.existsSync(oldPath)) {
    fs.unlinkSync(oldPath);
  }
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, profileFolder),
  filename: (req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const safeExtension = [".jpg", ".jpeg", ".png", ".webp"].includes(extension)
      ? extension
      : ".jpg";
    cb(null, `${req.user.id}-${Date.now()}${safeExtension}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.mimetype)) {
      return cb(new Error("Only JPG, PNG and WebP images are allowed."));
    }
    cb(null, true);
  }
});

// REGISTER
router.post("/register", async (req, res) => {
  try {
    const { name, email, password, phone, address, role } = req.body;

    if (!name || !email || !password || !phone || !address) {
      return res.status(400).json({ message: "Please fill in all required fields." });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ message: "Password must contain at least 6 characters." });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: "Enter a valid email address." });
    }
    if (!/^\+?[0-9\s-]{10,15}$/.test(String(phone))) {
      return res.status(400).json({ message: "Enter a valid phone number." });
    }
    if (!["farmer", "customer"].includes(role || "customer")) {
      return res.status(400).json({ message: "Choose Farmer or Customer as your account type." });
    }

    const normalizedEmail = email.toLowerCase().trim();
    if (await User.findOne({ email: normalizedEmail })) {
      return res.status(409).json({ message: "An account with this email already exists." });
    }

    const hashed = await bcrypt.hash(password, 10);
    const user = await User.create({
      name,
      email: normalizedEmail,
      password: hashed,
      phone,
      address,
      role: role || "customer"
    });

    res.status(201).json({
      message: "Registration successful.",
      user: publicUser(user)
    });
  } catch (error) {
    res.status(500).json({
      message: "Registration failed.",
      detail: error.code === 11000 ? "Email already exists." : error.message
    });
  }
});

// LOGIN
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required." });
    }

    const user = await User.findOne({
      email: email.toLowerCase().trim()
    }).select("+password");

    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ message: "Invalid email or password." });
    }

    const token = jwt.sign(
      { id: user._id.toString(), role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    res.json({
      message: "Login successful.",
      token,
      user: publicUser(user)
    });
  } catch (error) {
    res.status(500).json({ message: "Login failed.", detail: error.message });
  }
});

// GET CURRENT USER
router.get("/me", protect, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("-password");
    if (!user) return res.status(404).json({ message: "Account not found." });
    res.json(publicUser(user));
  } catch (error) {
    res.status(500).json({ message: "Unable to retrieve account." });
  }
});

// GET PROFILE
router.get("/profile", protect, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("-password");
    if (!user) return res.status(404).json({ message: "Profile not found." });
    res.json(publicUser(user));
  } catch (error) {
    res.status(500).json({ message: "Unable to load profile.", detail: error.message });
  }
});

// UPDATE PROFILE
router.put("/profile", protect, async (req, res) => {
  try {
    const { name, phone, address, location, upiId, upiHolderName } = req.body;

    if (!name?.trim() || !phone?.trim() || !address?.trim()) {
      return res.status(400).json({
        message: "Name, phone and address are required."
      });
    }

    if (!/^\+?[0-9\s-]{10,15}$/.test(String(phone))) {
      return res.status(400).json({ message: "Enter a valid phone number." });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found." });

    user.name = name.trim();
    user.phone = phone.trim();
    user.address = address.trim();

    if (location !== undefined) {
      if (location === null) {
        user.location = { latitude: null, longitude: null, formattedAddress: "" };
      } else {
        const latitude = Number(location.latitude);
        const longitude = Number(location.longitude);

        if (
          !Number.isFinite(latitude) ||
          !Number.isFinite(longitude) ||
          latitude < -90 || latitude > 90 ||
          longitude < -180 || longitude > 180
        ) {
          return res.status(400).json({ message: "Invalid geographical coordinates." });
        }

        user.location = {
          latitude,
          longitude,
          formattedAddress: String(location.formattedAddress || "").trim().slice(0, 500)
        };
      }
    }

    // Farmer UPI ID is optional for COD orders, but required for UPI checkout.
    if (user.role === "farmer" && upiId !== undefined) {
      const normalizedUpi = String(upiId || "").trim().toLowerCase();
      if (normalizedUpi && !/^[a-z0-9._-]{2,256}@[a-z0-9.-]{2,64}$/.test(normalizedUpi)) {
        return res.status(400).json({ message: "Enter a valid UPI ID, for example name@okaxis." });
      }
      user.upiId = normalizedUpi;
    }

    if (user.role === "farmer" && upiHolderName !== undefined) {
      const holder = String(upiHolderName || "").trim();
      if (holder.length > 100) return res.status(400).json({ message: "UPI account holder name must be 100 characters or fewer." });
      if (user.upiId && !holder) return res.status(400).json({ message: "Enter the UPI / bank account holder name." });
      user.upiHolderName = holder;
    }

    // Accept both payload shapes so existing frontend versions remain compatible.
    if (user.role === "farmer") {
      const nested = req.body.businessDetails || {};
      const type = req.body.identificationType ?? nested.identificationType ?? "";
      const number = String(
        req.body.identificationNumber ?? nested.identificationNumber ?? ""
      ).trim().toUpperCase();

      if (!["", "GSTIN", "AADHAAR"].includes(type)) {
        return res.status(400).json({ message: "Select GSTIN or Aadhaar." });
      }

      if (type === "GSTIN" && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(number)) {
        return res.status(400).json({ message: "Enter a valid 15-character GSTIN format." });
      }

      if (type === "AADHAAR" && !/^[0-9]{12}$/.test(number)) {
        return res.status(400).json({ message: "Aadhaar must contain exactly 12 digits." });
      }

      if (!type && number) {
        return res.status(400).json({ message: "Select an identification type." });
      }

      user.businessDetails = {
        identificationType: type,
        identificationNumber: number
      };
    }

    await user.save();

    res.json({
      message: "Profile updated successfully.",
      user: publicUser(user)
    });
  } catch (error) {
    res.status(500).json({
      message: "Profile update failed.",
      detail: error.message
    });
  }
});

// UPLOAD PROFILE PICTURE
router.post("/profile/photo", protect, (req, res, next) => {
  upload.single("profilePicture")(req, res, (error) => {
    if (error) {
      const status = error.code === "LIMIT_FILE_SIZE" ? 400 : 400;
      return res.status(status).json({
        message: error.code === "LIMIT_FILE_SIZE"
          ? "Profile picture must be 2 MB or smaller."
          : error.message
      });
    }
    next();
  });
}, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: "Please select a profile picture." });
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      fs.unlinkSync(req.file.path);
      return res.status(404).json({ message: "User not found." });
    }

    const oldPicture = user.profilePicture;
    user.profilePicture = `/uploads/profiles/${req.file.filename}`;
    await user.save();

    // Delete the old file only after the new profile picture has been saved.
    try { deleteOldProfilePicture(oldPicture); } catch (e) { /* keep successful upload */ }

    res.json({
      message: "Profile picture updated successfully.",
      profilePicture: user.profilePicture
    });
  } catch (error) {
    if (req.file && fs.existsSync(req.file.path)) {
      try { fs.unlinkSync(req.file.path); } catch (e) {}
    }
    res.status(500).json({ message: "Profile picture upload failed.", detail: error.message });
  }
});

// REMOVE PROFILE PICTURE
router.delete("/profile/photo", protect, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found." });

    const oldPicture = user.profilePicture;
    user.profilePicture = "";
    await user.save();

    try { deleteOldProfilePicture(oldPicture); } catch (e) { /* DB update succeeded */ }

    res.json({ message: "Profile picture removed successfully." });
  } catch (error) {
    res.status(500).json({ message: "Unable to remove profile picture.", detail: error.message });
  }
});

module.exports = router;

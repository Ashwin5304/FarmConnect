const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true
    },
    password: {
      type: String,
      required: true,
      select: false
    },
    phone: {
      type: String,
      required: true,
      trim: true
    },
    address: {
      type: String,
      required: true,
      trim: true
    },
    role: {
      type: String,
      enum: ["farmer", "customer", "admin"],
      default: "customer"
    },
    profilePicture: {
      type: String,
      default: ""
    },
    upiId: {
      type: String,
      trim: true,
      lowercase: true,
      default: ""
    },
    upiHolderName: {
      type: String,
      trim: true,
      maxlength: 100,
      default: ""
    },
    location: {
      latitude: {
        type: Number,
        default: null
      },
      longitude: {
        type: Number,
        default: null
      },
      // Human-readable address returned by reverse geocoding.
      formattedAddress: {
        type: String,
        default: ""
      }
    },
    businessDetails: {
      identificationType: {
        type: String,
        enum: ["GSTIN", "AADHAAR", ""],
        default: ""
      },
      identificationNumber: {
        type: String,
        default: ""
      }
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.model("User", userSchema);

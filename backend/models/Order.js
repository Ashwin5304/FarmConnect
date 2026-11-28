const mongoose = require("mongoose");

const orderItemSchema = new mongoose.Schema({
  product: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Product",
    required: true
  },
  name: { type: String, required: true },
  price: { type: Number, required: true, min: 0 },
  taxRate: { type: Number, default: 0, min: 0, max: 100 },
  taxAmount: { type: Number, default: 0, min: 0 },
  quantity: { type: Number, required: true, min: 0.01 },
  unit: { type: String, required: true },
  lineTotal: { type: Number, required: true, min: 0 }
}, { _id: false });

const orderSchema = new mongoose.Schema({
  checkoutGroupId: { type: String, index: true },

  customer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true
  },

  farmer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true
  },

  items: {
    type: [orderItemSchema],
    required: true
  },

  subtotal: { type: Number, required: true, min: 0, default: 0 },
  taxTotal: { type: Number, required: true, min: 0, default: 0 },
  deliveryCharge: { type: Number, required: true, min: 0, default: 0 },
  total: { type: Number, required: true, min: 0 },

  phone: { type: String, required: true },
  address: { type: String, required: true },
  notes: { type: String, default: "" },

  // Supports both COD and UPI payments
  paymentMethod: {
    type: String,
    enum: ["Cash on Delivery", "UPI"],
    default: "Cash on Delivery"
  },

  // UPI payment tracking
  paymentStatus: {
    type: String,
    enum: ["Pending", "Submitted", "Paid"],
    default: "Pending"
  },

  upiId: { type: String, default: "" },
  upiName: { type: String, default: "" },
  paymentReference: { type: String, default: "" },

  status: {
    type: String,
    enum: [
      "Pending",
      "Accepted",
      "Preparing",
      "Out for Delivery",
      "Delivered",
      "Rejected",
      "Cancelled"
    ],
    default: "Pending"
  },

  stockRestored: { type: Boolean, default: false }

}, { timestamps: true });

module.exports = mongoose.model("Order", orderSchema);
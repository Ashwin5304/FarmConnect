const mongoose = require("mongoose");

const productSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  category: { type: String, required: true },
  description: { type: String, default: "" },
  price: { type: Number, required: true, min: 0.01 },
  // Tax rate is the percentage already included in the listed selling price.
  taxRate: { type: Number, default: 0, min: 0, max: 100 },
  quantity: { type: Number, required: true, min: 0 },
  unit: { type: String, required: true },
  imageUrl: { type: String, default: "" },
  images: { type: [String], default: [] },
  farmer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
}, { timestamps: true });

module.exports = mongoose.model("Product", productSchema);

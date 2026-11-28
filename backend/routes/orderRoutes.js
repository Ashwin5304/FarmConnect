const express = require("express");
const mongoose = require("mongoose");
const { randomUUID } = require("crypto");
const Order = require("../models/Order");
const Product = require("../models/Product");
const { protect, allowRoles } = require("../middleware/authMiddleware");
const router = express.Router();

const roundMoney = value => Number(Number(value).toFixed(2));

// One farmer-specific order is created for each farmer. The delivery charge is
// calculated once for the whole checkout and stored on the first sub-order only.
router.post("/", protect, allowRoles("customer"), async (req, res) => {
  const reserved = [];
  const createdOrders = [];
  try {
    const { items, phone, address, notes = "", paymentMethod = "Cash on Delivery" } = req.body;
    if (!["Cash on Delivery", "UPI"].includes(paymentMethod)) return res.status(400).json({ message: "Choose a valid payment method." });
    if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ message: "Your cart is empty." });
    if (!phone || !/^\+?[0-9\s-]{10,15}$/.test(String(phone))) return res.status(400).json({ message: "Enter a valid contact number." });
    if (!address || String(address).trim().length < 8) return res.status(400).json({ message: "Enter a complete delivery address." });
    if (items.length > 30) return res.status(400).json({ message: "You can order up to 30 different products at once." });

    const quantities = new Map();
    for (const item of items) {
      if (!mongoose.isValidObjectId(item.productId) || !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0)
        return res.status(400).json({ message: "Invalid product or quantity in cart." });
      const key = String(item.productId);
      quantities.set(key, (quantities.get(key) || 0) + Number(item.quantity));
    }

    const productIds = [...quantities.keys()];
    const products = await Product.find({ _id: { $in: productIds } }).populate("farmer", "name upiId upiHolderName");
    if (products.length !== productIds.length) return res.status(400).json({ message: "One or more products are no longer available. Refresh your cart." });

    const grouped = new Map();
    let checkoutSubtotal = 0;
    let checkoutTaxTotal = 0;

    for (const product of products) {
      const quantity = quantities.get(product._id.toString());
      if (!product.farmer) throw new Error(`${product.name} has no valid farmer account.`);
      if (paymentMethod === "UPI" && !product.farmer.upiId) throw new Error(`${product.farmer.name} has not added a UPI ID yet. Choose Cash on Delivery or contact the farmer.`);
      if (product.quantity < quantity) throw new Error(`${product.name} has only ${product.quantity} ${product.unit} available.`);

      const lineTotal = roundMoney(product.price * quantity);
      const taxRate = Number(product.taxRate || 0);
      // Price is tax-inclusive: extract the tax portion rather than adding tax again.
      const taxAmount = roundMoney(lineTotal * taxRate / (100 + taxRate));
      checkoutSubtotal = roundMoney(checkoutSubtotal + lineTotal);
      checkoutTaxTotal = roundMoney(checkoutTaxTotal + taxAmount);

      const farmerId = product.farmer._id.toString();
      if (!grouped.has(farmerId)) grouped.set(farmerId, []);
      grouped.get(farmerId).push({
        product, quantity,
        item: { product: product._id, name: product.name, price: product.price, taxRate, taxAmount, quantity, unit: product.unit, lineTotal }
      });
    }

    // Reserve stock conditionally so simultaneous orders cannot oversell.
    for (const product of products) {
      const quantity = quantities.get(product._id.toString());
      const updated = await Product.findOneAndUpdate(
        { _id: product._id, quantity: { $gte: quantity } },
        { $inc: { quantity: -quantity } },
        { new: true }
      );
      if (!updated) throw new Error(`${product.name} stock changed. Please refresh your cart and try again.`);
      reserved.push({ productId: product._id, quantity });
    }

    const deliveryCharge = checkoutSubtotal < 200 ? 40 : 0;
    const checkoutGroupId = randomUUID();
    let firstOrder = true;

    for (const [farmerId, farmerItems] of grouped.entries()) {
      const orderItems = farmerItems.map(entry => entry.item);
      const subtotal = roundMoney(orderItems.reduce((sum, item) => sum + item.lineTotal, 0));
      const taxTotal = roundMoney(orderItems.reduce((sum, item) => sum + item.taxAmount, 0));
      const allocatedDelivery = firstOrder ? deliveryCharge : 0;
      const total = roundMoney(subtotal + allocatedDelivery);

      const order = await Order.create({
        checkoutGroupId,
        customer: req.user.id,
        farmer: farmerId,
        items: orderItems,
        subtotal,
        taxTotal,
        deliveryCharge: allocatedDelivery,
        total,
        phone: String(phone).trim(),
        address: String(address).trim(),
        notes: String(notes).trim(),
        paymentMethod,
        upiId: paymentMethod === "UPI" ? farmerItems[0].product.farmer.upiId : "",
        upiName: paymentMethod === "UPI" ? (farmerItems[0].product.farmer.upiHolderName || farmerItems[0].product.farmer.name) : ""
      });
      createdOrders.push(order);
      firstOrder = false;
    }

    res.status(201).json({
      message: "Order placed successfully.",
      checkout: {
        checkoutGroupId,
        subtotal: checkoutSubtotal,
        taxTotal: checkoutTaxTotal,
        deliveryCharge,
        total: roundMoney(checkoutSubtotal + deliveryCharge)
      },
      orders: createdOrders.map(order => ({ id: order._id, total: order.total, farmer: order.farmer, paymentMethod: order.paymentMethod, upiId: order.upiId, upiName: order.upiName }))
    });
  } catch (error) {
    for (const item of reserved) await Product.updateOne({ _id: item.productId }, { $inc: { quantity: item.quantity } }).catch(() => {});
    for (const order of createdOrders) await Order.deleteOne({ _id: order._id }).catch(() => {});
    res.status(400).json({ message: error.message || "Could not place order." });
  }
});

router.get("/mine", protect, allowRoles("customer"), async (req, res) => {
  try {
    const orders = await Order.find({ customer: req.user.id }).populate("farmer", "name phone upiId upiHolderName").sort({ createdAt: -1 });
    res.json(orders);
  } catch (error) { res.status(500).json({ message: "Could not load your orders.", detail: error.message }); }
});

router.get("/farmer", protect, allowRoles("farmer"), async (req, res) => {
  try {
    const orders = await Order.find({ farmer: req.user.id }).populate("customer", "name email phone").sort({ createdAt: -1 });
    res.json(orders);
  } catch (error) { res.status(500).json({ message: "Could not load farmer orders.", detail: error.message }); }
});

async function restoreStock(order) {
  if (order.stockRestored) return;
  for (const item of order.items) await Product.updateOne({ _id: item.product }, { $inc: { quantity: item.quantity } });
  order.stockRestored = true;
}

router.patch("/:id/status", protect, allowRoles("farmer"), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid order ID." });
    const { status } = req.body;
    const allowed = { Pending: ["Accepted", "Rejected"], Accepted: ["Preparing"], Preparing: ["Out for Delivery"], "Out for Delivery": ["Delivered"] };
    const order = await Order.findOne({ _id: req.params.id, farmer: req.user.id });
    if (!order) return res.status(404).json({ message: "Order not found." });
    if (!allowed[order.status]?.includes(status)) return res.status(400).json({ message: `Cannot change order from ${order.status} to ${status}.` });
    if (status === "Rejected" && order.paymentMethod === "UPI" && order.paymentStatus !== "Pending") return res.status(400).json({ message: "This UPI payment has been submitted. Verify and resolve the payment before rejecting the order." });
    if (status === "Delivered" && order.paymentMethod === "UPI" && order.paymentStatus !== "Paid") return res.status(400).json({ message: "Verify the UPI payment before marking this order delivered." });
    if (status === "Rejected") await restoreStock(order);
    order.status = status;
    await order.save();
    res.json({ message: `Order marked ${status}.`, order });
  } catch (error) { res.status(500).json({ message: "Could not update order.", detail: error.message }); }
});

// Customer submits a UPI payment claim after paying in their UPI app.
router.patch("/:id/payment-submitted", protect, allowRoles("customer"), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid order ID." });
    const order = await Order.findOne({ _id: req.params.id, customer: req.user.id });
    if (!order) return res.status(404).json({ message: "Order not found." });
    if (order.paymentMethod !== "UPI") return res.status(400).json({ message: "This order does not use UPI." });
    if (order.paymentStatus !== "Pending") return res.status(400).json({ message: "Payment has already been submitted or verified." });
    order.paymentReference = String(req.body.paymentReference || "").trim().slice(0, 40);
    order.paymentStatus = "Submitted";
    await order.save();
    res.json({ message: "Payment marked as submitted. The farmer must verify the payment in their UPI app or bank account.", order });
  } catch (error) { res.status(500).json({ message: "Could not submit payment status.", detail: error.message }); }
});

// Only the farmer who owns the order can confirm receipt of the UPI payment.
router.patch("/:id/payment-verified", protect, allowRoles("farmer"), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid order ID." });
    const order = await Order.findOne({ _id: req.params.id, farmer: req.user.id });
    if (!order) return res.status(404).json({ message: "Order not found." });
    if (order.paymentMethod !== "UPI" || order.paymentStatus !== "Submitted") return res.status(400).json({ message: "There is no submitted UPI payment to verify." });
    order.paymentStatus = "Paid";
    await order.save();
    res.json({ message: "UPI payment verified and marked as paid.", order });
  } catch (error) { res.status(500).json({ message: "Could not verify payment.", detail: error.message }); }
});

// Customer submits a UPI payment claim after paying in their UPI app.
router.patch("/:id/payment-submitted", protect, allowRoles("customer"), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid order ID." });
    const order = await Order.findOne({ _id: req.params.id, customer: req.user.id });
    if (!order) return res.status(404).json({ message: "Order not found." });
    if (order.paymentMethod !== "UPI") return res.status(400).json({ message: "This order does not use UPI." });
    if (order.paymentStatus !== "Pending") return res.status(400).json({ message: "Payment has already been submitted or verified." });
    order.paymentReference = String(req.body.paymentReference || "").trim().slice(0, 40);
    order.paymentStatus = "Submitted";
    await order.save();
    res.json({ message: "Payment marked as submitted. The farmer must verify the payment in their UPI app or bank account.", order });
  } catch (error) { res.status(500).json({ message: "Could not submit payment status.", detail: error.message }); }
});

// Only the farmer who owns the order can confirm receipt of the UPI payment.
router.patch("/:id/payment-verified", protect, allowRoles("farmer"), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid order ID." });
    const order = await Order.findOne({ _id: req.params.id, farmer: req.user.id });
    if (!order) return res.status(404).json({ message: "Order not found." });
    if (order.paymentMethod !== "UPI" || order.paymentStatus !== "Submitted") return res.status(400).json({ message: "There is no submitted UPI payment to verify." });
    order.paymentStatus = "Paid";
    await order.save();
    res.json({ message: "UPI payment verified and marked as paid.", order });
  } catch (error) { res.status(500).json({ message: "Could not verify payment.", detail: error.message }); }
});

router.patch("/:id/cancel", protect, allowRoles("customer"), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid order ID." });
    const order = await Order.findOne({ _id: req.params.id, customer: req.user.id });
    if (!order) return res.status(404).json({ message: "Order not found." });
    if (order.status !== "Pending") return res.status(400).json({ message: "Only pending orders can be cancelled. Contact the farmer if the order was already accepted." });
    if (order.paymentMethod === "UPI" && order.paymentStatus !== "Pending") return res.status(400).json({ message: "A submitted UPI payment cannot be cancelled here. Contact the farmer to resolve it." });
    await restoreStock(order);
    order.status = "Cancelled";
    await order.save();
    res.json({ message: "Order cancelled successfully." });
  } catch (error) { res.status(500).json({ message: "Could not cancel order.", detail: error.message }); }
});

module.exports = router;

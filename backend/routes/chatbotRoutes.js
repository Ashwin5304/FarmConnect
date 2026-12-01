const express = require("express");
const jwt = require("jsonwebtoken");
const Product = require("../models/Product");
const Order = require("../models/Order");

const router = express.Router();

// Optional authentication: public visitors can search products,
// while logged-in users can access their own order information.
function optionalAuth(req, res, next) {
  const header = req.headers.authorization;

  if (header && header.startsWith("Bearer ")) {
    try {
      const decoded = jwt.verify(
        header.split(" ")[1],
        process.env.JWT_SECRET
      );

      req.user = {
        id: decoded.id,
        role: decoded.role
      };
    } catch {
      return res.status(401).json({
        message: "Your session has expired. Please log in again."
      });
    }
  }

  next();
}

router.post("/message", optionalAuth, async (req, res) => {
  try {
    const message = String(req.body.message || "").trim();

    if (!message || message.length > 500) {
      return res.status(400).json({
        message: "Enter a message of up to 500 characters."
      });
    }

    const lower = message.toLowerCase();

    let context = "";

    // Retrieve actual available products from MongoDB.
    if (
      /product|vegetable|fruit|price|available|stock|tomato|onion|rice|buy|search|find|sell|category|fertilizer|seed/.test(lower)
    ) {
      const words = lower
        .replace(/[^\w\s]/g, "")
        .split(/\s+/)
        .filter(word => word.length > 2)
        .slice(0, 5);

      let products = await Product.find({
        quantity: { $gt: 0 }
      })
        .populate("farmer", "name")
        .sort({ createdAt: -1 })
        .limit(30)
        .lean();

      const matched = products.filter(product => {
        const text = [
          product.name,
          product.category,
          product.description
        ].join(" ").toLowerCase();

        return words.some(word => text.includes(word));
      });

      products = matched.length ? matched : products.slice(0, 10);

      context += "\nAVAILABLE FARMCONNECT PRODUCTS:\n";

      context += products.map(product =>
        `Product: ${product.name}, Category: ${product.category}, Price: ₹${product.price}/${product.unit}, Stock: ${product.quantity} ${product.unit}, Farmer: ${product.farmer?.name || "Local Farmer"}`
      ).join("\n");
    }

    // Retrieve only the authenticated user's own orders.
    if (
      req.user &&
      /order|purchase|delivery|tracking|payment|upi|status/.test(lower)
    ) {
      let orders;

      if (req.user.role === "customer") {
        orders = await Order.find({
          customer: req.user.id
        })
          .populate("farmer", "name")
          .sort({ createdAt: -1 })
          .limit(10)
          .lean();
      } else if (req.user.role === "farmer") {
        orders = await Order.find({
          farmer: req.user.id
        })
          .populate("customer", "name")
          .sort({ createdAt: -1 })
          .limit(10)
          .lean();
      }

      context += "\nAUTHENTICATED USER'S RECENT ORDERS:\n";

      context += (orders || []).map(order =>
        `Order ID: ${order._id}, Total: ₹${order.total}, Status: ${order.status}, Payment: ${order.paymentMethod}, Payment Status: ${order.paymentStatus}, ${req.user.role === "farmer" ? "Customer" : "Farmer"}: ${req.user.role === "farmer" ? order.customer?.name : order.farmer?.name}`
      ).join("\n") || "No orders found.";
    }

    // FarmBot AI instructions.
    const systemPrompt = `
You are FarmBot, the friendly agricultural and shopping assistant
for FarmConnect, an Indian farmer-to-customer marketplace.

Your responsibilities:
1. Help customers find agricultural products.
2. Explain product prices and availability using supplied data.
3. Help farmers understand FarmConnect features.
4. Explain order status and payment procedures.
5. Give general agricultural education.
6. Answer in simple, friendly language.
7. Use Indian Rupees when discussing prices.
8. Never invent products, stock, prices or order information.
9. Only discuss order records supplied in the context.
10. Never claim a UPI payment is verified unless the supplied
    order data says Paid.
11. Do not recommend pesticide dosage or chemical mixing without
    verified product-label information. Encourage users to follow
    approved labels and consult qualified agricultural experts.
12. If information is unavailable, say so honestly.

FarmConnect information:
- Customers can purchase products listed by farmers.
- Customers can choose Cash on Delivery or direct UPI QR payment.
- UPI payment is manually verified by the farmer.
- Farmers manage their own products and incoming orders.

Use the following live database information when relevant:
${context || "No additional live database information is available."}
`;

    // Connect FarmBot to the locally installed Ollama AI model.
    const history = Array.isArray(req.body.history)
      ? req.body.history.slice(-8).map(item => ({
          role: item.role === "assistant" ? "assistant" : "user",
          content: String(item.content || "").slice(0, 1000)
        }))
      : [];

    const ollamaUrl = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
    const ollamaModel = process.env.OLLAMA_MODEL || "llama3.2";

    const response = await fetch(`${ollamaUrl}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: ollamaModel,
        messages: [
          {
            role: "system",
            content: systemPrompt
          },
          ...history,
          {
            role: "user",
            content: message
          }
        ],
        stream: false,
        options: {
          temperature: 0.5,
          num_predict: 600
        }
      }),
      signal: AbortSignal.timeout(120000)
    });

    const data = await response.json();

    if (!response.ok) {
      console.error("Ollama error:", data);

      return res.status(502).json({
        message: "FarmBot AI is temporarily unavailable. Please try again."
      });
    }

    const reply = data.message?.content;

    return res.json({
      reply: reply || "Sorry, I could not generate a response."
    });

  } catch (error) {
    console.error("FarmBot error:", error);

    res.status(500).json({
      message: "FarmBot encountered an error. Please try again."
    });
  }
});

module.exports = router;
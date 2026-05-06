// ================= BACKEND =================

// server.js
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
require("dotenv").config();

const { chromium } = require("playwright");
const cron = require("node-cron");

const app = express();

app.use(cors());
app.use(express.json());

// MongoDB Connection
mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log("MongoDB Connected"))
  .catch(err => console.log(err));

// Product Model
const Product = mongoose.model("Product", new mongoose.Schema({
  url: String,
  name: String,
  image: String,
  currentPrice: Number,
  targetPrice: Number,
  availability: String,
  priceHistory: [
    {
      price: Number,
      date: { type: Date, default: Date.now }
    }
  ]
}));

// Scraper Function
async function scrapeProduct(url) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  await page.setExtraHTTPHeaders({
    "User-Agent": "Mozilla/5.0"
  });

  await page.goto(url, { waitUntil: "domcontentloaded" });

  let name, price, image;

  try {
    if (url.includes("amazon")) {
      name = await page.textContent("#productTitle");
      price = await page.textContent(".a-price-whole");
      image = await page.getAttribute("#imgTagWrapperId img", "src");
    }

    if (url.includes("flipkart")) {
      name = await page.textContent("span.B_NuCI");
      price = await page.textContent("div._30jeq3");
      image = await page.getAttribute("img._396cs4", "src");
    }
  } catch (err) {
    console.log("Scraping error:", err);
  }

  await browser.close();

  return {
    name: name?.trim(),
    price: parseInt(price?.replace(/[^\d]/g, "")),
    image
  };
}

// Routes
app.post("/api/products/add", async (req, res) => {
  try {
    const { url, targetPrice } = req.body;

    const data = await scrapeProduct(url);

    if (!data.price) {
      return res.status(400).json({ error: "Invalid product" });
    }

    const product = new Product({
      url,
      name: data.name,
      image: data.image,
      currentPrice: data.price,
      targetPrice,
      priceHistory: [{ price: data.price }]
    });

    await product.save();
    res.json(product);

  } catch (err) {
    res.status(500).json({ error: "Error adding product" });
  }
});

app.get("/api/products", async (req, res) => {
  const products = await Product.find();
  res.json(products);
});

// Cron Job (Every 3 Hours)
cron.schedule("0 */3 * * *", async () => {
  console.log("Checking prices...");

  const products = await Product.find();

  for (let product of products) {
    const data = await scrapeProduct(product.url);

    if (!data.price) continue;

    if (data.price !== product.currentPrice) {
      product.currentPrice = data.price;

      product.priceHistory.push({
        price: data.price
      });

      await product.save();

      console.log(`Price updated: ${product.name}`);
    }
  }
});

// Start Server
app.listen(process.env.PORT || 5000, () => {
  console.log("Server running...");
});


// ================= FRONTEND =================

// App.js
import React, { useEffect, useState } from "react";
import axios from "axios";

export default function App() {
  const [url, setUrl] = useState("");
  const [targetPrice, setTargetPrice] = useState("");
  const [products, setProducts] = useState([]);

  const API = "http://localhost:5000/api/products";

  const fetchProducts = async () => {
    const res = await axios.get(API);
    setProducts(res.data);
  };

  const addProduct = async () => {
    await axios.post(API + "/add", {
      url,
      targetPrice
    });

    setUrl("");
    setTargetPrice("");
    fetchProducts();
  };

  useEffect(() => {
    fetchProducts();
  }, []);

  return (
    <div style={{ padding: 20 }}>
      <h1>Price Tracker</h1>

      <input
        placeholder="Product URL"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
      />

      <input
        placeholder="Target Price"
        value={targetPrice}
        onChange={(e) => setTargetPrice(e.target.value)}
      />

      <button onClick={addProduct}>Add</button>

      <div>
        {products.map((p) => (
          <div key={p._id}>
            <img src={p.image} width="100" alt="" />
            <h3>{p.name}</h3>
            <p>₹{p.currentPrice}</p>
            <p>Target: ₹{p.targetPrice}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
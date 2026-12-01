import React, { useState } from "react";
import { MessageCircle, X, Send, Sprout, Bot, User, Minimize2 } from "lucide-react";
import "./Chatbot.css";

const API = window.location.hostname === "localhost"
  ? "http://localhost:5000/api"
  : "https://farmconnect-hgon.onrender.com/api";

const suggestions = [
  "Find fresh vegetables",
  "How can I track my order?",
  "How does UPI payment work?",
  "Give me farming tips"
];

export default function Chatbot() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState([
    {
      role: "assistant",
      content: "Hello! I'm FarmBot 🌱 Your FarmConnect assistant. I can help you find products, track orders and answer farming questions. How can I help you today?"
    }
  ]);

  async function sendMessage(text = input) {
    const message = text.trim();
    if (!message || loading) return;

    setMessages(previous => [
      ...previous,
      { role: "user", content: message }
    ]);

    setInput("");
    setLoading(true);

    try {
      const token = sessionStorage.getItem("token");

      const response = await fetch(`${API}/chatbot/message`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          message,
          history: messages.slice(-8).map(item => ({
            role: item.role,
            content: item.content
          }))
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to get a response.");
      }

      setMessages(previous => [
        ...previous,
        { role: "assistant", content: data.reply }
      ]);
    } catch (error) {
      setMessages(previous => [
        ...previous,
        {
          role: "assistant",
          content: error.message || "Sorry, FarmBot is temporarily unavailable. Please try again."
        }
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {!open && (
        <button
          className="farmbot-launcher"
          onClick={() => setOpen(true)}
          aria-label="Open FarmBot assistant"
        >
          <MessageCircle size={25} />
          <span>Ask FarmBot</span>
          <i />
        </button>
      )}

      {open && (
        <section className="farmbot-window">
          <header className="farmbot-header">
            <div className="farmbot-brand-icon">
              <Sprout size={25} />
            </div>

            <div className="farmbot-header-info">
              <h3>FarmBot</h3>
              <span><i /> Your FarmConnect Assistant</span>
            </div>

            <button
              onClick={() => setOpen(false)}
              aria-label="Close chatbot"
            >
              <Minimize2 size={19} />
            </button>
          </header>

          <div className="farmbot-welcome">
            <span>🌱</span>
            <div>
              <strong>Welcome to FarmBot!</strong>
              <p>Your smart farming and shopping assistant.</p>
            </div>
          </div>

          <div className="farmbot-messages">
            {messages.map((message, index) => (
              <div
                key={index}
                className={`farmbot-message ${message.role}`}
              >
                <div className="farmbot-message-icon">
                  {message.role === "assistant"
                    ? <Bot size={17} />
                    : <User size={17} />}
                </div>

                <div className="farmbot-bubble">
                  {message.content}
                </div>
              </div>
            ))}

            {loading && (
              <div className="farmbot-typing">
                FarmBot is thinking...
              </div>
            )}

            {messages.length === 1 && (
              <div className="farmbot-suggestions">
                <p>Try asking:</p>

                {suggestions.map(item => (
                  <button
                    key={item}
                    onClick={() => sendMessage(item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
            )}
          </div>

          <form
            className="farmbot-input-area"
            onSubmit={e => {
              e.preventDefault();
              sendMessage();
            }}
          >
            <input
              value={input}
              onChange={e => setInput(e.target.value)}
              placeholder="Ask FarmBot anything..."
              disabled={loading}
            />

            <button disabled={loading || !input.trim()}>
              <Send size={19} />
            </button>
          </form>

          <footer className="farmbot-footer">
            Powered by FarmConnect AI
          </footer>
        </section>
      )}
    </>
  );
}
import React from "react";
import Link from "next/link";
import "./landing.css";

export default function LandingPage() {
  return (
    <div className="landing-container">
      <div className="landing-content">
        <header className="landing-header">
          <div className="badge" id="badge-studio-announcement">
            <span>⚡</span> Introducing Workflow Studio v2
          </div>
          <h1 className="landing-title">
            Visual Conversational AI Workflow Builder
          </h1>
          <p className="landing-subtitle">
            Design, simulate, and test complex dialog trees, API integrations, and natural language routing in a self-contained premium workspace.
          </p>
          <div style={{ marginTop: "1rem" }}>
            <Link href="/studio" className="cta-button" id="btn-enter-workspace">
              Enter Studio Workspace
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="5" y1="12" x2="19" y2="12" />
                <polyline points="12 5 19 12 12 19" />
              </svg>
            </Link>
          </div>
        </header>

        <section className="features-grid">
          <div className="feature-card" id="feat-visual-editor">
            <div className="feature-icon">⛓️</div>
            <h3 className="feature-title">Visual Node Canvas</h3>
            <p className="feature-description">
              Drag, connect, and customize execution blocks including triggers, API calls, logic gates, and user prompts using React Flow.
            </p>
          </div>

          <div className="feature-card" id="feat-engine-simulator">
            <div className="feature-icon">▶</div>
            <h3 className="feature-title">Chat Simulator</h3>
            <p className="feature-description">
              Simulate chat interactions in real-time. Watch the canvas highlight active nodes as the execution engine processes inputs.
            </p>
          </div>

          <div className="feature-card" id="feat-nlu-routing">
            <div className="feature-icon">🧠</div>
            <h3 className="feature-title">Intent NLU Routing</h3>
            <p className="feature-description">
              Define training phrases and test intent confidence score mapping directly within the designer workspace.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}

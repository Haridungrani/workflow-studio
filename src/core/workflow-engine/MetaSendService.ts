/**
 * MetaSendService
 *
 * Posts WhatsApp API payloads to Meta Graph API sequentially.
 * Reads credentials from .whatsapp-config.json (runtime config store).
 *
 * Used by: src/app/api/whatsapp/webhook/route.ts
 */

import { promises as fs } from "fs";
import path from "path";
import { WAApiPayload } from "./WAOutputConverter";

const CONFIG_PATH = path.join(process.cwd(), ".whatsapp-config.json");
const META_API_VERSION = "v19.0";

interface WAConfig {
  phoneNumberId: string;
  accessToken: string;
  appSecret: string;
  verifyToken: string;
  defaultWorkflowId: string;
  templateName: string;
  sessionTtlMinutes: number;
}

async function loadConfig(): Promise<WAConfig> {
  try {
    const raw = await fs.readFile(CONFIG_PATH, "utf-8");
    return JSON.parse(raw) as WAConfig;
  } catch {
    // Fall back to env vars if config file is absent
    return {
      phoneNumberId: process.env.META_WA_PHONE_NUMBER_ID ?? "",
      accessToken: process.env.META_WA_ACCESS_TOKEN ?? "",
      appSecret: process.env.META_WA_APP_SECRET ?? "",
      verifyToken: process.env.META_WA_VERIFY_TOKEN ?? "",
      defaultWorkflowId: process.env.META_WA_DEFAULT_WORKFLOW_ID ?? "",
      templateName: process.env.META_WA_TEMPLATE_NAME ?? "",
      sessionTtlMinutes: Number(process.env.META_WA_SESSION_TTL_MINUTES ?? 1440),
    };
  }
}

export class MetaSendService {
  /**
   * Send an array of WA API payloads to `toPhone` sequentially.
   * Each payload is posted to the Meta Graph API messages endpoint.
   */
  async sendPayloads(payloads: WAApiPayload[], toPhone: string): Promise<void> {
    if (!payloads.length) return;

    const config = await loadConfig();
    if (!config.phoneNumberId || !config.accessToken) {
      throw new Error("[MetaSendService] Missing phoneNumberId or accessToken in config");
    }

    const url = `https://graph.facebook.com/${META_API_VERSION}/${config.phoneNumberId}/messages`;

    for (const payload of payloads) {
      const body = { ...payload, to: toPhone };
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.accessToken}`,
        },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        console.error("[MetaSendService] Failed to send payload:", err);
        // Continue sending remaining payloads even if one fails
      }
    }
  }

  /**
   * Send a pre-approved template message (used when 24-hour window has expired).
   */
  async sendTemplateMessage(toPhone: string, templateName?: string): Promise<void> {
    const config = await loadConfig();
    const tmpl = templateName ?? config.templateName;
    if (!tmpl) return;

    const url = `https://graph.facebook.com/${META_API_VERSION}/${config.phoneNumberId}/messages`;

    const body = {
      messaging_product: "whatsapp",
      to: toPhone,
      type: "template",
      template: {
        name: tmpl,
        language: { code: "en_US" },
      },
    };

    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.accessToken}`,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      console.error("[MetaSendService] Failed to send template message:", err);
    }
  }

  /**
   * Returns true if the 24-hour messaging window is still open.
   * Meta allows free-form messages only within 24 hours of the last user message.
   */
  isWindowOpen(lastMessageAt: string | undefined): boolean {
    if (!lastMessageAt) return false;
    const last = new Date(lastMessageAt).getTime();
    return Date.now() - last < 24 * 60 * 60 * 1000;
  }
}

export const metaSendService = new MetaSendService();

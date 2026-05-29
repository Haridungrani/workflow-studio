/**
 * WAInputConverter
 *
 * Converts incoming Meta WhatsApp webhook payloads into the plain
 * { from, inputString, messageId } format expected by the workflow engine.
 *
 * Called by: src/app/api/whatsapp/webhook/route.ts (POST handler)
 */

export interface WAMessage {
  from: string;        // sender phone number, e.g. "919876543210"
  inputString: string; // normalised text/action id for the engine
  messageId: string;   // wamid for deduplication
}

/**
 * Extract engine-compatible input from a Meta webhook body.
 * Returns null when the event is a status/delivery receipt (not a user message).
 */
export function convertWebhookToEngineInput(body: any): WAMessage | null {
  const msg = body?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
  if (!msg) return null;

  const from: string = msg.from;
  const messageId: string = msg.id;
  let inputString: string;

  switch (msg.type) {
    case "text":
      inputString = msg.text?.body?.trim() ?? "";
      break;

    case "interactive":
      if (msg.interactive?.type === "button_reply") {
        inputString = msg.interactive.button_reply.id ?? "";
      } else if (msg.interactive?.type === "list_reply") {
        inputString = msg.interactive.list_reply.id ?? "";
      } else {
        inputString = "";
      }
      break;

    case "button":
      // Template button reply
      inputString = msg.button?.payload ?? msg.button?.text ?? "";
      break;

    default:
      // image, audio, video, document, location, sticker, reaction, etc.
      inputString = "";
  }

  return { from, inputString, messageId };
}

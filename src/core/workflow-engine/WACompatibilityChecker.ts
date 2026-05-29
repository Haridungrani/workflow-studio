/**
 * WACompatibilityChecker
 *
 * Scans a workflow's nodes and returns a compatibility report for WhatsApp.
 * Used by the WhatsApp setup page to show per-workflow issue counts and scores.
 */

export type WACompatLabel = "Fully Compatible" | "Minor Issues" | "Not Compatible";

export interface WACompatIssue {
  nodeId: string;
  nodeName: string;
  nodeType: string;
  reason: string;
}

export interface WACompatResult {
  score: number; // 0–100
  label: WACompatLabel;
  issues: WACompatIssue[];
  totalNodes: number;
}

// Node types that are fundamentally incompatible with WhatsApp
const INCOMPATIBLE_NODE_TYPES = new Set(["fileUpload", "customCode", "ui"]);

// Content types within message nodes that don't render in WhatsApp
const INCOMPATIBLE_CONTENT_TYPES = new Set(["table", "card", "carousel", "progress", "kya_pdf_download", "richList"]);

export function checkWACompatibility(workflow: any): WACompatResult {
  const nodes: any[] = workflow?.nodes ?? [];
  const issues: WACompatIssue[] = [];

  // Only count non-trigger, non-end nodes as "meaningful" nodes
  const meaningfulNodes = nodes.filter((n) => n.type !== "trigger" && n.type !== "end");
  const total = meaningfulNodes.length;

  for (const node of meaningfulNodes) {
    const type: string = node.type;
    const data: any = node.data ?? {};
    const name: string = node.name || node.id;

    // Incompatible node types entirely
    if (INCOMPATIBLE_NODE_TYPES.has(type)) {
      issues.push({
        nodeId: node.id,
        nodeName: name,
        nodeType: type,
        reason: `Node type "${type}" is not supported on WhatsApp`,
      });
      continue;
    }

    // Message node — check parts or top-level contentType
    if (type === "message") {
      const parts: any[] = data.parts ?? [{ contentType: data.contentType || "text" }];
      for (const part of parts) {
        const ct: string = part.contentType || "text";

        if (INCOMPATIBLE_CONTENT_TYPES.has(ct)) {
          issues.push({
            nodeId: node.id,
            nodeName: name,
            nodeType: type,
            reason: `Content type "${ct}" cannot be rendered in WhatsApp`,
          });
          break; // one issue per node
        }

        // WhatsApp platform override: warn if reply_buttons used with >3 buttons
        const waOverride = part.platforms?.whatsapp ?? data.platforms?.whatsapp;
        if (waOverride) {
          const iType = waOverride.interactiveType;
          if (iType === "reply_buttons") {
            const btnCount = (waOverride.buttons ?? []).length;
            if (btnCount > 3) {
              issues.push({
                nodeId: node.id,
                nodeName: name,
                nodeType: type,
                reason: `Reply buttons limited to 3 on WhatsApp (found ${btnCount})`,
              });
              break;
            }
          }
        }
      }
    }

    // Button list — warn if more than 10 buttons (will require pagination)
    if (type === "button_list") {
      const buttons: any[] = data.buttons ?? [];
      if (buttons.length > 10) {
        issues.push({
          nodeId: node.id,
          nodeName: name,
          nodeType: type,
          reason: `Button list has ${buttons.length} buttons — WhatsApp lists max 10 rows per section (will be paginated)`,
        });
      }
    }
  }

  const issueCount = issues.length;
  const score = total === 0 ? 100 : Math.round(100 * (1 - issueCount / total));
  const label: WACompatLabel =
    score >= 90 ? "Fully Compatible" : score >= 60 ? "Minor Issues" : "Not Compatible";

  return { score, label, issues, totalNodes: total };
}

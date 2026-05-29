import { WorkflowNode, EndNodeData } from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";
import { BaseNodeHandler, NodeResult } from "./BaseNodeHandler";

export class EndNodeHandler extends BaseNodeHandler {
  validate(node: WorkflowNode): { isValid: boolean; error?: string } {
    // End nodes don't require data - they just mark the end of a workflow
    return { isValid: true };
  }

  async execute(
    node: WorkflowNode,
    context: ExecutionContext
  ): Promise<NodeResult> {
    const data = node.data as EndNodeData || {} as EndNodeData;

    console.log(`[EndNodeHandler] Executing end node: ${node.id} (${node.name})`, data);

    // Check if the end node is active (undefined or true means active)
    const isActive = data.isActive !== false;
    if (!isActive) {
      // If inactive, just end without showing any message
      context.trackJourneyStep("End (Inactive)");
      return this.success({ type: "end", nextNode: undefined }, undefined, false);
    }

    // Track journey
    context.trackJourneyStep("End");

    // Add to history
    context.addToHistory(node.id, node.type, null, {
      isActive,
    });

    // Get welcome message from configuration based on user type
    const welcomeMessage = await this.getWelcomeMessage(context);

    // Show the welcome message with a flag to trigger the workflow menu
    // The frontend will recognize this flag and show the workflow selection buttons
    const messageObj = {
      type: "bot",
      // content: welcomeMessage,
      showWorkflowMenu: true, // Special flag to tell frontend to show workflow buttons
      metadata: {
        workflowCompleted: true, // Signals ApiWorkflowExecutor that this workflow is done
      },
    };

    // Return with no next node (workflow ends here, but shows welcome message with menu)
    return this.success(messageObj, undefined, false);
  }

  /**
   * Get welcome message from chatbot configuration based on user type
   */
  private async getWelcomeMessage(context: ExecutionContext): Promise<string> {
    try {
      // Check if config is already cached in context
      if (context.chatbotConfig?.welcomeMessages) {
        const userType = context.getUserType();
        return context.chatbotConfig.welcomeMessages[userType] ||
          "👋 Hello! I'm here to help you with the Investor Facilitation Portal.";
      }

      // Fetch configuration from API (only works in browser context, not server-side)
      const baseUrl = process.env.NEXT_PUBLIC_NEXTAUTH_URL || process.env.NEXT_PUBLIC_BASE_PATH || '';
      const apiUrl = baseUrl ? `${baseUrl}/api/configuration` : null;
      if (apiUrl) {
        const response = await fetch(apiUrl);
        if (response.ok) {
          const config = await response.json();
          // Cache in context for future use
          context.chatbotConfig = config;
          const userType = context.getUserType();
          return config.welcomeMessages?.[userType] ||
            "👋 Hello! I'm here to help you with the Investor Facilitation Portal.";
        }
      }
    } catch (error) {
      console.error('[EndNodeHandler] Failed to fetch chatbot config:', error);
    }

    // Fallback default messages by user type
    const userType = context.getUserType();
    const defaultMessages: Record<string, string> = {
      investor: "👋 Hello! I'm here to guide you through the Investor Facilitation Portal (IFP) – Gujarat's single-window platform for investors. Whether you're exploring opportunities, tracking applications, or need assistance with services, I'm ready to help you every step of the way.",
      department_user: "👋 Welcome! I'm your assistant for the Investor Facilitation Portal (IFP) department dashboard. I can help you manage applications, review submissions, and access administrative tools efficiently.",
      anonymous: "👋 Welcome to the Investor Facilitation Portal (IFP) – Gujarat's single-window platform for investors. Feel free to explore our services and resources. For personalized assistance, consider logging in to your account."
    };

    return defaultMessages[userType] || "👋 Hello! I'm here to help you with the Investor Facilitation Portal.";
  }
}

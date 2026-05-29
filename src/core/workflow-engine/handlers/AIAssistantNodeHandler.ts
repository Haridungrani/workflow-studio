import { WorkflowNode } from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";
import { BaseNodeHandler, NodeResult } from "./BaseNodeHandler";

export class AIAssistantNodeHandler extends BaseNodeHandler {
  /**
   * Fetch chatbot ID from /api/configuration/ai-assistant endpoint
   * @param userType - User type (investor, department_user, anonymous) to fetch chatbot for
   * @returns Chatbot ID (defaults to 698 on error)
   */
  private async fetchChatbotId(userType: string): Promise<number> {
    try {
      const response = await fetch(`/api/configuration/ai-assistant?user_type=${userType}`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
      });

      if (!response.ok) {
        console.warn(`[AIAssistantNodeHandler] Failed to fetch chatbot ID: ${response.status}`);
        return 698; // Default fallback
      }

      const data = await response.json();
      // Handle different response formats
      const chatbotId = data.chatbot_id || data.data?.chatbotId || data.chatbotId || 698;
      console.log(`[AIAssistantNodeHandler] Successfully fetched chatbotId: ${chatbotId} for userType: ${userType}`);
      return chatbotId;
    } catch (error) {
      console.error('[AIAssistantNodeHandler] Error fetching chatbot ID:', error);
      return 698; // Default fallback on error
    }
  }

  validate(): { isValid: boolean; error?: string } {
    // No validation needed since chatbotId is fetched dynamically
    return { isValid: true };
  }

  async execute(
    node: WorkflowNode,
    context: ExecutionContext,
    userInput?: any
  ): Promise<NodeResult> {

    let userType: string = 'anonymous'; // Default

    const _rehydratedSession = context.getVariable("session") as any;
    const userId = _rehydratedSession?.user?.userId ||
                   _rehydratedSession?.user?.id ||
                   context.getVariable('user_id') ||
                   context.getVariable('userId');

    const departmentId = context.departmentId ||
                         context.getVariable('department_id') ||
                         context.getVariable('departmentId');

    // Determine userType based on context
    if (userId && departmentId) {
      // Both userId and departmentId present → department_user
      userType = 'department_user';
    } else if (userId && userId !== 999) {
      // Only userId present (and not 999) → investor
      userType = 'investor';
    } else {
      // userId is 999 or null → anonymous
      userType = 'anonymous';
    }

    console.log(`[AIAssistantNodeHandler] Determined userType: ${userType} (userId: ${userId}, departmentId: ${departmentId})`);

    let chatbotId = 698; // Default fallback

    // Fetch chatbot ID from API
    try {
      chatbotId = await this.fetchChatbotId(userType);
      console.log(`[AIAssistantNodeHandler] Fetched chatbotId ${chatbotId} for userType: ${userType}`);
    } catch (error) {
      console.warn('[AIAssistantNodeHandler] Failed to fetch chatbotId, using default 698');
    }

    console.log(`[AIAssistantNodeHandler] Executing AI Assistant node: ${node.id} (${node.name}) with chatbotId: ${chatbotId}`);

    // Store chatbotId in context for later use in chatbot page
    context.setVariable("aiAssistantChatbotId", chatbotId);
    context.setVariable("aiAssistantMode", true);

    // Track journey
    context.trackJourneyStep("AI Assistant");

    // Add to history
    context.addToHistory(node.id, node.type, null, {
      chatbotId,
    });

    // Create a message indicating AI assistant mode is active
    // The chatbot page will detect this flag and enable AI assistant mode
    // We add awaitingTextInput: true so the message passes the filter in addWorkflowMessages
    const messageObj = this.createMessage(
      "🤖 I'm your AI Assistant! Ask me anything and I'll do my best to help you.",
      [],
      {
        aiAssistantMode: true,
        chatbotId: chatbotId,
        awaitingInput: true,
        awaitingTextInput: true, // This ensures the message passes the filter
      }
    );

    // Return success with awaitingInput = true to indicate we're waiting for user input
    // No next node - this is a terminal node
    return this.success(messageObj, undefined, true);
  }
}

import { WorkflowNode, QuestionNodeData } from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";
import { BaseNodeHandler, NodeResult } from "./BaseNodeHandler";

export class QuestionNodeHandler extends BaseNodeHandler {
  validate(_node: WorkflowNode): { isValid: boolean; error?: string } {
    // Question nodes should have data with saveAs, but we'll be lenient
    return { isValid: true };
  }

  async execute(
    node: WorkflowNode,
    context: ExecutionContext,
    userInput?: any
  ): Promise<NodeResult> {
    const data = node.data as QuestionNodeData || {} as QuestionNodeData;

    // If we have user input, validate and store it
    // Note: Sanitization is already done in page.tsx before calling workflow
    if (userInput !== undefined && data?.validation?.required) {
      console.log(`[QuestionNodeHandler] Validating user input for node ${node.name}:`, userInput);
      const validation = this.validateInput(userInput, data);

      if (!validation.isValid) {
        // Return error message and wait for input again
        const errorMessage = this.createMessage(
          validation.error || "Invalid input. Please try again.",
          []
        );
        return this.success(errorMessage, undefined, true);
      }

      // Store the answer (using sanitized input from page.tsx)
      if (data.saveAs) {
        context.setVariable(data.saveAs, userInput);
      }

      context.addToHistory(node.id, node.type, userInput, {
        savedAs: data.saveAs,
      });

      // Move to next node
      return this.success(undefined, undefined, false);
    }

    // Get the input type - support both inputType and questionType for compatibility
    const inputType = data.inputType || (data as any).questionType || "text";

    // Evaluate question text - support both questionText and content for compatibility
    const questionText = context.evaluateExpression(data.questionText || (data as any).content || "");

    // Track journey
    context.trackJourneyStep("Question");

    // Store the question content for the next button_list node to display
    // This allows the button node to show the question along with buttons
    context.setVariable('_pendingQuestion', {
      text: questionText,
      placeholder: data.placeholder,
      saveAs: data.saveAs,
      nodeId: node.id,
      validation: {
        ...data.validation,
        // Include errorMessage from root level (data.errorMessage) or from validation.customMessage
        errorMessage: (data as any).errorMessage || data.validation?.customMessage
      }
    });

    // Evaluate buttons if present
    const buttons = (data as any).buttons?.map((btn: any) => ({
      label: context.evaluateExpression(btn.label),
      action: context.evaluateExpression(btn.action),
      icon: btn.icon,
      data: btn.data,
    })) || [];

    // If question has embedded buttons, return message with buttons and pause
    if (buttons.length > 0) {
      const message = this.createMessage(questionText, buttons, {
        awaitingInput: true,
        awaitingTextInput: true,
        placeholder: data.placeholder,
      });
      return this.success(message, undefined, true);
    }

    // If no embedded buttons, don't pause - let the workflow continue to the button_list node
    // The button_list node will pick up the _pendingQuestion and display it
    console.log(`[QuestionNodeHandler] Question node ${node.name} storing pending question and continuing without pause`);
    return this.success(undefined, undefined, false);
  }

  private validateInput(
    input: any,
    data: QuestionNodeData
  ): { isValid: boolean; error?: string } {
    // Trim string input
    const inputValue = typeof input === 'string' ? input.trim() : input;

    // Required check
    if (data.required && !inputValue) {
      return { isValid: false, error: "This field is required." };
    }

    // If empty and not required, skip other validations
    if (!inputValue || (Array.isArray(inputValue) && inputValue.length === 0)) {
      if (data.required) {
        return { isValid: false, error: "This field is required." };
      }
      return { isValid: true };
    }

    // Length validation
    if (data.validation?.minLength && input.length < data.validation.minLength) {
      return {
        isValid: false,
        error: `Minimum length is ${data.validation.minLength} characters.`,
      };
    }

    if (data.validation?.maxLength && input.length > data.validation.maxLength) {
      return {
        isValid: false,
        error: `Maximum length is ${data.validation.maxLength} characters.`,
      };
    }

    // Pattern validation (regex) - this is the only validation type supported
    if (data.validation?.pattern) {
      try {
        // Remove global flag from pattern to prevent state issues
        // The /g flag causes regex.test() to remember last position and alternate results
        let pattern = data.validation.pattern;
        const flagsMatch = pattern.match(/\/([gimy]*)$/);
        if (flagsMatch) {
          const flags = flagsMatch[1].replace('g', ''); // Remove 'g' flag
          pattern = pattern.replace(/\/[gimy]*$/, '') + '/' + flags;
        }

        const regex = new RegExp(pattern);
        if (!regex.test(inputValue)) {
          return { isValid: false, error: data.validation.customMessage || "Invalid format." };
        }
      } catch (e) {
        console.error(`[QuestionNodeHandler] Invalid regex pattern: ${data.validation.pattern}`, e);
        return {
          isValid: false,
          error: "Invalid validation pattern configuration."
        };
      }
    }

    return { isValid: true };
  }
}

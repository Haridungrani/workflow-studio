import { WorkflowNode, ButtonNodeData, Workflow, WorkflowEdge } from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";
import { BaseNodeHandler, NodeResult } from "./BaseNodeHandler";
import { validateFile, sanitizeFilename } from "@/utils/fileUploadSanitizer";

interface Button {
  label: string;
  action: string;
  icon?: string;
  data?: any;
}

interface PendingQuestion {
  text: string;
  placeholder?: string;
  saveAs?: string;
  nodeId: string;
  validation?: {
    required?: boolean;
    pattern?: string;
    errorMessage?: string;
    minLength?: number;
    maxLength?: number;
  };
}

interface PendingFileUpload {
  message: string;  // The file upload message to display
  saveAs: string;
  allowedTypes: string[];
  maxSize: number;
  maxFiles: number;
  required?: boolean;
  nodeId: string;
}

interface PendingCheckbox {
  options: Array<{ label: string; value: string }>;
  selectedValues: string[];
  targetVariable: string;
  nodeId: string;
}

export class ButtonNodeHandler extends BaseNodeHandler {
  private workflow: Workflow | null = null;

  setWorkflow(workflow: Workflow): void {
    this.workflow = workflow;
  }

  validate(node: WorkflowNode): { isValid: boolean; error?: string } {
    // Button nodes should have data with buttons, but we'll be lenient
    return { isValid: true };
  }

  async execute(
    node: WorkflowNode,
    context: ExecutionContext,
    userInput?: any
  ): Promise<NodeResult> {
    console.log("button node execute", { node, userInput, context });
    const data = node.data as ButtonNodeData || {} as ButtonNodeData;

    // If we have user input, process it
    if (userInput) {
      // Check if there's a pending file upload (from a previous file_upload node)
      const pendingFileUpload = context.getVariable('_pendingFileUpload') as PendingFileUpload;

      // Check if the input is file data (array of file objects)
      if (pendingFileUpload && Array.isArray(userInput)) {
        

        // Handle empty array (skip button clicked) if not required
        if (userInput.length === 0 && !pendingFileUpload.required) {
          if (pendingFileUpload.saveAs) {
            context.setVariable(pendingFileUpload.saveAs, []);
          }
          context.addToHistory(pendingFileUpload.nodeId, 'file_upload', [], { savedAs: pendingFileUpload.saveAs, skipped: true });
          context.setVariable('_pendingFileUpload', undefined);

          // For skip action, route via the "skip" button action
          const skipAction = "skip";
          
          context.setVariable("userAction", skipAction);
          return this.success(undefined, undefined, false);
        }

        // Validate files with security sanitization
        const validation = await this.validateFiles(userInput, pendingFileUpload);
        if (!validation.isValid) {
          const errorMessage = this.createMessage(
            validation.error || "Invalid files. Please try again.",
            []
          );
          return this.success(errorMessage, undefined, true);
        }

        // Store file information
        if (pendingFileUpload.saveAs) {
          context.setVariable(pendingFileUpload.saveAs, userInput);
        }

        context.addToHistory(pendingFileUpload.nodeId, 'file_upload', userInput, {
          fileCount: userInput.length,
          savedAs: pendingFileUpload.saveAs,
        });

        context.setVariable('_pendingFileUpload', undefined);

        // Check if there's a ##user_input_execute## action to route to the next node
        const userInputExecuteAction = context.getVariable('_userInputExecuteAction');
        if (userInputExecuteAction) {
          
          context.setVariable("userAction", userInputExecuteAction);
          context.setVariable(`${node.id}_response`, userInputExecuteAction);
          // Clear the execute action after using it
          context.setVariable('_userInputExecuteAction', undefined);
        }

        return this.success(undefined, undefined, false);
      }

      // Check if there's a pending checkbox (from a previous checkbox node)
      const pendingCheckbox = context.getVariable('_pendingCheckbox') as PendingCheckbox;

      // Check if the input is a checkbox button action (starts with ##checkbox_)
      const isCheckboxAction = typeof userInput === 'string' && userInput.startsWith('##checkbox_') && userInput.endsWith('##');

      // Handle pending checkbox when a button starting with ##checkbox_ is clicked
      if (pendingCheckbox && isCheckboxAction) {
        

        // Build the data structure with selected items
        const selectedItems = pendingCheckbox.options.filter((opt) =>
          pendingCheckbox.selectedValues.includes(opt.value)
        );

        const checkboxData = {
          total: selectedItems.length,
          data: selectedItems.map((item) => ({
            label: item.label,
            value: item.value
          }))
        };

        // Store the checkbox data in the target variable
        if (pendingCheckbox.targetVariable) {
          context.setVariable(pendingCheckbox.targetVariable, checkboxData);
          
        }

        context.addToHistory(pendingCheckbox.nodeId, 'checkbox', checkboxData, {
          savedAs: pendingCheckbox.targetVariable,
          action: userInput
        });

        // Clear the pending checkbox
        context.setVariable('_pendingCheckbox', undefined);

        // Continue to button handling below to route correctly based on the clicked button
      }

      // Check if there's a pending question (from a previous question node)
      const pendingQuestion = context.getVariable('_pendingQuestion');

      // If input is not a button action (check if it matches any button action)
      // and there's a pending question, treat this as text input for the question
      const buttonActions = (data.buttons || []).map(b => b.action);
      const isButtonAction = buttonActions.includes(userInput);

      // Special handling for ANY button click when there's a pending file upload
      // Clear the file upload and proceed with the button action
      if (pendingFileUpload && isButtonAction) {
        
        if (pendingFileUpload.saveAs) {
          context.setVariable(pendingFileUpload.saveAs, []);
        }
        context.addToHistory(pendingFileUpload.nodeId, 'file_upload', [], { savedAs: pendingFileUpload.saveAs, skipped: true, action: userInput });
        context.setVariable('_pendingFileUpload', undefined);
        context.setVariable('_userInputExecuteAction', undefined);

        // Continue to button handling below to route correctly based on the clicked button
      }

      if (pendingQuestion && !isButtonAction) {
        // This is text input for the pending question
        

        // Validate the input using pending question's validation rules
        const validationResult = this.validatePendingQuestionInput(userInput, pendingQuestion);
        if (!validationResult.isValid) {
          // Return error message and wait for input again (don't clear pending question)
          const errorMessage = this.createMessage(
            validationResult.error || "Invalid input. Please try again.",
            []
          );
          return this.success(errorMessage, undefined, true);
        }

        // Store the answer with the saveAs variable from the pending question
        if (pendingQuestion.saveAs) {
          context.setVariable(pendingQuestion.saveAs, userInput);
          
        }

        context.addToHistory(pendingQuestion.nodeId, 'question', userInput, {
          savedAs: pendingQuestion.saveAs,
        });

        // Clear the pending question after it's been answered
        context.setVariable('_pendingQuestion', undefined);

        // Check if there's a ##user_input_execute## action to route to the next node
        const userInputExecuteAction = context.getVariable('_userInputExecuteAction');
        if (userInputExecuteAction) {
          
          context.setVariable("userAction", userInputExecuteAction);
          context.setVariable(`${node.id}_response`, userInputExecuteAction);
          // Clear the execute action after using it
          context.setVariable('_userInputExecuteAction', undefined);
        }

        // Move to next node
        return this.success(undefined, undefined, false);
      }

      // Check if this is a dynamic select button click (action format: "baseAction|optionValue")
      let resolvedAction = userInput;
      if (typeof userInput === 'string' && userInput.includes('|')) {
        const pipeIdx = userInput.indexOf('|');
        const baseAction = userInput.substring(0, pipeIdx);
        const optionValue = userInput.substring(pipeIdx + 1);

        // Restore the base action for edge routing
        resolvedAction = baseAction;

        // Store the selected option value into the saveAs variable
        const saveAs = context.getVariable('_dynamicButtonsSaveAs') ||
          (data.dynamicButtons?.saveAs) ||
          `${node.id}_selection`;
        context.setVariable(saveAs, optionValue);
        context.setVariable('_dynamicButtonsSaveAs', undefined);
        context.setVariable('_dynamicButtonsBaseAction', undefined);
        

        // Override userInput for routing purposes
        userInput = baseAction;
      }

      // This is a button action
      context.setVariable("userAction", resolvedAction);
      context.setVariable(`${node.id}_response`, resolvedAction);

      // Check if there's a user text input value (from ##user_input_execute## feature)
      const userTextInputValue = context.getVariable('_userTextInputValue');
      if (userTextInputValue && pendingQuestion) {
        

        // Validate the input using pending question's validation rules
        const validationResult = this.validatePendingQuestionInput(userTextInputValue, pendingQuestion);
        if (!validationResult.isValid) {
          // Clear the invalid input
          context.setVariable('_userTextInputValue', undefined);
          // Return error message and wait for input again (don't clear pending question)
          const errorMessage = this.createMessage(
            validationResult.error || "Invalid input. Please try again.",
            []
          );
          return this.success(errorMessage, undefined, true);
        }

        // Store the answer with the saveAs variable from the pending question
        if (pendingQuestion.saveAs) {
          context.setVariable(pendingQuestion.saveAs, userTextInputValue);
          
        }

        context.addToHistory(pendingQuestion.nodeId, 'question', userTextInputValue, {
          savedAs: pendingQuestion.saveAs,
        });

        // Clear the user text input value after using it
        context.setVariable('_userTextInputValue', undefined);
      }

      context.addToHistory(node.id, node.type, userInput, { action: userInput });

      // Clear the pending question if any (user chose a button instead of answering)
      if (pendingQuestion) {
        context.setVariable('_pendingQuestion', undefined);
      }

      // Move to next node
      return this.success(undefined, undefined, false);
    }

    // Handle both old format (with message) and new format (button_list with just buttons)
    let buttons: Button[] = (data.buttons || []).map((btn: any): Button => ({
      label: context.evaluateExpression(btn.label),
      action: context.evaluateExpression(btn.action),
      icon: btn.icon,
      data: btn.data,
    }));

    // Handle dynamicButtons - generate buttons at runtime from a context variable
    if (data.dynamicButtons) {
      const dynCfg = data.dynamicButtons;
      const inputType = dynCfg.inputType || "select";

      if (inputType === "checkbox") {
        // Checkbox mode: render as multi-select via _pendingCheckboxRadio (handled by next node)
        // Resolve the options array from context
        const resolvedOptions: Array<{ label: string; value: string }> =
          context.evaluateExpression(dynCfg.source) || [];

        const saveAs = dynCfg.saveAs || `${node.id}_selection`;

        // Store pending checkbox state so the message handler can process the user's response
        context.setVariable('_pendingCheckboxRadio', {
          nodeId: node.id,
          saveAs,
          inputType: 'checkbox',
          options: resolvedOptions,
          required: dynCfg.required,
          minSelections: dynCfg.minSelections,
          maxSelections: dynCfg.maxSelections,
        });

        // Add checkbox metadata to the message metadata
        const checkboxMetadata: any = {
          inputType: 'checkbox',
          inputOptions: resolvedOptions,
          awaitingInput: true,
          required: dynCfg.required,
          minSelections: dynCfg.minSelections,
          maxSelections: dynCfg.maxSelections,
        };

        let message = data.message ? context.evaluateExpression(data.message) : (context.getVariable('_pendingQuestion')?.text || "");
        const pendingQuestion = context.getVariable('_pendingQuestion');
        if (!message && pendingQuestion) message = pendingQuestion.text || "";

        
        const messageObj = this.createMessage(message || "", buttons, checkboxMetadata);
        return this.success(messageObj, undefined, true);
      } else {
        // Select mode: generate one clickable button per option.
        // Each button's action is prefixed with the base action + "|" + option value
        // so the engine can route via the base action label on edges,
        // while the actual selected value is stored in saveAs.
        const resolvedOptions: Array<{ label: string; value: string }> =
          context.evaluateExpression(dynCfg.source) || [];
        const baseAction = context.evaluateExpression(dynCfg.action);

        // Store the action prefix so the click handler can extract the value
        context.setVariable('_dynamicButtonsBaseAction', baseAction);
        context.setVariable('_dynamicButtonsSaveAs', dynCfg.saveAs || `${node.id}_selection`);

        const dynamicBtns: Button[] = resolvedOptions.map((opt) => ({
          label: opt.label || opt.value,
          // action format: "baseAction|optionValue" — executor strips the value part for routing
          action: `${baseAction}|${opt.value}`,
          data: { value: opt.value, label: opt.label },
        }));

        // Append dynamic buttons after any static buttons
        buttons = [...buttons, ...dynamicBtns];
        
      }
    }

    

    // Check for special ##user_input_execute## button - don't show it in UI, but remember it exists
    const userInputExecuteButton = buttons.find(btn => btn.label.trim() === '##user_input_execute##');
    if (userInputExecuteButton) {
      
      // Store the user input execute button action in context for later use
      context.setVariable('_userInputExecuteAction', userInputExecuteButton.action);
      // Remove from display buttons
      buttons = buttons.filter(btn => btn.label.trim() !== '##user_input_execute##');
    }

    // Strip ##checkbox_ prefix from button labels for display
    // The action remains unchanged, but the label is cleaned up for UI
    buttons = buttons.map(btn => {
      if (btn.label && btn.label.startsWith('##checkbox_')) {
        return {
          ...btn,
          label: btn.label.replace(/^##checkbox_/, '').replace(/##$/, '')
        };
      }
      return btn;
    });

    // Filter out buttons that point to inactive nodes (if workflow is available)
    if (this.workflow && buttons.length > 0) {
      const workflow = this.workflow; // Store reference to satisfy TypeScript
      buttons = buttons.filter((btn: Button) => {
        // Find the edge from current node that matches this button's action (use edge.label, not edge.condition)
        const matchingEdge = workflow.edges.find(
          (e: WorkflowEdge) => (e.source === node.id || e.source === node.name) && e.label === btn.action
        );

        if (!matchingEdge) {
          // If no matching edge found, keep the button (might be handled differently)
          return true;
        }

        // Check if the target node is active
        const targetNode = workflow.nodes.find((n: WorkflowNode) =>
          n.id === matchingEdge.target || n.name === matchingEdge.target
        );
        if (!targetNode) {
          // If target node not found, keep the button
          return true;
        }

        // Only show button if target node is active
        const isActive = targetNode.data?.active !== false;
        if (!isActive) {
          
        }
        return isActive;
      });
    }

    let message = data.message;

    // If no message in data, check if there's a pending question or file upload from a previous node
    const pendingQuestion = context.getVariable('_pendingQuestion');
    const pendingFileUpload = context.getVariable('_pendingFileUpload') as PendingFileUpload;

    if (!message) {
      if (pendingQuestion) {
        // Use the pending question text as the message
        message = pendingQuestion.text || "";
        
      } else if (pendingFileUpload && pendingFileUpload.message) {
        // Use the pending file upload message
        message = pendingFileUpload.message;
        
      } else {
        message = "";
      }
    } else {
      message = context.evaluateExpression(message);
    }

    // Check for pending file upload and prepend its message if we have our own message
    if (pendingFileUpload && pendingFileUpload.message && data.message) {
      // Prepend the file upload message to the button_list content
      message = pendingFileUpload.message + "\n\n" + message;
      
    }

    // Track journey
    context.trackJourneyStep("Buttons");

    // Prepare metadata including validation from pending question if available
    const metadata: any = data.buttonStyle ? { buttonStyle: data.buttonStyle } : {};
    // Pass buttonMode to frontend (chip = hide after click, blur = show disabled)
    if (data.buttonMode) {
      metadata.buttonMode = data.buttonMode;
    }
    if (pendingQuestion && userInputExecuteButton) {
      // Add validation metadata to the message so the frontend can apply input restrictions
      metadata.awaitingInput = true;
      metadata.awaitingTextInput = true;
      metadata.placeholder = pendingQuestion.placeholder;
      metadata.validation = pendingQuestion.validation;
      
    }

    // Check for pending file upload and add its metadata for the attachment button
    if (pendingFileUpload) {
      metadata.awaitingFileUpload = true;
      metadata.allowedTypes = pendingFileUpload.allowedTypes;
      metadata.maxSize = pendingFileUpload.maxSize;
      metadata.maxFiles = pendingFileUpload.maxFiles;
      metadata.required = pendingFileUpload.required;
      metadata.fileUploadSaveAs = pendingFileUpload.saveAs;
      
    }

    // If there's a message, create message with buttons
    // If no message (button_list only), still return buttons
    const messageObj = this.createMessage(message || "", buttons, metadata);

    

    // Wait for user to click a button
    return this.success(messageObj, undefined, true);
  }

  /**
   * Validate user input against pending question's validation rules
   */
  private validatePendingQuestionInput(
    input: any,
    pendingQuestion: PendingQuestion
  ): { isValid: boolean; error?: string } {
    // Trim string input
    const inputValue = typeof input === 'string' ? input.trim() : input;

    // Required check
    if (pendingQuestion.validation?.required && !inputValue) {
      return { isValid: false, error: "This field is required." };
    }

    // If empty and not required, skip other validations
    if (!inputValue) {
      return { isValid: true };
    }

    // Pattern validation (regex)
    if (pendingQuestion.validation?.pattern && pendingQuestion.validation?.required) {
      try {
        const regex = new RegExp(pendingQuestion.validation.pattern);
        if (!regex.test(inputValue)) {
          return {
            isValid: false,
            error: pendingQuestion.validation.errorMessage || "Invalid format."
          };
        }
      } catch (e) {
        console.error(`[ButtonNodeHandler] Invalid regex pattern: ${pendingQuestion.validation.pattern}`, e);
        return {
          isValid: false,
          error: "Invalid validation pattern configuration."
        };
      }
    }

    return { isValid: true };
  }

  /**
   * Validate uploaded files with security sanitization
   */
  private async validateFiles(
    files: any[],
    pendingFileUpload: PendingFileUpload
  ): Promise<{ isValid: boolean; error?: string }> {
    // Required check
    if (pendingFileUpload.required && (!files || files.length === 0)) {
      return { isValid: false, error: "File upload is required." };
    }

    // Check max files
    if (pendingFileUpload.maxFiles && files.length > pendingFileUpload.maxFiles) {
      return {
        isValid: false,
        error: `Maximum ${pendingFileUpload.maxFiles} file(s) allowed.`,
      };
    }

    // Validate each file with security sanitization
    for (const file of files) {
      // Sanitize filename first
      const originalName = file.name || file.fileName || "unknown";
      const sanitizedName = sanitizeFilename(originalName);
      if (sanitizedName !== originalName) {
        
      }

      // Use the file upload sanitizer for comprehensive validation
      const validationResult = await validateFile(file, {
        maxFileSize: pendingFileUpload.maxSize,
        allowedExtensions: pendingFileUpload.allowedTypes,
        scanContent: true,
      });

      if (!validationResult.isValid) {
        const error = validationResult.errors && validationResult.errors.length > 0
          ? validationResult.errors[0]
          : "Invalid file.";
        console.warn(`[ButtonNodeHandler] File validation failed for "${originalName}":`, validationResult);
        return { isValid: false, error };
      }

      // Log warnings for security monitoring
      if (validationResult.warnings && validationResult.warnings.length > 0) {
        console.warn(`[ButtonNodeHandler] File validation warnings for "${originalName}":`, validationResult.warnings);
      }
    }

    return { isValid: true };
  }

}

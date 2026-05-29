import { WorkflowNode, CheckboxRadioNodeData } from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";
import { BaseNodeHandler, NodeResult } from "./BaseNodeHandler";

interface PendingCheckboxRadio {
  nodeId: string;
  saveAs: string;
  inputType: "checkbox" | "radio";
  options: Array<{ label: string; value: string }>;
  question?: string;
  minSelections?: number;
  maxSelections?: number;
  required?: boolean;
}

export class CheckboxRadioNodeHandler extends BaseNodeHandler {
  validate(_node: WorkflowNode): { isValid: boolean; error?: string } {
    return { isValid: true };
  }

  async execute(
    node: WorkflowNode,
    context: ExecutionContext,
    userInput?: any
  ): Promise<NodeResult> {
    const data = (node.data as CheckboxRadioNodeData) || ({} as CheckboxRadioNodeData);

    // Phase 6 Fix: Clear stale labels before processing new input
    context.setVariable('currentAnswer_label', undefined);

    // ── Handle user input (returning answer) ──────────────────────────────
    if (userInput !== undefined) {
      const pending = context.getVariable("_pendingCheckboxRadio") as PendingCheckboxRadio | undefined;

      if (pending && pending.nodeId === node.id) {
        // Parse selections: radio sends a single string, checkbox sends an array
        // Never split by comma — option values can contain commas
        const rawValues: string[] = Array.isArray(userInput)
          ? userInput.map(String)
          : [String(userInput).trim()].filter(Boolean);

        // Map submitted values back to option values (handle label or value submissions)
        const selectedValues = rawValues.map((raw) => {
          const match = pending.options.find(
            (opt) => opt.value === raw || opt.label === raw
          );
          return match ? match.value : raw;
        });

        // Validation
        const validationError = this.validateSelections(pending, selectedValues);
        if (validationError) {
          // Re-show the same node with error — awaitingInput stays true
          const message = this.createMessage(validationError, []);
          if (message.metadata) {
            message.metadata.inputType = pending.inputType;
            message.metadata.inputOptions = pending.options;
            message.metadata.inputQuestion = pending.question;
            message.metadata.minSelections = pending.minSelections;
            message.metadata.maxSelections = pending.maxSelections;
            message.metadata.required = pending.required;
            message.metadata.awaitingInput = true;
            message.metadata.validationError = validationError;
          }
          return this.success(message, undefined, true);
        }

        // Store result — radio = single value, checkbox = array
        const storedValue =
          pending.inputType === "radio" ? selectedValues[0] : selectedValues;

        // Find the label(s) for display (user-friendly text)
        const getLabelsForValues = (values: string[], options: Array<{ label: string; value: string }>) => {
          return values.map(v => {
            const found = options.find(opt => opt.value === v || opt.label === v);
            return found ? found.label : v;
          });
        };

        const displayLabels = pending.inputType === "radio"
          ? getLabelsForValues([selectedValues[0]], pending.options)[0]
          : getLabelsForValues(selectedValues, pending.options);

        // Store the value (code) in variable for backend submission
        context.setVariable(pending.saveAs, storedValue);

        // Store the label (name) in a separate variable for conditional logic and allAnswers
        // The workflow will use currentAnswer_label for storing in allAnswers array
        context.setVariable(`${pending.saveAs}_label`, displayLabels);

        // Store the label in history for display in chat bubble
        context.addToHistory(node.id, node.type, displayLabels, {
          saveAs: pending.saveAs,
          inputType: pending.inputType,
        });
        context.setVariable("_pendingCheckboxRadio", undefined);

        console.log(
          `[CheckboxRadioNodeHandler] Stored ${pending.inputType} answer:`,
          `value="${storedValue}" (for backend),`,
          `label="${displayLabels}" (for conditional logic)`
        );

        // Check for back button action
        if (
          data.backButton &&
          data.backAction &&
          typeof userInput === "string" &&
          userInput === data.backAction
        ) {
          return this.success(undefined, undefined, false, data.backAction);
        }

        return this.success(undefined, undefined, false, "submitted");
      }

      // No pending — just continue
      return this.success(undefined, undefined, false);
    }

    // ── First render — show the question with input ───────────────────────
    // inputType supports dynamic expressions e.g. "{{currentQuestionType}}"
    const rawInputType = data.inputType || "radio";
    const resolvedType = rawInputType.includes("{{") 
      ? context.evaluateExpression(rawInputType)
      : rawInputType;
    const inputType: "checkbox" | "radio" =
      resolvedType === "checkbox" ? "checkbox" : "radio";
    const saveAs = data.saveAs || `${node.id}_selection`;

    // Resolve options: dynamic expression takes priority over static list
    let options: Array<{ label: string; value: string }> = data.options || [];
    if (data.dynamicOptions) {
      const resolved = context.evaluateExpression(data.dynamicOptions);
      if (Array.isArray(resolved) && resolved.length > 0) {
        options = resolved.map((opt: any) =>
          typeof opt === "object" && opt !== null
            ? { label: String(opt.label ?? opt.value ?? opt), value: String(opt.value ?? opt.label ?? opt) }
            : { label: String(opt), value: String(opt) }
        );
        console.log(
          `[CheckboxRadioNodeHandler] Resolved ${options.length} dynamic options`
        );
      }
    }

    // Evaluate question text
    const question = (data.question
      ? context.evaluateExpression(data.question)
      : "") || "";

    // Evaluate required dynamically if needed
    const requiredStr = data.required !== undefined ? String(data.required) : "false";
    const resolvedRequired = requiredStr.includes("{{") 
      ? context.evaluateExpression(requiredStr)
      : data.required;
    const isRequired = typeof resolvedRequired === 'boolean' ? resolvedRequired : resolvedRequired === 'true';

    // Store pending state
    context.setVariable("_pendingCheckboxRadio", {
      nodeId: node.id,
      saveAs,
      inputType,
      options,
      question,
      minSelections: data.minSelections,
      maxSelections: data.maxSelections,
      required: isRequired,
    } as PendingCheckboxRadio);

    // Build message with input metadata
    const message = this.createMessage(question, []);
    if (message.metadata) {
      message.metadata.inputType = inputType;
      message.metadata.inputOptions = options;
      message.metadata.inputQuestion = question;
      message.metadata.minSelections = data.minSelections;
      message.metadata.maxSelections = data.maxSelections;
      message.metadata.required = isRequired;
      message.metadata.awaitingInput = true;
      if ((data as any).pageSize) message.metadata.pageSize = (data as any).pageSize;
    }

    // Add back button if configured
    if (data.backButton) {
      const backLabel = data.backButtonLabel || "← Back";
      const backAction = data.backAction || "back";
      if (message.metadata) {
        message.metadata.backButton = { label: backLabel, action: backAction };
      }
    }

    context.trackJourneyStep(`${inputType === "checkbox" ? "Checkbox" : "Radio"}: ${(question || '').substring(0, 40)}`);

    return this.success(message, undefined, true);
  }

  private validateSelections(
    pending: PendingCheckboxRadio,
    selected: string[]
  ): string | null {
    if (pending.required && selected.length === 0) {
      return pending.inputType === "radio"
        ? "Please select an option."
        : "Please select at least one option.";
    }

    if (pending.inputType === "checkbox") {
      if (pending.minSelections && selected.length < pending.minSelections) {
        return `Please select at least ${pending.minSelections} option(s).`;
      }
      if (pending.maxSelections && selected.length > pending.maxSelections) {
        return `Please select no more than ${pending.maxSelections} option(s).`;
      }
    }

    if (pending.inputType === "radio" && selected.length > 1) {
      return "Please select only one option.";
    }

    return null;
  }
}

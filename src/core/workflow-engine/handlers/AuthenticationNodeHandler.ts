import { WorkflowNode } from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";
import { BaseNodeHandler, NodeResult } from "./BaseNodeHandler";

interface AuthenticationNodeData {
  authType: "pan" | "mobile" | "otp" | "session";
  message: string;
  onSuccess?: string; // Next node on success
  onFailure?: string; // Next node on failure
  saveAs?: string;
}

export class AuthenticationNodeHandler extends BaseNodeHandler {
  validate(_node: WorkflowNode): { isValid: boolean; error?: string } {
    // Authentication nodes should have data, but we'll be lenient
    return { isValid: true };
  }

  async execute(
    node: WorkflowNode,
    context: ExecutionContext,
    userInput?: any
  ): Promise<NodeResult> {
    const data = node.data as AuthenticationNodeData || {} as AuthenticationNodeData;

    // Track journey
    context.trackJourneyStep("Authentication");

    // Check if user is already authenticated (has session)
    if (context.userSession) {
      // Already authenticated
      context.addToHistory(node.id, node.type, null, {
        authenticated: true,
        authType: "session",
      });

      // Route to success node
      return this.success(undefined, data.onSuccess, false);
    }

    // If we have user input, verify authentication
    if (userInput) {
      const result = await this.verifyAuthentication(data.authType, userInput, context);

      if (result.success) {
        // Store auth data
        if (data.saveAs) {
          context.setVariable(data.saveAs, result.data);
        }

        context.addToHistory(node.id, node.type, userInput, {
          authenticated: true,
          authType: data.authType,
        });

        // Success message
        const successMsg = this.createMessage(
          result.message || "Authentication successful! ✓",
          []
        );

        // Route to success node after showing message
        return this.success(successMsg, data.onSuccess, false);
      } else {
        // Authentication failed
        context.addToHistory(node.id, node.type, userInput, {
          authenticated: false,
          authType: data.authType,
          error: result.message,
        });

        // If failure node specified, route there
        if (data.onFailure) {
          const failureMsg = this.createMessage(
            result.message || "Authentication failed. ✗",
            []
          );
          return this.success(failureMsg, data.onFailure, false);
        }

        // Otherwise, show error and ask again
        const errorMsg = this.createMessage(
          result.message || "Authentication failed. Please try again.",
          []
        );
        return this.success(errorMsg, undefined, true);
      }
    }

    // Prompt for authentication
    const message = context.evaluateExpression(data.message);
    const promptMsg = this.buildAuthPrompt(data.authType, message);

    const messageObj = this.createMessage(promptMsg, [], {
      awaitingAuth: true,
      authType: data.authType,
    });

    // Wait for user input
    return this.success(messageObj, undefined, true);
  }

  /**
   * Build authentication prompt based on type
   */
  private buildAuthPrompt(authType: string, message: string): string {
    let prompt = message + "\n\n";

    switch (authType) {
      case "pan":
        prompt += "🔐 Please enter your PAN Number:";
        break;
      case "mobile":
        prompt += "📱 Please enter your Mobile Number:";
        break;
      case "otp":
        prompt += "🔑 Please enter the OTP sent to your device:";
        break;
      case "session":
        prompt += "🔒 Please login to continue.";
        break;
      default:
        prompt += "Please verify your identity:";
    }

    return prompt;
  }

  /**
   * Verify authentication (placeholder - integrate with actual auth service)
   */
  private async verifyAuthentication(
    authType: string,
    input: any,
    context: ExecutionContext
  ): Promise<{ success: boolean; message?: string; data?: any }> {
    // This is a placeholder implementation
    // In production, you would integrate with your actual authentication service

    switch (authType) {
      case "pan":
        // Validate PAN format
        const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
        if (panRegex.test(input)) {
          return {
            success: true,
            message: "PAN verification successful!",
            data: { pan: input },
          };
        }
        return { success: false, message: "Invalid PAN format." };

      case "mobile":
        // Validate mobile format
        const mobileRegex = /^[6-9]\d{9}$/;
        if (mobileRegex.test(input.replace(/\D/g, ""))) {
          return {
            success: true,
            message: "Mobile verification successful!",
            data: { mobile: input },
          };
        }
        return { success: false, message: "Invalid mobile number." };

      case "otp":
        // In production, verify OTP against sent OTP
        // For now, accept any 6-digit number
        const otpRegex = /^\d{6}$/;
        if (otpRegex.test(input)) {
          return {
            success: true,
            message: "OTP verified successfully!",
            data: { otp: input, verified: true },
          };
        }
        return { success: false, message: "Invalid OTP." };

      case "session":
        // Check if session exists
        if (context.userSession) {
          return {
            success: true,
            message: "Session verified!",
            data: context.userSession,
          };
        }
        return { success: false, message: "No active session." };

      default:
        return { success: false, message: "Unknown authentication type." };
    }
  }
}

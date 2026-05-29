// ═══════════════════════════════════════════════════════════════════════════
// Execution Context — stores variables and execution state
// ═══════════════════════════════════════════════════════════════════════════

export class ExecutionContext {
  private variables: Map<string, any> = new Map();
  public currentNodeId: string | null = null;
  public history: { nodeId: string; nodeType: string; timestamp: Date; userInput?: any }[] = [];

  constructor(sessionId?: string) {
    if (sessionId) this.variables.set("session_id", sessionId);
  }

  setVariable(key: string, value: any): void { this.variables.set(key, value); }
  getVariable(key: string): any { return this.variables.get(key); }
  hasVariable(key: string): boolean { return this.variables.has(key); }
  getAllVariables(): Record<string, any> { return Object.fromEntries(this.variables); }

  /** Replace {{variable}} placeholders in a string */
  evaluateExpression(expr: string): any {
    if (typeof expr !== "string") return expr;
    return expr.replace(/\{\{([^}]+)\}\}/g, (_, path) => {
      const val = this.getNestedValue(path.trim());
      if (val === undefined || val === null) return "";
      if (typeof val === "object") return JSON.stringify(val);
      return String(val);
    });
  }

  private getNestedValue(path: string): any {
    const parts = path.split(".");
    let val: any = this.variables.get(parts[0]);
    for (let i = 1; i < parts.length; i++) {
      if (val == null) return undefined;
      // Handle array indexing like [0]
      const key = parts[i].replace(/\[(\d+)\]/, "");
      const idx = parts[i].match(/\[(\d+)\]/)?.[1];
      val = val[key];
      if (idx !== undefined && Array.isArray(val)) val = val[Number(idx)];
    }
    return val;
  }

  evaluateCondition(expression: string): boolean {
    const evaluated = this.evaluateExpression(expression);
    try {
      // Safe evaluation: only handle simple comparisons
      const sanitized = evaluated
        .replace(/\b(true|false|null|undefined)\b/g, (m: string) => m)
        .replace(/'/g, '"');
      // Simple patterns: "val === 'x'", "val > 5", etc.
      const m = sanitized.match(/^(.+?)\s*(===|!==|==|!=|>=|<=|>|<)\s*(.+)$/);
      if (m) {
        const left = this.tryParse(m[1].trim());
        const op = m[2];
        const right = this.tryParse(m[3].trim());
        switch (op) {
          case "===": case "==": return left == right;
          case "!==": case "!=": return left != right;
          case ">":  return Number(left) > Number(right);
          case ">=": return Number(left) >= Number(right);
          case "<":  return Number(left) < Number(right);
          case "<=": return Number(left) <= Number(right);
        }
      }
      // Boolean-ish
      return !!evaluated && evaluated !== "false" && evaluated !== "0" && evaluated !== "";
    } catch {
      return false;
    }
  }

  private tryParse(val: string): any {
    if (val === "true") return true;
    if (val === "false") return false;
    if (val === "null") return null;
    if (/^".*"$/.test(val)) return val.slice(1, -1);
    const n = Number(val);
    return isNaN(n) ? val : n;
  }
}

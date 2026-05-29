// Stub: variableReplacer
// Replaces {{variable}} placeholders in strings using a context/variables object

export function getValueByPath(obj: Record<string, any>, path: string): any {
  if (!obj || !path) return undefined;
  const parts = path.split(".");
  let val: any = obj;
  for (const part of parts) {
    if (val == null) return undefined;
    const key = part.replace(/\[(\d+)\]$/, "");
    const idx = part.match(/\[(\d+)\]$/)?.[1];
    val = val[key];
    if (idx !== undefined && Array.isArray(val)) val = val[Number(idx)];
  }
  return val;
}

export function processJsonTemplate(template: any, variables: Record<string, any>): any {
  if (typeof template === "string") {
    return template.replace(/\{\{([^}]+)\}\}/g, (_, path) => {
      const val = getValueByPath(variables, path.trim());
      if (val === undefined || val === null) return "";
      if (typeof val === "object") return JSON.stringify(val);
      return String(val);
    });
  }
  if (Array.isArray(template)) return template.map((item) => processJsonTemplate(item, variables));
  if (typeof template === "object" && template !== null) {
    const result: Record<string, any> = {};
    for (const key of Object.keys(template)) {
      result[key] = processJsonTemplate(template[key], variables);
    }
    return result;
  }
  return template;
}

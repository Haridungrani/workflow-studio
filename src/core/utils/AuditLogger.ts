// Stub: AuditLogger
export const auditLogger = {
  log: (event: string, data?: any) => { /* no-op in studio */ },
  info: (msg: string, data?: any) => { /* no-op */ },
  error: (msg: string, data?: any) => { console.error("[Audit]", msg, data); },
};
export default auditLogger;

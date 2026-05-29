// Stub: fileUploadSanitizer
export function validateFile(file: any, options?: any): { valid: boolean; error?: string } {
  return { valid: true };
}
export function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_");
}

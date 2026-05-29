// Stub: HttpService
export class Http {
  static async get(url: string, headers?: any) {
    return fetch(url, { method: "GET", headers });
  }
  static async post(url: string, body?: any, headers?: any) {
    return fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  }
  static async put(url: string, body?: any, headers?: any) {
    return fetch(url, { method: "PUT", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  }
  static async delete(url: string, headers?: any) {
    return fetch(url, { method: "DELETE", headers });
  }
}

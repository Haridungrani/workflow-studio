/* 
Author: Zankat Kalpesh
Email: zankatkalpesh@gmail.com

MIGRATION NOTE: This HttpService now automatically injects authentication headers
when session data is available (both client and server side).
For authenticated requests, session data will be automatically included.
*/

import axios, { AxiosInstance, AxiosRequestConfig } from "axios";
import qs from "qs";
import _ from "lodash";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSession } from "next-auth/react";

const HttpService = (function () {
  // Function to get session data based on environment

  let cachedSession: any = null;
  let sessionCacheTime = 0;
  const CACHE_DURATION = 30000; // 30 seconds

  const getSessionData = async () => {
    try {
      const now = Date.now();

      // Return cached session if it's still fresh
      if (cachedSession && now - sessionCacheTime < CACHE_DURATION) {
        return cachedSession;
      }
      // Check if we're on server side
      if (typeof window === "undefined") {
        // Server-side: Only use getServerSession during actual request handling,
        // not during static generation. Check for headers availability.
        try {
          const { headers } = await import('next/headers');
          // This will throw during static generation
          const headersList = headers();
          const session = await getServerSession(authOptions);
          cachedSession = {
            Token: session?.user?.loginToken,
            UserType: session?.user?.userType,
            InvestorId: session?.user?.investorId,
            UserId: session?.user?.userId,
            PanType: session?.user?.panType,
          };
        } catch (e) {
          // During static generation or when headers are not available
          // Return empty session data
          cachedSession = {};
        }
      } else {
        // Client-side: Try to get session from NextAuth
        const session = await getSession();
        cachedSession = {
          Token: session?.user?.loginToken,
          UserType: session?.user?.userType,
          InvestorId: session?.user?.investorId,
          UserId: session?.user?.userId,
          PanType: session?.user?.panType,
        };
      }
      sessionCacheTime = now;
      return cachedSession;
    } catch (error) {
      console.warn("Could not get session data:", error);
      return {};
    }
  };

  const setHeaders = async (headers: any) => {
    // Get session data
    const sessionData: any = await getSessionData();

    // Default Headers
    const _HEADERS: any = {
      "Content-Type": "application/json",
    };

    // Timestamp
    const timestamp = new Date().toUTCString();
    _HEADERS["X-Ifp-Timestamp"] = encodeURI(timestamp);

    console.log(`[HttpService] sessionData from getSessionData:`, JSON.stringify(sessionData));
    Object.keys(sessionData).forEach((key) => {
      _HEADERS[`X-Ifp-${key}`] = sessionData[key];
    });

    // Add Headers
    _.each(_HEADERS, (val: any, key: any) => {
      if (headers[key] === undefined) {
        headers[key] = val;
      }
    });

    return headers;
  };

  const transformRequest = async (data: any, headers: any) => {
    headers = await setHeaders(headers);

    if (data == null || data === undefined) return data;

    const contentType = headers["Content-Type"];

    if (contentType === "application/json") {
      return JSON.stringify(data);
    }
    if (contentType === "application/x-www-form-urlencoded") {
      return qs.stringify(data);
    }
    if (contentType === "multipart/form-data") {
      if (data instanceof FormData) return data;
      const frmData = new FormData();
      for (const key in data) {
        if (data[key] instanceof Array && data[key].length) {
          for (const k in data[key]) {
            frmData.append(key, data[key][k]);
          }
        } else {
          frmData.append(key, data[key]);
        }
      }

      return frmData;
    }

    return data;
  };

  const transformResponse = (data: any, headers: any) => {
    return JSON.parse(data);
  };

  const handleResponse = (response: any) => {
    return response.data;
    // return response;
  };

  const handleError = (errors: any) => {
    throw errors;
  };

  const _CONFIG: AxiosRequestConfig = {
    baseURL: process.env.NEXT_PUBLIC_API_ENDPOINT || "",
    timeout: Number(process.env.NEXT_PUBLIC_API_TIMEOUT) || 0,
    // Note: transformRequest is now handled manually in each method since it's async
    // transformResponse: transformResponse,
  };

  class HttpService {
    private config: AxiosRequestConfig = _CONFIG;

    constructor(config = {}) {
      this.config = _.merge(_CONFIG, config);
    }

    private get instance(): AxiosInstance {
      return axios.create(this.config);
    }

    request(
      method: string,
      url: string,
      data: any = null,
      headers: Record<string, any> = {}
    ): Promise<any> {
      return new Promise(async (resolve, reject) => {
        try {
          headers = await setHeaders(headers);
          const transformedData = await transformRequest(data, headers);

          const config: AxiosRequestConfig = {
            method: method,
            url: url,
            data: transformedData,
            headers: headers,
          };

          const response = await this.instance.request(config);
          resolve(handleResponse(response));
        } catch (error) {
          reject(handleError(error));
        }
      });
    }

    async get(url: string, config = {}): Promise<any> {
      try {
        // Ensure headers are set with session data
        const headers = await setHeaders((config as any).headers || {});
        const configWithHeaders = { ...config, headers };

        const response = await this.instance.get(url, configWithHeaders);
        return handleResponse(response);
      } catch (error) {
        return handleError(error);
      }
    }

    async post(url: string, body = {}, config = {}): Promise<any> {
      try {
        // Ensure headers are set with session data
        const headers = await setHeaders((config as any).headers || {});
        const transformedData = await transformRequest(body, headers);
        const configWithHeaders = { ...config, headers };

        const response = await this.instance.post(
          url,
          transformedData,
          configWithHeaders
        );
        return handleResponse(response);
      } catch (error) {
        return handleError(error);
      }
    }

    async put(url: string, body = {}, config = {}): Promise<any> {
      try {
        // Ensure headers are set with session data
        const headers = await setHeaders((config as any).headers || {});
        const transformedData = await transformRequest(body, headers);
        const configWithHeaders = { ...config, headers };

        const response = await this.instance.put(
          url,
          transformedData,
          configWithHeaders
        );
        return handleResponse(response);
      } catch (error) {
        return handleError(error);
      }
    }

    async delete(url: string, config = {}): Promise<any> {
      try {
        // Ensure headers are set with session data
        const headers = await setHeaders((config as any).headers || {});
        const configWithHeaders = { ...config, headers };

        const response = await this.instance.delete(url, configWithHeaders);
        return handleResponse(response);
      } catch (error) {
        return handleError(error);
      }
    }
  }

  return HttpService;
})();

export const Http = new HttpService();

export default HttpService;
